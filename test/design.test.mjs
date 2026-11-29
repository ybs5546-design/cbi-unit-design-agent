import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {root} from '../agent/core.mjs';

// Synthetic transport and placeholder materials only. No curriculum or model response is asserted as real.
const shim=`globalThis.fetch=async(url,opts)=>{
  const body=JSON.parse(opts.body);
  const {context}=JSON.parse(body.input);
  if(context.request.includes('중단 시험')) return Response.json({status:'incomplete',model:'fixture',incomplete_details:{reason:'max_output_tokens'},usage:{output_tokens:8000}});
  const result={answer:'모의 의견',proposals:context.editTarget==='G2'?[{key:'G1',text:'차단 대상',links:[]},{key:'G2',text:'검토 문장',links:[]}]:[]};
  return Response.json({status:'completed',model:'fixture',usage:{input_tokens:123},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
}`;
function session(t){
  const dir=mkdtempSync(join(tmpdir(),'cbi-design-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  function run(lines,live=true){
    const child=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(shim),'agent/design.mjs',...(live?['--live']:[])],{
      cwd:root,env:{...process.env,CBI_DATA_DIR:dir,OPENAI_MODEL:'wrong',OPENAI_API_KEY:'test-design-secret'},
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
