import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,cpSync,writeFileSync,rmSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepare,blank,consultPrepared} from '../agent/core.mjs';
import {withJudgment} from '../agent/judgment.mjs';

const options={condition:'C',selfReview:true};
const request=(q,u=blank('시험'))=>prepare(u,q,{...options,judgment:true});
for(const [question,areas] of [
  ['핵심 아이디어와 일반화 문장을 제안해 줘',['A','B']],
  ['단원 탐구질문과 차시의 흐름을 설계해 줘',['C']],
  ['평가에서 전이와 성찰을 살펴보고 싶어',['D']],
  ['일반화에 맞는 탐구 경험과 전이 과제를 함께 설계해 줘',['A','B','C','D']],
  ['등록 자료를 살펴봐 줘',[]],
]){
  test('판단 영역 · '+question,()=>{
    const p=request(question),input=JSON.parse(p.body.input);
    assert.deepEqual(p.trace.judgment.areas,areas);
    assert.equal(p.trace.judgment.files.length,areas.length+1);
    assert.equal(input.references.filter(s=>s.file.startsWith('knowledge/')).length,10);
    assert.equal(new Set(p.trace.judgment.ids).size,p.trace.judgment.ids.length);
    assert.doesNotMatch(p.body.input,/judgment_cases|evaluation\/|manifest\.json|이미지 근거|잠정 성공 기준|국어 방언 — 5학년 10차시/);
    assert.ok(input.references.every(s=>/^(?:knowledge|cases|judgment)\//.test(s.file)));
    assert.doesNotMatch(prepare(blank('시험'),question,options).body.input,/judgment\//);
    if(areas.length===4)assert.deepEqual(p.trace.judgment.files.find(f=>f.file.includes('A_')).ids,['J01','J04']);
  });
}
test('직전 요청 참조 · 판단 자료 누락 또는 변조 시 전송 전 실패',t=>{
  const unit=blank('시험');unit.turns.push({mode:'컨설팅',request:'전이 과제를 설계해 줘',answer:'검토 의견'});
  assert.deepEqual(request('앞서 이야기한 것을 다듬어 줘',unit).trace.judgment.areas,['D']);
  const dir=mkdtempSync(join(tmpdir(),'judgment-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  cpSync(new URL('../agent/revisions/v0.9/',import.meta.url),dir,{recursive:true});
  const file=join(dir,'judgment','00_공통.md'),base=pathToFileURL(dir+sep);
  const body=prepare(unit,'개념렌즈를 제안해 줘',options).body;
  writeFileSync(file,'수정됨');assert.throws(()=>withJudgment(body,base),/해시/);
  unlinkSync(file);assert.throws(()=>withJudgment(body,base),/00_공통/);
});
test('판단 ID는 교육 답변에서 제외하고 실제 원문은 감사 기록에 유지',async()=>{
  const u=blank('시험'),q='G2를 정교화해 줘',p=request(q);
  const result={answer:'[J01] 중심 관계를 비교해 보세요.',proposals:[]};
  const next=await consultPrepared(u,q,p,async()=>({result}));
  assert.doesNotMatch(next.turns[0].answer,/J01/);
  assert.match(next.turns[0].trace.modelAnswer,/J01/);
});
