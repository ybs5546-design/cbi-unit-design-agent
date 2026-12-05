// Offline only. Use the exported audit as input; never open a writable unit store.
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
process.env.OPENAI_MODEL='gpt-6.2-astra';
globalThis.fetch=()=>{throw Error('재생 중 네트워크 요청 금지');};
const {prepare,blank}=await import('../agent/core.mjs');
const {viewTurn}=await import('../agent/design-review.mjs');
const path=resolve(process.argv[2]),dest=mkdtempSync(join(resolve('.cbi-local'),'v010-replay-'));
const raw=readFileSync(path),{unit,events}=JSON.parse(raw),sha=x=>createHash('sha256').update(x).digest('hex');
const bytes=x=>Buffer.byteLength(typeof x==='string'?x:JSON.stringify(x));
function measure(body){
  const {context,references}=JSON.parse(body.input);
  return {bytes:bytes(JSON.stringify(body)),sha256:sha(JSON.stringify(body)),instructions:bytes(body.instructions),
    context:Object.fromEntries(Object.entries(context).map(([k,v])=>[k,bytes(v)])),
    references:references.map(r=>({file:r.file,bytes:bytes(r.content),hash:r.hash})),sourceCodes:context.officialSources.map(s=>s.code)};
}
const rows=[];
for(const [i,t] of unit.turns.entries()){
  const body=events.filter(e=>e.kind==='전송 준비').map(e=>e.detail.body).find(b=>sha(JSON.stringify(b))===t.trace.payloadHash);
  assert.ok(body,'전송 원본 해시 · '+(i+1));
  const c=JSON.parse(body.input).context;
  const frozen={...blank(c.unit),meta:c.meta,teacherSources:c.teacherSources,items:c.confirmed,notes:c.teacherNotes??[],
    proposals:[...c.pending,...(c.rejected??[])],turns:unit.turns.slice(0,i)};
  const settings={engine:'v0.10',condition:'C',judgment:true,selfReview:true,maxOutputTokens:body.max_output_tokens,effort:body.reasoning.effort,
    curriculum:{...c.curriculumLookup,records:c.officialSources},readings:c.attachmentReadings};
  const one=prepare(frozen,c.request,settings),two=prepare(frozen,c.request,{...settings,judgmentVersion:'1.2'});
  function stripped(b){const input=JSON.parse(b.input);return {...b,input:{...input,references:input.references.filter(s=>!s.file.startsWith('judgment/'))}};}
  assert.deepEqual(stripped(one.body),stripped(two.body));
  const after=JSON.parse(one.body.input);
  assert.deepEqual(after.context.confirmed,c.confirmed);
  assert.deepEqual(after.context.teacherSources,c.teacherSources);
  assert.deepEqual(after.context.teacherNotes??[],c.teacherNotes??[]);
  assert.deepEqual(after.context.officialSources.map(r=>r.code).sort(),c.officialSources.filter(s=>s.title.split(' · ')[0]===c.unit).map(s=>s.code).sort());
  let replay;
  if(t.trace.withheld){
    const displayed=await viewTurn(unit,i+1,events,true);
    replay={identical:displayed.endsWith(t.trace.modelAnswer),original:t.trace.modelAnswer,displayed};
    assert.ok(replay.identical,'본문 재생 · '+(i+1));
  }
  rows.push({turn:i+1,old:measure(body),new:measure(one.body),alternate:measure(two.body),intent:one.intent,mode:one.mode,
    oldIntent:c.intent,modelProposalCount:t.trace.modelProposals.length,areas:one.trace.judgment.areas,ids:two.trace.judgment.ids,replay});
}
assert.equal(sha(raw),sha(readFileSync(path)));
writeFileSync(join(dest,'comparison.json'),JSON.stringify({exportHash:sha(raw),rows},null,2));
console.log(dest);
console.table(rows.map(r=>({turn:r.turn,mode:r.mode,edits:r.intent.editKeys.join(','),review:r.intent.reviewOnly,old:r.old.bytes,new:r.new.bytes,replay:r.replay?.identical})));
