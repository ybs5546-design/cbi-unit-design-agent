import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {curriculumCore,selectedCore} from '../agent/curriculum-core.mjs';
import {makeServer} from '../web/server.mjs';
import {makePublicServer} from '../web/public-server.mjs';
test('핵심 아이디어 · 교과와 버전별 공식 원문 무료 조회',()=>{
 for(const subject of ['국어','도덕','사회','수학','과학','실과','체육','음악','미술','영어','바른 생활','슬기로운 생활','즐거운 생활']){
  const r=curriculumCore({subject});assert.ok(r.records.length,subject);assert.equal(r.generatedApiCalls,0);
  assert.ok(r.records.every(x=>x.subject===subject&&x.edition==='2022.12'&&x.pdfPage>0&&x.sourceSha256.length===64));
 }
 assert.equal(curriculumCore({subject:'없는 교과'}).records.length,0);
 assert.equal(curriculumCore({subject:'건강한 생활'}).records.length,0);
 assert.ok(curriculumCore({subject:'건강한 생활',edition:'2026.01'}).records.length);
});
test('핵심 아이디어 · 식별자 위조 및 교과·버전 혼합 차단',()=>{
 const a=curriculumCore({subject:'과학'}).records[0],b=curriculumCore({subject:'사회'}).records[0],c=curriculumCore({subject:'과학',edition:'2026.01'}).records[0];
 assert.throws(()=>selectedCore(['wrong']),/식별자/);assert.throws(()=>selectedCore([a.id,a.id]),/선택/);
 assert.throws(()=>selectedCore([a.id,b.id]),/같은 교과/);assert.throws(()=>selectedCore([a.id,c.id]),/같은 교과/);
 assert.throws(()=>curriculumCore({edition:'wrong'}),/버전/);
});
test('핵심 아이디어 웹 · 조회는 무변경, 원문 채택은 자료에만 저장, 모델 호출 0회',async()=>{
 let calls=0;
 const server=makeServer({folder:mkdtempSync(join(tmpdir(),'cbi-core-web-')),model:async()=>{calls++;throw Error('No model');}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const get=async path=>(await fetch(base+'/api/'+path)).json();
 const post=async b=>{const r=await fetch(base+'/api/action',{method:'POST',headers:{origin:base,'Content-Type':'application/json','X-Workspace':'local'},body:JSON.stringify({name:'원문 시험',...b})});return {status:r.status,data:await r.json()};};
 const state=()=>get('unit?unit='+encodeURIComponent('원문 시험'));
 try{
  await post({action:'create',subject:'과학',grade:'5~6학년군'});
  await post({action:'set',rev:(await state()).rev,key:'G1',text:'교사가 확정한 기존 문장',links:[]});
  const before=await state();const result=await get('curriculum-core?unit='+encodeURIComponent('원문 시험'));
  assert.equal(result.subject,'과학');assert.ok(result.records.length);assert.deepEqual(await state(),before);
  const fail=await post({action:'adoptCore',rev:before.rev,ids:['wrong']});assert.equal(fail.status,400);assert.deepEqual(await state(),before);
  const ids=result.records.slice(0,2).map(r=>r.id);
  assert.equal((await post({action:'adoptCore',rev:before.rev,ids})).status,200);
  const after=await state();assert.deepEqual(after.items,before.items);assert.deepEqual(after.turns,before.turns);assert.deepEqual(after.proposals,before.proposals);
  const source=after.sources.find(s=>s.designSection==='curriculumCore');assert.equal(source.sourceRecords.length,2);
  assert.equal(source.sourceRecords[0].text,result.records[0].text);assert.ok(source.sourceRef.includes('PDF'));
  assert.equal(calls,0);
 }finally{await new Promise(r=>server.close(r));}
});
test('핵심 아이디어 화면 · 무료 조회와 협의 분리 및 배포 자료 포함',()=>{
 const js=readFileSync(new URL('../web/app.js',import.meta.url),'utf8'),docker=readFileSync(new URL('../Dockerfile',import.meta.url),'utf8');
 assert.match(js,/교육과정 원문 조회 · 무료/);assert.match(js,/이 원문으로 협의/);assert.match(docker,/COPY curriculum-library\/core-ideas.json/);
});
test('핵심 아이디어 공개 게이트웨이 · 접근 코드·유료 승인 없이 조회·자료 저장 가능',async()=>{
 const origin='http://127.0.0.1:12348',server=makePublicServer({folder:mkdtempSync(join(tmpdir(),'cbi-core-public-')),origin,secure:false,allowLive:false,dailyLimit:0,sessionLimit:0});
 server.listen(12348,'127.0.0.1');await once(server,'listening');let cookie='';
 async function api(path,body){const r=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{cookie,origin,'Content-Type':'application/json','X-Workspace':'local',connection:'close'},...(body?{body:JSON.stringify(body)}:{})});cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie;return {status:r.status,data:await r.json()};}
 try{
  await api('index');await api('action',{action:'create',name:'공개 조회',subject:'사회',grade:'5~6학년군'});
  const u=()=>api('unit?unit='+encodeURIComponent('공개 조회'));
  const before=(await u()).data,result=await api('curriculum-core?unit='+encodeURIComponent('공개 조회'));
  assert.equal(result.status,200);assert.equal(result.data.generatedApiCalls,0);assert.equal(result.data.subject,'사회');
  assert.deepEqual((await u()).data,before);
  assert.equal((await api('action',{action:'adoptCore',name:'공개 조회',rev:before.rev,ids:[result.data.records[0].id]})).status,200);
  assert.equal((await u()).data.sources.length,1);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
