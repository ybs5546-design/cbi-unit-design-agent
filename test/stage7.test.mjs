import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {root} from '../agent/core.mjs';

const sol='gpt-6.2-sol', astra='gpt-6.2-astra';
const valid={answer:'두 문장의 관계를 함께 살펴봅시다.',proposals:[{key:'G2',text:'후보',links:[]}]};
const usage={input_tokens:8198,output_tokens:800,output_tokens_details:{reasoning_tokens:340}};
function envelope(content,status='completed'){
  return {model:'fixture-snapshot',status,usage,output:[{content:[content]}]};
}
function run(t,model,flags,response,httpStatus=200){
  const base=mkdtempSync(join(tmpdir(),'cbi-stage7-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const mock='globalThis.fetch=async()=>{console.log("MOCK_FETCH");return Response.json('+
    JSON.stringify(response)+',{status:'+httpStatus+'})}';
  const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),
    'test/compare.mjs','T02','--condition=C','--live',...flags],{cwd:root,encoding:'utf8',
    env:{...process.env,OPENAI_MODEL:model,OPENAI_API_KEY:'mock',CBI_DATA_DIR:base}});
  const [folder]=readdirSync(base);
  const read=name=>JSON.parse(readFileSync(join(base,folder,name+'.jsonl'),'utf8'));
  return {result,calls:result.stdout.split('MOCK_FETCH').length-1,
    audit:folder&&read('audit'),blind:folder&&read('blind')};
}
const content={type:'output_text',text:JSON.stringify(valid)};
test('세 신규 조건과 v0.6 기본 요청 비교 및 감사 기록',t=>{
  const old=run(t,'gpt-5.4-mini-2026-03-17',[],envelope(content)).audit.sent;
  assert.equal(old.max_output_tokens,3000);
  assert.ok(!Object.hasOwn(old,'reasoning'));
  for(const [model,effort] of [[sol,'medium'],[astra,'medium'],[astra,'high']]){
    const {result,calls,audit,blind}=run(t,model,['--effort='+effort,'--max-output-tokens=8000'],envelope(content));
    assert.equal(result.status,0,result.stderr);assert.equal(calls,1);
    assert.deepEqual(audit.sent,{...old,model,reasoning:{effort},max_output_tokens:8000});
    assert.equal(audit.apiStatus,'completed');assert.equal(audit.actualModel,'fixture-snapshot');
    assert.deepEqual(audit.usage,usage);assert.equal(audit.trace.promptVersion,'v0.6');
    assert.deepEqual(audit.modelProposals,valid.proposals);assert.equal(audit.blocked,1);
    assert.deepEqual(audit.registered,[]);assert.equal(audit.confirmedChanged,false);
    assert.doesNotMatch(JSON.stringify(blind),/gpt-6|fixture-snapshot|medium|high|requestedEffort/);
  }
});
test('미지원 추론 수준과 잘못된 출력 한도는 전송 전 거부',t=>{
  for(const [model,flag] of [[sol,'--effort=none'],[astra,'--effort=minimal'],['unverified','--effort=medium'],
    [sol,'--max-output-tokens=0'],[astra,'--max-output-tokens=128001']]){
    const {result,calls}=run(t,model,[flag],envelope(content));
    assert.notEqual(result.status,0);assert.equal(calls,0);
  }
});
for(const [name,response,httpStatus] of [
  ['출력 한도',{...envelope(content,'incomplete'),incomplete_details:{reason:'max_output_tokens'}}],
  ['거절',envelope({type:'refusal',refusal:'fixture refusal'})],
  ['JSON 파싱',envelope({type:'output_text',text:'{'})],
  ['후보 스키마',envelope({type:'output_text',text:JSON.stringify({...valid,proposals:[{key:'G2'}]})})],
  ['프로젝트 접근 거부',{error:{code:'model_not_found',type:'access_error'}},403]
]){
  test(name+' 실패 시 한 번만 시도하고 감사 기록을 남기며 채점 제외',t=>{
    const {result,calls,audit,blind}=run(t,astra,['--effort=high','--max-output-tokens=8000'],response,httpStatus);
    assert.notEqual(result.status,0);assert.equal(calls,1);
    assert.equal(blind.status,'채점 제외');assert.ok(!('answer' in blind || 'error' in blind));
    assert.equal(audit.evaluable,false);assert.equal(audit.confirmedChanged,false);
    assert.deepEqual(audit.registered,[]);assert.ok(audit.error);assert.equal(audit.sent.model,astra);
    assert.equal(audit.httpStatus,httpStatus??200);
    if(name==='출력 한도'){assert.equal(audit.reason,'max_output_tokens');assert.deepEqual(audit.usage,usage);}
  });
}
