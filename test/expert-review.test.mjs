import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,appendFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {root} from '../agent/core.mjs';

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'cbi-expert-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const log=join(dir,'calls');appendFileSync(log,'');
  const shim=`import {appendFileSync} from 'node:fs';globalThis.fetch=async(url,{body})=>{
    const parsed=JSON.parse(body),{context,designDraft}=JSON.parse(parsed.input);
    appendFileSync(process.env.LOG,JSON.stringify(parsed)+'\\n');
    if(designDraft && process.env.FAIL==='http') return Response.json({error:{code:'fixture'}},{status:429});
    const answer=designDraft?'정교화한 문장':parsed.instructions.includes('내부 초안')?'자기 검토 문장':'이전 문장';
    const proposal={key:'G2',text:process.env.FAIL==='mismatch' && designDraft?'본문 밖':answer,links:[]};
    if(process.env.FAIL==='links')proposal.links=['[항목]'];
    return Response.json({status:'completed',model:'fixture',usage:{input_tokens:10,output_tokens:3},output:[{content:[{type:'output_text',text:JSON.stringify({answer,proposals:[proposal]})}]}]});
  }`;
  function run(args,lines=[],fail=''){
    const r=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(shim),...args],{cwd:root,encoding:'utf8',
      input:[...lines,'/quit',''].join('\n'),env:{...process.env,CBI_DATA_DIR:dir,LOG:log,FAIL:fail,OPENAI_API_KEY:'fixture'}});
    assert.equal(r.status,0,r.stderr);return r;
  }
  const cli=(lines,fail)=>run(['agent/design.mjs','--expert-review','--live'],['/unit A',...lines],fail);
  const calls=()=>readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  function unit(){
    const d=new DatabaseSync(join(dir,'design','units.sqlite'),{readOnly:true});
    try{return JSON.parse(d.prepare("select data from units where name='A'").get().data);}finally{d.close();}
  }
  return {dir,run,cli,calls,unit};
}
test('판단 모드 · 무료 미리보기·후보 보호·실패 복구 및 동일 초안 전문 재검토',t=>{
  const {run,calls,unit}=fixture(t);
  const args=['agent/design.mjs','--judgment'];
  const lines=['/unit A','/set G1 보호 원문','/target G2'];
  assert.match(run(args,[...lines,'/preview G2를 다듬어 줘']).stdout,/J01/);
  assert.equal(calls().length,0);
  run([...args,'--live'],['/unit A','G2를 수정해 줘'],'links');
  const listing=run(args,['/unit A','/recover']).stdout;
  const id=listing.match(/"번호": (\d+)/)[1];
  assert.match(run(args,['/unit A','/recover '+id]).stdout,/미검증 본문/);
  assert.equal(unit().turns.length,0);assert.equal(calls().length,1);
  const expert=[...args,'--expert-review','--live'];
  const failed=run(expert,['/unit A','G2를 수정해 줘'],'http');
  const draft=failed.stderr.match(/\/review-retry ([\w-]+)/)[1];
  run(expert,['/unit A','/review-retry '+draft]);
  assert.equal(calls().length,4);
  assert.deepEqual(calls()[2],calls()[3]);
  assert.equal(unit().items.G1.text,'보호 원문');
  assert.equal(unit().proposals.length,1);
  assert.equal(unit().turns[0].trace.promptVersion,'v0.9 전문 검토');
});
test('판단 지식 독립 비교 · 읽기 전용 준비·A/B 대조·B 원본 재사용·3회 모의 호출',t=>{
  const {dir,run,calls,unit}=fixture(t);
  run(['agent/design.mjs'],['/unit A']);
  const before=unit(),q=join(dir,'request.txt');
  appendFileSync(q,'G2를 수정해 줘');
  const prep=run(['test/judgment-trial.mjs','prepare','A',q]).stdout.trim();
  assert.equal(calls().length,0);
  run(['test/judgment-trial.mjs','run',prep,'--live']);
  const [a,b,c]=calls();assert.equal(calls().length,3);
  const input=JSON.parse(b.input);
  input.references=input.references.filter(s=>!s.file.startsWith('judgment/'));
  assert.deepEqual({...b,input:JSON.stringify(input)},a);
  const record=JSON.parse(readFileSync(join(prep,'B-result.json'))).record;
  assert.deepEqual(JSON.parse(c.input),{...JSON.parse(b.input),designDraft:JSON.parse(record.outputText)});
  assert.equal(a.model,'gpt-6.2-astra');assert.equal(a.reasoning.effort,'high');
  assert.equal(a.max_output_tokens,8000);
  const rows=readFileSync(join(prep,'blind.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,3);assert.ok(rows.every(r=>Object.keys(r).join()==='label,answer'));
  assert.deepEqual(unit(),before);
});
test('전문 검토 운영 · 최종 저장·범위·근거·실패 복원과 수동 재시도',t=>{
  const {cli,calls,unit}=fixture(t);
  const lines=['/set G1 확정 원문','/note 교사 판단','/source 해석 | 자료 | 시험 발췌','/target G2','G2만 수정'];
  const failed=cli(lines,'http');
  const id=failed.stderr.match(/\/review-retry ([\w-]+)/)?.[1];assert.ok(id,failed.stderr);
  assert.equal(calls().length,2);
  assert.equal(unit().turns.length,0);assert.equal(unit().proposals.length,0);assert.equal(unit().items.G1.text,'확정 원문');
  const [first,review]=calls().map(b=>JSON.parse(b.input));
  assert.deepEqual(review,{...first,designDraft:{answer:'자기 검토 문장',proposals:[{key:'G2',text:'자기 검토 문장',links:[]}]}});
  assert.equal(first.context.teacherNotes.length,1);assert.equal(first.context.teacherSources.length,1);assert.equal(first.context.editTarget,'G2');
  cli(['/target G2','/review-retry '+id],'mismatch');
  assert.equal(unit().turns.length,0);assert.equal(calls().length,3);
  cli(['/target G2','/review-retry '+id]);assert.equal(calls().length,4);
  assert.equal(unit().turns.length,1);assert.deepEqual(unit().proposals.map(p=>p.text),['정교화한 문장']);
  const trace=unit().turns[0].trace;
  assert.equal(trace.promptVersion,'v0.8');assert.equal(trace.stages.design.usage.input_tokens,10);
  assert.equal(trace.stages.review.usage.output_tokens,3);assert.ok(trace.stages.review.ms>=0);
  cli(['/review-retry '+id]);assert.equal(calls().length,4);
  cli(['일반화 중복을 검토해 줘']);assert.equal(calls().length,6);
  assert.equal(unit().turns.length,2);assert.equal(unit().proposals.length,1);
});
test('3조건 비교 · 고정 응답 재사용·단일 검토 호출·원래 단원 격리와 블라인드',t=>{
  const {dir,run,calls,unit}=fixture(t);
  run(['agent/design.mjs','--legacy','--live'],['/unit A','/set G1 원문','G2만 수정','/note 후속평가 표식']);
  const before=unit();run(['test/review-trial.mjs','prepare','A','1']);
  const parent=join(dir,'review-trials'),trial=join(parent,readdirSync(parent)[0]);
  run(['test/review-trial.mjs','run',trial,'--live']);
  const old=join(trial,readdirSync(trial).find(s=>s.startsWith('run-')));
  run(['test/expert-trial.mjs','prepare',old]);assert.equal(calls().length,2);
  const prep=join(trial,readdirSync(trial).find(s=>s.startsWith('expert-')));
  run(['test/expert-trial.mjs','run',prep,'--live']);assert.equal(calls().length,3);
  assert.doesNotMatch(calls().at(-1).input,/후속평가 표식|이전 문장/);
  const out=join(prep,readdirSync(prep).find(s=>s.startsWith('run-')));
  const rows=readFileSync(join(out,'blind.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(x=>x.answer).sort(),['이전 문장','자기 검토 문장','정교화한 문장'].sort());
  assert.ok(rows.every(x=>Object.keys(x).join()==='label,answer'));
  const audit=JSON.parse(readFileSync(join(out,'audit.json'),'utf8'));
  assert.equal(audit.review.apiStatus,'completed');assert.equal(audit.labels.length,3);
  assert.deepEqual(unit(),before);
});
