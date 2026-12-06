// Local lexical candidates only. No model, network, state writes or inferred official text.
const stop=new Set('교육과정 성취기준 핵심 아이디어 단원 학년 교과 학생 교사 자료 내용 활동 학습 탐구 이해 지식 과정 방법 다양한 여러 가지 다음 경우 대한 통해 바탕 관련 설명 조사 비교 분석 확인 제안 검토 작성 정리 포함 필요'.split(' '));
const particle=/(?:으로부터|에서부터|으로는|에서는|에게는|으로|에서|에게|까지|부터|처럼|보다|에는|와의|과의|하고|이며|이란|라는|이나|이랑|이라|은|는|이|가|을|를|의|에|와|과|도|로)$/;
function terms(text){
  return [...text.matchAll(/[가-힣]{2,}/g)].map(m=>m[0].replace(particle,''))
    .filter(t=>t.length>=2&&t.length<=12&&!stop.has(t)&&!/(?:하다|한다|하는|하여|하며|하기|되는|된다|되어|있는|있다|없는|없다|한다면|있으면|한다는|하도록|습니다|세요|해요|해야|적인|적으로|하고자|이라고|이라고는|해주|좋겠)/.test(t));
}
export function relatedConcepts(unit,readings=[]){
  const sources=[];
  const add=(title,text,provenance,location='')=>{if(typeof text==='string'&&text.trim())sources.push({title,text,provenance,location});};
  for(const r of unit.curriculumEvidence?.records??[])add(r.code+' '+(r.title??''),r.text,'MCP 저장 성취기준',r.location);
  for(const s of unit.teacherSources??[])add(s.title,s.text,s.kind??'교사 제공 자료',s.sourceRef??'');
  for(const f of readings){
    for(const b of f.analysis?.blocks??[]){
      add(f.title,b.excerpt,'첨부 AI 판독 · 원문 대조 필요',b.page==null?'쪽수 미확인':'PDF '+b.page+'쪽');
      for(const c of b.cells??[])add(f.title,c.quote,'첨부 표 AI 판독 · 원문 대조 필요',[b.page==null?'':'PDF '+b.page+'쪽',c.row,c.column].filter(Boolean).join(' · '));
    }
  }
  const found=new Map();let processed=0,truncated=false;
  for(const s of sources){
    const text=s.text.slice(0,Math.max(0,150000-processed));processed+=text.length;if(text.length<s.text.length)truncated=true;
    for(const sentence of text.split(/(?<=[.!?。\n])\s*/).filter(Boolean)){
      for(const term of new Set(terms(sentence))){
        if(!found.has(term))found.set(term,{term,occurrences:0,evidence:[]});
        const c=found.get(term);c.occurrences++;
        if(c.evidence.length<3)c.evidence.push({title:s.title,quote:sentence,provenance:s.provenance,location:s.location});
      }
    }
  }
  const ranked=[...found.values()].sort((a,b)=>b.occurrences-a.occurrences||a.term.localeCompare(b.term,'ko'));
  return {generatedApiCalls:0,candidates:ranked.slice(0,60),sourceCount:sources.length,
    truncated:truncated||ranked.length>60,
    note:'생성 AI 없이 저장 자료의 어휘와 조사 제거 규칙으로 찾은 후보입니다. 개념의 중요도·교육적 타당성을 판정한 결과가 아니며 불필요한 단어나 누락이 있을 수 있습니다. 근거를 대조하고 목록을 편집하세요. 판독 전 PDF·이미지는 읽지 않습니다.'};
}
