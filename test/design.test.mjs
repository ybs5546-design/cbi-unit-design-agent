import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {root} from '../agent/core.mjs';
import {Store} from '../agent/store.mjs';

// Synthetic transport and placeholder materials only. No curriculum or model response is asserted as real.
const shim=`globalThis.fetch=async(url,opts)=>{
  const body=JSON.parse(opts.body);
  const {context}=JSON.parse(body.input);
  if(process.env.MOCK_DESIGN_HANG==='1') return new Promise(()=>{});
  if(context.request.includes('중단 시험')) return Response.json({status:'incomplete',model:'fixture',incomplete_details:{reason:'max_output_tokens'},usage:{output_tokens:8000}});
  const result={answer:'모의 의견',proposals:context.editTarget==='G2'?[{key:'G1',text:'차단 대상',links:[]},{key:'G2',text:'검토 문장',links:[]}]:[]};
  return Response.json({status:'completed',model:'fixture',usage:{input_tokens:123},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
}`;
function session(t){
  const dir=mkdtempSync(join(tmpdir(),'cbi-design-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  function run(lines,live=true,env={}){
    const child=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(shim),'agent/design.mjs',...(live?['--live']:[])],{
      cwd:root,env:{...process.env,CBI_DATA_DIR:dir,OPENAI_MODEL:'wrong',OPENAI_API_KEY:'test-design-secret',...env},
      input:lines.concat('/quit','').join('\n'),encoding:'utf8',maxBuffer:4e6});
    assert.equal(child.status,0,child.stderr);
    return child;
  }
  function report(){
    const folder=readdirSync(join(dir,'design')).find(name=>name.startsWith('review-'));
    return JSON.parse(readFileSync(join(dir,'design',folder,'검토기록.json'),'utf8'));
  }
  return {dir,run,report};
}
test('공동 설계 시간 초과 후 재개 · 기존 대화·확정안·후보 보존, 수동 재시도 한 번만 반영',t=>{
  const {dir,run}=session(t);
  const first=run(['/unit A','/set G1 확정 원문','G2만 수정'],true,
    {CBI_DESIGN_TIMEOUT_SECONDS:undefined,CBI_ATTACHMENT_TIMEOUT_SECONDS:'7'});
  assert.doesNotMatch(first.stderr,/처리 안내/);
  const store=new Store(join(dir,'design'));
  try{
    const before=store.load('A');
    assert.equal(before.unit.turns.length,1);
    assert.equal(before.unit.proposals.length,1);
    const prepared=store.events('A').find(e=>e.kind==='전송 준비').detail;
    assert.equal(prepared.timeoutMs,300000);
    assert.equal(prepared.requestBytes,Buffer.byteLength(JSON.stringify(prepared.body)));
    const question='G2만 수정해 줘';
    const failure=run(['/unit A',question],true,{MOCK_DESIGN_HANG:'1',CBI_DESIGN_TIMEOUT_SECONDS:'1'});
    assert.match(failure.stderr,/시간 제한 1초 초과/);
    assert.deepEqual(store.load('A'),before);
    const events=store.events('A'),attempt=events.at(-1).detail.attempt;
    assert.equal(events.at(-1).kind,'회차 실패');
    const stages=events.filter(e=>e.detail.attempt===attempt);
    assert.equal(stages.find(e=>e.kind==='전송 준비').detail.timeoutMs,1000);
    assert.equal(stages.filter(e=>e.kind==='API 요청 시작').length,1);
    assert.ok(!stages.some(e=>e.kind==='응답 저장'));
    const retry=run(['/unit A',question]);
    assert.doesNotMatch(retry.stderr,/처리 안내/);
    const after=store.load('A').unit;
    assert.deepEqual(after.turns[0],before.unit.turns[0]);
    assert.deepEqual(after.items,before.unit.items);
    assert.deepEqual(after.proposals[0],before.unit.proposals[0]);
    assert.equal(after.turns.length,2);
    assert.equal(after.turns[1].request,question);
    assert.equal(after.proposals.length,2);
    assert.equal(store.events('A').filter(e=>e.kind==='응답 저장').length,2);
  }finally{store.close();}
});
test('공동 설계 재개 · 장기 메모·미채택·보류·자료·요청 본문과 상태 이력',t=>{
  const {dir,run,report}=session(t);
  const file=join(dir,'자료 메모.md');writeFileSync(file,'교사가 제공한\n모의 원문');
  const first=run(['/unit A','/meta 시험교과 시험학년','/file 발췌 | 자료 | '+file,
    '/set G1 확정  원문','/note 장기 쟁점','G2만 수정','/reject 1 | 자료 부족','G2만 수정','/hold 2 | 비교 필요']);
  assert.doesNotMatch(first.stderr,/처리 안내/);
  const second=run(['/unit B','/note 다른 단원 쟁점','/unit A',...Array(5).fill('질문 흐름 검토'),
    'G2만 수정','/accept 3 | 근거 확인','전체 설계를 정리해 줘','/export']);
  assert.doesNotMatch(second.stderr,/처리 안내/);
  const {unit,events}=report();
  assert.equal(unit.items.G1.text,'확정  원문');assert.equal(unit.items.G2.text,'검토 문장');
  assert.deepEqual(unit.proposals.map(p=>p.status),['미채택','보류','채택']);
  const body=events.filter(e=>e.kind==='전송 준비').at(-1).detail.body;
  assert.equal(body.model,'gpt-6.2-astra');assert.equal(body.reasoning.effort,'high');assert.equal(body.max_output_tokens,8000);
  const {context,references}=JSON.parse(body.input);
  assert.equal(context.recent.length,4);assert.equal(context.rejected[0].id,1);assert.equal(context.pending[0].id,2);
  assert.match(JSON.stringify(context.teacherNotes),/장기 쟁점/);assert.equal(context.teacherSources[0].text,'교사가 제공한\n모의 원문');
  assert.equal(references.filter(r=>r.file.startsWith('knowledge/')).length,10);
  assert.doesNotMatch(JSON.stringify({unit,events}),/다른 단원 쟁점|test-design-secret/);
  assert.equal(events.at(-1).kind,'응답 저장');assert.equal(events.at(-1).detail.observed.actualModel,'fixture');
});
test('자료 없는 요청·미지원 파일·인증정보·불완전 응답 후 단원 복원',t=>{
  const {run,report}=session(t);
  const first=run(['/unit A','/set G1 원문','/file 발췌 | 파일 | 가상.pdf','/note test-design-secret','중단 시험']);
  assert.match(first.stderr,/UTF-8/);assert.match(first.stderr,/인증 정보/);assert.match(first.stderr,/max_output_tokens/);
  run(['/unit A','/export'],false);
  const {unit,events}=report();
  assert.equal(unit.turns.length,0);assert.equal(unit.items.G1.version,1);
  assert.equal(unit.teacherSources.length,0);assert.equal(unit.proposals.length,0);
  const fail=events.find(e=>e.kind==='회차 실패');
  assert.equal(fail.detail.observed.apiStatus,'incomplete');assert.equal(fail.detail.observed.usage.output_tokens,8000);
  const body=events.find(e=>e.kind==='전송 준비').detail.body;
  assert.deepEqual(JSON.parse(body.input).context.officialSources,[]);
  assert.doesNotMatch(JSON.stringify(events),/test-design-secret/);
});
