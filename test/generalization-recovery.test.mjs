import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {Store} from '../agent/store.mjs';
import {makeServer} from '../web/server.mjs';
import {stableIntent} from '../agent/stable-design.mjs';
test('일반화 기본 요청 · 후보를 제안해라는 명시적 요청은 검토 전용이 아님',()=>{
 const r=stableIntent({turns:[]},'현재 교육과정 분석, 단원 핵심 아이디어와 개념렌즈를 바탕으로 일반화를 함께 설계해 줘. 각 문장이 담당할 개념적 이해와 연결을 설명하고, 교사가 선택할 수 있는 구체적인 검토 후보를 제안해 줘. 기존 확정안은 자동으로 변경하지 마.','일반화');
 assert.equal(r.reviewOnly,false);assert.equal(r.ambiguous,false);assert.deepEqual(r.editKeys,['일반화']);
 assert.equal(stableIntent({turns:[]},'일반화의 문제점만 진단해 줘. 후보를 제안하지 말아 줘.','일반화').reviewOnly,true);
});
test('기존 답변 후보 복구 · 원문 검증·중복 차단·무확정·수정 채택·과거 후보 보호',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'cbi-recovery-')),store=new Store(folder);let {unit,rev}=store.open('시험');
 unit.items={G1:{text:'기존 확정',version:1,links:[]},G2:{text:'보호할 문장',version:1,links:[]}};unit.turns=[{request:'검토',answer:'설명입니다.\n\n환경의 변화는 생활에 영향을 준다.',trace:{}}];store.save('시험',rev,unit);store.close();
 let calls=0;const server=makeServer({folder,model:async()=>{calls++;throw Error('금지');}});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const state=async()=> (await fetch(base+'/api/unit?unit='+encodeURIComponent('시험'))).json();
 const post=async b=>{const r=await fetch(base+'/api/action',{method:'POST',headers:{origin:base,'content-type':'application/json','x-workspace':'local'},body:JSON.stringify({name:'시험',rev:(await state()).rev,...b})});return {status:r.status,data:await r.json()};};
 try{
  const before=await state(),text='환경의 변화는 생활에 영향을 준다.';
  assert.equal((await post({action:'importGeneralization',key:'G1',text:'원문에 없는 문장',turn:1})).status,400);
  assert.equal((await post({action:'importGeneralization',key:'G1',text,turn:1})).status,200);
  let s=await state();assert.deepEqual(s.items,before.items);assert.deepEqual(s.turns,before.turns);assert.equal(s.proposals[0].sourceQuote,text);
  assert.equal((await post({action:'importGeneralization',key:'G1',text,turn:1})).status,400);
  assert.equal((await post({action:'confirmEditedGeneralization',id:1,text:'교사가 다듬은 문장'})).status,200);
  s=await state();assert.equal(s.items.G1.text,'교사가 다듬은 문장');assert.deepEqual(s.items.G2,before.items.G2);assert.equal(s.proposals[0].text,text);assert.equal(s.proposals[0].status,'수정하여 채택');
  assert.equal((await post({action:'confirmEditedGeneralization',id:1,text:'재채택'})).status,400);assert.equal(calls,0);
 }finally{await new Promise(r=>server.close(r));}
});
