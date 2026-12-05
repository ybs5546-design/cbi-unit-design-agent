import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {blank,callModel,configuredTimeoutMs,prepare,consultPrepared,proposalStatus} from './core.mjs';
import {hash,reviewerBody,refine,stageCall} from './expert-review.mjs';
import {curriculumForTurn} from './curriculum-mcp.mjs';

// Persist evidence independently of a later provider failure or an interrupted generation.
export async function unitEvidence(store,name,rev,unit,question,signal,log,stable=false){
  const curriculum=await curriculumForTurn(unit,question,signal,log,stable);
  if(curriculum.scope && curriculum.reason!=='단원 근거 재사용'){
    const updated={...unit,curriculumEvidence:curriculum};
    store.save(name,rev,updated,{kind:'단원 교육과정 근거 저장',detail:{reason:curriculum.reason,codes:curriculum.records.map(s=>s.code)}});
    return {unit:updated,rev:rev+1,curriculum};
  }
  return {unit,rev,curriculum};
}
export async function designTurn(store,name,rev,unit,question,options,input){
  if(options.expert) return expertTurn(store,name,rev,unit,question,options,input);
  const attempt=randomUUID(), started=Date.now(), controller=new AbortController();
  const interrupt=()=>controller.abort(new Error('교사가 요청을 중단했습니다.'));
  input.on('SIGINT',interrupt);
  process.on('SIGINT',interrupt);
  const observed={};
  const log=(kind,detail)=>store.event(name,kind,{attempt,revision:rev,...detail});
  try{
    log('교사 질문',{question});
    const evidence=await unitEvidence(store,name,rev,unit,question,controller.signal,log,options.engine==='v0.10');
    ({unit,rev}=evidence);
    const {curriculum}=evidence;
    log('교육과정 근거 조회',curriculum);
    console.log('교육과정 · '+curriculum.status+' · '+curriculum.records.map(s=>s.code).join(' '));
    if(!question.trim() || question.length>12000)throw Error('요청은 1~12000자로 입력하세요.');
    const prepared=prepare(unit,question,{...options,curriculum});
    if(prepared.trace.judgment)log('판단 지식 선택',{stage:'설계',judgment:prepared.trace.judgment,requestHash:prepared.trace.payloadHash});
    const next=await consultPrepared(unit,question,prepared,body=>{
      const timeoutMs=configuredTimeoutMs('CBI_DESIGN_TIMEOUT_SECONDS');
      const transport={timeoutMs,requestBytes:Buffer.byteLength(JSON.stringify(body))};
      if(options.readings?.length){
        const auditInput=JSON.parse(body.input);
        auditInput.context.attachmentReadings=options.readings.map(({id,analyzedAt})=>({id,analyzedAt}));
        log('전송 준비',{...transport,body:{...body,input:JSON.stringify(auditInput)},attachmentContentsOmitted:true});
      }else log('전송 준비',{...transport,body});
      return callModel(body,data=>Object.assign(observed,data),{timeoutMs,signal:controller.signal,progress:(stage,details)=>{
        log(stage,details);console.log(stage);
      }});
    });
    const turn=next.turns.at(-1);
    store.save(name,rev,next,{kind:'응답 저장',detail:{attempt,answer:turn.answer,observed,
      elapsedMs:Date.now()-started,blocked:turn.trace.blocked,registered:next.proposals.slice(unit.proposals.length)}});
    return next;
  }catch(error){
    log('회차 실패',{error:error.message,observed,elapsedMs:Date.now()-started});
    throw error;
  }finally{
    input.removeListener('SIGINT',interrupt);
    process.removeListener('SIGINT',interrupt);
  }
}

export function savedDraft(store,name,id){
  const event=store.events(name).find(e=>e.kind==='미검토 초안' && e.detail.id===id);
  if(!event) throw Error('현재 단원에서 해당 초안을 찾을 수 없습니다.');
  return event.detail;
}

