import {readFileSync,writeFileSync,mkdtempSync,existsSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomInt,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
process.env.OPENAI_MODEL='gpt-6.2-astra';
process.env.CBI_PACKAGE='cbi-agent-v1/cbi-agent-v1';
process.env.CBI_DATA_DIR=resolve(process.env.CBI_DATA_DIR||'.cbi-local','design');
const {Attachments}=await import('../agent/attachments.mjs');
const {curriculumForTurn}=await import('../agent/curriculum-mcp.mjs');
const {hash,reviewerBody,stageCall,refine}=await import('../agent/expert-review.mjs');
const {withJudgment}=await import('../agent/judgment.mjs');
const {prepare,consultPrepared,blank,configuredTimeoutMs}=await import('../agent/core.mjs');
const read=(dir,name)=>JSON.parse(readFileSync(join(dir,name),'utf8'));
const save=(dir,name,value)=>writeFileSync(join(dir,name),JSON.stringify(value,null,2),{flag:'wx'});
export async function prepareTrial(name,path){
  const compact=name.replace(/\s/g,'');
  if(['우리나라의인구분포','전기의이용','기후변화','생태계','자원과에너지','방언'].some(title=>compact.includes(title)))
    throw Error('개발에 사용한 여섯 사례와 구별되는 새 단원을 선택하세요.');
  const question=readFileSync(path,'utf8').replace(/^\uFEFF/,'').trim();
  if(!question || question.length>12000)throw Error('교사 요청은 1~12000자입니다.');
  const db=new DatabaseSync(join(process.env.CBI_DATA_DIR,'units.sqlite'),{readOnly:true});
  let unit,readings;
  try{
    db.exec('BEGIN');
    const row=db.prepare('SELECT data FROM units WHERE name=?').get(name);
    if(!row)throw Error('등록된 단원명을 확인하세요.');
    unit=JSON.parse(row.data);
    if(unit.turns.length || Object.keys(unit.items).length || unit.proposals.length || unit.notes?.length)
      throw Error('독립 최초 설계에는 기존 답변·설계 결정·메모가 없는 시험 단원을 사용하세요.');
    readings=new Attachments({db}).context(name,question);
  }finally{db.close();}
  const curriculum=await curriculumForTurn(unit,question);
  const a=prepare(unit,question,{curriculum,readings,effort:'high',maxOutputTokens:8000,condition:'C',selfReview:true});
  if(a.intent.ambiguous || a.intent.needsDecision)throw Error('설계 요청 범위를 확인하세요.');
  const b=withJudgment(a.body);
  if(Buffer.byteLength(JSON.stringify(b.body))>220000)throw Error('판단 지식 적용 요청 용량 초과');
  const dir=mkdtempSync(join(process.env.CBI_DATA_DIR,'judgment-trial-'));
  save(dir,'A.json',a.body);save(dir,'B.json',b.body);
  save(dir,'plan.json',{A:hash(a.body),B:hash(b.body),judgment:b.trace,timeoutMs:configuredTimeoutMs('CBI_DESIGN_TIMEOUT_SECONDS')});
  console.log(dir);
}

export async function runTrial(dir){
  const plan=read(dir,'plan.json'),a=read(dir,'A.json'),b=read(dir,'B.json');
  if(hash(a)!==plan.A || hash(b)!==plan.B || hash(withJudgment(a).body)!==plan.B)
    throw Error('고정 요청 또는 판단 지식이 준비 이후 변경되었습니다.');
  if(!process.env.OPENAI_API_KEY)throw Error('API 키 설정을 확인하세요.');
  save(dir,'started.json',{started:new Date().toISOString()}); // exclusive across processes
  const answers={},stages={},audit={plan,stages,calls:0};
  let draft;
  try{
    for(const label of ['A','B','C']){
      const body=label==='C'?reviewerBody(b,draft):label==='B'?b:a;
      if(label==='C')save(dir,'C.json',body);
      const record=stages[label]={};
      const provider=request=>{
        audit.calls++;
        return stageCall(request,record,{timeoutMs:plan.timeoutMs,progress:console.log});
      };
      answers[label]=await validateStage(label,body,record,provider);
      if(label==='B')draft=JSON.parse(record.outputText);
      save(dir,label+'-result.json',{answer:answers[label],record});
    }
    publishBlind(dir,answers,audit);
  }catch(error){audit.error=error.message;throw error;}
  finally{save(dir,'audit.json',audit);}
}
function publishBlind(dir,answers,audit){
    const order=['A','B','C'];
    for(let i=2;i>0;i--){const j=randomInt(i+1);[order[i],order[j]]=[order[j],order[i]];}
    audit.labels=order;
    if(order.some(k=>/v0\.[6789]|gpt-6\.2|\bJ\d\d\b/i.test(answers[k])))throw Error('조건 식별 표현 발견 · 블라인드 출력 보류');
    writeFileSync(join(dir,'blind.jsonl'),order.map((k,i)=>JSON.stringify({label:i+1,answer:answers[k]})).join('\n')+'\n',{flag:'wx'});
}
async function validateStage(label,body,record,provider){
  const {context}=JSON.parse(body.input);
  const unit={...blank(context.unit),items:context.confirmed,proposals:context.pending};
  try{
    const next=label==='C'?await refine(unit,body,provider):await consultPrepared(unit,context.request,
      {body,intent:context.intent,mode:context.intent.primary,trace:{}},provider);
    const t=next.turns.at(-1);
    record.validation=t.trace.validation;
    if(t.trace.withheld)throw Error('본문 검증 보류 · '+label+' · '+JSON.stringify(t.trace.validation));
    Object.assign(record,{stage:label==='C'?'전문 검토':'설계',effort:body.reasoning.effort,
      receipt:t.trace.receipt,blocked:t.trace.blocked});
    return t.answer.slice(0,-('\n\n'+t.trace.receipt).length);
  }catch(error){
    record.failure={condition:label,phase:record.apiStatus==='completed'?'응답 검증':'요청 또는 전송',reason:error.message};
    throw error;
  }
}

const originalFiles=['started.json','A.json','B.json','A-result.json','plan.json','audit.json'];
function fingerprints(dir){
  return Object.fromEntries(originalFiles.map(name=>[name,createHash('sha256').update(readFileSync(join(dir,name))).digest('hex')]));
}
function same(left,right,description){
  if(hash(left)!==hash(right))throw Error(description+' 불일치');
}
function persistVerified(dir,name,value){
  if(existsSync(join(dir,name)))same(read(dir,name),value,name);
  else save(dir,name,value);
}

async function replay(dir,backup){
  const source=realpathSync(backup);
  if(realpathSync(dir)===source)throw Error('별도 원본 백업 폴더가 필요합니다.');
  const original=fingerprints(dir);
  same(original,fingerprints(source),'원본 백업 파일');
  const audit=read(dir,'audit.json'),plan=read(dir,'plan.json'),a=read(dir,'A.json'),b=read(dir,'B.json');
  same(plan,audit.plan,'감사 계획');
  same(hash(a),plan.A,'A 요청 해시');
  same(hash(b),plan.B,'B 요청 해시');
  same(hash(withJudgment(a).body),plan.B,'A/B 입력 및 권한');
  if(audit.calls!==2 || audit.stages.C || !/^본문 검증 보류 · B/.test(audit.error) ||
     a.model!=='gpt-6.2-astra' || a.reasoning?.effort!=='high' || a.max_output_tokens!==8000 ||
     !Number.isInteger(plan.timeoutMs) || plan.timeoutMs<1000 || plan.timeoutMs>600000)
    throw Error('C 미호출 또는 원래 시험 조건을 확인할 수 없습니다.');
  const results={},responseHashes={};
  for(const [label,body] of Object.entries({A:a,B:b})){
    const r=audit.stages[label];
    if(r?.requestHash!==plan[label] || r.model!==body.model || r.actualModel!==body.model ||
       r.timeoutMs!==plan.timeoutMs || r.requestBytes!==Buffer.byteLength(JSON.stringify(body)) ||
       r.httpStatus!==200 || r.apiStatus!=='completed' || r.refusal || r.reason)
      throw Error(label+' 원본 모델·요청·완료 상태 불일치');
    const result=JSON.parse(r.outputText);
    same(result.answer,r.modelAnswer,label+' 원본 본문');
    same(result.proposals,r.modelProposals,label+' 원본 후보');
    const checked={...r};
    const answer=await validateStage(label,body,checked,async()=>({result,actualModel:r.actualModel,usage:r.usage}));
    same(answer,result.answer,label+' 원문 무변경 표시');
    results[label]={answer,record:checked};
    responseHashes[label]=hash(result);
  }
  const saved=read(dir,'A-result.json');
  same(saved.answer,results.A.answer,'A 저장 본문');
  same(saved.record,audit.stages.A,'A 저장 감사기록');
  const body=reviewerBody(b,JSON.parse(audit.stages.B.outputText));
  return {audit,plan,body,results,proof:{backup:source,original,responseHashes,reviewHash:hash(body),
    recoveredBHash:hash(results.B),validation:results.B.record.validation,previousFailure:audit.error,additionalCalls:0}};
}

async function recover(dir,backup){
  const {results,proof}=await replay(dir,backup);
  persistVerified(dir,'recovery.json',proof);
  persistVerified(dir,'B-result.json',results.B);
  console.log('무료 원문 재검증 완료 · B-result.json · 추가 생성 0회');
}

async function resume(dir){
  for(const name of ['C.json','C-started.json','C-result.json','blind.jsonl','resume-audit.json']){
    if(existsSync(join(dir,name)))throw Error('C 실행 흔적이 있어 추가 호출을 중단합니다 · '+name);
  }
  const saved=read(dir,'recovery.json');
  const {audit,plan,body,results,proof}=await replay(dir,saved.backup);
  same(saved,proof,'복구 검증 기록');
  same(read(dir,'B-result.json'),results.B,'복구된 B 결과');
  if(!process.env.OPENAI_API_KEY)throw Error('API 키 설정을 확인하세요.');
  save(dir,'C-started.json',{started:new Date().toISOString(),requestHash:hash(body)});
  const review={},final={plan,previousError:audit.error,recovery:proof,stages:{...audit.stages,C:review},calls:audit.calls,additionalCalls:0};
  try{
    save(dir,'C.json',body);
    const answer=await validateStage('C',body,review,request=>{
      final.calls++;final.additionalCalls++;
      return stageCall(request,review,{timeoutMs:plan.timeoutMs,progress:console.log});
    });
    save(dir,'C-result.json',{answer,record:review});
    publishBlind(dir,{A:results.A.answer,B:results.B.answer,C:answer},final);
  }catch(error){final.error=error.message;throw error;}
  finally{save(dir,'resume-audit.json',final);}
}
const [action,path,arg,...extra]=process.argv.slice(2);
try{
  if(!path || !arg || extra.length)throw Error('prepare 단원명 요청파일 / run 폴더 --live / recover 폴더 원본백업 / resume 폴더 --live');
  if(action==='prepare')await prepareTrial(path,arg);
  else if(action==='run' && arg==='--live')await runTrial(resolve(path));
  else if(action==='recover')await recover(resolve(path),resolve(arg));
  else if(action==='resume' && arg==='--live')await resume(resolve(path));
  else throw Error('실행 옵션을 확인하세요.');
}catch(error){console.error(error.message);process.exitCode=1;}
