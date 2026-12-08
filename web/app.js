'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b;};
const pre=text=>el('pre',typeof text==='string'?text:JSON.stringify(text,null,2));
const empty=text=>el('p',text,'muted');
let index={},unit=null,working=false,version='1.1',mode='mock',formAction=null,guidedStage=null;
const groups=[['교육과정 분석','analysis',null],['교육과정 핵심 아이디어','curriculumCore',null],['단원 핵심 아이디어','핵심아이디어',/^(?:단원)?핵심아이디어$/],['개념렌즈와 관련 개념','concepts',/^(?:개념렌즈|렌즈|관련개념)$/],['일반화','G',/^G\d+$/],['탐구질문','Q',/^Q\d+$/],['평가','E',/^E\d+$/],['차시별 수업','L',/^L\d+$/]];
const stagePrompts={
  whole:'현재 단원 전체의 교육과정 근거, 목표 이해, 일반화, 탐구질문, 평가와 차시별 수업 사이의 정합성을 검토해 줘. 확인된 근거와 추가 확인이 필요한 부분을 구분하고, 이번에는 진단에 집중해 줘.',
  analysis:'먼저 이 단원의 교육과정을 분석해 줘. 확인된 교육과정과 교사 제공 자료를 근거로 성취기준, 필요한 지식·이해와 과정·기능 및 가치·태도, 교과·영역 핵심 아이디어의 연결을 살펴보고 단원이 어떤 흐름으로 전개되면 좋을지 이유와 함께 제안해 줘. 자료에 없는 내용은 공식 원문처럼 만들지 말고 추가 자료가 필요한 부분을 알려 줘. 설계 문장을 확정하지 말고 협의할 분석안을 제시해 줘.',
  curriculumCore:'교육과정에 실제로 제시된 교과·영역의 핵심 아이디어를 출처와 함께 확인해 줘. 단원 핵심 아이디어와 구분하고, 원문이 확보되지 않았다면 확인이 필요하다고 알려 줘. 에이전트의 해석을 원문처럼 만들지 말고 이 단원과의 연결은 별도 해석으로 설명해 줘.',
  핵심아이디어:'앞서 분석한 교육과정과 현재 설계 맥락을 바탕으로 단원 전체에서 도달할 상위 수준의 단원 핵심 아이디어를 공동 설계하고 싶어. 교육과정 핵심 아이디어와 구별해 구체적인 문장과 교육적 이유를 검토 후보로 제안해 줘. 기존 확정안은 자동으로 변경하지 마.',
  concepts:'교육과정 분석과 단원 핵심 아이디어를 바탕으로 학생이 관계를 살펴볼 개념렌즈와 관련 개념을 함께 검토하고 구체적인 검토 후보와 이유를 제안해 줘. 기존 확정안은 자동으로 변경하지 마.',
  G:'현재 교육과정 분석, 단원 핵심 아이디어와 개념렌즈를 바탕으로 일반화를 함께 설계해 줘. 각 문장이 담당할 개념적 이해와 연결을 설명하고, 교사가 선택할 수 있는 구체적인 검토 후보를 제안해 줘. 기존 확정안은 자동으로 변경하지 마.',
  Q:'현재 목표 이해와 일반화에 도달하도록 탐구질문의 흐름을 함께 설계해 줘. 질문 사이의 논리, 다음 질문이 필요한 이유, 학생이 사용할 증거와 사고를 연결해 검토 후보로 제안해 줘. 기존 확정안은 자동으로 변경하지 마.',
  E:'현재 교육과정, 목표 이해와 탐구질문을 바탕으로 평가 및 전이 과제를 함께 설계해 줘. 학생 수행, 평가 증거와 기준, 수업에서 필요한 탐구 경험을 연결하고 확인되지 않은 조건은 표시해 검토 후보로 제안해 줘. 기존 확정안은 자동으로 변경하지 마.',
  L:'현재 교육과정 분석, 목표 이해, 탐구질문과 평가를 연결해 차시별 수업을 구체화해 줘. 탐구 경험, 자료, 학생 사고, 학습 증거와 다음 차시의 연결을 검토 후보로 제안해 줘. 차시 수 등 미확인 조건은 먼저 확인하고 기존 확정안은 자동으로 변경하지 마.'
};
function scopeChoices(stage,items){
 const group={핵심아이디어:'핵심아이디어',G:'일반화',Q:'질문',E:'평가',L:'차시'}[stage];
 const keys=Object.keys(items||{}).filter(k=>stage==='concepts'?/^(개념렌즈|렌즈|관련개념)$/.test(k):stage==='whole'?true:group?stage.length===1?new RegExp('^'+stage+'[1-9]\\d*$').test(k):k===group:false).sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
 if(stage==='concepts')return [['','개념렌즈와 관련 개념'],['개념렌즈','개념렌즈'],['관련개념','관련 개념']];
 if(!group)return [['',stage==='whole'?'전체 단원':'현재 근거 자료 전체']];
 return [[group,stage.length===1?'전체 '+({G:'일반화',Q:'탐구질문',E:'평가',L:'차시'}[stage]):'단원 핵심 아이디어'],...keys.filter(k=>k!==group).map(k=>[k,k])];
}
function syncScope(stage=$('stage').value,preferred){
 const choices=scopeChoices(stage,unit?.items),wanted=preferred??$('target').dataset.value;
 $('target').replaceChildren(...choices.map(([value,label])=>new Option(label,value)));
 $('target').value=choices.some(([v])=>v===wanted)?wanted:choices[0][0];$('target').dataset.value=$('target').value;
 const label=groups.find(g=>g[1]===stage)?.[0]||'전체 단원 검토';
 $('scopeHint').textContent='이번 협의: '+label+' · '+($('target').selectedOptions[0]?.textContent||'전체')+' · 확정안 변경은 별도 승인 후';
}
function prepareStage(key){
  if(!unit)return false;
  if($('request').value.trim()&&!confirm('입력 중인 요청을 선택한 항목의 시작 문안으로 바꿀까요?'))return false;
  const sameStage=$('stage').value===key,selectedTarget=$('target').value;
  $('stage').value=key;
  guidedStage=key;
  const target={핵심아이디어:'핵심아이디어',G:'일반화',Q:'질문',E:'평가',L:'차시'}[key]||'';
  syncScope(key,sameStage?selectedTarget:target);
  $('request').value=stagePrompts[key];sessionStorage.setItem(draftKey(),$('request').value);
  $('plan').classList.remove('open');$('request').focus();
  status('질문 초안을 입력했습니다. 자유롭게 수정하고 보낼 자료·범위를 확인하세요. 아직 AI를 호출하지 않았습니다.');
  return true;
}
const conceptRequests={
  개념렌즈:'현재 교육과정 분석과 단원 핵심 아이디어를 바탕으로 개념렌즈를 구체적인 검토 후보로 제안해 줘. 학생들이 어떤 관계에 주목하게 되는지, 이 단원에 적합한 교육적 이유를 설명해 줘. 확정은 교사의 별도 승인 이후에 진행할게.',
  관련개념:'현재 교육과정 분석, 단원 핵심 아이디어와 개념렌즈를 바탕으로 관련 개념을 구체적인 검토 후보로 제안해 줘. 개념을 나열하는 데 그치지 말고 단원에서 각 개념이 담당하는 역할과 개념 사이의 관계를 설명해 줘. 확정은 교사의 별도 승인 이후에 진행할게.'
};
function prepareConcept(key){
  if(!prepareStage('concepts'))return;
  syncScope('concepts',key);
  $('request').value=conceptRequests[key];sessionStorage.setItem(draftKey(),$('request').value);
  status((key==='개념렌즈'?'개념렌즈':'관련 개념')+' 제안 요청을 준비했습니다. 내용을 확인하고 협의 전송을 누르세요. 아직 AI를 호출하지 않았습니다.');
}
function confirmConcept(key,suggestion=''){
  const label=key==='개념렌즈'?'개념렌즈':'관련 개념',same=k=>(k==='렌즈'?'개념렌즈':k)===key;
  const existing=Object.entries(unit.items).find(([k])=>same(k))?.[1];
  const candidates=unit.proposals.filter(p=>same(p.key)&&['검토 중','보류'].includes(p.status));
  modal(label+' 확정',box=>{
    box.append(empty('교사가 확인한 문안만 확정합니다. 검토 후보를 고르거나 직접 입력·수정하세요. 이 저장은 AI를 호출하지 않습니다.'));
    const choice=field(box,'확정할 문안 선택','choice','manual',[
      ['manual',existing?'현재 확정안에서 직접 수정':'직접 입력'],...candidates.map(p=>[String(p.id),'검토 후보 #'+p.id+' · '+p.status])]);
    const text=field(box,'확정 문안','text',suggestion||existing?.text||'',null,'area');
    choice.onchange=()=>{const p=candidates.find(p=>String(p.id)===choice.value);text.value=p?p.text:existing?.text||'';};
  },async d=>{
    if(!d.text.trim())throw Error('확정할 문안을 입력하거나 검토 후보를 선택하세요.');
    const p=candidates.find(p=>String(p.id)===d.choice);
    if(p&&d.text.trim()===p.text)await action('decision',{id:p.id,choice:'accept'});
    else await action('set',{key,text:d.text,links:p?.links||existing?.links||[]});
  },label+' 확정');
}
async function relatedBrowser(){
  if(working||!unit)return;
  const name=unit.name;let result;
  lock(true);status('저장 자료에서 관련 개념 후보 추출 중 · 생성 AI 호출 0회');
  try{result=await api('related-concepts?unit='+encodeURIComponent(name));}catch(e){status(e.message);return;}finally{lock(false);}
  if(unit.name!==name)return;
  modal('관련 개념 후보 추출 · 무료',box=>{
    box.append(empty(result.note));
    if(result.truncated)box.append(empty('처리량 또는 후보 수 제한으로 일부 내용이 생략되었습니다.'));
    if(!result.candidates.length)box.append(empty('후보를 찾지 못했습니다. 교육과정 원문이나 TXT·Markdown 자료를 먼저 등록하세요. PDF·이미지는 기존 판독 결과가 있어야 활용됩니다.'));
    const text=field(box,'교사가 검토·편집할 목록','conceptDraft',unit.items.관련개념?.text||'',null,'area');
    const selected=new Set(text.value.split(/[,，\n]/).map(t=>t.trim()).filter(Boolean));
    for(const c of result.candidates){
      const row=el('details'),summary=el('summary'),check=el('input');check.type='checkbox';check.checked=selected.has(c.term);
      check.onchange=()=>{const values=new Set(text.value.split(/[,，\n]/).map(t=>t.trim()).filter(Boolean));if(check.checked)values.add(c.term);else values.delete(c.term);text.value=[...values].join(', ');};
      summary.append(check,document.createTextNode(' '+c.term+' · 근거 보기'));row.append(summary);
      for(const e of c.evidence)row.append(empty([e.title,e.location,e.provenance].filter(Boolean).join(' · ')),pre(e.quote));box.append(row);
    }
    box.append(button('이 목록으로 확정 창 열기 · 무료',()=>{
      if(!text.value.trim()){status('개념을 선택하거나 목록을 직접 입력하세요.');return;}
      $('dialog').close();confirmConcept('관련개념',text.value.trim());
    }));
  },null);
  // This browser is read-only; the teacher uses the separate explicit confirmation window.
  status('후보 추출 완료 · 생성 AI 호출 0회 · 확정안 변경 0개');
}
function basisEditor(section,suggestion=''){
  const current=unit.sources.find(s=>s.designSection===section);
  modal(section==='analysis'?'교육과정 분석 기록':'교육과정 핵심 아이디어 원문',box=>{
    box.append(empty(section==='analysis'?'협의한 분석과 단원 전개 방향을 교사가 확인하여 보관합니다. 교육과정 원문과 구분되는 해석입니다.':'교육과정에 실제 제시된 문장만 입력하세요. 자료는 교사 제공·미대조 상태로 보관합니다.'));
    field(box,'본문','text',suggestion||current?.text||'',null,'area');
    field(box,'출처·자료명·쪽수','sourceRef',current?.sourceRef||'');
  },d=>action('designBasis',{section,...d}),'이 기록으로 저장');
}
async function coreBrowser(){
  if(working)return;
  const name=unit.name;
  let result;
  lock(true);status('교육과정 원문 조회 중… · 생성 AI 호출 0회');
  try{result=await api('curriculum-core?unit='+encodeURIComponent(name));}finally{lock(false);}
  const selected=new Set();let generation=0;
  modal('교육과정 핵심 아이디어 · 무료 원문 조회',box=>{
    box.append(empty('공식 원문을 조회합니다. 생성 AI 호출과 비용은 발생하지 않습니다. 영역을 살펴보고 필요한 원문만 선택하세요.'));
    const subject=field(box,'교과','coreSubject',result.subject,result.subjects.map(s=>[s,s]));
    if(!result.subject){subject.add(new Option('교과를 선택하세요',''),0);subject.value='';}
    const edition=field(box,'자료 버전','coreEdition',result.edition,[['2022.12','2022 개정 원문'],['2026.01','2026 부분 개정본 · 적용 시기 확인']]);
    const list=el('div');box.append(list);
    function show(){
      list.replaceChildren(empty(result.note));
      if(!result.records.length)list.append(empty('이 교과·버전의 대조된 원문이 없습니다. 다른 교과 자료로 대체하지 않습니다.'));
      for(const r of result.records){
        const article=el('article',null,'candidate'),label=el('label'),check=el('input');check.type='checkbox';
        check.onchange=()=>check.checked?selected.add(r.id):selected.delete(r.id);
        label.append(check,document.createTextNode(' '+r.area));article.append(label,pre(r.text),empty(r.sourceTitle+' · PDF '+r.pdfPage+'쪽'+(r.printedPage?' · 인쇄 '+r.printedPage+'쪽':'')));
        const link=el('a','NCIC 원문 확인');link.href=r.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';article.append(link);list.append(article);
      }
    }
    const load=run(async()=>{
      const ticket=++generation;selected.clear();list.replaceChildren(empty('공식 원문 불러오는 중…'));$('submit').disabled=true;
      try{const next=await api('curriculum-core?unit='+encodeURIComponent(name)+'&subject='+encodeURIComponent(subject.value)+'&edition='+edition.value);
        if(ticket!==generation)return;result=next;show();
      }finally{if(ticket===generation)$('submit').disabled=false;}
    });
    subject.onchange=load;edition.onchange=load;show();
  },async()=>{
    if(!selected.size)throw Error('저장할 원문을 선택하세요.');
    if(unit.name!==name)throw Error('단원이 변경됐습니다. 다시 조회하세요.');
    if(unit.sources.some(s=>s.designSection==='curriculumCore')&&!confirm('기존 핵심 아이디어 자료 기록을 선택한 원문으로 바꿀까요? 교사 확정안은 변경하지 않습니다.'))return;
    await action('adoptCore',{ids:[...selected]});
  },'선택한 원문을 단원 자료에 저장');
}
async function api(path,payload){
  const r=await fetch('/api/'+path,payload?{method:'POST',headers:{'Content-Type':'application/json','X-Workspace':'local'},body:JSON.stringify(payload)}:{});
  const data=await r.json();if(!r.ok)throw Error(data.error||'요청을 마치지 못했습니다.');return data;
}
function draftKey(){return 'cbi-web-draft:'+unit?.name;}
function status(msg){$('status').textContent=msg;}
function lock(value){
  working=value;
  $('request').disabled=value||!unit;
  for(const n of document.querySelectorAll('button,select'))n.disabled=value;
  if(!value){for(const id of ['send','previewBtn','add','evidence','note','download','target','stage','prepareStage','designCheck','designFlow'])$(id).disabled=!unit;$('historySelect').disabled=!unit?.turns.length;$('latestTurn').disabled=!unit?.turns.length;}
}
async function reload(name){
  if(name!==unit?.name){$('preview').replaceChildren();$('target').dataset.value='';$('stage').value='analysis';guidedStage=null;}
  index=await api('index');unit=name && index.units.includes(name)?await api('unit?unit='+encodeURIComponent(name)):null;
  if(index.cloud){
    document.querySelector('.libraryFoot').textContent='서버 저장소';
    mode='live';
    let access=$('cloudAccess');
    if(!access){
      access=button('실제 에이전트 연결',()=>modal('실제 에이전트 연결',box=>{
        field(box,'운영자가 안내한 체험 접근 코드','code','',null,'password');
        box.append(empty('운영자가 허용한 실제 AI를 이용합니다. 자료를 외부 AI에 보내기 전에 요청별로 확인합니다. 이용자에게 별도 결제를 요구하지 않습니다.'));
      },async d=>{await api('access',{code:d.code});await reload(unit?.name);},'연결'));
      access.id='cloudAccess';document.querySelector('header').append(access);
    }
    access.textContent=index.paid?'실제 에이전트 연결됨':'실제 에이전트 연결';
  }
  if(unit)localStorage.setItem('cbi-web-unit',name);render();
}
async function action(type,data={},name=unit?.name){
  if(working)throw Error('진행 중인 요청이 있습니다.');
  const rev=unit?.rev,started=Date.now();let finished=false,lastStage='요청 준비 중';lock(true);status(lastStage+'…');
  const actual=['talk','analyze'].includes(type)&&data.mode==='live';
  const paint=()=>{if(!finished&&working)status((actual?'실제 AI 요청 · ':'')+lastStage+' · '+Math.floor((Date.now()-started)/1000)+'초 경과'+(actual?' · 중복 전송을 막고 있습니다.':''));};
  const timer=setInterval(async()=>{paint();try{const r=await api('status?unit='+encodeURIComponent(name));if(!finished&&working&&r.stage){lastStage=r.stage;paint();}}catch{}},1000);
  try{
    const r=await api('action',{action:type,name,rev,...data});
    await reload(name);status(r.message||'무료 점검 완료 · 생성 호출 0회');return r;
  }catch(e){
    try{await reload(name);}catch{}
    status(e.message);throw e;
  }finally{finished=true;clearInterval(timer);lock(false);}
}
function run(fn){return async()=>{try{await fn();}catch(e){status(e.message);}};}
function modal(title,build,submit,label='저장'){
  $('dialog').classList.remove('wide','writing');
  $('dialogTitle').textContent=title;$('controls').replaceChildren();$('formError').textContent='';
  build($('controls'));formAction=submit;$('submit').textContent=label;$('submit').hidden=!submit;$('dialog').showModal();
}
function field(box,label,id,val='',options=null,type='text'){
  const l=el('label',label);l.htmlFor='field-'+id;box.append(l);
  const n=el(options?'select':type==='area'?'textarea':'input');n.id=l.htmlFor;n.name=id;
  if(options)for(const [v,t] of options)n.add(new Option(t,v));else if(type==='area')n.rows=4;else n.type=type;
  if(type!=='file')n.value=val;box.append(n);return n;
}
function openRequestEditor(){
 if(!unit||working)return;
 const name=unit.name,key='cbi-request-editor:'+name;
 modal('교사의 요청 넓게 작성',box=>{
  box.append(empty('여러 문단을 작성한 뒤 입력창에 적용하세요. 적용만으로 AI를 전송하지 않습니다. 닫아도 이 브라우저 탭의 작성 중 문안은 유지됩니다.'));
  const text=field(box,'작성 중인 요청 · 최대 12,000자','text',sessionStorage.getItem(key)??$('request').value,null,'area');
  text.maxLength=12000;text.className='request-editor';text.oninput=()=>sessionStorage.setItem(key,text.value);
  box.append(button('취소 · 원래 입력 유지',()=>$('dialog').close()));
 },d=>{
  if(unit?.name!==name)throw Error('단원이 변경되었습니다. 현재 단원을 확인하세요.');
  if(d.text.length>12000)throw Error('요청은 12,000자 이내로 작성하세요.');
  $('request').value=d.text;sessionStorage.setItem(draftKey(),d.text);sessionStorage.removeItem(key);
  status('요청문을 입력창에 적용했습니다. AI 요청은 전송하지 않았습니다.');
 },'입력창에 적용 · 전송 안 함');
 $('dialog').classList.add('wide','writing');
}
$('close').onclick=()=>$('dialog').close();
$('form').onsubmit=async e=>{
  e.preventDefault();if(!formAction||working)return;
  const data=Object.fromEntries(new FormData(e.currentTarget));
  try{await formAction(data);$('dialog').close();}catch(err){$('formError').textContent=err.message;}
};
function metaForm(create){
  modal(create?'새 단원 만들기':'단원 정보',box=>{
    if(create)field(box,'단원명','name');
    field(box,'교과','subject',create?'':unit.meta.subject);
    field(box,'학년군','grade',create?'5~6학년군':unit.meta.grade,[['1~2학년군','1~2학년군'],['3~4학년군','3~4학년군'],['5~6학년군','5~6학년군']]);
  },d=>action(create?'create':'meta',d,create?d.name:unit.name),create?'단원 만들기':'저장');
}
function inline(node,text){
  for(const s of text.split(/(\*\*[^*]+\*\*)/g))node.append(s.startsWith('**')?el('strong',s.slice(2,-2)):document.createTextNode(s));
}
function markdown(text){
  const box=el('div'),lines=text.split('\n');let list=null;
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    if(line.startsWith('|') && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i+1]||'')){
      list=null;const wrap=el('div',null,'tablewrap'),table=el('table');let j=i;
      while(j<lines.length && lines[j].trim().startsWith('|')){
        if(j!==i+1){const tr=el('tr');for(const c of lines[j].trim().replace(/^\||\|$/g,'').split('|')){const cell=el(j===i?'th':'td');inline(cell,c.trim());tr.append(cell);}table.append(tr);}j++;
      }wrap.append(table);box.append(wrap);i=j-1;continue;
    }
    const li=line.match(/^([-*]|\d+\.)\s+(.*)/);
    if(li){const tag=/\d/.test(li[1])?'ol':'ul';if(list?.localName!==tag){list=el(tag);box.append(list);}const n=el('li');inline(n,li[2]);list.append(n);continue;}
    list=null;if(!line)continue;const n=el(/^#{1,6} /.test(line)?'h4':'p');inline(n,line.replace(/^#{1,6} /,''));box.append(n);
  }return box;
}
function edit(key){
  const rich=index.fields[key[0]],item=unit.items[key]||{},multi=/^[GQLE]$/.test(key);
  modal('교사 확정안 편집',box=>{
    field(box,'항목 ID','key',multi?key+(1+Math.max(0,...Object.keys(unit.items).filter(k=>new RegExp('^'+key+'\\d+$').test(k)).map(k=>Number(k.slice(1))))):key).readOnly=true;
    field(box,'확정 문안','text',item.text||'',null,'area');field(box,'연결할 확정 항목 ID (쉼표로 구분)','links',(item.links||[]).join(', '));
    for(const k of rich||[])field(box,k,k,item.details?.[k]||'');
  },d=>action('set',{key:d.key,text:d.text,links:d.links.split(',').map(x=>x.trim()).filter(Boolean),details:rich?Object.fromEntries(rich.map(k=>[k,d[k]])):undefined}),'이 문안으로 확정');
}
function candidate(p){
  const box=el('article',null,'candidate');box.append(el('h3','검토 후보 #'+p.id+' · '+p.key),el('span',stateLabel(p.status),'state-badge '+stateClass(p.status)),el('p',p.text));
  if(p.details)box.append(pre(p.details));if(p.links.length)box.append(empty('연결 · '+p.links.join(', ')));
  if(['검토 중','보류'].includes(p.status))for(const [v,t] of [['accept','그대로 확정'],['hold','보류'],['reject','채택하지 않음']]){
    box.append(button(t,run(async()=>{if(confirm('#'+p.id+' 후보를 '+t+'할까요?'))await action('decision',{id:p.id,choice:v});})));
  }
  if(/^G[1-9]\d*$/.test(p.key)&&['검토 중','보류'].includes(p.status))box.append(button('수정 후 확정',()=>{
    modal(p.key+' 수정 후 확정',box=>{box.append(empty('선택한 후보를 미리 채웠습니다. 수정 후 확정하면 해당 일반화가 변경됩니다.'));field(box,'확정 문안','text',p.text,null,'area');},d=>action('confirmEditedGeneralization',{id:p.id,text:d.text}),'이 문안으로 확정');
  }));return box;
}
function stateLabel(status){return ({'검토 중':'교사 검토 전','채택':'교사 확정','미채택':'채택하지 않음','수정하여 채택':'수정 후 교사 확정'})[status]||status;}
function stateClass(status){return ['채택','수정하여 채택'].includes(status)?'confirmed':status==='검토 중'?'pending':status==='보류'?'held':'neutral';}
function importGeneralization(){
  const answers=unit.turns.flatMap((t,i)=>t.answer.split(/\n\s*\n/).map(text=>({turn:i+1,text:text.trim()})).filter(x=>x.text));
  if(!answers.length){status('먼저 저장된 협의 답변이 있어야 문장을 가져올 수 있습니다.');return;}
  const next='G'+(1+Math.max(0,...[...Object.keys(unit.items),...unit.proposals.map(p=>p.key)].filter(k=>/^G\d+$/.test(k)).map(k=>Number(k.slice(1)))));
  modal('기존 답변에서 일반화 후보 가져오기 · 무료',box=>{
    box.append(empty('답변 문단을 선택하세요. 원문에서 일반화 문장만 마우스로 선택한 뒤 아래 버튼을 누를 수도 있습니다. 이 단계는 후보 등록이며 확정이 아닙니다.'));
    const select=field(box,'답변 문단 선택','paragraph','',[['','선택하세요'],...answers.map((a,i)=>[String(i),'협의 '+a.turn+' · '+a.text.slice(0,90)])]);
    const quote=field(box,'선택한 원문','text','',null,'area');quote.readOnly=true;
    const turn=field(box,'원본 협의 번호','turn','');turn.readOnly=true;
    select.onchange=()=>{const a=answers[Number(select.value)];quote.value=select.value===''?'':a.text;turn.value=select.value===''?'':String(a.turn);};
    box.append(button('원문에서 선택한 문장만 가져오기',()=>{const start=quote.selectionStart,end=quote.selectionEnd;if(end>start)quote.value=quote.value.slice(start,end);}));
    field(box,'등록할 일반화','key',next,[...new Set([...Object.keys(unit.items).filter(k=>/^G\d+$/.test(k)),...unit.proposals.map(p=>p.key).filter(k=>/^G\d+$/.test(k)),next])].map(k=>[k,k]));
  },d=>action('importGeneralization',{key:d.key,text:d.text,turn:Number(d.turn)}),'검토 후보로 등록 · 무료');
}
function generalizationCandidates(box){
  const active=unit.proposals.filter(p=>/^G[1-9]\d*$/.test(p.key)&&['검토 중','보류'].includes(p.status));
  box.append(el('h4','일반화 검토 후보'));
  if(active.length){
    box.append(empty('문장별로 그대로 확정, 수정 후 확정, 보류 또는 채택하지 않음을 선택하세요. 확정하면 해당 일반화의 현재 확정안이 변경되므로 확인 후 진행합니다.'));
    for(const p of active)box.append(candidate(p));
  }else{
    box.append(empty('등록된 일반화 검토 후보가 없습니다. AI 답변 본문에만 있는 문장은 자동으로 후보나 확정안이 되지 않습니다. 아래에서 기존 답변의 문장을 선택해 후보로 가져올 수 있습니다.'));
  }
}
function checkSection(key){return /^[GQLE]\d+$/.test(key)?key[0]:key==='관련개념'||/렌즈/.test(key)?'concepts':key==='핵심아이디어'?'핵심아이디어':key;}
function issueGroup(issue){return /수업 준비|자료 확인|자료 변경|근거 대조/.test(issue.kind)?'자료 및 수업 준비':/연결/.test(issue.kind)?'연결 정보':'설계 상태';}
function showDesignCheck(result,view='issues'){
 modal(view==='flow'?'전체 설계 흐름':'확인할 사항 · 무료 구조 점검',box=>{
  box.append(button(view==='flow'?'확인할 사항 보기':'전체 설계 흐름 보기',()=>{$('dialog').close();showDesignCheck(result,view==='flow'?'issues':'flow');}));
  if(view==='flow'){
  box.append(empty(result.note),el('h3','전체 설계 흐름 · 저장된 연결만 표시'));
  for(const s of result.standards)box.append(empty(s.code+' · '+s.text+' · '+s.status));
  const table=el('table',null,'flow-table'),head=el('tr');for(const label of ['성취기준(평가에 명시)','일반화','탐구질문','차시','평가·시기'])head.append(el('th',label));table.append(head);
  for(const row of result.flow){const tr=el('tr');const codes=[...new Set(row.assessments.flatMap(e=>e.standards.match(/\d+[가-힣]+\d+-\d+/g)??[]))];for(const text of [codes.join(', ')||'코드 연결 미확인',row.generalization+' · '+row.text,row.questions.join(', ')||'연결 미확인',row.lessons.join(', ')||'연결 미확인',row.assessments.map(e=>e.id+' · '+e.timing).join(' / ')||'연결 미확인'])tr.append(el('td',text));table.append(tr);}box.append(table);
  if(!result.flow.length)box.append(empty('확정된 일반화가 없습니다.'));
  for(const item of result.unlinked)box.append(empty('흐름 연결 미확인 · '+item.key+' · '+item.text+' · '+(item.standards||'')+' · '+(item.timing||'')));
  }else{
  box.append(empty(result.note),empty('아래 개수는 교육적 오류 개수가 아닙니다. 저장 상태·연결 기록·준비 확인을 구분한 목록입니다.'));
  box.append(el('h3','확정 '+result.confirmed.length+'개 · 미확정 후보 '+result.pending.length+'개'));
  for(const p of result.excluded)box.append(empty('확정되지 않은 과거 후보 · #'+p.id+' '+p.key+' · '+p.status+' · 번호의 공백 자체는 오류가 아닙니다.'));
  const noConfirmed=result.confirmed.length===0;
  if(noConfirmed)box.append(el('h3','아직 점검할 확정 설계안이 없습니다.'),empty('설계 요소를 작성·확정하면 저장된 연결 관계와 미확정 항목 참조를 확인할 수 있습니다. 미확정 후보와 자료에 관한 확인 사항은 아래에 별도로 표시합니다.'));
  else if(!result.issues.length)box.append(empty('규칙에서 발견한 경고가 없습니다. 교육적 정합성 확인 완료라는 뜻은 아닙니다.'));
  for(const category of ['설계 상태','연결 정보','자료 및 수업 준비']){
  const issues=result.issues.filter(i=>issueGroup(i)===category);box.append(el('h3',category+' · '+issues.length+'개'));
  if(!issues.length)box.append(empty(noConfirmed?'현재 저장 내용에서 표시할 확인 사항이 없습니다. 확정 설계안 점검 전입니다.':'규칙에서 확인할 사항이 발견되지 않았습니다.'));
  for(const issue of issues){const item=el('div');item.append(el('p','['+issue.kind+'] '+issue.key+' · '+issue.message));
   const section=checkSection(issue.key);
   item.append(button('해당 항목 보기',()=>{$('dialog').close();revealPanel('right');const target=document.querySelector('#items details[data-section="'+section+'"]');if(target){target.open=true;target.scrollIntoView({block:'nearest'});}}));
   item.append(button('재검토 요청 준비',()=>{$('dialog').close();if(prepareStage(groups.some(g=>g[1]===section)?section:'analysis')){$('request').value+='\n추가로 다음 구조 점검 결과를 교육적으로 재검토해 줘: '+issue.key+' · '+issue.message;sessionStorage.setItem(draftKey(),$('request').value);}}));box.append(item);
  }
  }
  }
 },null);
 $('dialog').classList.add('wide');
}
async function designCheck(view='issues'){if(!unit||working)return;const result=await api('design-check?unit='+encodeURIComponent(unit.name));showDesignCheck(result,view);}
let panelLayout={left:false,right:false};
try{panelLayout={...panelLayout,...JSON.parse(localStorage.getItem('cbi-panel-layout')||'{}')};}catch{}
function applyPanels(){
 const workspace=document.querySelector('.workspace');workspace.classList.toggle('hide-left',Boolean(panelLayout.left));workspace.classList.toggle('hide-right',Boolean(panelLayout.right));
 $('leftToggle').textContent=panelLayout.left?'단원·자료 펼치기':'단원·자료 접기';$('rightToggle').textContent=panelLayout.right?'설계안 펼치기':'설계안 접기';
 $('leftToggle').setAttribute('aria-expanded',String(!panelLayout.left));$('rightToggle').setAttribute('aria-expanded',String(!panelLayout.right));
 if(matchMedia('(max-width:940px)').matches){$('leftToggle').textContent='단원·자료';$('rightToggle').textContent='현재 설계안';$('leftToggle').setAttribute('aria-expanded',String($('library').classList.contains('open')));$('rightToggle').setAttribute('aria-expanded',String($('plan').classList.contains('open')));}
 $('focusView').textContent=panelLayout.left&&panelLayout.right?'기본 화면으로':'협의 넓게 보기';
 localStorage.setItem('cbi-panel-layout',JSON.stringify(panelLayout));
}
function revealPanel(side){panelLayout[side]=false;if(matchMedia('(max-width:940px)').matches)$(side==='left'?'library':'plan').classList.add('open');applyPanels();}
function jumpToTurn(number,reply=false){
 const selector=reply?'[data-reply="'+number+'"]':'[data-turn="'+number+'"]';
 const target=$('timeline').querySelector(selector);if(target){target.scrollIntoView({block:'start',behavior:'auto'});$('historySelect').value=String(number);}
}
function captureTimeline(timeline,name){return {sameUnit:timeline.dataset.unit===name,top:timeline.scrollTop,atBottom:timeline.scrollHeight-timeline.clientHeight-timeline.scrollTop<80};}
function restoreTimeline(timeline,state,name){timeline.dataset.unit=name;timeline.scrollTop=state.sameUnit?(state.atBottom?timeline.scrollHeight:state.top):0;}
function render(){
  const timeline=$('timeline'),scrollState=captureTimeline(timeline,unit?.name||'');
  $('units').replaceChildren(...index.units.map(name=>{const b=button(name,run(async()=>{await reload(name);$('preview').replaceChildren();status('');$('library').classList.remove('open');}));if(name===unit?.name)b.className='active';return b;}));
  if(!index.units.length)$('units').append(empty('등록된 단원이 없습니다.'));
  $('current').textContent=unit?.name||'단원 선택';$('meta').textContent=unit?[unit.meta.subject,unit.meta.grade].join(' · '):'개념기반 탐구수업';
  $('unitbar').replaceChildren(el('small',index.cloud&&!index.paid?'접근 코드 연결 후 실제 협의 가능':mode==='live'?'실제 AI 협의 · 판단 v'+version:'화면 연습용 모의 협의 · 판단 v'+version));if(unit)$('unitbar').append(button('단원 정보',()=>metaForm(false)));
  $('usageHint').textContent=index.aiUsage?'오늘 이 브라우저 요청 '+index.aiUsage.sessionUsed+'/'+index.aiUsage.sessionLimit+'회 · 지금 이용 가능 '+index.aiUsage.remaining+'회 (운영 전체 한도 반영)':index.cloud?'실제 AI 연결 후 이용 가능한 요청 횟수를 확인할 수 있습니다.':'로컬 모드 · 운영 서버의 요청 횟수 정보 없음';
  $('send').textContent=mode==='live'?'AI에게 협의 요청':'모의 협의 실행';
  const storageNotice=$('storageNotice');
  if(storageNotice){
    storageNotice.hidden=!index.storage;storageNotice.replaceChildren();
    if(index.storage){
      storageNotice.append(el('p',index.storage.synced?'저장 완료 · 이 브라우저에서 이어서 설계할 수 있습니다.':'저장 미완료 · 현재 서버에 남은 자료를 내보내 보관하세요. AI 요청은 연결 복구 후 사용할 수 있습니다.'));
      if(!index.storage.synced)storageNotice.append(button('저장 다시 시도',run(async()=>{await api('sync',{});await reload(unit?.name);status('Supabase 저장을 확인했습니다. AI 호출은 하지 않았습니다.');})));
    }
  }
  for(const id of ['sources','standards','timeline','items','notes','target'])$(id).replaceChildren();
  const previousStage=$('stage').value;
  $('stage').replaceChildren(...groups.map(([label,key])=>new Option(label,key)),new Option('전체 단원 검토','whole'));
  $('stage').value=previousStage||'analysis';
  syncScope();
  $('request').value=unit?sessionStorage.getItem(draftKey())||'':'';
  if(!unit?.turns.length){
    const box=el('div',null,'empty');box.append(el('h2',unit?'이 단원의 설계를 시작해 볼까요?':'어떤 단원을 설계할까요?'),
      el('p',unit?'교육과정 근거를 확인하거나 가지고 계신 자료를 등록해 시작하세요.':'단원을 만들면 자료와 협의 기록, 교사가 확정한 설계안을 함께 보관할 수 있습니다.'));
    if(unit){const starts=el('div',null,'start-actions');starts.append(button('① 교육과정 근거 찾기',run(()=>action('evidence'))),button('② 내 자료 등록하기',()=>$('add').click()),button('③ 교육과정 분석 협의 준비',()=>prepareStage('analysis')));box.append(starts,empty('권장 시작 순서입니다. 필요한 설계 항목으로 언제든 이동할 수 있습니다. 자료 조회·등록과 요청 준비는 AI 생성 횟수를 사용하지 않습니다.'));}else box.append(button('＋ 새 단원 만들기',()=>metaForm(true)));$('timeline').append(box);
  }
  $('historySelect').replaceChildren(new Option('이전 협의 선택',''),...(unit?.turns||[]).map((t,i)=>new Option((i+1)+'회 · '+t.request.replace(/\s+/g,' ').slice(0,55),String(i+1))));
  document.querySelector('main').classList.toggle('has-conversation',Boolean(unit?.turns.length));
  for(const [turnIndex,t] of (unit?.turns||[]).entries()){
    const teacher=el('article',null,'turn teacher');teacher.append(el('h3','교사의 요청'),el('p',t.request));
    const reply=el('article',null,'turn');reply.append(el('h3',t.mode==='mock'?'에이전트 협의 의견 · 무료 모의 응답':'에이전트 협의 의견'),markdown(t.answer));
    teacher.dataset.turn=String(turnIndex+1);reply.dataset.reply=String(turnIndex+1);
    if(t.stage==='analysis')reply.append(button('분석 기록에 정리',()=>basisEditor('analysis',t.answer)));
    if(t.receipt)reply.append(el('div','실제 처리 결과\n'+t.receipt,'receipt'));$('timeline').append(teacher,reply);
  }
  for(const p of unit?.proposals||[])$('timeline').append(candidate(p));
  for(const s of unit?.sources||[]){const details=el('details');details.append(el('summary',s.title),empty(s.kind),el('p',s.text));$('sources').append(details);}
  for(const f of unit?.files||[]){
    const details=el('details');details.append(el('summary',f.title),el('p',f.filename+' · '+f.pages+'쪽 · '+f.status));
    if(f.analyzedAt)details.append(button('판독 결과',run(async()=>{const r=await api('reading?unit='+encodeURIComponent(unit.name)+'&id='+f.id);modal('첨부 판독 · 미대조',box=>box.append(pre(r.reading)),null);})));
    details.append(button(f.analyzedAt?'AI 재판독':'AI 판독',run(async()=>{
      if(!index.paid)throw Error('유료 허용 모드와 서버 API 키가 필요합니다.');
      if(confirm('이 파일을 외부 AI로 보내 판독할까요? 실제 AI 요청 횟수를 사용합니다.'))await action('analyze',{id:f.id,again:!!f.analyzedAt,mode:'live',approved:true,token:crypto.randomUUID()});
    })),button('삭제',run(async()=>{if(confirm('원본과 판독 결과를 삭제할까요?'))await action('remove',{id:f.id});})));$('sources').append(details);
  }
  if(!$('sources').children.length)$('sources').append(empty('등록한 자료가 없습니다.'));
  for(const s of unit?.evidence||[]){const d=el('details');d.append(el('summary',s.code),el('p',s.text),empty('MCP 확인 상태 · '+s.verificationStatus),pre(s.location??s.sourceRefs));$('standards').append(d);}
  if(!$('standards').children.length)$('standards').append(empty(unit?.evidenceStatus||'조회한 근거가 없습니다.'));
  for(const [label,key,rx] of groups){
    if(!rx){
      const d=el('details'),record=unit?.sources.find(s=>s.designSection===key);
      d.dataset.section=key;
      const sm=el('summary',label);sm.append(el('small',record?'기록됨':'등록 전','state-badge '+(record?'confirmed':'neutral')));d.append(sm);
      d.append(empty(key==='analysis'?'교육과정과 단원 전개 방향에 대한 분석·해석':'교육과정의 교과·영역 핵심 아이디어 원문 · 단원 핵심 아이디어와 구분'));
      if(record){d.append(el('p',record.text),empty(record.kind));if(record.sourceRef)d.append(empty('출처 · '+record.sourceRef));}
      if(unit){
        if(key==='curriculumCore')d.append(button('교육과정 원문 조회 · 무료',run(coreBrowser)),button('이 원문으로 협의',()=>prepareStage(key)));
        else d.append(button('이 항목 협의',()=>prepareStage(key)));
        d.append(button(record?'기록 수정':'기록 작성',()=>basisEditor(key)));
      }
      $('items').append(d);continue;
    }
    const d=el('details'),sm=el('summary',label),rows=Object.entries(unit?.items||{}).filter(([k])=>rx.test(k)).sort(([a],[b])=>Number(a.match(/\d+$/)?.[0]||0)-Number(b.match(/\d+$/)?.[0]||0));
    d.dataset.section=key;
    const count=(unit?.proposals||[]).filter(p=>rx.test(p.key)&&['검토 중','보류'].includes(p.status)).length;
    sm.append(el('small',(rows.length?'확정 '+rows.length+'개':count?'':'작성 전')+(count?(rows.length?' · ':'')+'검토 중 '+count+'개':''),'state-badge '+(count?'pending':rows.length?'confirmed':'neutral')));d.append(sm);
    for(const [k,v] of rows){
      const row=key==='L'?el('details'):el('div');
      if(key==='L')row.append(el('summary',k+' · '+(v.details?.차시범위||'차시 범위 미기록')+' · '+v.text));else row.append(el('p',k+' · '+v.text));
      if(v.details)row.append(pre(v.details));if(v.links?.length)row.append(empty('연결 · '+v.links.join(', ')));if(key!=='concepts')row.append(button('수정',()=>edit(k)));d.append(row);
    }
    if(unit){
      if(key==='G'){generalizationCandidates(d);d.append(button('기존 답변에서 후보 가져오기 · 무료',importGeneralization));}
      if(key==='concepts'){
        for(const [id,label] of [['개념렌즈','개념렌즈'],['관련개념','관련 개념']]){
          const actions=el('div',null,'concept-actions');actions.append(el('h4',label));
          if(id==='관련개념')actions.append(button('관련 개념 후보 추출 · 무료',relatedBrowser),button('개념 간 관계 AI 검토',()=>prepareConcept(id)));
          else actions.append(button(label+' 작성',()=>prepareConcept(id)));
          actions.append(button(label+' 확정 · 무료',()=>confirmConcept(id)));d.append(actions);
        }
      }else{
        d.append(button('이 항목 협의',()=>prepareStage(key)));
        if(!rows.length||key.length===1)d.append(button(key==='G'?'＋ 일반화 직접 작성·확정':'＋ 직접 작성',()=>edit(key)));
      }
    }
    $('items').append(d);
  }
  for(const n of unit?.notes||[])$('notes').append(el('p',n.text));
  if(!$('notes').children.length)$('notes').append(empty('저장한 메모가 없습니다.'));
  lock(working);
  restoreTimeline(timeline,scrollState,unit?.name||'');
  applyPanels();
}
$('new').onclick=()=>metaForm(true);
$('request').oninput=()=>{if(unit)sessionStorage.setItem(draftKey(),$('request').value);};
$('target').onchange=()=>{syncScope($('stage').value,$('target').value);};
$('prepareStage').onclick=()=>prepareStage($('stage').value);
$('stage').onchange=()=>{guidedStage=$('stage').value;syncScope($('stage').value,undefined);};
$('settings').onclick=()=>modal('협의 설정',box=>{
  field(box,'설계 판단 지식','version',version,[['1.1','v1.1 · 기본'],['1.2','v1.2 · 보강']]);
  field(box,'협의 모드','mode',mode,index.cloud?[['live','실제 에이전트 · 접근 코드 필요']]:[['mock','무료 모의 응답'],...(index.paid?[['live','실제 API · 유료']]:[])]);
  box.append(empty('v0.10 · GPT-6.2 Astra · high · 최대 8,000토큰. 설정은 다음 요청부터 적용됩니다.'));
  box.append(empty('운영 안내: 연결된 API 계정에 사용 비용이 청구됩니다. 이용자에게 별도 결제를 요구하지 않습니다. 요청 한도는 실패를 포함한 서버의 요청 시작 기록 기준이며 한국 시간 오전 9시(UTC 자정)에 갱신됩니다. 전송 중단·오류가 있어도 이미 처리된 요청에는 비용이 발생할 수 있습니다.'));
},d=>{version=d.version;mode=d.mode;render();},'적용');
$('note').onclick=()=>modal('판단 근거 메모',box=>field(box,'기억할 이유·수업 여건·쟁점','text','',null,'area'),d=>action('note',d));
$('evidence').onclick=run(()=>action('evidence'));
$('add').onclick=()=>modal('수업 자료 추가',box=>{
  field(box,'자료명','title');field(box,'자료 구분','kind','교사 제공 발췌',[['교사 제공 발췌','교사 제공 발췌 · 미대조'],['교사 해석','교사 해석']]);
  field(box,'본문을 붙여 넣거나 파일을 선택하세요','text','',null,'area');
  field(box,'파일 선택','file','',null,'file').accept='.txt,.md,.pdf,.png,.jpg,.jpeg';
  box.append(empty('텍스트 15,000자 · 파일당 8MiB · PDF 1~12쪽 · 이미지 16MP, 한 변 8,192px 이하. 자료 등록은 AI 생성 없이 처리하며 판독은 별도 AI 요청 횟수를 사용합니다. 학생 식별 정보는 제외해 주세요.'));
},async d=>{
  if(!d.file.size)return action('source',d);
  if(d.file.size>8388608)throw Error('파일은 최대 8MiB입니다.');
  const title=d.title.trim()||d.file.name;
  if(/\.(md|txt)$/i.test(d.file.name))return action('source',{title,kind:d.kind,text:new TextDecoder('utf-8',{fatal:true}).decode(await d.file.arrayBuffer())});
  const reader=new FileReader();const data=await new Promise((ok,no)=>{reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=no;reader.readAsDataURL(d.file);});
  return action('upload',{title,filename:d.file.name,data});
},'자료 등록');
const request=()=>({text:$('request').value,target:$('target').value,stage:guidedStage,version});
$('previewBtn').onclick=run(async()=>{const r=await action('preview',request());const d=el('details');d.open=true;d.append(el('summary','무료 요청 미리보기'),pre(r.preview));$('preview').replaceChildren(d);});
$('send').onclick=run(async()=>{
  if(index.storage&&!index.storage.synced)throw Error('먼저 Supabase 저장 연결을 복구해 주세요. 새 AI 요청을 전송하지 않았습니다.');
  if(index.cloud&&!index.paid)throw Error('상단의 실제 에이전트 연결에서 체험 접근 코드를 입력해 주세요.');
  if(mode==='live'&&!confirm('현재 단원 자료와 요청을 외부 AI로 보내 답변을 생성할까요? 실제 AI 요청 횟수를 사용합니다. 이용자에게 별도 결제를 요구하지 않습니다.'))return;
  await action('talk',{...request(),mode,approved:mode==='live',token:crypto.randomUUID()});guidedStage=null;sessionStorage.removeItem(draftKey());$('request').value='';$('preview').replaceChildren();
});
$('designCheck').onclick=run(()=>designCheck('issues'));
$('designFlow').onclick=run(()=>designCheck('flow'));
$('download').onclick=run(async()=>{const check=await api('design-check?unit='+encodeURIComponent(unit.name));modal('설계안 내보내기',box=>{
  box.append(empty(check.note),el('p','무료 구조 점검 · 확인할 사항 '+check.issues.length+'개 · 미확정 후보 '+check.pending.length+'개'),button('전체 설계 흐름 보기',()=>{$('dialog').close();showDesignCheck(check,'flow');}),button('확인할 사항 보기',()=>{$('dialog').close();showDesignCheck(check,'issues');}));
  field(box,'다운로드할 문서','kind','final',[['final','교사용 최종안 · Markdown'],['record','전체 협의 기록 · Markdown'],['audit','기술 감사 자료 · JSON']]);box.append(empty('전체 기록과 감사 자료에는 교사 자료와 사적인 대화가 포함됩니다.'));
},async d=>{if(d.kind==='final'&&check.issues.length&&!confirm('구조 점검에서 확인할 사항 '+check.issues.length+'개가 있습니다. 미확정 후보는 본문에서 제외하고 현재 확정안만 다운로드할까요?'))throw Error('다운로드를 취소했습니다. 점검 결과를 먼저 확인하세요.');const r=await action('export',d);const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([r.content],{type:'text/plain;charset=utf-8'}));link.download=r.filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);},'다운로드');});
$('leftToggle').onclick=()=>{if(matchMedia('(max-width:940px)').matches){$('plan').classList.remove('open');$('library').classList.toggle('open');}else panelLayout.left=!panelLayout.left;applyPanels();};
$('rightToggle').onclick=()=>{if(matchMedia('(max-width:940px)').matches){$('library').classList.remove('open');$('plan').classList.toggle('open');}else panelLayout.right=!panelLayout.right;applyPanels();};
$('focusView').onclick=()=>{const reset=panelLayout.left&&panelLayout.right;panelLayout.left=panelLayout.right=!reset;$('library').classList.remove('open');$('plan').classList.remove('open');applyPanels();};
$('expandInput').onclick=openRequestEditor;
$('latestTurn').onclick=()=>jumpToTurn(unit?.turns.length,true);
$('historySelect').onchange=()=>{if($('historySelect').value)jumpToTurn(Number($('historySelect').value));};
reload(localStorage.getItem('cbi-web-unit')).catch(e=>status(e.message));