// Read-only recovery also works with failure events created before this command existed.
export async function recoverAnswer(events,id){
  const event=events.find(e=>e.id===id && ['회차 실패','전문 설계 회차 실패'].includes(e.kind));
  const fail=event?.detail;
  if(!fail || !/^(제안 형식 오류|응답 형식 오류|검토 결과의 본문·후보)/.test(fail.error))
    throw Error('해당 단원의 후보 검증 실패 기록 번호를 확인하세요.');
  const obs=fail.observed??(fail.stage==='검토'?fail.review:fail.design);
  const stage=fail.observed?undefined:fail.stage==='검토'?'전문 검토':'설계';
  const request=events.find(e=>e.detail.attempt===fail.attempt &&
    ['전송 준비','전문 설계 전송 준비'].includes(e.kind) && e.detail.stage===stage)?.detail.body;
  if(!request || obs?.httpStatus!==200 || obs.apiStatus!=='completed' || obs.refusal ||
    typeof obs.modelAnswer!=='string' || !obs.modelAnswer.trim() ||
    (process.env.OPENAI_API_KEY && obs.modelAnswer.includes(process.env.OPENAI_API_KEY)) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]|\b(?:sk-[\w-]{18,}|ghp_[\w]{20,})/.test(obs.modelAnswer))
    throw Error('완료 상태와 열람 가능한 본문을 확인할 수 없습니다.');
  const c=JSON.parse(request.input).context;
  const draft=await consultPrepared({...blank(c.unit),items:c.confirmed},c.request,
    {body:request,intent:c.intent,mode:c.intent.primary,trace:{}},
    async()=>({result:{answer:obs.modelAnswer,proposals:[]}}));
  const t=draft.turns[0];
  if(t.trace.withheld || t.trace.internalTermsDetected) throw Error('상태 변경 주장 또는 내부 처리 표현이 있어 본문 열람을 보류합니다.');
  return '미검증 본문 · 실패 기록 #'+id+' · 성공 대화 및 후보 등록 없음\n\n'+obs.modelAnswer;
}

async function expertTurn(store,name,rev,unit,question,options,input){
  const id=options.retry?.id??randomUUID(),attempt=randomUUID(),controller=new AbortController();
  const interrupt=()=>controller.abort(new Error('교사가 중단했습니다.'));
  const log=(kind,data)=>store.event(name,kind,{attempt,id,revision:rev,...data});
  const recordRequest=(stage,body)=>{
    const inputData=JSON.parse(body.input);
    if(inputData.context.attachmentReadings)
      inputData.context.attachmentReadings=inputData.context.attachmentReadings.map(({id,analyzedAt})=>({id,analyzedAt}));
    log('전문 설계 전송 준비',{stage,hash:hash(body),body:{...body,input:JSON.stringify(inputData)}});
  };
  const timeoutMs=configuredTimeoutMs('CBI_DESIGN_TIMEOUT_SECONDS');
  const transport=stage=>({timeoutMs,signal:controller.signal,progress:(message,details)=>{
    console.log(stage+' · '+message);log(message,{stage,...details});
  }});
  let draft=options.retry?.draft,checkpointed=!!draft;
  const design=options.retry?.design??{},review={};
  input.on('SIGINT',interrupt);process.on('SIGINT',interrupt);
  try{
    let curriculum=options.retry?.curriculum;
    if(options.retry){
      if(options.retry.revision!==rev) throw Error('초안 이후 단원이 변경되었습니다.');
    }else{
      log('교사 질문',{question});
      const evidence=await unitEvidence(store,name,rev,unit,question,controller.signal,log,options.engine==='v0.10');
      ({rev,unit,curriculum}=evidence);
    }
    const prepared=prepare(unit,question,{...options,curriculum});
    if(prepared.trace.judgment)log('판단 지식 선택',{stage:options.retry?'검토 재개':'설계 및 검토',judgment:prepared.trace.judgment,requestHash:prepared.trace.payloadHash});
    if(question.length>12000) throw Error('요청은 12000자까지 입력하세요.');
    if(draft && hash(prepared.body)!==design.requestHash) throw Error('요청 범위·자료·설정이 초안 생성 때와 다릅니다.');
    if(!draft){
      // Validate on a clone; the intermediate turn and proposals never enter units.
      await consultPrepared(unit,question,prepared,async body=>{
        recordRequest('설계',body);
        const out=await stageCall(body,design,transport('설계'));
        draft=out.result;return out;
      });
      log('미검토 초안',{question,curriculum,design,draft});checkpointed=true;
    }
    const body=reviewerBody(prepared.body,draft);
    recordRequest('전문 검토',body);
    const next=await refine(unit,body,b=>stageCall(b,review,transport('전문 검토')),prepared.trace);
    const turn=next.turns.at(-1);
    turn.trace.stages={design:{ms:design.ms,usage:design.usage,requestHash:design.requestHash},review:{ms:review.ms,usage:review.usage,requestHash:review.requestHash}};
    if(options.judgment) Object.assign(turn.trace,{stage:'전문 검토',calls:options.retry?1:2,
      stages:{design:{...turn.trace.stages.design,actualModel:design.actualModel},review:{...turn.trace.stages.review,actualModel:review.actualModel}}});
    store.save(name,rev,next,{kind:'전문 검토 저장',detail:{id,attempt,review,stages:turn.trace.stages}});
    return next;
  }catch(error){
    log('전문 설계 회차 실패',{stage:checkpointed?'검토':'설계',design,review,error:error.message});
    throw Error((checkpointed?'설계 초안 보존 · 검토 미반영 · /review-retry '+id+' · ':'설계 미완료 · ')+error.message);
  }finally{input.removeListener('SIGINT',interrupt);process.removeListener('SIGINT',interrupt);}
}

