import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {blank,prepare,consultPrepared,confirm,decide,proposalStatus} from '../agent/core.mjs';
import {stableIntent,commentary,fields,selectEvidence} from '../agent/stable-design.mjs';
import {exportDesign} from '../agent/design-review.mjs';
import {Store} from '../agent/store.mjs';
const opts={engine:'v0.10',judgment:true,selfReview:true,condition:'C'};
const unit=blank('시험');
async function mock(u,q,proposals,answer='협의 의견입니다.'){
  return consultPrepared(u,q,prepare(u,q,opts),async()=>({result:{answer,proposals}}));
}
test('v0.10 협의 본문과 서버 결정 영수증 분리',async()=>{
  const s='G1을 확정했습니다. 학생은 증거에 따라 설명을 고쳤습니다.';
  const displayed=commentary(s);
  assert.equal(displayed.warnings.length,1);assert.ok(displayed.text.endsWith('학생은 증거에 따라 설명을 고쳤습니다.'));
  for(const text of ['“확정했습니다”라는 표현을 검토한다.','G1을 확정하지 않았습니다.','G1을 확정한다면 질문도 검토합시다.'])assert.equal(commentary(text).text,text);
  const next=await mock(unit,'G2 문안의 문제만 말해 줘',[{key:'G2',text:'문안',links:[]}],s+' /accept 1');
  assert.deepEqual(next.items,{});assert.equal(next.proposals.length,0);assert.equal(next.turns[0].trace.modelAnswer,s+' /accept 1');
});
test('v0.10 작업 목적·범위·보호·후속 요청',()=>{
  const r=stableIntent(unit,'일반화는 유지하고 Q1~Q11을 정교화하여 새 후보로 제안');
  assert.equal(r.editKeys.length,11);assert.deepEqual(r.protectedKeys,['일반화']);assert.equal(r.reviewOnly,false);
  assert.equal(stableIntent(unit,'평가 및 전이 과제를 설계해 줘').task,'평가·전이');
  assert.equal(stableIntent(unit,'일반화를 바꾸지 말고 평가 기준을 정리해 줘').task,'평가·전이');
  assert.equal(stableIntent(unit,'전체 정합성을 검토하고 문제만 진단').reviewOnly,true);
  assert.equal(stableIntent(unit,'G2 대안을 새 검토 후보로 제안해 줘','G1').ambiguous,true);
  assert.equal(stableIntent(unit,'앞서 이야기한 것을 다듬어 줘').ambiguous,true);
});
test('v0.10 잘못된 후보·범위 밖 후보 개별 차단, 후보 승인 전 원문 보호',async()=>{
  const u=structuredClone(unit);confirm(u,'G1','원문');
  const n=await mock(u,'G2 대안을 새 검토 후보로 제안해 줘',[null,{key:'G2',text:'대안',links:['미확정']},{key:'G1',text:'오류',links:[]},{key:'G2',text:'대안',links:['G1']}]);
  assert.deepEqual(n.items,u.items);assert.equal(n.proposals.length,1);assert.equal(n.turns[0].trace.blocked,3);
  confirm(n,'G2','교사안');assert.throws(()=>decide(n,1,'accept'));assert.equal(proposalStatus(n,n.proposals[0]),'확정안으로 대체됨');
});
test('v0.10 차시·평가 대안, 명시적 승인·이력·재열기·교사용 확정안 분리',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'단원-'));const store=new Store(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  let {unit:u,rev}=store.open('모의 단원');confirm(u,'Q1','탐구 질문');
  for(const [prefix,q] of [['L','차시별 수업 흐름을 설계해 줘'],['E','평가 및 전이 과제를 설계해 줘']]){
    const details=Object.fromEntries(fields[prefix].map(k=>[k,'교사 확인 예정']));
    const n=await mock(u,q,[{key:prefix+'1',text:prefix+' 초안',links:['Q1'],details}]);
    assert.equal(n.items[prefix+'1'],undefined);assert.equal(n.proposals.at(-1).key,prefix+'1');
    decide(n,n.proposals.at(-1).id,'accept');assert.deepEqual(n.items[prefix+'1'].details,details);u=n;
  }
  store.save(u.title,rev,u);assert.throws(()=>store.save(u.title,rev,unit));
  const frozen=JSON.stringify(store.load(u.title));
  const final=readFileSync(exportDesign(store,u,'final'),'utf8');assert.match(final,/평가기준/);assert.doesNotMatch(final,/검토 후보|협의 의견/);
  const audit=JSON.parse(readFileSync(join(exportDesign(store,u,'full'),'검토기록.json')));
  assert.equal(audit.candidateStates.length,2);assert.equal(JSON.stringify(store.load(u.title)),frozen);
});
test('v0.10 교육과정 명시 연계와 단원 근거·다른 단원 구별',()=>{
  const context={unit:'시험',request:'[6과01-02]도 연계',officialSources:['시험','연계','기타'].map((title,i)=>({title,code:'[6과01-0'+(i+1)+']',provider:'curriculum-kr'}))};
  assert.equal(selectEvidence(context).filter(s=>s.include).length,2);assert.equal(context.officialSources.length,2);
});
test('v1.2 평가·전이 지식 격리와 기존 조건 재현',()=>{
  for(const q of ['평가 과제를 설계해 줘','평가 기준을 정리해 줘']){
    const one=prepare(unit,q,opts),two=prepare(unit,q,{...opts,judgmentVersion:'1.2'});
    assert.equal(one.trace.judgment.version,'1.1');assert.equal(two.trace.judgment.version,'1.2');
    assert.deepEqual(two.trace.judgment.areas,['D']);for(const id of ['J16','J17','J18'])assert.ok(two.trace.judgment.ids.includes(id));
    assert.doesNotMatch(two.body.input,/judgment_cases\/|evaluation\//);assert.equal(one.body.instructions,two.body.instructions);
  }
});

test('v0.10 연결 확정안 버전 변경 뒤 오래된 후보 채택 차단',async()=>{
  const u=structuredClone(unit);confirm(u,'G1','이전');
  const next=await mock(u,'G2 대안을 새 검토 후보로 제안해 줘',[{key:'G2',text:'새 문안',links:['G1']}]);
  confirm(next,'G1','교사 수정');assert.throws(()=>decide(next,1,'accept'));
  assert.equal(next.items.G2,undefined);
});
test('v1.2 구축서의 아홉 가상 과제 입력 격리 및 모의 처리',async()=>{
  const cases=[
    '지도 설명과 정책 제안을 평가하는 평가 기준을 정리해 줘.',
    '수학에서 이유 설명을 요구하는 평가 기준을 정리해 줘.',
    '모둠 결과물과 한 학생의 참여 증거로 평가 기준을 정리해 줘.',
    '공동 협력 목표의 평가 과제를 설계해 줘.',
    '새로운 단위가 등장하는 비교 평가 과제를 설계해 줘.',
    '문맥으로 낱말 뜻을 추론하는 평가 과제를 설계해 줘.',
    '사실 확인 수업 이후 이유 설명을 요구하는 평가 기준을 정리해 줘.',
    '교사와 함께 풀이한 사례로 평가 과제를 설계해 줘.',
    '시수가 줄어드는 경우 차시별 수업 흐름을 설계해 줘.'
  ];
  for(const [i,q] of cases.entries()){
    const prepared=prepare(unit,q,{...opts,judgmentVersion:'1.2',independent:true});
    assert.ok(prepared.trace.judgment.ids.includes(i===8?'J11':i===7?'J12':i>=4?'J18':i>=2?'J17':'J16'));
    assert.ok(prepared.trace.sources.every(s=>!s.file.startsWith('cases/') && !s.file.includes('evaluation/')));
    const n=await consultPrepared(unit,q,prepared,async()=>({result:{answer:'검토 의견',proposals:[]}}));
    assert.deepEqual(n.items,{});
  }
});
