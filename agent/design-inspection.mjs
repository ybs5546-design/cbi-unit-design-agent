import {createHash} from 'node:crypto';
import {proposalStatus} from './core.mjs';
export const sections=[['개념렌즈',/^(개념렌즈|렌즈)$/],['관련 개념',/^관련개념$/],['단원 핵심 아이디어',/^(단원)?핵심아이디어$/],['일반화',/^G\d+$/],['단원 핵심질문 및 탐구질문',/^Q\d+$/],['평가 및 전이 과제',/^E\d+$/],['차시별 수업 설계',/^L\d+$/]];
const number=k=>Number(k.match(/\d+$/)?.[0]??0);
const assessmentTime=item=>{const text=String(item.details?.평가시기??'');const match=text.match(/(\d+)\s*(?:[~～–-]\s*\d+\s*)?차시/);return match?Number(match[1]):Number.POSITIVE_INFINITY;};
export function orderedItems(unit,pattern){return Object.entries(unit.items).filter(([k])=>pattern.test(k)).sort(([a,x],[b,y])=>{
  // Only explicitly numbered lesson timing can take precedence over assessment IDs.
  if(/^E\d+$/.test(a)&&/^E\d+$/.test(b)&&assessmentTime(x)!==assessmentTime(y))return assessmentTime(x)-assessmentTime(y);
  return number(a)-number(b)||a.localeCompare(b,'ko');
});}
export function basisFingerprint(unit){return createHash('sha256').update(JSON.stringify({sources:(unit.teacherSources??[]).filter(s=>s.designSection!=='analysis'),records:unit.curriculumEvidence?.records??[]})).digest('hex');}
export function inspectDesign(unit){
 const items=unit.items,issues=[],add=(kind,key,message)=>issues.push({kind,key,message});
 const active=unit.proposals.filter(p=>['검토 중','보류'].includes(proposalStatus(unit,p)));
 for(const p of active)add('미확정 후보',p.key,'후보 #'+p.id+' · '+proposalStatus(unit,p)+' · 최종안 본문에 포함하지 않음');
 const refs=text=>[...new Set(String(text).match(/\b[GQLE][1-9]\d*\b/g)??[])];
 const related=(a,b)=>(items[a]?.links??[]).includes(b)||(items[b]?.links??[]).includes(a);
 for(const [key,item] of Object.entries(items)){
  for(const ref of new Set([...(item.links??[]),...refs(item.text+' '+JSON.stringify(item.details??{}))]))if(ref!==key&&!Object.hasOwn(items,ref))add('미확정·없는 참조',key,ref+' · '+(active.some(p=>p.key===ref)?'활성 후보만 있음':'확정 항목 없음'));
  if(/^G\d+$/.test(key)&&!Object.keys(items).some(k=>/^Q\d+$/.test(k)&&related(key,k)))add('연결 미확인',key,'일반화와 탐구질문 사이의 저장된 연결 없음');
  if(/^Q\d+$/.test(key)&&!Object.keys(items).some(k=>/^L\d+$/.test(k)&&related(key,k)))add('연결 미확인',key,'탐구질문과 차시 사이의 저장된 연결 없음');
  if(/^E\d+$/.test(key)){
   const text=String(item.details?.성취기준??'');
   if(!text.trim())add('연결 미확인',key,'평가 상세의 성취기준 연결 미기록');
   const codes=text.match(/\d+[가-힣]+\d+-\d+/g)??[];
   for(const code of codes)if(!(unit.curriculumEvidence?.records??[]).some(s=>s.code?.includes(code)))add('근거 대조 필요',key,code+' · 저장된 MCP 근거에서 미확인(교사 자료 별도 대조 필요)');
  }
 }
 const analysis=(unit.teacherSources??[]).find(s=>s.designSection==='analysis'),core=(unit.teacherSources??[]).find(s=>s.designSection==='curriculumCore');
 for(const standard of unit.curriculumEvidence?.records??[]){const code=standard.code?.replace(/[\[\]]/g,'');if(code&&!Object.entries(items).some(([k,v])=>/^E\d+$/.test(k)&&String(v.details?.성취기준??'').includes(code)))add('평가 연결 미확인','E',standard.code+' · 확정 평가 상세에 해당 성취기준이 명시되지 않음');}
 if(analysis&&((analysis.basisFingerprint&&analysis.basisFingerprint!==basisFingerprint(unit))||(!analysis.basisFingerprint&&core)))add('자료 변경 재검토','analysis',analysis.basisFingerprint?'분석 저장 이후 근거 자료 구성이 달라짐. 기존 분석과 영역·핵심 아이디어·성취기준의 관계를 재검토하세요.':'기존 분석의 근거 버전 기록 없음. 추가된 핵심 아이디어 원문과 분석을 대조하세요.');
 for(const s of unit.teacherSources??[])if(!s.sourceRecords?.length)add('자료 확인 상태',s.designSection??'analysis',s.title+' · '+s.kind+' · 원문 대조 상태를 교사가 확인하세요.');
 for(const [key,item] of orderedItems(unit,/^[LE]\d+$/))add('수업 준비 확인',key,(item.details?.자료확인상태||'자료 확인 상태 미기록')+' · 실제 파일·사용 권한·수업 준비 완료 여부는 자동 검증하지 않음');
 const g=orderedItems(unit,/^G\d+$/),q=orderedItems(unit,/^Q\d+$/),l=orderedItems(unit,/^L\d+$/),e=orderedItems(unit,/^E\d+$/);
 const flow=g.map(([id,item])=>{const questions=q.filter(([k])=>related(id,k)).map(([k])=>k);return {generalization:id,text:item.text,questions,lessons:l.filter(([k])=>related(id,k)||questions.some(v=>related(v,k))).map(([k])=>k),assessments:e.filter(([k])=>related(id,k)||questions.some(v=>related(v,k))).map(([k,v])=>({id:k,timing:v.details?.평가시기||'시기 미기록',standards:v.details?.성취기준||'연결 미기록'}))};});
 const visible=new Set(flow.flatMap(r=>[...r.questions,...r.lessons,...r.assessments.map(e=>e.id)]));
 return {excluded:unit.proposals.filter(p=>!Object.hasOwn(items,p.key)&&!active.includes(p)).map(p=>({id:p.id,key:p.key,status:proposalStatus(unit,p)})),generatedApiCalls:0,note:'무료 구조 점검입니다. 저장된 연결과 명시적 참조만 확인하며 교육적 타당성·자료의 정확성·실제 수업 준비 완료를 판정하지 않습니다. ID 번호의 공백은 오류로 판정하지 않습니다.',standards:(unit.curriculumEvidence?.records??[]).map(s=>({code:s.code,text:s.text,status:s.verificationStatus})),issues,flow,unlinked:[...q,...l,...e].filter(([k])=>!visible.has(k)).map(([key,item])=>({key,text:item.text,standards:item.details?.성취기준,timing:item.details?.평가시기})),confirmed:Object.keys(items),pending:active.map(p=>({id:p.id,key:p.key,status:proposalStatus(unit,p)}))};
}
export function finalDesign(unit){
 const lines=['# '+unit.title,'','## 단원 개요',Object.values(unit.meta).join(' · '),'교사가 확정한 항목만 본문에 수록합니다. 미확정 후보는 구조 점검에 별도 표시합니다.'];
 for(const [label,section] of [['교육과정 분석','analysis'],['교육과정 핵심 아이디어 및 근거','curriculumCore']]){
  lines.push('','## '+label);const source=(unit.teacherSources??[]).find(s=>s.designSection===section);lines.push(source?.text||'미등록');if(source)lines.push('출처 · '+(source.sourceRef||source.title)+' · '+source.kind);
 }
 for(const [label,pattern] of sections){lines.push('','## '+label);const entries=orderedItems(unit,pattern);if(!entries.length)lines.push('확정된 항목 없음');for(const [key,item] of entries){lines.push('','### '+key,item.text,...Object.entries(item.details??{}).map(([k,v])=>'- '+k+' · '+v));if(item.links?.length)lines.push('연결 · '+item.links.join(', '));}}
 const check=inspectDesign(unit);lines.push('','## 자료 확인 상태 및 수업 준비 사항',check.note,...(unit.curriculumEvidence?.records??[]).map(s=>'- '+s.code+' · '+s.verificationStatus),...check.issues.map(i=>'- ['+i.kind+'] '+i.key+' · '+i.message));
 return lines.join('\n');
}
