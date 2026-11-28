import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {blank,prepare,confirm,consult,root,teacherDecision} from '../agent/core.mjs';

const cases=[
  ['일반화 1은 확정했고 일반화 2만 수정해 줘.','부분 수정',['G2'],['G1']],
  ['G2를 수정하되 G1만 유지해 줘.','부분 수정',['G2'],['G1']],
  ['일반화 1은 그대로 두고 일반화 2를 수정해 줘.','부분 수정',['G2'],['G1']],
  ['이 단원의 일반화는 확정했어. 탐구질문의 흐름을 검토해 줘.','질문 흐름',[],['일반화']],
  ['일반화 1과 일반화 2의 의미가 중복되는지 봐 줘.','개념 설계',[],[]],
  ['g1은 건드리지 말고 g2를 다듬어 주세요','부분 수정',['G2'],['G1']],
  ['질문 1은 그대로, 질문 2만 고쳐 주세요','부분 수정',['Q2'],['Q1']],
  ['G1은 수정하지 말고 G2만 바꿔','부분 수정',['G2'],['G1']],
  ['G1과 G2를 비교해서 살펴봐','개념 설계',[],[]],
  ['G1과 G2를 수정해 주세요','부분 수정',['G1','G2'],[]],
];
for(const [q,mode,edits,protect] of cases){
  test('범위 · '+q,()=>{
    const p=prepare(blank('단원'),q);
    assert.equal(p.mode,mode);
    assert.deepEqual(p.intent.editKeys.sort(),edits);
    assert.deepEqual(p.intent.protectedKeys,protect);
    assert.equal(p.intent.reviewOnly,!edits.length);
    assert.equal(p.intent.needsDecision,false);
  });
}
test('모호한 지시·명시 대상 충돌·복합 결정은 호출과 저장 전에 확인',async()=>{
  const u=blank('단원');
  for(const [q,options] of [['둘 중 하나만 고쳐',{}],['G1은 유지하고 G2만 고쳐',{target:'G1'}],['G1은 확정하고 G2는 보류해 줘',{}]]){
    assert.equal(teacherDecision(u,q),null);
    let calls=0;
    await assert.rejects(consult(u,q,options,()=>{calls++;}),/결정|항목/);
    assert.equal(calls,0);assert.deepEqual(u,blank('단원'));
  }
});
test('보호된 문장의 변경·확정 주장을 교사 표시와 후속 맥락에서 배제',async()=>{
  const u=blank('단원');confirm(u,'G1','보호  원문');
  const raw='G1을 수정하고 확정했습니다.';
  for(const proposals of [[],[{key:'G1',text:'허용 밖',links:[]},{key:'G2',text:'후보',links:[]}]]){
    const next=await consult(u,'G2를 수정하되 G1만 유지해 줘.',{},async()=>({result:{answer:raw,proposals}}));
    const turn=next.turns[0];
    assert.equal(turn.trace.modelAnswer,raw);assert.equal(turn.trace.withheld,true);
    assert.doesNotMatch(turn.answer,/수정하고 확정했습니다/);
    assert.match(turn.answer,/보호  원문/);assert.deepEqual(next.items,u.items);
    assert.ok(next.proposals.every(p=>p.key==='G2'&&p.status==='검토 중'));
    assert.ok(!prepare(next,'계속').body.input.includes(raw));
  }
});
test('단순 검토는 확정·후보를 바꾸지 않으며 일반화 보호는 가족 전체에 적용',async()=>{
  const u=blank('단원');confirm(u,'G1','원문');
  const next=await consult(u,cases[3][0],{},async()=>({result:{answer:'검토 의견',proposals:[{key:'일반화1',text:'잘못된 변경',links:[]}]}}));
  assert.deepEqual(next.items,u.items);assert.deepEqual(next.proposals,[]);
  const review=prepare(u,cases[4][0]).intent;
  assert.deepEqual(review.reviewKeys,['G1','G2']);
});
test('A/B/C 요청과 근거 분리 · B와 C의 유일한 본문 차이는 knowledge',()=>{
  const u=blank('자원');u.teacherSources.push({title:'표어',kind:'교사 해석',text:'절약 표어'});
  const [a,b,c]=['A','B','C'].map(condition=>prepare(u,'일반화 중복을 검토해 줘',{condition}).body);
  const inputs=[a,b,c].map(p=>JSON.parse(p.input));
  const refs=inputs.map(i=>i.references);
  assert.deepEqual(inputs[0].context,inputs[1].context);assert.deepEqual(inputs[1].context,inputs[2].context);
  assert.deepEqual(refs.map(rs=>rs.filter(r=>r.file.startsWith('knowledge/')).length),[0,3,10]);
  assert.deepEqual(refs[0],[]);
  assert.deepEqual(refs[1].filter(r=>r.file.startsWith('cases/')),refs[2].filter(r=>r.file.startsWith('cases/')));
  assert.deepEqual({...b,input:''},{...c,input:''});
  assert.deepEqual({...a,input:'',instructions:''},{...b,input:'',instructions:''});
  assert.ok(refs.flat().every(r=>/^(knowledge|cases)\//.test(r.file)));
});
test('T02 기본 실행은 세 조건 각 1회 · 실제 전송 대체 · 개별 조건 재실행',t=>{
  const dir=mkdtempSync(join(tmpdir(),'cbi-compare-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const shim=join(dir,'mock.mjs');
  writeFileSync(shim,`globalThis.fetch=async()=>Response.json({status:'completed',model:'fixture',usage:{input_tokens:1},output:[{content:[{type:'output_text',text:JSON.stringify({answer:'검토 의견',proposals:[]})}]}]});`);
  for(const [args,count] of [[[],3],[['--condition=B','T02'],1]]){
    const sub=join(dir,'run'+count);
    const res=spawnSync(process.execPath,['--import',pathToFileURL(shim).href,'test/compare.mjs','--live',...args],{
      cwd:root,env:{...process.env,CBI_DATA_DIR:sub,OPENAI_API_KEY:'local-fixture'},encoding:'utf8'});
    assert.equal(res.status,0,res.stderr);
    const run=join(sub,readdirSync(sub)[0]);
    const read=name=>readFileSync(join(run,name+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    const audit=read('audit'),blind=read('blind');
    assert.deepEqual(audit.map(x=>x.condition).sort(),count===3?['A','B','C']:['B']);
    assert.equal(blind.length,count);
    assert.ok(blind.every(x=>x.label.startsWith('T02-') && !('condition' in x)));
    assert.ok(audit.every(x=>x.sent.instructions===x.trace.instructions && x.trace.actualModel==='fixture'));
  }
});
