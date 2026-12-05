import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {makeServer} from '../web/server.mjs';
import {makePublicServer} from '../web/public-server.mjs';
import {SupabaseStore} from '../web/supabase-store.mjs';
import {mockSupabase} from './supabase-mock.mjs';

const origin='http://127.0.0.1:12346',code='free-supabase-access-code';
test('Supabase 서버 키 · 새 secret은 apikey로만, legacy는 Bearer 병용',async()=>{
  for(const key of ['sb_secret_mock_only','legacy-mock-only']){
    const cloud=new SupabaseStore({folder:'.',url:'https://supabase.test',key:' '+key+' ',fetcher:async(_url,options)=>{
      assert.equal(options.headers.apikey,key);
      assert.equal(options.headers.Authorization,key.startsWith('sb_secret_')?undefined:'Bearer '+key);
      return new Response('[]',{status:200});
    }});
    await cloud.state('control');
  }
});
const folder=()=>mkdtempSync(join(tmpdir(),'cbi-supabase-'));
function persistence(dir,remote){return new SupabaseStore({folder:dir,url:'https://supabase.test',key:'server-only-test-service-role',fetcher:remote.fetcher});}
async function start(dir,remote,counter={calls:0},limits={}){
  const cloud=persistence(dir,remote);
  const backend=options=>makeServer({...options,evidence:async(_s,_n,rev,unit)=>({rev,unit,curriculum:{records:[],status:'모의 조회'}}),
    model:async()=>{counter.calls++;return {result:{answer:'무료 모의 모델이 만든 검토 의견입니다.',proposals:[{key:'G2',text:'관계에 대한 이해는 방법을 판단하는 근거가 된다.',links:['G1']}]},actualModel:'free-mock'};}});
  const server=makePublicServer({folder:dir,origin,secure:false,persistence:cloud,backend,allowLive:true,accessCode:code,dailyLimit:3,sessionLimit:3,...limits});
  server.listen(12346,'127.0.0.1');await once(server,'listening');
  const api=async(path,b,cookie='')=>{
    const r=await fetch(origin+path,{method:b?'POST':'GET',headers:{connection:'close',cookie,origin,'Content-Type':'application/json','X-Workspace':'local'},...(b?{body:JSON.stringify(b)}:{})});
    return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]||cookie};
  };
  return {cloud,api,close:()=>new Promise(r=>server.close(r))};
}
async function setup(app){
  const index=await app.api('/api/index');assert.equal(index.status,200);
  const cookie=index.cookie;
  await app.api('/api/access',{code},cookie);
  const result=await app.api('/api/action',{action:'create',name:'지속 설계',subject:'과학',grade:'5~6학년군'},cookie);
  assert.equal(result.status,200);
  const read=()=>app.api('/api/unit?unit='+encodeURIComponent('지속 설계'),null,cookie);
  const act=async(action,b={})=>app.api('/api/action',{action,name:'지속 설계',rev:(await read()).data.rev,...b},cookie);
  return {cookie,read,act};
}
test('Supabase 모의 · 새 서버 폴더에서도 확정안·후보·근거·첨부 원본과 판독 복원',async()=>{
  const remote=mockSupabase(),first=folder();let app=await start(first,remote),cookie;
  try{
    const x=await setup(app);cookie=x.cookie;
    await x.act('set',{key:'G1',text:'교사 확정 원문'});
    await x.act('note',{text:'원문 보존의 이유'});
    await x.act('designBasis',{section:'analysis',text:'확인한 교육과정 분석',sourceRef:'교사 자료'});
    const bytes='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    await x.act('upload',{filename:'원본.png',title:'첨부',data:bytes});
    const id=cookie.split('=')[1],path=join(first,'sessions',id,'units.sqlite');
    const db=new DatabaseSync(path);
    const row=db.prepare('SELECT data FROM units WHERE name=?').get('지속 설계'),u=JSON.parse(row.data);
    u.proposals.push({id:1,key:'G2',text:'보류 문안',links:['G1'],status:'보류',base:{}});
    db.prepare('UPDATE units SET data=? WHERE name=?').run(JSON.stringify(u),'지속 설계');
    db.prepare('UPDATE attachments SET result=?,analyzedAt=?').run(JSON.stringify({documentType:'모의',blocks:[],limitations:['무료 판독 예시']}),'2026-12-05T00:00:00Z');db.close();
    assert.equal((await x.read()).status,200);
    assert.equal((await app.api('/api/index',null,cookie)).data.storage.synced,true);
  }finally{await app.close();}
  const second=folder();app=await start(second,remote);
  try{
    const index=await app.api('/api/index',null,cookie);assert.deepEqual(index.data.units,['지속 설계']);
    const u=(await app.api('/api/unit?unit='+encodeURIComponent('지속 설계'),null,cookie)).data;
    assert.equal(u.items.G1.text,'교사 확정 원문');assert.equal(u.notes[0].text,'원문 보존의 이유');
    assert.equal(u.sources[0].text,'확인한 교육과정 분석');assert.equal(u.proposals[0].text,'보류 문안');
    assert.equal(u.files[0].status,'판독 완료');
    const reading=await app.api('/api/reading?unit='+encodeURIComponent('지속 설계')+'&id=1',null,cookie);
    assert.deepEqual(reading.data.reading.limitations,['무료 판독 예시']);
    const other=await app.api('/api/index');assert.equal(other.data.units.length,0);
    assert.equal(existsSync(join(second,'sessions',cookie.split('=')[1],'units.sqlite')),true);
  }finally{await app.close();}
});
test('Supabase 모의 · 저장 실패 뒤 생성 원문 보존, 저장만 재시도, 재시작 후 호출 한도 유지',async()=>{
  const previous=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='offline-model-test';
  const remote=mockSupabase(),counter={calls:0};let app=await start(folder(),remote,counter,{dailyLimit:1,sessionLimit:1});let cookie;
  try{
    const x=await setup(app);cookie=x.cookie;
    await x.act('set',{key:'G1',text:'교사 원문'});
    const rev=(await x.read()).data.rev;
    remote.state.failSessionCommit=true;
    const result=await app.api('/api/action',{action:'talk',name:'지속 설계',rev,text:'G2 대안을 새 검토 후보로 제안해 줘',version:'1.1',mode:'live',approved:true,token:randomUUID()},cookie);
    assert.equal(result.status,503);assert.equal(counter.calls,1);
    const index=await app.api('/api/index',null,cookie);assert.equal(index.data.storage.synced,false);assert.equal(index.data.paid,false);
    const local=await x.read();assert.equal(local.data.items.G1.text,'교사 원문');assert.equal(local.data.turns.length,1);
    assert.match(local.data.turns[0].answer,/무료 모의 모델/);
    assert.equal((await x.act('export',{kind:'audit'})).status,200);
    remote.state.failSessionCommit=false;
    assert.equal((await app.api('/api/sync',{},cookie)).status,200);assert.equal(counter.calls,1);
  }finally{await app.close();}
  app=await start(folder(),remote,counter,{dailyLimit:1,sessionLimit:1});
  try{
    const u=(await app.api('/api/unit?unit='+encodeURIComponent('지속 설계'),null,cookie)).data;
    assert.equal(u.turns.length,1);assert.equal(u.items.G1.text,'교사 원문');
    const result=await app.api('/api/action',{action:'talk',name:'지속 설계',rev:u.rev,text:'G2 검토',version:'1.1',mode:'live',approved:true,token:randomUUID()},cookie);
    assert.equal(result.status,429);assert.equal(counter.calls,1);
  }finally{await app.close();if(previous===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=previous;}
});
test('Supabase 모의 · 호출 횟수를 원격 저장하지 못하면 모델 호출 차단',async()=>{
  const previous=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='offline-model-test';
  const remote=mockSupabase(),counter={calls:0},app=await start(folder(),remote,counter);
  try{
    const x=await setup(app);await x.act('set',{key:'G1',text:'확정안'});
    const rev=(await x.read()).data.rev;
    remote.state.failControlCommit=true;
    const r=await app.api('/api/action',{action:'talk',name:'지속 설계',rev,text:'G2 대안',version:'1.1',mode:'live',approved:true,token:randomUUID()},x.cookie);
    assert.equal(r.status,503);assert.equal(counter.calls,0);
    assert.doesNotMatch(JSON.stringify(r.data),/server-only-test-service-role|offline-model-test/);
  }finally{await app.close();if(previous===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=previous;}
});
test('Supabase 모의 · 손상된 스냅샷과 공개 버킷 차단',async()=>{
  const remote=mockSupabase(),dir=folder(),app=await start(dir,remote);let cookie;
  try{const x=await setup(app);cookie=x.cookie;await x.act('set',{key:'G1',text:'보존 원문'});}finally{await app.close();}
  const id=cookie.split('=')[1],pointer=remote.data.get('session:'+id).value;
  remote.objects.set(pointer.path,Buffer.from('corrupted'));
  const fresh=folder(),cloud=persistence(fresh,remote);
  await assert.rejects(()=>cloud.restoreSession(id,async()=>{}),/무결성/);
  assert.equal(existsSync(join(fresh,'sessions',id,'units.sqlite')),false);
  remote.state.publicBucket=true;
  const next=await start(folder(),remote);
  try{assert.equal((await next.api('/api/index')).status,503);}finally{await next.close();}
});
