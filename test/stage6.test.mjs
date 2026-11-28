import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blank,confirm,consult,prepare} from '../agent/core.mjs';

// Synthetic teacher material; these sentences are not runtime knowledge or benchmark answers.
const original='읽는 사람은  앞뒤 장면을 연결한다.';
const example='같은 말도 인물이 처한 상황에 따라 다른 마음을 드러낼 수 있다.';
const setup=()=>{
  const unit=blank('글 읽기');
  confirm(unit,'G1',original);
  confirm(unit,'G2','현재 문장');
  return unit;
};
const candidate=(key,text)=>({key,text,links:[]});
const mock=(answer,...proposals)=>async()=>({result:{answer,proposals},actualModel:'fixture'});

test('실제 조립 지침은 새 전문 스냅샷과 일치하고 이전 지침과 구분됨',()=>{
  const snapshot=v=>readFileSync(new URL('../agent/prompts/specialist-'+v+'.snapshot.md',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const p=prepare(setup(),'일반화 검토',{condition:'C'});
  assert.equal(p.trace.promptVersion,'v0.6');
  assert.equal(p.body.instructions.replaceAll('\r\n','\n'),snapshot('v0.6'));
  assert.match(snapshot('v0.4'),/검토 의견만 제공/);
  assert.doesNotMatch(p.body.instructions,/검토 의견만 제공/);
  assert.equal(p.body.max_output_tokens,3000);
  assert.ok(!Object.hasOwn(p.body,'reasoning'));
});
test('G1 보호·G2 검토 중 본문의 완결문을 유지하고 별도 후보나 결정을 만들지 않음',async()=>{
  const unit=setup();
  const next=await consult(unit,'G1은 확정했고 G2만 검토해 줘.',{},mock(example,candidate('G2',example)));
  assert.ok(next.turns[0].answer.includes(example));
  assert.deepEqual(next.proposals,[]);assert.deepEqual(next.items,unit.items);
  assert.equal(next.items.G1.text,original);assert.deepEqual(next.history,unit.history);
});
test('진단만 요청하거나 제안을 거절하면 후보 생성과 원문 변경을 막음',async()=>{
  for(const request of ['G2의 문제 진단만 부탁해.','G2의 수정안은 필요 없어. 무엇이 문제인지 알려 줘.']){
    const unit=setup(),p=prepare(unit,request);
    assert.equal(p.intent.diagnosisOnly,true);assert.equal(p.intent.reviewOnly,true);
    assert.match(p.body.instructions,/문제 진단만 요청하면/);
    const next=await consult(unit,request,{},mock('두 문장이 같은 행동을 권하고 있습니다.',candidate('G2',example)));
    assert.deepEqual(next.items,unit.items);assert.deepEqual(next.proposals,[]);assert.deepEqual(next.history,unit.history);
  }
});
test('교육적 문장은 살리고 내부 용어·채택 안내 문장은 교사 출력과 후속 맥락에서 분리',async()=>{
  const raw=example+'\nintent.reviewOnly이므로 proposals는 비웁니다.\n/accept 또는 /hold로 결정하세요.\neditTarget은 G2입니다.';
  const next=await consult(setup(),'일반화 검토',{},mock(raw));
  const turn=next.turns[0];assert.equal(turn.trace.modelAnswer,raw);
  assert.equal(turn.trace.internalTermsDetected,true);
  assert.ok(turn.answer.includes(example));
  assert.doesNotMatch(turn.answer,/reviewOnly|proposals|editTarget|\/accept|\/hold/);
  assert.equal(JSON.parse(prepare(next,'계속').body.input).context.recent[0].answer,turn.answer);
});
test('수정 요청에서는 대상만 후보로 남고 실제 결정 주장·보호 대상 후보는 계속 차단',async()=>{
  const u=setup(),q='G1은 유지하고 G2만 수정해 줘.';
  const valid=await consult(u,q,{},mock(example,candidate('G2',example)));
  assert.equal(valid.proposals[0].status,'검토 중');assert.deepEqual(valid.items,u.items);
  const invalid=await consult(u,q,{},mock('G1을 수정하고 확정했습니다.',candidate('G1','다른 문장')));
  assert.equal(invalid.turns[0].trace.withheld,true);assert.doesNotMatch(invalid.turns[0].answer,/확정했습니다/);
  assert.deepEqual(invalid.proposals,[]);assert.deepEqual(invalid.history,u.history);
});
