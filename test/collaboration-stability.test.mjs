import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,confirm,consultPrepared,prepare} from '../agent/core.mjs';
import {refine,reviewerBody} from '../agent/expert-review.mjs';
import {recoverAnswer} from '../agent/design-review.mjs';

const initial='설계 방향도 설명하고 개념렌즈, 관련 개념, 단원 핵심 아이디어, 일반화를 제안해 줘.';
const feedback='핵심 아이디어와 세 개의 일반화 문장을 다시 정교화해 줘. 개념렌즈와 전체적인 일반화의 구조는 잠정적으로 유지하고, 수정한 핵심 아이디어와 일반화 문장을 정리해 줘. 아직 최종 확정 단계는 아니야.';
const alternatives='단원 핵심 아이디어와 일반화 1, 2, 3의 새로운 문장 대안을 제안해 줘.';
const proposal=key=>({key,text:key+'의 검토 문장',links:[]});
for(const [question,keys,protectedKeys] of [
  [initial,['렌즈','관련개념','핵심아이디어','일반화'],[]],
  [feedback,['핵심아이디어','G1','G2','G3'],['렌즈']],
  [alternatives,['핵심아이디어','G1','G2','G3'],[]],
  ['G1 원문은 유지하고 G2 문장을 다시 정교화해 줘.',['G2'],['G1']],
]){
  test('후보 범위와 승인 전 보존 · '+question,async()=>{
    const unit=blank('시험');
    confirm(unit,'G1','교사 원문');
    const p=prepare(unit,question);
    assert.deepEqual(p.intent.editKeys.toSorted(),keys.toSorted());
    assert.deepEqual(p.intent.protectedKeys,protectedKeys);
    assert.equal(p.intent.ambiguous,false);
    assert.equal(p.intent.needsDecision,false);
    assert.equal(p.intent.reviewOnly,false);
    const proposals=keys.map(k=>proposal(k==='일반화'?'G1':k));
    const result={answer:proposals.map(p=>p.text).join('\n'),proposals};
    for(const next of [
      await consultPrepared(unit,question,p,async()=>({result})),
      await refine(unit,reviewerBody(p.body,result),async()=>({result})),
    ]){
      assert.deepEqual(next.items,unit.items);
      assert.deepEqual(next.proposals.map(p=>p.key),proposals.map(p=>p.key));
      assert.ok(next.proposals.every(p=>p.status==='검토 중'));
    }
  });
}
test('탐색·검토·명시적 채택 요청은 설계 후보 생성과 구별',()=>{
  for(const q of ['설계 방향을 탐색해 줘.','두 일반화의 의미만 검토해 줘.'])
    assert.equal(prepare(blank('시험'),q).intent.reviewOnly,true);
  assert.equal(prepare(blank('시험'),'1번 후보를 채택해 줘').intent.needsDecision,true);
});
for(const expert of [false,true]){
  test('연결란 오류 · 성공 저장 없이 완료 본문만 무료 열람 · '+(expert?'전문 검토':'공동 설계'),async()=>{
    const unit=blank('시험');confirm(unit,'G1','원문');
    const p=prepare(unit,alternatives,{curriculum:{records:[{code:'6사02-02'}]}});
    const result={answer:'공간과 생활 기회의 관계를 비교해 보세요.',
      proposals:[proposal('핵심아이디어'),{...proposal('G2'),links:['[6사02-02]']}]};
    const body=expert?reviewerBody(p.body,result):p.body;
    const invoke=()=>expert?refine(unit,body,async()=>({result})):
      consultPrepared(unit,alternatives,p,async()=>({result}));
    await assert.rejects(invoke,/후보 2 links/);
    assert.equal(unit.proposals.length,0);assert.equal(unit.turns.length,0);
    assert.equal(unit.items.G1.text,'원문');
    const obs={apiStatus:'completed',httpStatus:200,modelAnswer:result.answer};
    const events=[{kind:expert?'전문 설계 전송 준비':'전송 준비',detail:{
      attempt:'a',stage:expert?'전문 검토':undefined,body}},
      {id:7,kind:expert?'전문 설계 회차 실패':'회차 실패',detail:{
        attempt:'a',error:'제안 형식 오류',...(expert?{stage:'검토',review:obs}:{observed:obs})}}];
    assert.match(await recoverAnswer(events,7),/미검증 본문[\s\S]*생활 기회/);
    obs.apiStatus='incomplete';await assert.rejects(recoverAnswer(events,7));
    obs.apiStatus='completed';obs.modelAnswer='G1을 확정했습니다.';await assert.rejects(recoverAnswer(events,7));
    obs.modelAnswer='[6사99-99]에 근거합니다.';await assert.rejects(recoverAnswer(events,7));
  });
}
