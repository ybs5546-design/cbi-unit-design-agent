import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {makePublicServer} from '../web/public-server.mjs';
import {makeServer} from '../web/server.mjs';

const origin='http://127.0.0.1:12345';
async function start(options){
 const server=makePublicServer({origin,secure:false,...options});
 server.listen(12345,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const api=async(path,b,cookie='',extra={})=>{
  const r=await fetch(base+path,{method:b?'POST':'GET',headers:{connection:'close',host:new URL(origin).host,origin,'content-type':'application/json','x-workspace':'local',cookie,...extra},...(b?{body:JSON.stringify(b)}:{})});
  return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]||cookie};
 };
 return {server,api};
}
test('공개 서버 · 쿠키별 기존 엔진 저장 격리, 무료 실제 요청 준비, 출처 차단',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'cbi-public-'));
 const backend=options=>makeServer({...options,evidence:async(_s,_n,rev,unit)=>({rev,unit,curriculum:{records:[],status:'무료 시험'}})});
 const {server,api}=await start({folder,backend});
 try{
  const a=await api('/api/index'),b=await api('/api/index');assert.notEqual(a.cookie,b.cookie);
  assert.equal(a.data.cloud,true);assert.equal(a.data.paid,false);
  const create={action:'create',name:'전기의 이용',subject:'과학',grade:'5~6학년군'};
  assert.equal((await api('/api/action',create,a.cookie)).status,200);
  assert.equal((await api('/api/index',null,b.cookie)).data.units.length,0);
  let u=(await api('/api/unit?unit='+encodeURIComponent(create.name),null,a.cookie)).data;
  const preview=await api('/api/action',{action:'preview',name:create.name,rev:u.rev,text:'일반화 검토',target:'',version:'1.1'},a.cookie);
  assert.equal(preview.data.preview.생성호출,0);assert.equal(preview.data.preview.판단지식,'1.1');
  assert.equal((await api('/api/action',create,b.cookie,{origin:'https://wrong.invalid'})).status,403);
  assert.equal((await api('/api/action',{action:'talk',name:create.name,mode:'mock'},a.cookie)).status,400);
 }finally{await new Promise(r=>server.close(r));}
 const reopened=await start({folder,backend});
 try{
  // The session identifier and its store survive a gateway restart.
  const db=await import('node:sqlite');const sessions=new db.DatabaseSync(join(folder,'gateway.sqlite'));
  const id=sessions.prepare('SELECT id FROM sessions WHERE id IN (SELECT id FROM sessions) ORDER BY rowid LIMIT 1').get().id;sessions.close();
  assert.deepEqual((await reopened.api('/api/index',null,'cbi_session='+id)).data.units,['전기의 이용']);
 }finally{await new Promise(r=>reopened.server.close(r));}
});
test('공개 서버 · 실제 호출 전 권한·동시성·중복·일일 상한, 실패도 재시도 없음',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'cbi-quota-'));let calls=0;
 const backend=()=>http.createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);
  res.setHeader('content-type','application/json');
  if(req.url==='/api/index')return res.end(JSON.stringify({units:[],paid:true,fields:{}}));
  calls++;res.statusCode=400;res.end(JSON.stringify({error:'유료 호출 대신 모의 실패'}));
 });
 const code='test-access-code-123456';
 const {server,api}=await start({folder,backend,allowLive:true,accessCode:code,dailyLimit:2,sessionLimit:2});
 try{
  const a=await api('/api/index');
  assert.equal(a.data.paid,false);
  assert.equal(a.data.aiUsage,undefined);
  const request={action:'talk',mode:'live',approved:true,token:randomUUID(),name:'단원'};
  assert.equal((await api('/api/action',request,a.cookie)).status,403);assert.equal(calls,0);
  assert.equal((await api('/api/access',{code:'wrong'},a.cookie)).status,403);
  assert.equal((await api('/api/access',{code},a.cookie)).status,200);
  assert.equal((await api('/api/index',null,a.cookie)).data.paid,true);
  const quota=(await api('/api/index',null,a.cookie)).data.aiUsage;
  assert.equal(quota.remaining,2);assert.equal(quota.sessionUsed,0);assert.match(quota.resetAt,/T00:00:00.000Z$/);
  assert.equal((await api('/api/action',request,a.cookie)).status,400);assert.equal(calls,1);
  assert.equal((await api('/api/action',request,a.cookie)).status,429);
  assert.equal((await api('/api/action',{...request,token:randomUUID()},a.cookie)).status,400);assert.equal(calls,2);
  assert.equal((await api('/api/action',{...request,token:randomUUID()},a.cookie)).status,429);assert.equal(calls,2);
  const end=(await api('/api/index',null,a.cookie)).data.aiUsage;assert.equal(end.sessionUsed,2);assert.equal(end.remaining,0);
 }finally{await new Promise(r=>server.close(r));}
});


test('공개 서버 · 동시에 두 생성 요청을 전달하지 않음',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'cbi-concurrent-'));
 let entered,release,calls=0;
 const ready=new Promise(r=>entered=r),waiting=new Promise(r=>release=r);
 const backend=()=>http.createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);
  res.setHeader('content-type','application/json');
  if(req.url==='/api/index')return res.end(JSON.stringify({units:[],paid:true,fields:{}}));
  calls++;entered();await waiting;res.end(JSON.stringify({message:'모의 완료'}));
 });
 const code='test-concurrent-code-123';
 const {server,api}=await start({folder,backend,allowLive:true,accessCode:code,dailyLimit:5,sessionLimit:5});
 try{
  const a=await api('/api/index');await api('/api/access',{code},a.cookie);
  const request={action:'talk',mode:'live',approved:true,token:randomUUID(),name:'단원'};
  const first=api('/api/action',request,a.cookie);await ready;
  const second=await api('/api/action',{...request,token:randomUUID()},a.cookie);
  assert.equal(second.status,429);assert.equal(calls,1);
  release();assert.equal((await first).status,200);
 }finally{release();await new Promise(r=>server.close(r));}
});
