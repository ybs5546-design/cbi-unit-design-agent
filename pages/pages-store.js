'use strict';
// Browser-only adapter for the public static demonstration.
// No network requests, credentials or operational teacher records are used.
(() => {
  const storageKey='cbi-public-studio-v1';
  const fields={L:['탐구질문','탐구 경험','학생 사고','증거'],E:['목표 이해','평가 과제','판정 기준','전이 조건']};
  const clone=value=>structuredClone(value);
  const need=(ok,message)=>{if(!ok)throw Error(message);};
  const text=(value,max=15000)=>{need(typeof value==='string'&&value.trim()&&value.length<=max,'필수 입력과 글자 수를 확인하세요.');return value.trim();};
  const validKey=key=>/^(개념렌즈|관련개념|핵심아이디어|[GQLE][1-9]d*)$/.test(key);
  function load(){
    try{
      const value=JSON.parse(localStorage.getItem(storageKey)||'{"units":{}}');
      need(value&&value.units&&typeof value.units==='object','저장 자료 형식을 확인하세요.');
      return value;
    }catch{throw Error('브라우저 저장 자료를 읽을 수 없습니다. 브라우저의 사이트 저장 설정을 확인하세요.');}
  }
  function save(value){
    try{localStorage.setItem(storageKey,JSON.stringify(value));}
    catch{throw Error('저장 공간이 부족하거나 브라우저 저장이 차단되었습니다. 기존 기록은 유지됩니다.');}
  }
  function status(u,p){
    if(p.status!=='검토 중'&&p.status!=='보류')return p.status;
    return (u.items[p.key]?.text??'')!==p.base?'확정안 변경으로 대체된 후보':p.status;
  }
  function snapshot(u){const copy=clone(u);copy.proposals=copy.proposals.map(p=>({...p,status:status(u,p)}));return copy;}
  const usedTokens=new Set();
  let busy=false;
  window.pagesApi=async function(path,b){
    const url=new URL(path,'https://demo.invalid/');
    const db=load();
    if(url.pathname==='/index')return {units:Object.keys(db.units),paid:false,fields};
    if(url.pathname==='/status')return {stage:''};
    if(url.pathname==='/unit'){
      const u=db.units[url.searchParams.get('unit')];need(u,'단원을 먼저 선택하세요.');return snapshot(u);
    }
    need(url.pathname==='/action'&&b,'지원하지 않는 작업입니다.');
    need(!busy,'진행 중인 요청이 있습니다.');
    busy=true;
    try{
      const name=text(b.name,150);
      if(b.action==='create'){
        need(!Object.hasOwn(db.units,name),'같은 이름의 단원이 있습니다.');
        need(!['__proto__','constructor','prototype'].includes(name),'다른 단원 이름을 사용해 주세요.');
        db.units[name]={name,rev:1,meta:{subject:text(b.subject,100),grade:text(b.grade,100)},items:{},notes:[],sources:[],evidence:[],files:[],proposals:[],turns:[]};
        save(db);return {message:'이 브라우저에 단원을 저장했습니다.'};
      }
      const u=db.units[name];need(u,'단원을 먼저 선택하세요.');
      need(u.rev===b.rev,'다른 화면에서 상태가 변경됐습니다. 단원을 다시 열어 주세요.');
      if(b.action==='preview'){
        text(b.text);
        return {preview:{모드:'무료 고정 예시',모델호출:0,외부전송:0,현재확정항목:Object.keys(u.items),요청:b.text,범위:b.target||'전체'}};
      }
      if(b.action==='meta')u.meta={subject:text(b.subject,100),grade:text(b.grade,100)};
      else if(b.action==='source')u.sources.push({title:text(b.title,200),kind:text(b.kind,100),text:text(b.text)});
      else if(b.action==='note')u.notes.push({text:text(b.text),at:new Date().toISOString()});
      else if(b.action==='set'){
        need(validKey(b.key),'설계 항목 ID를 확인하세요.');
        need((b.links||[]).every(k=>Object.hasOwn(u.items,k)),'연결할 확정 항목을 먼저 작성하세요.');
        const required=fields[b.key[0]];
        if(required)need(required.every(k=>typeof b.details?.[k]==='string'&&b.details[k].trim()),'구조화 상세를 모두 입력하세요.');
        u.items[b.key]={text:text(b.text),links:b.links||[],...(required?{details:b.details}:{})};
      }else if(b.action==='decision'){
        const p=u.proposals.find(p=>p.id===b.id);
        need(p&&['검토 중','보류'].includes(status(u,p)),'현재 확정안과 다른 과거 후보는 채택할 수 없습니다.');
        need(['accept','hold','reject'].includes(b.choice),'처리 방법을 확인하세요.');
        if(b.choice==='accept')u.items[p.key]={text:p.text,links:p.links};
        p.status={accept:'수용',hold:'보류',reject:'거절'}[b.choice];
      }else if(b.action==='talk'){
        text(b.text);
        need(b.mode==='mock','이 사이트에서는 무료 모의 협의를 사용하세요.');
        need(b.token&&!usedTokens.has(b.token),'이미 전송한 요청입니다.');
        usedTokens.add(b.token);
        const nextId=1+Math.max(0,...u.proposals.map(p=>p.id));
        const key=validKey(b.target)?b.target:({일반화:'G1',질문:'Q1'}[b.target]||'G1');
        const diagnostic=/진단만|문제점만|후보.*(?:만들지|생성하지)/.test(b.text);
        const example='조건의 변화는 구성 요소 사이의 관계에 영향을 미친다.';
        if(!diagnostic)u.proposals.push({id:nextId,key,text:example,links:[],base:u.items[key]?.text??'',status:'검토 중'});
        u.turns.push({request:b.text,answer:'**무료 모의 응답**\n\n이 답변은 화면 조작을 연습하기 위한 고정 예시입니다. 실제 교과 분석이나 AI 판단 결과로 사용하지 마세요.\n\n두 사례에서 달라진 조건과 결과를 비교하고 학생이 설명할 관계를 검토해 보세요. 실제 수업에 사용할 문장은 오른쪽 설계안에서 교사가 직접 작성할 수 있습니다.',mode:'mock',receipt:'확정 항목 변경 0개 · '+(diagnostic?'새 후보 0개':'연습용 검토 후보 #'+nextId+' · '+key),at:new Date().toISOString()});
      }else if(b.action==='export'){
        const final='# '+u.name+'\n\n'+Object.entries(u.items).map(([k,v])=>'## '+k+'\n\n'+v.text+(v.details?'\n\n'+Object.entries(v.details).map(([a,c])=>'- '+a+' · '+c).join('\n'):'')).join('\n\n');
        return {filename:'단원설계-'+u.name+(b.kind==='audit'?'.json':'.md'),content:b.kind==='audit'?JSON.stringify(snapshot(u),null,2):b.kind==='record'?final+'\n\n## 전체 협의 기록\n\n'+u.turns.map(t=>'교사 요청\n\n'+t.request+'\n\n'+t.answer).join('\n\n'):final};
      }else if(b.action==='evidence')throw Error('교육과정 MCP 조회는 로컬 서버판에서 지원합니다. 공개 체험에서는 확인한 교육과정 본문을 자료로 붙여 넣어 주세요.');
      else if(b.action==='upload'||b.action==='analyze')throw Error('공개 체험에서는 TXT·Markdown 및 본문 붙여넣기를 지원합니다. PDF·이미지 판독은 로컬 서버판을 이용하세요.');
      else throw Error('지원하지 않는 작업입니다.');
      u.rev++;save(db);return {message:'이 브라우저에 저장했습니다. 외부 API 호출 0회.'};
    }finally{busy=false;}
  };
})();
