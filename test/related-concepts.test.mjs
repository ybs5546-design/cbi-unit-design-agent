import test from 'node:test';
import assert from 'node:assert/strict';
import {relatedConcepts} from '../agent/related-concepts.mjs';
import {makeServer} from '../web/server.mjs';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
test('무료 개념 추출 · 실제 근거와 출처 유지, 확정안·응답은 추출 원문에서 제외',()=>{
 const unit={items:{G1:{text:'숨겨진확정어휘'}},turns:[{answer:'숨겨진답변어휘'}],teacherSources:[{title:'교사 자료',kind:'교사 해석',text:'전기의 성질은 안전성과 관련된다.'}],curriculumEvidence:{records:[{code:'[시험]',text:'전기의 성질을 알아본다.',location:'3쪽'}]}};
 const before=JSON.stringify(unit),r=relatedConcepts(unit);
 assert.equal(r.generatedApiCalls,0);assert.ok(r.candidates.find(c=>c.term==='전기'));
 assert.ok(r.candidates.every(c=>c.evidence.every(e=>e.quote.includes(c.term))));
 assert.ok(!r.candidates.some(c=>c.term.includes('숨겨진')));assert.equal(JSON.stringify(unit),before);
 assert.equal(r.candidates.find(c=>c.term==='전기').evidence[0].location,'3쪽');
});
test('무료 개념 추출 · 판독된 발췌와 표만 사용, 구조 해석과 불확실성은 원문 취급하지 않음',()=>{
 const r=relatedConcepts({},[{title:'파일',analysis:{blocks:[{page:2,excerpt:'인구의 분포',structure:'임의해석어휘',uncertainty:'불확실어휘',cells:[{row:'지식',column:'이해',quote:'지역의 여건'}]}]}}]);
 assert.ok(r.candidates.some(c=>c.term==='인구'));assert.ok(r.candidates.some(c=>c.term==='여건'));
 assert.ok(r.candidates.every(c=>!c.term.includes('어휘')));assert.match(r.candidates[0].evidence[0].provenance,/대조 필요/);
 assert.deepEqual(relatedConcepts({}).candidates,[]);
});
test('무료 개념 추출 · 과대 입력과 후보 수 제한을 표시',()=>{
 const r=relatedConcepts({teacherSources:[{title:'긴 자료',text:'전기의 성질. '.repeat(30000)}]});assert.equal(r.truncated,true);assert.ok(r.candidates.length<=60);
});
test('무료 개념 웹 · 조회는 단원 격리·무변경·모델 및 MCP 호출 0회',async()=>{
 let calls=0;const server=makeServer({folder:mkdtempSync(join(tmpdir(),'cbi-related-')),model:async()=>{calls++;throw Error('금지');},evidence:async()=>{calls++;throw Error('금지');}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const get=async(path,name)=>(await fetch(base+'/api/'+path+'?unit='+encodeURIComponent(name))).json();
 const post=async(name,b)=>{const res=await fetch(base+'/api/action',{method:'POST',headers:{origin:base,'content-type':'application/json','x-workspace':'local'},body:JSON.stringify({name,...b})});assert.equal(res.status,200);return res.json();};
 try{
  for(const name of ['전기','인구']){await post(name,{action:'create',subject:'과학',grade:'5~6학년군'});await post(name,{action:'source',rev:(await get('unit',name)).rev,title:'등록 자료',kind:'교사 해석',text:name==='전기'?'전기의 성질과 안전성':'인구의 분포와 지역'});}
  const before=await get('unit','전기'),r=await get('related-concepts','전기');
  assert.ok(r.candidates.some(c=>c.term==='전기'));assert.ok(!r.candidates.some(c=>c.term==='인구'));
  assert.deepEqual(await get('unit','전기'),before);assert.equal(calls,0);
 }finally{await new Promise(r=>server.close(r));}
});
test('무료 개념 화면 · 선택 목록은 별도 교사 확정 창으로 이동하고 유료 검토는 전송 준비만',()=>{
 const js=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
 assert.match(js,/관련 개념 후보 추출 · 무료/);assert.match(js,/개념 간 관계 검토 · 유료/);
 const browser=js.slice(js.indexOf('async function relatedBrowser'),js.indexOf('function basisEditor'));
 assert.match(browser,/confirmConcept\('관련개념',text.value.trim\(\)\)/);assert.doesNotMatch(browser,/action\(|fetch\(|innerHTML|prepareConcept/);
});
