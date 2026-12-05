// Bind each design element to the action that follows it. Coordinated nouns share a verb.
const mentions = /일반화\s*(\d+)?|(?:탐구\s*)?질문\s*(\d+)?|([GQ])\s*(\d+)|핵심\s*아이디어|관련\s*개념|렌즈/gi;
const keep = /그대로\s*(?:두|둔|두고|놔|유지)|유지|보존|보호|건드리지|(?:수정|변경|고치|바꾸)\s*(?:하지|지)\s*(?:마|말|않)|(?:확정|채택|보류)\s*(?:했|됐|이야|된|한\s*상태|되어)/;
// Recognize stand-alone decision instructions conservatively. Anything else can be discussed.
const decisionEnding = /(?:확정|채택|보류|저장|반려|거절|미채택|반영)(?:해(?:\s*(?:줘|주세요))?|하자|할게요?|하겠습니다|합니다|한다|하고)?$/;
// Only short instructions naming a design item or proposal can skip consultation.
const decisionObjectTokens = /(?:[GQ#]\s*)?\d+번?|그대로|이대로|해당|추천문|수정안|제안|후보|문장|항목|핵심\s*아이디어|(?:개념)?렌즈|일반화|(?:탐구\s*)?질문|으로|[그이안로을를은는만]|\s+/gi;
export const decisionGuide='설계 결정을 기록하려면 /show로 후보를 확인한 뒤 /accept 번호, /hold 번호, /reject 번호를 사용하세요. 직접 작성한 문장은 /set 항목 원문으로 확정할 수 있습니다.';
export function decisionRoute(request){
  // Quoted examples are material for discussion; retain a placeholder for quoted proposal text.
  const text=request.replace(/'[^'\n]*'|"[^"\n]*"|‘[^’\n]*’|“[^”\n]*”/gu,'문장');
  const parts=text.replace(/(확정|채택|보류|저장|반려|거절|미채택|반영)하고\s+/g,'$1하고;')
    .split(/[.!?;,\n。]+/u).map(s=>s.trim()).filter(Boolean);
  const decisions=parts.filter(s=>decisionEnding.test(s));
  if(!decisions.length) return 'consult';
  const direct=decisions.filter(s=>s.replace(decisionEnding,'').replace(decisionObjectTokens,'')==='');
  if(direct.length===parts.length && !request.trim().endsWith('?')) return 'commands';
  return 'mixed';
}
const edit = /수정|고쳐|고치|다듬|바꿔|바꾸|변경|재작성/;
const inspect = /검토|비교|중복|겹치|살펴|봐\s*줘|점검|분석/;
const unique = values => [...new Set(values)];
export function canonicalKey(key) {
  return String(key).replace(/^일반화\s*(\d+)$/,'G$1')
    .replace(/^(?:탐구)?질문\s*(\d+)$/,'Q$1').replace(/^[gq](?=\d+$)/,s=>s.toUpperCase())
    .replace(/^개념렌즈$/,'렌즈').replace(/^단원핵심아이디어$/,'핵심아이디어');
}
export function covers(group,key) {
  group=canonicalKey(group);
  const canonical=canonicalKey(key);
  return (group==='차시' && /^L[1-9]\d*$/.test(canonical)) || (group==='평가' && /^E[1-9]\d*$/.test(canonical)) || group===canonical || (group==='일반화' && /^G\d+$/.test(canonical)) ||
    (group==='질문' && /^Q\d+$/.test(canonical));
}
function role(tail) {
  if(/유지할\s*필요(?:는|가)?\s*없/.test(tail))return 'context';
  if(keep.test(tail) || /그대로\s*$/.test(tail)){
    const object=tail.split(keep)[0].trim();
    if(/(?:구조|관계|의미|관점|의도|방향|취지)(?:은|는|을|를)?(?:\s+\S*적으로)?$/.test(object))
      return 'meaning';
    return 'protected';
  }
  if(decisionEnding.test(tail.trim())) return 'decision';
  if(/(?:방향|문장|적절성)(?:만|을|의)?\s*검토/.test(tail)) return 'review';
  if(edit.test(tail)) return 'edit';
  if(inspect.test(tail)) return 'review';
  return 'context';
}
export function interpret(request,explicit) {
  const bindings=[];
  // Expand coordinated ordinals before parsing clauses (e.g. 일반화 1, 2, 3).
  const counts={두:2,세:3,네:4};
  const expanded=request.replace(/(두|세|네)\s*(?:개|가지)의\s*(일반화|질문)(?=\s*문장)/g,
    (_,count,noun)=>Array.from({length:counts[count]},(_,i)=>noun+(i+1)).join('과 '))
    .replace(/(일반화|질문)\s*(\d+(?:(?:\s*,\s*|\s*(?:와|과|및)\s*)\d+)+)/g,
    (_,noun,list)=>list.match(/\d+/g).map(n=>noun+n).join('과 '));
  for(const clause of expanded.split(/[.!?;\n]|(?:하지만|반면)/u)) {
    const hits=[...clause.matchAll(mentions)];
    const group=[];
    let shared='context';
    for(let i=hits.length-1;i>=0;i--){
      const [word,g,q,letter,num]=hits[i];
      const key=g?'G'+g:q?'Q'+q:letter?letter.toUpperCase()+num:word.replace(/\s/g,'').replace('탐구질문','질문');
      const tail=clause.slice(hits[i].index+word.length,hits[i+1]?.index);
      const local=tail.split(',')[0];
      const directive=/^(?:[은는을를의\s]|문장|모두|다시|새로|각각|구체적으로)*(?:제안|정교화)(?:해|하고|하여)/.test(local.trim());
      let action=directive?'proposal':role(local);
      if(action==='edit' && /(?:바꾸|고치)는 데 그치지/.test(clause))action='context';
      if(action==='context' && key==='질문' && /^의?\s*흐름을\s*설계해/.test(local))action='proposal';
      if(['review','context'].includes(action) &&
        /(?:새(?:로운)?\s*)?(?:검토\s*)?후보로\s*(?:제안|등록|작성)해/.test(local))
        action='proposal';
      if(action==='context' && /^(?:\s|,|과|와|및|하고|이랑|단원|전체적인)*$/.test(tail)){
        action=shared==='meaning'?'protected':shared;
      }
      if(action==='context' && /^(?:\s|은|는|을|를|의|에|대한|새로운|문장|수정안|대안|초안|후보|구체적인|다시|직접|적절한)*(?:제안|설계|작성|정교화)(?:해|하여|하자|해줘)/.test(local.trim()))
        action='proposal';
      group.unshift({key,action});
      shared=action;
    }
    bindings.push(...group);
  }
  const keys=action=>unique(bindings.filter(b=>b.action===action).map(b=>b.key));
  const proposed=keys('proposal');
  const protectedKeys=keys('protected');
  const requested=unique([...keys('edit'),...proposed]);
  // A repeated family name in the explanation must not widen a numbered edit scope.
  const detected=requested.filter(k=>!['일반화','질문'].includes(k) ||
    !requested.some(other=>other!==k && covers(k,other)));
  const editKeys=explicit?[explicit]:detected;
  const reviewKeys=keys('review');
  const decisionKeys=keys('decision');
  const ambiguous=editKeys.some(k=>protectedKeys.some(p=>covers(p,k)||covers(k,p))) ||
    Boolean(explicit && detected.some(k=>!covers(explicit,k))) ||
    (!explicit && edit.test(request) && /(?:둘|두\s*문장)\s*중|하나만|그[거것](?:만|를|을)?\s*(?:고쳐|수정)/.test(request));
  const needsDecision=decisionRoute(request)==='commands';
  const diagnosisOnly=/(?:진단|문제점|문제|원인)(?:만|\s*분석만)|(?:대안|제안|수정안)(?:은|는|을|를)?\s*(?:필요\s*없|제외|말고|없이|원하지\s*않|제시하지\s*(?:말|마))/.test(request);
  const reviewOnly=diagnosisOnly || (!detected.length && (reviewKeys.length>0 || inspect.test(request) || protectedKeys.length>0 || /방향/.test(request)));
  const newDesign=proposed.length>0 && !keys('edit').length && !/기존|다시\s*정교화|새로운\s*문장\s*대안/.test(request);
  return {related:unique(bindings.map(b=>b.key)),editKeys,protectedKeys,reviewKeys,decisionKeys,needsDecision,ambiguous,reviewOnly,...(newDesign?{newDesign:true}:{}),...(diagnosisOnly?{diagnosisOnly:true}:{})};
}

