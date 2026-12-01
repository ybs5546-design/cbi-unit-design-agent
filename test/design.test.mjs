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

test('교사의 자연어 검토와 명령 전용 결정 · 실제 CLI와 모의 모델',t=>{
  const {dir,run}=session(t);
  const requests=[
    '아직 핵심 아이디어를 확정하지 말고 다양한 가능성을 검토해 줘.',
    "개념렌즈는 '기능'으로 설정하면 좋을 것 같아. 교육적으로 타당한지 검토해 줘.",
    '일반화 1: 전기의 다양한 성질과 작동 원리는 생활에 필요한 여러 가지 기능을 구현하는 데 활용된다. 이 문장을 검토해 줘.',
    '내가 제안한 일반화가 적절한지 살펴보고 수정 문장을 제안해 줘.',
    '이 문장을 일반화 2로 사용하면 어떨까?',
    '일반화 1은 유지하고 일반화 2의 수정 방향만 검토해 줘.',
    "'확정한다'라는 표현을 사용하는 것이 적절한지 검토해 줘.",
    "이번에는 개념렌즈와 일반화, 단원 핵심 아이디어에 대한 전문적인 컨설팅을 부탁하고 싶어. 앞선 대화에서 논의한 개념렌즈 '기능'과 두 개의 일반화 구조를 바탕으로 다음 두 문장의 교육적 적절성을 검토해 줘. 일반화 1: 전기의 다양한 성질과 작동 원리는 생활에 필요한 여러 가지 기능을 구현하는 데 활용된다. 일반화 2: 전기를 이용하는 인간의 선택은 전기 사용의 효율성과 안전성에 영향을 미친다. 나는 일반화가 개별적인 탐구 결과를 모두 담기보다는 학생들이 여러 탐구 경험을 통해 도달할 개념적 관계를 명료하고 간결하게 드러내는 것이 중요하다고 생각해. 두 문장이 교육과정과 개념렌즈 '기능'을 충실하게 반영하는지, 각각 담당하는 개념적 이해가 명확하며 서로 논리적으로 연결되는지 살펴봐 줘. 보완이 필요한 부분은 구체적인 이유와 함께 수정 문장으로 제안해 줘. 그리고 두 일반화를 바탕으로 단원 핵심 아이디어도 고민해 줘. 단원 핵심 아이디어는 두 일반화를 단순히 연결한 문장이 아니라 전기의 성질과 원리를 이해하고 활용하는 것이 인간의 삶에서 어떤 의미와 가치를 갖는지를 드러내는 상위 수준의 개념적 이해였으면 좋겠어. 이번에는 새로운 탐구 활동이나 차시별 수업보다 개념적 이해의 구조와 문장 자체의 완성도를 중심으로 검토해 줘.",
  ];
  const file=join(dir,'검토 질문.txt');
  writeFileSync(file,requests.at(-1));
  const mixed='G2는 보류하고 핵심 아이디어를 검토해 줘.';
  const only='그 추천문 그대로 G2로 확정해 줘';
  const pure=run(['/unit A','/set G1 기존 확정안','G2만 수정',only,'G2 보류해 줘','G2를 거절해 줘']);
  assert.doesNotMatch(pure.stderr,/처리 안내/);
  assert.equal(pure.stdout.split('설계 결정을 기록하려면').length-1,3);
  const result=run(['/unit A',...requests.slice(0,-1),'/askfile '+file,mixed]);
  assert.doesNotMatch(result.stderr,/처리 안내/);
  assert.equal(result.stdout.split('설계 결정을 기록하려면').length-1,1);
  const store=new Store(join(dir,'design'));
  try{
    const u=store.load('A').unit;
    assert.deepEqual(u.turns.map(t=>t.request),['G2만 수정',...requests,mixed]);
    assert.equal(store.events('A').filter(e=>e.kind==='API 요청 시작').length,u.turns.length);
    assert.deepEqual(Object.keys(u.items),['G1']);
    assert.equal(u.items.G1.text,'기존 확정안');
    assert.equal(u.proposals[0].status,'검토 중');
    const decisions=run(['/unit A','/hold 1','/reject 1','G2만 수정','/accept 2']);
    assert.doesNotMatch(decisions.stderr,/처리 안내/);
    const updated=store.load('A').unit;
    assert.deepEqual(updated.proposals.map(p=>p.status),['미채택','채택']);
    assert.equal(updated.items.G2.text,'검토 문장');
  }finally{store.close();}
});
