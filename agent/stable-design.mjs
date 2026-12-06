import {canonicalKey,covers,interpret} from './intent.mjs';

// The model writes commentary and drafts. Only store.save after a teacher command decides.
export function commentary(answer){
  const warnings=[];
  const text=answer.replace(/[^.!?。\n]+[.!?。]?/g,sentence=>{
    const plain=sentence.replace(/“[^”]*”|‘[^’]*’|"[^"]*"/g,'인용').trim();
    const decision=/(?:확정|저장|채택|보류|반영|변경|수정|적용)(?:해 두었|했|하였|되었|됐|합니다|했습니다)|바꿨|고쳤/.exec(plain);
    if(!decision)return sentence;
    const before=plain.slice(0,decision.index),after=plain.slice(decision.index+decision[0].length);
    // A classroom explanation can mention an item as a reference. Inspect the
    // grammatical object adjoining the action, not every identifier in the paragraph.
    const designObject=/(?:[GQLE]\d+|#\d+|후보|일반화(?:\s*\d+)?|확정안|핵심\s*아이디어|교사\s*결정|설계안|탐구질문|데이터|항목|문안)(?:의?\s*(?:원문|문장|상태))?(?:을|를|은|는|로|으로|에)?\s*(?:새로|이미|직접|그대로)?\s*$/i.test(before);
    const performed=/^(?:습니다|어요|다|음)?(?:[.!。]|\s*$)|^(?:고|으며|으니|으므로|으니까)(?:\s|,)/.test(after);
    const implicit=/^(?:확정|저장|채택|보류|변경|수정|반영)/.test(decision[0]) && /^(?:제가|시스템이|에이전트가)?\s*$/.test(before);
    if(performed && (designObject || implicit || /(?:제가|시스템이|에이전트가)/.test(before))){
      warnings.push(sentence.trim());return '〔모델의 처리 주장은 확인되지 않았습니다. 아래 실제 처리 결과를 확인하세요.〕';
    }
    return sentence;
  });
  return {text,warnings};
}

const labels={concept:'개념 설계',question:'질문 흐름',lesson:'차시 설계',assessment:'평가·전이',whole:'전체 검토'};
export function stableIntent(unit,request,target){
  const expanded=request.replace(/\b([GQLE])(\d+)\s*[~～–-]\s*\1?(\d+)/gi,(raw,p,a,b)=>{
    if(+b<+a || +b-+a>80)return raw;
    return Array.from({length:b-a+1},(_,i)=>p+(+a+i)).join('과 ');
  });
  const intent=interpret(expanded,target);
  const extra=[...expanded.matchAll(/\b([LE][1-9]\d*)\s*(?:은|는|을|를)?\s*(그대로|유지|보호|수정|정교화|새 후보|대안)/g)];
  for(const [,id,action] of extra){
    intent.related.push(id);
    if(/그대로|유지|보호/.test(action))intent.protectedKeys.push(id);
    else intent.editKeys.push(id);
  }
  const clauses=expanded.split(/[.!?\n]|바탕으로|유지하고|말고|보다(?:는)?/).map(x=>x.trim()).filter(Boolean);
  const active=clauses.filter(x=>!/(?:이후에|나중에|하지\s*말|않도록|미루|확정한 이후)/.test(x));
  const work=active.filter(x=>/설계|정교화|후보|제안|검토|정리|진단|다듬|수정|구성/.test(x));
  const whole=/(?:전체|단원).{0,25}(?:정합성|일관성).{0,20}(?:검토|점검|진단)|전체.{0,25}(?:종합적으로|최종적으로)\s*검토/.test(request);
  const find=pattern=>work.some(s=>pattern.test(s));
  let task=whole?labels.whole:find(/평가(?:\s*및\s*전이)?\s*(?:과제|기준|설계안)(?:를|을|의|은|는)?\s*(?:다시\s*)?(?:설계|정리|제안|구체화)|평가\s*과제의\s*상황/)?labels.assessment:
    find(/차시(?:별|\s*수업)?\s*(?:흐름|운영안|수업|방안|계획).{0,35}(?:설계|정리|협의|제안|비교)/)?labels.lesson:
    find(/(?:탐구질문|질문|Q\d+).{0,35}(?:새 후보|정교화|제안|설계|수정)/)?labels.question:undefined;
  let edits=[...intent.editKeys];
  if(task===labels.assessment || task===labels.lesson){
    const prefix=task===labels.assessment?'E':'L';
    const named=extra.filter(([,,action])=>!/그대로|유지|보호/.test(action)).map(m=>m[1]).filter(id=>id.startsWith(prefix));
    edits=named.length?named:[prefix==='E'?'평가':'차시'];
  }else if(task===labels.question){
    const numbered=work.filter(s=>/(정교화|수정|후보|제안)/.test(s)).flatMap(s=>s.match(/Q\d+/g)??[]);
    if(numbered.length)edits=numbered;
  }
  const explicitProposal=/(?:검토\s*)?후보(?:로|를|을)?\s*(?:제안|등록)|구체적인\s*설계안.{0,15}제안/.test(request);
  if(!edits.length && explicitProposal){
    const proposed=active.filter(s=>/(?:협의안|설계안|후보|개념적 이해 구조)/.test(s));
    const named=proposed.flatMap(s=>interpret(s).related);
    edits=named.filter(k=>!intent.protectedKeys.includes(k) && !['질문','차시','평가'].includes(k));
    if(edits.length)task=labels.concept;
  }
  if(!edits.length && !intent.diagnosisOnly && /앞서|방금|이어서/.test(request) && /다듬|수정/.test(request)){
    edits=unit.turns.at(-1)?.trace?.scope?.editKeys??[];
    if(!edits.length)intent.ambiguous=true;
  }
  edits=[...new Set(edits.map(canonicalKey))];
  if(!task && !unit.turns.length && intent.newDesign && edits.length)task=labels.concept;
  if(!task && edits.length>2 && edits.every(k=>/렌즈|개념|아이디어|일반화|^G\d+$/.test(k)) && explicitProposal)task=labels.concept;
  if(target && edits.some(k=>!covers(target,k)))intent.ambiguous=true;
  if(target)edits=[target];
  if(edits.some(k=>intent.protectedKeys.some(p=>covers(p,k)||covers(k,p))))intent.ambiguous=true;
  if(!task && /차시\s*흐름만\s*협의/.test(request))task=labels.lesson;
  const reviewOnly=whole || intent.diagnosisOnly || !edits.length ||
    (intent.reviewOnly && !explicitProposal && ![labels.assessment,labels.lesson].includes(task));
  return {...intent,task:task??(edits.length?'부분 수정':undefined),editKeys:edits,reviewOnly:Boolean(reviewOnly)};
}

export function areasFor(task){
  return ({'전체 검토':['A','B','C','D'],'평가·전이':['D'],'차시 설계':['C'],'질문 흐름':['C'],'개념 설계':['A','B']})[task];
}
export function selectEvidence(context){
  const requested=new Set(context.request.match(/\d+[가-힣]+\d+-\d+/g)??[]);
  const sourceCodes=new Set((context.teacherSources??[]).flatMap(s=>s.kind?.includes('발췌')?(s.text.match(/\d+[가-힣]+\d+-\d+/g)??[]):[]));
  const exact=context.officialSources.some(s=>s.title?.split(' · ')[0]===context.unit);
  const decisions=context.officialSources.map(s=>{
    const explicit=requested.has(s.code?.replace(/[\[\]]/g,''));
    const match=s.title?.split(' · ')[0]===context.unit;
    const teacher=sourceCodes.has(s.code?.replace(/[\[\]]/g,''));
    return {code:s.code,title:s.title,include:explicit||teacher||match||(!exact && s.provider!=='curriculum-kr'),
      reason:explicit?'질문의 명시 코드':teacher?'교사 발췌 자료에 명시':match?'단원명 일치':s.provider==='curriculum-kr'?'단원 일치 근거 부족':'검증된 교과 자료'};
  });
  context.officialSources=context.officialSources.filter((_,i)=>decisions[i].include);
  if(context.curriculumLookup){
    const {status,scope,note}=context.curriculumLookup;
    context.curriculumLookup={status,scope,note};
  }
  return decisions;
}
export function selectHistory(context,history){
  const tags=areasFor(context.intent.primary)??['A','B'];
  const recent=history.slice(-2);
  const related=history.slice(0,-2).filter(t=>(t.trace?.judgment?.areas??[]).some(x=>tags.includes(x))).slice(-1);
  context.recent=[...related,...recent].map(({request,answer})=>({request,answer}));
}

export const fields={
  L:['운영안','차시범위','탐구경험','자료','학생사고','학습증거','다음연결','자료확인상태'],
  E:['평가유형','성취기준','학생수행','상황자료','평가기준','평가시기','자료확인상태']
};
export function structuredSchema(original){
  const variants=[{...original,properties:{...original.properties,key:{type:'string',pattern:'^(?:[GQ][1-9][0-9]*|개념렌즈|렌즈|관련개념|핵심아이디어|단원핵심아이디어|일반화|질문)$'}}},...Object.entries(fields).map(([prefix,names])=>({...original,
    required:[...original.required,'details'],properties:{...original.properties,key:{type:'string',pattern:'^'+prefix+'[1-9][0-9]*$'},
      details:{type:'object',additionalProperties:false,required:names,properties:Object.fromEntries(names.map(k=>[k,{type:'string'}]))}}}))];
  return {anyOf:variants};
}
export function validateDetails(key,details){
  const names=fields[key[0]];
  return names && details && Object.keys(details).length===names.length && names.every(k=>typeof details[k]==='string' && details[k].trim());
}
export function checkDraft(p,unit,scope){
  if(!p || typeof p!=='object' || !/^(?:[GQLE][1-9]\d*|개념렌즈|렌즈|관련개념|핵심아이디어|단원핵심아이디어|일반화|질문)$/.test(p.key) ||
    typeof p.text!=='string'|| !p.text.trim() || /\bJ\d{2}\b/.test(p.text))return '항목 ID 또는 문안';
  if(scope.reviewOnly || !scope.editKeys.some(k=>covers(k,p.key)) || scope.protectedKeys.some(k=>covers(k,p.key)))return '요청 범위';
  if(typeof p.key!=='string' || !Array.isArray(p.links)||!p.links.every(k=>Object.keys(unit.items).some(id=>canonicalKey(id)===canonicalKey(k))))return '미확정 연결';
  const names=fields[p.key[0]];
  if(Object.keys(p).length!==(names?4:3) || names && !validateDetails(p.key,p.details))return '항목 구조';
  return null;
}
