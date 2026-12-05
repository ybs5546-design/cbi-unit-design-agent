import assert from 'node:assert/strict';
import {createHash,randomInt} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

const [action,folder,approval]=process.argv.slice(2);
if(!folder || !['prepare','run','mock','mock-failure'].includes(action))throw Error('prepare | run | mock | mock-failure 시험폴더');
const dir=resolve(folder),audit=join(dir,'technical_audit');
process.env.CBI_DATA_DIR=join(dir,'isolated-data');
assert.ok(!existsSync(join(process.env.CBI_DATA_DIR,'curriculum.json')));
process.env.CBI_PACKAGE='cbi-agent-v1/cbi-agent-v1';
process.env.OPENAI_MODEL='gpt-6.2-astra';
if(action!=='run')await import('./offline-only.mjs');
const {blank,prepare,consultPrepared,callModel,configuredTimeoutMs}=await import('../agent/core.mjs');
const hash=b=>createHash('sha256').update(b).digest('hex');
const dump=(p,x)=>writeFileSync(p,JSON.stringify(x,null,2),{flag:'wx'});
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const conditions=['A','B','C'];
function shuffle(values){
  const a=[...values];
  for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
const inputs=['01_단원설계자료.md','02_검토대상_평가설계안.md','03_공통_시험요청문.txt'];
const raw=inputs.map(n=>readFileSync(join(dir,'agent_input',n)));
const [source,assessment,question]=raw.map(b=>new TextDecoder('utf-8',{fatal:true}).decode(b));
const standard=read(join(dir,'mcp-standard.json'));
const code='[6사02-02]';
assert.ok(standard.code===code && standard.subjectKorean==='사회' && standard.gradeBand==='5-6' &&
  standard.verificationStatus==='official-source-checked' && standard.sourceRefs.length && standard.officialText);
assert.ok(source.replace(/\s/g,'').includes(standard.officialText.replace(/\s/g,'')));
const curriculum={status:'고정 MCP 상세 조회',records:[{provider:'curriculum-kr',subject:'사회',gradeBand:'5-6',code,
  title:standard.domainKorean,text:standard.officialText,sourceRefs:standard.sourceRefs,location:standard.sourceLocator,
  verificationStatus:standard.verificationStatus}]};
const initial=blank('우리나라의 인구 분포');
initial.meta={subject:'사회',grade:'5~6학년군'};
initial.teacherSources=[source,assessment].map((text,i)=>({kind:'교사 제공 발췌 · 시험용 재구성 · 미대조',title:inputs[i],text}));
const keys=['개념렌즈','관련개념','핵심아이디어','G1','G2','G3',...Array.from({length:7},(_,i)=>'Q'+(i+1))];
for(const m of source.matchAll(/^- (개념렌즈|관련 개념|핵심아이디어|G[1-3]): (.+)$|^(Q[1-7])\. (.+)$/gm)){
  const key=(m[1]??m[3]).replace(' ','');assert.ok(!initial.items[key]);
  initial.items[key]={text:(m[2]??m[4]).trimEnd(),links:[],version:1};
}
assert.deepEqual(Object.keys(initial.items),keys);
const prepared={};
for(const id of conditions){
  const engine=id==='A'?'v0.9':'v0.10',judgmentVersion=id==='C'?'1.2':'1.1';
  const p=prepare(structuredClone(initial),question,{engine,judgmentVersion,condition:'C',judgment:true,selfReview:true,
    excludeCases:true,effort:'high',maxOutputTokens:8000,curriculum});
  const input=JSON.parse(p.body.input);
  assert.ok(input.references.every(s=>/^(knowledge|judgment)\//.test(s.file)));
  assert.equal(input.references.filter(s=>s.file.startsWith('knowledge/')).length,10);
  assert.deepEqual(input.context.officialSources,curriculum.records);
  assert.deepEqual(input.context.confirmed,initial.items);assert.deepEqual(input.context.teacherSources,initial.teacherSources);
  assert.equal(input.context.request,question);assert.equal(p.intent.ambiguous,false);assert.equal(p.intent.needsDecision,false);
  prepared[id]=p;
}
function strip(body,allJudgment){
  const i=JSON.parse(body.input);
  i.references=i.references.filter(s=>!s.file.startsWith('judgment/'));
  return allJudgment?{...body,input:i}:i.references;
}
assert.deepEqual(strip(prepared.A.body,false),strip(prepared.B.body,false));
assert.deepEqual(strip(prepared.B.body,true),strip(prepared.C.body,true));
for(const id of ['B','C'])for(const key of id==='B'?['J12','J15']:['J12','J15','J16','J17','J18'])
  assert.ok(prepared[id].trace.judgment.ids.includes(key),id+' 누락 '+key);
const planPath=join(audit,'plan.json');
const spec={sourceHashes:Object.fromEntries(inputs.map((n,i)=>[n,hash(raw[i])])),snapshot:hash(readFileSync(join(dir,'mcp-standard.json'))),
  stateHash:hash(JSON.stringify(initial)),bodies:Object.fromEntries(conditions.map(id=>[id,prepared[id].trace.payloadHash])),
  timeoutMs:configuredTimeoutMs('CBI_DESIGN_TIMEOUT_SECONDS'),runnerHash:hash(readFileSync(new URL(import.meta.url)))};
if(action==='prepare'){
  mkdirSync(audit);
  for(const id of conditions){
    mkdirSync(join(dir,id));dump(join(dir,id,'initial.json'),initial);
    dump(join(audit,id+'-request.json'),prepared[id].body);
    const p=prepared[id];dump(join(audit,id+'-selection.json'),{engine:id==='A'?'v0.9':'v0.10',scope:p.intent,mode:p.mode,judgment:p.trace.judgment,
      sources:p.trace.sources.map(({file,hash,content})=>({file,hash,bytes:Buffer.byteLength(content)})),bytes:Buffer.byteLength(JSON.stringify(p.body))});
  }
  dump(planPath,{spec,order:shuffle(conditions)});
  // The blind labels are drawn independently of execution order, before any response exists.
  const labels=shuffle(['X','Y','Z']);dump(join(audit,'mapping.json'),Object.fromEntries(conditions.map((id,i)=>[id,labels[i]])));
  console.log('무료 준비 완료');process.exit(0);
}
const plan=read(planPath),mappingFile=join(audit,'mapping.json'),mapping=read(mappingFile);
const seal=hash(Buffer.concat([readFileSync(planPath),readFileSync(mappingFile)]));
assert.deepEqual(spec,plan.spec);assert.deepEqual([...plan.order].sort(),conditions);
assert.deepEqual(Object.values(mapping).sort(),['X','Y','Z']);
for(const id of conditions){
  assert.deepEqual(read(join(dir,id,'initial.json')),initial);
  assert.deepEqual(read(join(audit,id+'-request.json')),prepared[id].body);
}
const live=action==='run';
if(live && (approval!==seal || !process.env.OPENAI_API_KEY))throw Error('승인된 계획 해시 및 로컬 키를 확인하세요.');
const out=live?audit:join(dir,action);if(!live)mkdirSync(out,{recursive:true});
dump(join(out,'started.json'),{seal,at:new Date().toISOString(),max:3});
let count=0;const anonymous={};
for(const id of plan.order){
  const p=prepared[id],obs={},start=Date.now(),stages=[];
  try{
    const next=await consultPrepared(structuredClone(initial),question,p,async body=>{
      assert.deepEqual(body,p.body);assert.ok(++count<=3);
      dump(join(out,id+'-started.json'),{hash:spec.bodies[id],count});
      if(live)return callModel(body,data=>Object.assign(obs,data),{timeoutMs:spec.timeoutMs,progress:(stage,details)=>stages.push({stage,details})});
      if(action==='mock-failure')throw Error('모의 429');
      const result={answer:'모의 검토 · J12',proposals:[]};
      Object.assign(obs,{modelAnswer:result.answer,modelProposals:[],outputText:JSON.stringify(result)});
      return {result,actualModel:'mock'};
    });
    assert.deepEqual(next.items,initial.items);
    const turn=next.turns.at(-1);
    const maskLog=[];
    const mask=s=>s.replace(/\bv(?:0\.(?:9|10)|1\.[12])\b|\bJ\d{2}\b|gpt-6\.2-astra|조건\s*[ABC](?=\s|[에서은는의·.,]|$)/gi,x=>{maskLog.push(x);return '〔식별 정보〕';});
    const additions=obs.modelProposals.flatMap(proposal=>{
      if(!proposal || typeof proposal.text!=='string')return [];
      const values=[proposal.text,...Object.values(proposal.details??{}).filter(v=>typeof v==='string')];
      return values.filter(v=>v && !obs.modelAnswer.includes(v));
    });
    anonymous[mapping[id]]=mask(obs.modelAnswer+(additions.length?'\n\n별도 제안 문안\n'+additions.join('\n'):''));
    dump(join(out,id+'-result.json'),{obs,stages,elapsedMs:Date.now()-start,trace:turn.trace,candidates:next.proposals,
      confirmedHash:hash(JSON.stringify(next.items)),maskLog,usage:obs.usage??null});
    if(live)dump(join(dir,id,'result-state.json'),next);
  }catch(e){
    dump(join(out,id+'-failure.json'),{obs,stages,count,elapsedMs:Date.now()-start,error:e.message});
    throw e;
  }
}
assert.equal(count,3);
const blind=join(live?dir:out,'blind');mkdirSync(blind);
for(const label of ['X','Y','Z'])writeFileSync(join(blind,label+'.md'),anonymous[label],{flag:'wx'});
execFileSync('tar.exe',['-acf','../blind_responses.zip','X.md','Y.md','Z.md'],{cwd:blind});
console.log(live?'시험 종료':'모의 처리 완료',count);
