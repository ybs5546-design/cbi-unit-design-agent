import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {consult,callModel,configuredTimeoutMs,prepare,consultPrepared} from './core.mjs';
import {hash,reviewerBody,refine,stageCall} from './expert-review.mjs';
import {curriculumForTurn} from './curriculum-mcp.mjs';

// Persist evidence independently of a later provider failure or an interrupted generation.
export async function unitEvidence(store,name,rev,unit,question,signal,log){
  const curriculum=await curriculumForTurn(unit,question,signal,log);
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
    const evidence=await unitEvidence(store,name,rev,unit,question,controller.signal,log);
    ({unit,rev}=evidence);
    const {curriculum}=evidence;
    log('교육과정 근거 조회',curriculum);
    console.log('교육과정 · '+curriculum.status+' · '+curriculum.records.map(s=>s.code).join(' '));
    const next=await consult(unit,question,{...options,curriculum},body=>{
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
      const evidence=await unitEvidence(store,name,rev,unit,question,controller.signal,log);
      ({rev,unit,curriculum}=evidence);
    }
    const prepared=prepare(unit,question,{...options,curriculum});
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
  for(const p of unit.proposals) lines.push('- #'+p.id+' '+p.key+' ['+p.status+'] '+p.text);
  if(!unit.proposals.length) lines.push('등록된 후보 없음');
  lines.push('','## 교사가 기록한 판단 근거·쟁점','');
  for(const n of unit.notes??[]) lines.push('- '+n.text);
  lines.push('','## 등록한 자료','');
  for(const s of unit.teacherSources) lines.push('- '+s.title+' · '+s.kind);
  return lines.join('\n');
}
export function exportDesign(store,unit){
  const dir=mkdtempSync(join(store.folder,'review-'));
  const lines=[designSummary(unit)];
  lines.push('','## 대화','');
  for(const [i,t] of unit.turns.entries()) lines.push('### '+(i+1)+'회','',t.request,'',t.answer,'');
  writeFileSync(join(dir,'단원설계.md'),lines.join('\n'),'utf8');
  writeFileSync(join(dir,'검토기록.json'),JSON.stringify({unit,events:store.events(unit.title)},null,2),'utf8');
  return dir;
}
