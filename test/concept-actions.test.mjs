import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {stableIntent} from '../agent/stable-design.mjs';
import {makeServer} from '../web/server.mjs';
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
function screen(agree=true){
 const elements=Object.fromEntries(['request','stage','target','plan'].map(id=>[id,{value:'',dataset:{},classList:{remove(){}},focus(){}}]));
 const actions=[],session=new Map(),unit={name:'시험',turns:[],items:{G1:{text:'보호할 일반화'},렌즈:{text:'기존 렌즈',links:[]}},proposals:[{id:7,key:'렌즈',text:'검토할 렌즈',links:['G1'],status:'검토 중'},{id:8,key:'관련개념',text:'검토할 개념',links:[],status:'보류'}]};
 const sandbox={unit,$:id=>elements[id],confirm:()=>agree,sessionStorage:{setItem:(k,v)=>session.set(k,v)},draftKey:()=>unit.name,status(){},action:async(type,data)=>actions.push({type,data}),modal:(title,build,submit,label)=>{sandbox.dialog={title,build,submit,label};}};
 runInNewContext(source.slice(source.indexOf('const stagePrompts='),source.indexOf('function basisEditor(')),sandbox);
 sandbox.syncScope=(_stage,key)=>{elements.target.value=key??'';elements.target.dataset.value=key??'';};
 return {sandbox,elements,actions,unit,session};
}
test('개념 작성 · 항목별 제안 범위와 기존 확정안 유지, 전송 전 호출 0회',()=>{
 for(const key of ['개념렌즈','관련개념']){
  const s=screen(),before=JSON.stringify(s.unit);s.sandbox.prepareConcept(key);
  assert.equal(s.elements.target.value,key);assert.equal(s.elements.target.dataset.value,key);
  assert.equal(s.session.get('시험'),s.elements.request.value);assert.equal(s.actions.length,0);assert.equal(JSON.stringify(s.unit),before);
  const intent=stableIntent(s.unit,s.elements.request.value,key);
  assert.equal(intent.ambiguous,false);assert.equal(intent.reviewOnly,false);assert.equal(intent.editKeys.length,1);
 }
});
test('개념 작성 · 기존 요청문 교체 취소 시 초안과 범위를 보존',()=>{
 const s=screen(false);s.elements.request.value='교사가 입력 중인 요청';s.elements.target.value='G1';
 s.sandbox.prepareConcept('개념렌즈');assert.equal(s.elements.request.value,'교사가 입력 중인 요청');assert.equal(s.elements.target.value,'G1');assert.equal(s.actions.length,0);
});
test('요청문 준비 · 같은 항목에서 선택한 G1 세부 범위를 유지',()=>{
 const s=screen();s.elements.stage.value='G';s.elements.target.value='G1';s.sandbox.prepareStage('G');assert.equal(s.elements.target.value,'G1');assert.equal(s.actions.length,0);
});
test('개념 확정 · 창 열기는 무변경, 원문 후보 채택과 교사 편집 문안 확정 구분',async()=>{
 const s=screen();s.sandbox.confirmConcept('개념렌즈');assert.equal(s.actions.length,0);assert.equal(s.sandbox.dialog.title,'개념렌즈 확정');
 await assert.rejects(s.sandbox.dialog.submit({choice:'manual',text:' '}),/문안/);assert.equal(s.actions.length,0);
 await s.sandbox.dialog.submit({choice:'7',text:'검토할 렌즈'});assert.equal(s.actions[0].type,'decision');assert.equal(s.actions[0].data.id,7);
 await s.sandbox.dialog.submit({choice:'7',text:'교사가 다듬은 렌즈'});assert.equal(s.actions[1].type,'set');assert.equal(s.actions[1].data.key,'개념렌즈');
 assert.equal(s.actions[1].data.text,'교사가 다듬은 렌즈');assert.equal(s.unit.items.G1.text,'보호할 일반화');
 s.sandbox.confirmConcept('관련개념');assert.equal(s.sandbox.dialog.label,'관련 개념 확정');
});
test('개념 확정 서버 · 렌즈와 관련 개념 개별 저장이 G1·핵심 아이디어를 보존',async()=>{
 const server=makeServer({folder:mkdtempSync(join(tmpdir(),'cbi-concepts-'))});server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port,name='개념 시험';
 const state=async()=> (await fetch(base+'/api/unit?unit='+encodeURIComponent(name))).json();
 const action=async b=>{const r=await fetch(base+'/api/action',{method:'POST',headers:{origin:base,'Content-Type':'application/json','X-Workspace':'local'},body:JSON.stringify({name,...b})});assert.equal(r.status,200);return r.json();};
 try{
  await action({action:'create',subject:'과학',grade:'5~6학년군'});
  for(const [key,text] of [['G1','확정된 일반화'],['핵심아이디어','확정된 상위 이해'],['렌즈','기존 렌즈']])await action({action:'set',rev:(await state()).rev,key,text,links:[]});
  const before=await state();
  await action({action:'set',rev:before.rev,key:'개념렌즈',text:'기능',links:[]});
  await action({action:'set',rev:(await state()).rev,key:'관련개념',text:'구성, 연결, 작동',links:[]});
  const after=await state();assert.deepEqual(after.items.G1,before.items.G1);assert.deepEqual(after.items.핵심아이디어,before.items.핵심아이디어);
  assert.equal(Object.entries(after.items).filter(([k])=>['렌즈','개념렌즈'].includes(k)).length,1);
  assert.equal(after.items.관련개념.text,'구성, 연결, 작동');assert.equal(after.turns.length,0);
 }finally{await new Promise(r=>server.close(r));}
});
