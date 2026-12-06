import test from 'node:test';
import assert from 'node:assert/strict';
import {blank} from '../agent/core.mjs';
import {basisFingerprint,finalDesign,inspectDesign,orderedItems} from '../agent/design-inspection.mjs';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Store} from '../agent/store.mjs';
import {makeServer} from '../web/server.mjs';
const item=(text,links=[],details)=>({text,links,version:1,...(details?{details}:{})});
function fixture(){const u=blank('무료 검증 단원');u.meta={subject:'과학',grade:'3~4학년군'};u.items={L10:item('마지막 수업',['Q3']),E4:item('초기 평가',[],{평가시기:'1차시',성취기준:'[4과16-01]'}),L2:item('두 번째 수업',['Q3'],{학습증거:'검토 중인 E2를 채택할 경우',자료확인상태:'미확인'}),Q3:item('탐구질문',['G1']),G1:item('일반화'),핵심아이디어:item('상위 이해'),관련개념:item('변화'),개념렌즈:item('관계'),L1:item('첫 수업'),E1:item('후기 평가',['G1'],{평가시기:'10차시',성취기준:'[4과16-01]'})};u.teacherSources=[{designSection:'analysis',title:'분석',kind:'해석',text:'핵심 아이디어 원문 미확보'},{designSection:'curriculumCore',title:'원문',text:'확보한 원문',kind:'교사 발췌'}];u.curriculumEvidence={records:[{code:'[4과16-01]',text:'시험용 기준',verificationStatus:'시험용'}]};u.proposals=[{id:1,key:'E2',text:'검토 평가',links:[],version:0,status:'보류'}];return u;}
test('최종안 · 요구 순서·숫자 정렬·명시 평가시기·원문 및 상태 불변',()=>{
 const u=fixture(),before=JSON.stringify(u),out=finalDesign(u);
 const headings=['단원 개요','교육과정 분석','교육과정 핵심 아이디어 및 근거','개념렌즈','관련 개념','단원 핵심 아이디어','일반화','단원 핵심질문 및 탐구질문','평가 및 전이 과제','차시별 수업 설계','자료 확인 상태 및 수업 준비 사항'];
 for(let i=1;i<headings.length;i++)assert.ok(out.indexOf('## '+headings[i-1]+'\n')<out.indexOf('## '+headings[i]+'\n'));
 assert.ok(out.indexOf('### L1\n')<out.indexOf('### L2\n'));assert.ok(out.indexOf('### L2\n')<out.indexOf('### L10\n'));
 assert.ok(out.indexOf('### E4\n')<out.indexOf('### E1\n'));assert.doesNotMatch(out,/### E2\n/);assert.match(out,/확보한 원문/);assert.equal(JSON.stringify(u),before);
 assert.deepEqual(orderedItems({items:{Q10:item(''),Q2:item(''),Q1:item('')}},/^Q/).map(([k])=>k),['Q1','Q2','Q10']);
});
test('점검 · 후보와 미존재 참조 구분, 번호 공백 무오류, 실제 연결만 표시',()=>{
 const u=fixture(),before=JSON.stringify(u),r=inspectDesign(u);
 assert.ok(r.issues.some(i=>i.key==='L2'&&i.message.includes('E2')&&i.message.includes('활성 후보')));
 assert.ok(!r.issues.some(i=>i.message.includes('Q2')));assert.equal(r.pending[0].key,'E2');
 assert.deepEqual(r.flow[0].questions,['Q3']);assert.deepEqual(r.flow[0].lessons,['L2','L10']);assert.equal(r.flow[0].assessments[0].id,'E1');
 assert.ok(r.unlinked.some(i=>i.key==='E4'));assert.match(r.note,/교육적 타당성/);assert.equal(JSON.stringify(u),before);assert.equal(r.generatedApiCalls,0);
});
test('분석 자료 변경 감지 · 신규 지문 비교와 과거 버전 미확인 구분',()=>{
 const u=fixture();assert.ok(inspectDesign(u).issues.some(i=>i.kind==='자료 변경 재검토'));
 const analysis=u.teacherSources[0];analysis.basisFingerprint=basisFingerprint(u);
 assert.ok(!inspectDesign(u).issues.some(i=>i.kind==='자료 변경 재검토'));
 u.teacherSources[1].text='나중에 추가한 자료';assert.ok(inspectDesign(u).issues.some(i=>i.kind==='자료 변경 재검토'));
});
test('웹 점검과 최종 내보내기 · 무료 무변경·교육과정 중복 출력 없음',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'cbi-design-check-')),store=new Store(folder);const u=fixture(),opened=store.open(u.title);store.save(u.title,opened.rev,u);store.close();
 let calls=0;const server=makeServer({folder,model:async()=>{calls++;throw Error('유료 금지');},evidence:async()=>{calls++;throw Error('조회 금지');}});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const get=async path=>(await fetch(base+'/api/'+path+'?unit='+encodeURIComponent(u.title))).json();
 try{const before=await get('unit'),check=await get('design-check');assert.equal(check.generatedApiCalls,0);assert.deepEqual(await get('unit'),before);
  const r=await fetch(base+'/api/action',{method:'POST',headers:{origin:base,'content-type':'application/json','x-workspace':'local'},body:JSON.stringify({name:u.title,rev:before.rev,action:'export',kind:'final'})});assert.equal(r.status,200);const out=(await r.json()).content;
  assert.equal(out.split('## 교육과정 분석\n').length-1,1);assert.equal(out,finalDesign(u));assert.deepEqual(await get('unit'),before);assert.equal(calls,0);
 }finally{await new Promise(r=>server.close(r));}
});