export function designSummary(unit){
  const lines=['# '+unit.title,'',Object.values(unit.meta).join(' · '),'','## 교사 확정안',''];
  for(const [key,item] of Object.entries(unit.items)) lines.push('- '+key+' · '+item.text);
  if(!Object.keys(unit.items).length) lines.push('확정된 항목 없음');
  lines.push('','## 제안과 처리 상태','');
  for(const p of unit.proposals) lines.push('- #'+p.id+' '+p.key+' ['+proposalStatus(unit,p)+'] '+p.text);
  if(!unit.proposals.length) lines.push('등록된 후보 없음');
  lines.push('','## 교사가 기록한 판단 근거·쟁점','');
  for(const n of unit.notes??[]) lines.push('- '+n.text);
  lines.push('','## 등록한 자료','');
  for(const s of unit.teacherSources) lines.push('- '+s.title+' · '+s.kind);
  return lines.join('\n');
}
export function exportDesign(store,unit,kind){
  const dir=mkdtempSync(join(store.folder,'review-'));
  if(kind==='final'){
    const lines=['# '+unit.title,'','## 교사 확정 단원 설계'];
    for(const [key,item] of Object.entries(unit.items)){
      lines.push('','### '+key,item.text,...Object.entries(item.details??{}).map(([k,v])=>'- '+k+' · '+v));
      if(item.links.length)lines.push('연결 · '+item.links.join(', '));
    }
    for(const [prefix,label] of [['L','차시'],['E','평가·전이']])if(!Object.keys(unit.items).some(k=>new RegExp('^'+prefix+'\\d+$').test(k)))lines.push('',label+' · 확정된 항목 없음');
    lines.push('','## 자료 확인 상태',...unit.teacherSources.map(s=>'- '+s.title+' · '+s.kind),
      ...(unit.curriculumEvidence?.records??[]).map(s=>'- '+s.code+' · '+s.verificationStatus+' (MCP 기록)'));
    const path=join(dir,'교사용_최종안.md');writeFileSync(path,lines.join('\n'));return path;
  }
  const lines=[designSummary(unit)];
  lines.push('','## 대화','');
  for(const [i,t] of unit.turns.entries()){
    lines.push('### '+(i+1)+'회','',t.request,'',t.answer,'');
    if(kind && t.trace?.withheld)lines.push('#### 당시 모델 원문 · 확정 효력 없음','',t.trace.modelAnswer,'');
  }
  writeFileSync(join(dir,'단원설계.md'),lines.join('\n'),'utf8');
  writeFileSync(join(dir,'검토기록.json'),JSON.stringify({unit,events:store.events(unit.title),...(kind?{schemaVersion:'0.10',candidateStates:unit.proposals.map(p=>({id:p.id,rawStatus:p.status,effectiveStatus:proposalStatus(unit,p)}))}:{})},null,2),'utf8');
  return dir;
}
// Revalidate a stored turn under its original scope. No call, save or proposal registration.
export async function viewTurn(unit,number,events,stable=false){
  const turn=unit.turns[number-1];
  if(!turn)throw Error('대화 회차 번호를 확인하세요.');
  if(!turn.trace?.withheld)return turn.answer;
  const saved=events.find(e=>e.kind==='응답 저장' && e.detail.observed?.modelAnswer===turn.trace.modelAnswer &&
    e.detail.answer===turn.answer && events.some(q=>q.kind==='교사 질문' && q.detail.attempt===e.detail.attempt && q.detail.question===turn.request));
  const obs=saved?.detail.observed;
  const request=saved && events.find(e=>e.kind==='전송 준비' && e.detail.attempt===saved.detail.attempt)?.detail.body;
  if(!request || obs.httpStatus!==200 || obs.apiStatus!=='completed' || obs.refusal)throw Error('완료된 원본을 확인할 수 없습니다.');
  const result=JSON.parse(obs.outputText);
  if(result.answer!==obs.modelAnswer || hash(result.proposals)!==hash(turn.trace.modelProposals))throw Error('원본 대조 실패');
  if((process.env.OPENAI_API_KEY && result.answer.includes(process.env.OPENAI_API_KEY)) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]|\b(?:sk-[\w-]{18,}|ghp_[\w]{20,})/.test(result.answer))
    throw Error('인증 정보 또는 제어 문자가 포함되어 열람할 수 없습니다.');
  const c=JSON.parse(request.input).context;
  const next=await consultPrepared({...blank(c.unit),items:c.confirmed},turn.request,{body:request,intent:c.intent,mode:c.intent.primary,trace:stable?{engine:'v0.10'}:{}},async()=>({result}));
  const t=next.turns[0];
  if(t.trace.withheld || t.trace.internalTermsDetected)throw Error('재검증에서도 본문 보류 · '+JSON.stringify(t.trace.validation));
  return '저장된 본문 무료 재검증 · 기존 후보 재등록 없음\n'+t.answer.slice(0,-('\n\n'+t.trace.receipt).length);
}
