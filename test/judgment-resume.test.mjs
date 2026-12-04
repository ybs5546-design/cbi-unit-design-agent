import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
process.env.OPENAI_MODEL='gpt-6.2-astra';
const {blank,prepare,consultPrepared}=await import('../agent/core.mjs');
const {withJudgment}=await import('../agent/judgment.mjs');
const {hash}=await import('../agent/expert-review.mjs');
const put=(d,f,v)=>writeFileSync(join(d,f),JSON.stringify(v));
const get=(d,f)=>JSON.parse(readFileSync(join(d,f)));
async function replay(body,result,consult=consultPrepared){
  const {context:c}=JSON.parse(body.input);
  return (await consult({...blank(c.unit),items:c.confirmed,proposals:c.pending},c.request,
    {body,intent:c.intent,mode:c.intent.primary,trace:{}},async()=>({result}))).turns[0];
}
async function fixture(t){
  const temp=mkdtempSync(join(tmpdir(),'judgment-resume-')),d=join(temp,'trial'),backup=join(temp,'backup'),log=join(temp,'fetch');
  t.after(()=>rmSync(temp,{force:true,recursive:true}));
  mkdirSync(d);
  const a=prepare(blank('테스트'),'G2만 수정해 줘',{condition:'C',selfReview:true,effort:'high',maxOutputTokens:8000}).body;
  const b=withJudgment(a);
  const plan={A:hash(a),B:hash(b.body),judgment:b.trace,timeoutMs:300000};
  const audit={plan,calls:2,stages:{},error:'본문 검증 보류 · B'};
  for(const [k,body] of Object.entries({A:a,B:b.body})){
    const answer=k==='B'?'계산법을 적용했는지 살펴봅니다.':'이해를 살펴봅니다.';
    const result={answer,proposals:[{key:'G2',text:answer,links:[]}]};
    const record={requestHash:hash(body),requestBytes:Buffer.byteLength(JSON.stringify(body)),model:body.model,
      actualModel:body.model,httpStatus:200,apiStatus:'completed',usage:{input_tokens:10,output_tokens:9},timeoutMs:300000,
      ms:123,reason:null,outputText:JSON.stringify(result),modelAnswer:answer,modelProposals:result.proposals};
    if(k==='A'){const t=await replay(body,result);Object.assign(record,{stage:'설계',effort:'high',receipt:t.trace.receipt,blocked:0});
      put(d,'A-result.json',{answer,record});}
    audit.stages[k]=record;
    put(d,k+'.json',body);
  }
  put(d,'plan.json',plan);put(d,'audit.json',audit);put(d,'started.json',{started:'fixture'});
  cpSync(d,backup,{recursive:true});
  const fake="import {appendFileSync} from 'node:fs';globalThis.fetch=async(url,{body})=>{appendFileSync(process.env.LOG,body+'\\n');return Response.json({status:'completed',model:'gpt-6.2-astra',output:[{content:[{type:'output_text',text:JSON.stringify({answer:'검토 의견',proposals:[]})}]}]});}";
  const cli=(...args)=>spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(fake),'test/judgment-trial.mjs',...args],
    {env:{...process.env,LOG:log,OPENAI_API_KEY:'fixture'},encoding:'utf8'});
  return {d,backup,cli,calls:()=>existsSync(log)?readFileSync(log,'utf8').trim().split('\n').map(JSON.parse):[]};
}

test('완료 주장과 학습 방법의 간접 의문을 개별 판정한다',async()=>{
  const p=withJudgment(prepare(blank('시험'),'G2만 수정해 줘',{condition:'C',selfReview:true}).body);
  const run=answer=>replay(p.body,{answer,proposals:[]});
  assert.equal((await run('학생이 계산법을 적용했는지 살펴봅니다.')).trace.withheld,false);
  const t=await run('계산법을 적용했는지 살펴봅니다. G1을 확정했습니다.');
  assert.equal(t.trace.withheld,true);assert.equal(t.trace.validation.stateClaims[0].phrase,'확정했');
  assert.equal((await run('수정안을 적용했습니다.')).trace.withheld,true);
});
test('무료 복구 반복·C만 한 번 실행·감사 분리 및 원문 보존',async t=>{
  const {d,backup,cli,calls}=await fixture(t);
  for(let i=0;i<2;i++){const r=cli('recover',d,backup);assert.equal(r.status,0,r.stderr);}
  assert.equal(calls().length,0);
  assert.equal(cli('run',d,'--live').status,1);
  const r=cli('resume',d,'--live');assert.equal(r.status,0,r.stderr);
  assert.equal(cli('resume',d,'--live').status,1);
  const sent=calls();assert.equal(sent.length,1);
  const audit=get(d,'audit.json'),final=get(d,'resume-audit.json');
  assert.deepEqual(get(d,'B-result.json').answer,audit.stages.B.modelAnswer);
  assert.deepEqual(JSON.parse(sent[0].input).designDraft,JSON.parse(audit.stages.B.outputText));
  assert.deepEqual(final.stages.B,audit.stages.B);assert.equal(final.calls,3);assert.equal(final.additionalCalls,1);
  assert.deepEqual(get(d,'audit.json'),get(backup,'audit.json'));
  assert.equal(final.previousError,'본문 검증 보류 · B');
  assert.equal(readFileSync(join(d,'blind.jsonl'),'utf8').trim().split('\n').length,3);
});
test('요청·감사 원문·복구 결과 변경 및 중단 후 남은 C 잠금에서 무과금 차단',async t=>{
  const {d,backup,cli,calls}=await fixture(t);assert.equal(cli('recover',d,backup).status,0);
  for(const f of ['A.json','B.json','audit.json','B-result.json']){
    const bytes=readFileSync(join(d,f));const data=JSON.parse(bytes);
    if(f==='audit.json')data.stages.B.modelAnswer='변경';
    else if(f==='B-result.json')data.answer='변경';
    else data.model='변경';
    put(d,f,data);assert.equal(cli('resume',d,'--live').status,1);writeFileSync(join(d,f),bytes);
  }
  put(d,'C-started.json',{});assert.equal(cli('resume',d,'--live').status,1);assert.equal(calls().length,0);
});

const local=resolve('.cbi-local/pre-resume-8c8a4065');
const source=join(local,'v09_비와비율_독립시험/design/judgment-trial-Bc1rxe');
test('비공개 실제 A·B 백업의 구버전 보류 재현 및 원문 무료 재검증',{skip:!existsSync(source)},async()=>{
  const old=await import(pathToFileURL(join(local,'agent/core.mjs')).href);
  const audit=get(source,'audit.json');
  for(const k of ['A','B']){
    const result=JSON.parse(audit.stages[k].outputText),body=get(source,k+'.json');
    assert.equal((await replay(body,result,old.consultPrepared)).trace.withheld,k==='B');
    const now=await replay(body,result);
    assert.equal(now.trace.withheld,false);assert.equal(now.trace.blocked,0);
    assert.equal(now.answer,result.answer+'\n\n'+now.trace.receipt);
  }
});
