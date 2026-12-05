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
      else if(b.action==='designBasis'){
        need(['analysis','curriculumCore'].includes(b.section),'기록 종류를 확인하세요.');
        const sourceRef=b.section==='curriculumCore'?text(b.sourceRef,1000):String(b.sourceRef||'').trim();
        need(sourceRef.length<=1000,'출처는 1,000자 이내로 입력하세요.');
        const record={designSection:b.section,title:b.section==='analysis'?'교육과정 분석':'교육과정 핵심 아이디어',text:text(b.text),sourceRef,kind:b.section==='analysis'?'교사 확인 해석':'교사 제공 발췌 · 미대조'};
        const i=u.sources.findIndex(s=>s.designSection===b.section);
        if(i<0)u.sources.push(record);else u.sources[i]=record;
      }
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
        const practice=b.text.trim()==='연습용 후보 만들기';
        const example='조건의 변화는 구성 요소 사이의 관계에 영향을 미친다.';
        if(practice)u.proposals.push({id:nextId,key,text:example,links:[],base:u.items[key]?.text??'',status:'검토 중'});
        let answer='**공개 체험판 사용 안내**\n\n현재 이 페이지는 실제 AI에 연결되어 있지 않아 단원 분석이나 설계 답변을 생성할 수 없습니다. 요청 내용에 대한 교육적 검토가 필요하면 실제 에이전트가 연결된 로컬 서버판을 사용해야 합니다.\n\n직접 설계안을 작성하려면 오른쪽 항목의 ‘직접 작성’을 사용하세요. 후보 수용·보류·거절 조작을 연습하려면 ‘연습용 후보 만들기’를 입력하세요.';
        if(/자료|등록|첨부/.test(b.text))answer='**자료 등록 안내**\n\n1. 먼저 왼쪽에서 단원을 만들거나 선택하세요.\n2. ‘등록 자료’ 옆 ＋를 누르세요.\n3. 자료명과 자료 구분을 입력하고 교육과정 본문을 붙여 넣거나 TXT·Markdown 파일을 선택하세요.\n4. ‘자료 등록’을 누른 뒤 왼쪽에서 등록 내용을 확인하세요.\n\nPDF·이미지 판독은 실제 에이전트가 연결된 로컬 서버판에서 지원합니다. 이 공개 체험판은 등록한 자료를 실제 AI로 분석하지 않습니다.';
        if(/교육과정.*분석|분석.*교육과정/.test(b.text))answer='**교육과정 분석 상태 안내**\n\n이 공개 체험판에서는 교육과정 MCP 조회나 AI 교육과정 분석이 실행되지 않았습니다. 자료 등록만으로 분석이 이루어지는 것도 아닙니다.\n\n교육과정에 근거한 공동 설계를 진행하려면 실제 에이전트가 연결된 로컬 서버판에서 자료를 등록하고 교육과정 분석을 요청해야 합니다. 이 페이지에서는 왼쪽 ‘등록 자료’ 옆 ＋로 확인된 교육과정 본문을 보관하고 오른쪽에서 교사가 설계안을 직접 작성할 수 있습니다.';
        if(practice)answer='**후보 처리 연습**\n\n수용·보류·거절을 연습할 고정 예시 후보를 만들었습니다. 이 문장은 교사의 자료나 단원을 분석한 결과가 아닙니다.';
        u.turns.push({request:b.text,answer,mode:'mock',stage:b.stage,receipt:'확정 항목 변경 0개 · '+(practice?'연습용 검토 후보 #'+nextId+' · '+key:'새 후보 0개'),at:new Date().toISOString()});
      }else if(b.action==='export'){
        const basis=['analysis','curriculumCore'].flatMap(section=>{
          const s=u.sources.find(s=>s.designSection===section);
          return s?['## '+s.title,s.text,s.kind,...(s.sourceRef?['출처 · '+s.sourceRef]:[])]:[];
        });
        const final='# '+u.name+'\n\n'+basis.join('\n\n')+'\n\n'+Object.entries(u.items).map(([k,v])=>'## '+k+'\n\n'+v.text+(v.details?'\n\n'+Object.entries(v.details).map(([a,c])=>'- '+a+' · '+c).join('\n'):'')).join('\n\n');
        return {filename:'단원설계-'+u.name+(b.kind==='audit'?'.json':'.md'),content:b.kind==='audit'?JSON.stringify(snapshot(u),null,2):b.kind==='record'?final+'\n\n## 전체 협의 기록\n\n'+u.turns.map(t=>'교사 요청\n\n'+t.request+'\n\n'+t.answer).join('\n\n'):final};
      }else if(b.action==='evidence')throw Error('교육과정 MCP 조회는 로컬 서버판에서 지원합니다. 공개 체험에서는 확인한 교육과정 본문을 자료로 붙여 넣어 주세요.');
      else if(b.action==='upload'||b.action==='analyze')throw Error('공개 체험에서는 TXT·Markdown 및 본문 붙여넣기를 지원합니다. PDF·이미지 판독은 로컬 서버판을 이용하세요.');
      else throw Error('지원하지 않는 작업입니다.');
      u.rev++;save(db);return {message:'이 브라우저에 저장했습니다. 외부 API 호출 0회.'};
    }finally{busy=false;}
  };
})();
