/** Conservative surface check of Korean decision claims. Unresolved agents or objects stay blocked. */
export function stateClaims(answer){
  const verbs=/(?:수정|변경|교체|반영|확정|채택|보류|저장|갱신|적용|처리|업데이트)(?:을|를|이|가)?\s*(?:완료|했|됐|하였|되었|해\s*(?:두|놓)|합니다|되었습니다|됨|함)|바꿨|고쳤|바꾸었습니다|바꿨어|고쳤어|저장된\s*최종|(?:확정본|채택본|확정안)\s*[:：]/g;
  const claims=[];
  for(const m of answer.matchAll(verbs)){
    const before=answer.slice(0,m.index).split(/[.!?。\n|;]/).at(-1);
    const after=answer.slice(m.index+m[0].length);
    const operational=/(?:에이전트|시스템|제가|저는|교사\s*확정|후보|확정안|설계|수정안|항목|데이터|문안|탐구질문|일반화|핵심\s*아이디어|검토\s*상태|[GQ]\d+|#\d+)/i.test(before);
    const learner=/학생(?:이|은|들이|들은)|학습자(?:가|는)|자신이 고른/.test(before);
    const object=/(계산법|공식|풀이(?:법| 방법)|학습 전략|개념|관계|원리|방법|판단)(?:을|를|은|는)\s*(?:만들고\s*)?$/.exec(before)?.[1];
    const inquiry=/^(?:는지|는가)/.test(after);
    const learning=object && (
      (/^적용/.test(m[0]) && (learner || inquiry)) ||
      (/^고쳤/.test(m[0]) && learner && inquiry) ||
      (/^보류/.test(m[0]) && object==='판단' && /(?:관찰|측정|폭염|장소|증거|실험)/.test(before))
    );
    if(operational || !learning)claims.push({phrase:m[0],offset:m.index});
  }
  return claims;
}
