import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {randomInt} from 'node:crypto';
import {blank,consultPrepared} from '../agent/core.mjs';
import {bytes,hash,refine,reviewerBody,stageCall} from '../agent/expert-review.mjs';

const read=(folder,file)=>JSON.parse(readFileSync(join(folder,file),'utf8'));
const write=(folder,file,value)=>writeFileSync(join(folder,file),JSON.stringify(value,null,2),'utf8');
function educational(answer,receipt){
  const suffix='\n\n'+receipt;
  if(!answer.endsWith(suffix)) throw Error('처리 영수증 대조 실패');
  return answer.slice(0,-suffix.length);
}
async function load(run){
  const parent=dirname(run),plan=read(parent,'plan.json'),design=read(parent,'request.json');
  const baseline=read(parent,'baseline.json'),audit=read(run,'audit.json');
  if(audit.error || audit.apiStatus!=='completed' || audit.httpStatus!==200 || hash(design)!==plan.revisedHash ||
    audit.requestedHash!==plan.revisedHash || hash(baseline.body)!==plan.baselineHash || baseline.hash!==plan.baselineHash ||
    design.model!=='gpt-6.2-astra' || design.reasoning?.effort!=='high' || design.max_output_tokens!==8000 || audit.timeoutMs!==300000)
    throw Error('기존 시험 조건 또는 해시 불일치');
  const draft=JSON.parse(audit.outputText);
  if(draft.answer!==audit.modelAnswer || hash(draft.proposals)!==hash(audit.modelProposals)) throw Error('v0.7 원본 후보·답변 대조 실패');
  const c=JSON.parse(design.input).context,unit={...blank(c.unit),items:c.confirmed,proposals:[...c.pending,...(c.rejected??[])]};
  const prior=await consultPrepared(unit,c.request,{body:design,intent:c.intent,mode:c.intent.primary,trace:{}},async()=>({result:draft}));
  const t=prior.turns.at(-1);
  const answers={'v0.6':educational(baseline.answer,baseline.receipt),'v0.7':educational(t.answer,t.trace.receipt)};
  const rows=readFileSync(join(run,'blind.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  if(rows.length!==2 || new Set(audit.labels).size!==2 || rows.some((r,i)=>r.label!==i+1 || answers[audit.labels[i]]!==r.answer))
    throw Error('이전 블라인드 답변 대조 실패');
  const body=reviewerBody(design,draft);
  return {unit,body,answers,manifest:{source:run,designHash:hash(design),draftHash:hash(draft),reviewHash:hash(body),
    historicalAnswersHash:hash(answers),instructionHash:hash(body.instructions),designBytes:bytes(design),reviewBytes:bytes(body),
    references:JSON.parse(body.input).references.map(({file,hash})=>({file,hash})),
    historical:{'v0.6':{model:baseline.actualModel,usage:baseline.usage},'v0.7':{model:audit.actualModel,usage:audit.usage,ms:Date.parse(audit.ended)-Date.parse(audit.started)}}}};
}
async function main(){
  const [action,path,live,...extra]=process.argv.slice(2);
  if(!path || extra.length || !(action==='prepare' && !live || action==='run' && live==='--live')) throw Error('prepare 기존run폴더 / run 준비폴더 --live');
  const folder=resolve(path);
  if(action==='prepare'){
    const {body,manifest}=await load(folder);
    const out=mkdtempSync(join(dirname(folder),'expert-'));
    write(out,'plan.json',manifest);write(out,'request.json',body);
    console.log(out,manifest.designBytes,manifest.reviewBytes);return;
  }
  const saved=read(folder,'plan.json');
  const {unit,body,answers,manifest}=await load(saved.source);
  if(hash(saved)!==hash(manifest) || hash(read(folder,'request.json'))!==manifest.reviewHash) throw Error('준비 이후 자료가 달라졌습니다.');
  const out=mkdtempSync(join(folder,'run-'));console.log(out);
  const review={},audit={manifest,review};
  try{
    const next=await refine(unit,body,b=>stageCall(b,review,{timeoutMs:300000,progress:console.log}));
    const turn=next.turns.at(-1);
    answers['v0.8']=educational(turn.answer,turn.trace.receipt);
    const versions=Object.keys(answers);
    for(let i=versions.length-1;i>0;i--){const j=randomInt(i+1);[versions[i],versions[j]]=[versions[j],versions[i]];}
    audit.labels=versions;
    audit.identifyingText=versions.some(v=>/v0\.[678]|gpt-[\d.]+|전문 검토 에이전트/i.test(answers[v]));
    writeFileSync(join(out,'blind.jsonl'),versions.map((v,i)=>JSON.stringify({label:i+1,answer:answers[v]})).join('\n')+'\n');
  }catch(error){audit.error=error.message;throw error;}
  finally{write(out,'audit.json',audit);}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
