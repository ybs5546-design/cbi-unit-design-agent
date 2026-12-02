import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {root} from '../agent/core.mjs';

test('공동 설계 v0.7 · 당시 요청 재생과 운영 요청 동일, 이후 맥락 격리 및 익명 쌍',t=>{
  const dir=mkdtempSync(join(tmpdir(),'review-pair-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const shim=`globalThis.fetch=async(url,{body})=>{
    const answer=JSON.parse(body).instructions.includes('내부 초안')?'개선 모의 답':'모의 교육적 답';
    return Response.json({status:'completed',model:'fixture',output:[{content:[{type:'output_text',text:JSON.stringify({answer,proposals:[]})}]}]});
  }`;
  function run(args,lines=[]){
    const r=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(shim),...args],{cwd:root,
      env:{...process.env,CBI_DATA_DIR:dir,OPENAI_API_KEY:'fixture'},encoding:'utf8',input:[...lines,'/quit',''].join('\n')});
    assert.equal(r.status,0,r.stderr);assert.doesNotMatch(r.stderr,/처리 안내/);return r;
  }
  const lines=['/unit 독립','/set G1 관계','/note 교사 의도','탐구질문 흐름을 설계해 줘'];
  run(['agent/design.mjs','--legacy','--live'],[...lines,'/note 이후 평가자 판단']);
  run(['test/review-trial.mjs','prepare','독립','1']);
  const parent=join(dir,'review-trials'),folder=join(parent,readdirSync(parent)[0]);
  const read=(p)=>JSON.parse(readFileSync(p,'utf8'));
  const old=read(join(folder,'baseline.json')).body,body=read(join(folder,'request.json'));
  const a=JSON.parse(old.input),b=JSON.parse(body.input);
  assert.deepEqual(a.context,b.context);
  assert.deepEqual({...old,input:null,instructions:null},{...body,input:null,instructions:null});
  assert.equal(b.references.filter((r,i)=>r.hash!==a.references[i].hash).length,5);
  assert.match(body.instructions,/내부 초안/);
  assert.doesNotMatch(body.input,/이후 평가자 판단|모의 교육적 답/);
  run(['test/review-trial.mjs','run',folder,'--live']);
  const out=join(folder,readdirSync(folder).find(n=>n.startsWith('run-')));
  const blind=readFileSync(join(out,'blind.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(blind.map(r=>Object.keys(r)),[['label','answer'],['label','answer']]);
  assert.deepEqual(blind.map(r=>r.answer).sort(),['개선 모의 답','모의 교육적 답']);
  assert.deepEqual(read(join(out,'audit.json')).labels.sort(),['v0.6','v0.7']);
  run(['agent/design.mjs','--live'],['/unit 신규','탐구질문 흐름을 설계해 줘','/export']);
  const design=join(dir,'design'),report=read(join(design,readdirSync(design).find(n=>n.startsWith('review-')),'검토기록.json'));
  const sent=report.events.find(e=>e.kind==='전송 준비').detail.body;
  assert.equal(sent.instructions,body.instructions);
  assert.deepEqual(JSON.parse(sent.input).references,b.references);
  assert.equal(report.unit.turns[0].trace.promptVersion,'v0.7');
});
