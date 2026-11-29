import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {root} from '../agent/core.mjs';

// A child process exercises the real CLI and native fetch on loopback only.
const shim=`
import http from 'node:http';
import {once} from 'node:events';
const mode=process.env.TRANSPORT_TEST;
const timer=globalThis.setTimeout;
globalThis.setTimeout=(fn,ms,...args)=>timer(fn,ms===90000?650:ms,...args);
const server=http.createServer((req,res)=>{
  req.resume();
  if(mode==='headers') return;
  res.writeHead(200,{'content-type':'application/json'});
  res.write('{"output":');
  if(mode==='cut') timer(()=>res.destroy(),100);
  if(mode==='interrupt') timer(()=>process.emit('SIGINT'),100);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const nativeFetch=globalThis.fetch;
globalThis.fetch=(url,options)=>{
  console.log('LOCAL_ATTEMPT');
  if(mode==='ignoresAbort') return new Promise(()=>{});
  return nativeFetch('http://127.0.0.1:'+server.address().port,{...options,headers:{}});
};`;
for(const mode of ['headers','body','cut','interrupt','ignoresAbort']){
  test('시험 중단 진단 및 프로세스 종료 · '+mode,t=>{
    const base=mkdtempSync(join(tmpdir(),'cbi-transport-'));
    t.after(()=>rmSync(base,{recursive:true,force:true}));
    const child=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(shim),
      'test/compare.mjs','T02','--condition=C','--effort=medium','--max-output-tokens=8000','--live'],
      {cwd:root,encoding:'utf8',timeout:10000,env:{...process.env,OPENAI_MODEL:'gpt-6.2-sol',
        OPENAI_API_KEY:'fixture-only-secret',CBI_DATA_DIR:base,TRANSPORT_TEST:mode}});
    assert.ifError(child.error);
    assert.equal(child.status,1,child.stderr);
    assert.equal(child.stdout.split('LOCAL_ATTEMPT').length-1,1);
    const dir=join(base,readdirSync(base)[0]);
    const read=name=>readFileSync(join(dir,name+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    const events=read('progress'), [audit]=read('audit'), [blind]=read('blind');
    const stages=events.map(e=>e.stage);
    assert.equal(events[0].folder,dir);
    assert.equal(events[1].payloadHash,audit.trace.payloadHash);
    assert.deepEqual(stages.slice(0,4),['결과 저장 폴더 생성','요청 준비 완료','API 요청 시작','API 응답 대기']);
    assert.equal(stages.includes('응답 헤더 수신 · 본문 대기'),['body','cut','interrupt'].includes(mode));
    assert.deepEqual(stages.slice(-2),['결과 파일 저장','시험 오류']);
    assert.equal(audit.sent.model,'gpt-6.2-sol');
    assert.equal(audit.confirmedChanged,false);assert.equal(audit.evaluable,false);
    assert.equal(blind.status,'채점 제외');
    if(mode==='interrupt') assert.match(audit.error,/Ctrl\+C/);
    if(['headers','body','ignoresAbort'].includes(mode)) assert.match(audit.error,/90초/);
    assert.ok(!JSON.stringify([events,audit,blind,child.stdout,child.stderr]).includes('fixture-only-secret'));
  });
}
