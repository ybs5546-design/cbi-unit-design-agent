import {createRequire} from 'node:module';
import {realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';

function gradeBand(grade){
  const numbers=grade.match(/[1-6]/g)??[];
  if(!numbers.length) return null;
  const bands=new Set(numbers.map(n=>['1-2','3-4','5-6'][Math.floor((Number(n)-1)/2)]));
  return bands.size===1?[...bands][0]:null;
}
const codes=text=>text.match(/\d[가-힣]{1,8}\d{2}-\d{2}/g)??[];
function keywords(text){
  return (text.match(/[가-힣]{2,}/g)??[])
    .map(s=>s.replace(/(?:으로는|으로|에서|에는|에도|처럼|의|을|를|과|와|은|는|이|가|에)$/,''))
    .filter(s=>s.length>=2 && !/^(?:교육과정|성취기준|일반화|단원|설계|질문|탐구|활동|교과서|자료|검토|분석|해줘|주세요|다시|어떻게|학생|내용체계표|수업)$/.test(s));
}

// Search summaries select candidates. Only checked detail records can supply citable codes.
export async function findEvidence(unit,question,call,band,signal,prior,refresh=false,stable=false){
  const scope={subject:unit.meta.subject,gradeBand:band};
  const searches=[];
  const selected=new Set();
  const sourceText=unit.teacherSources.map(s=>s.title+' '+s.text).join('\n');
  const stateCodes=codes(JSON.stringify([unit.items,unit.notes,unit.proposals.filter(p=>p.status==='검토 중')]));
  const queries=stable?[...codes(question),unit.title,...codes(sourceText),...stateCodes]:[...codes(question),...codes(sourceText),...stateCodes,unit.title,...keywords(question).slice(0,5),
    ...keywords(unit.title),...unit.teacherSources.flatMap(s=>keywords(s.title)).slice(0,4),
    ...unit.teacherSources.flatMap(s=>keywords(s.text).slice(0,3)).slice(0,6)];
  for(const query of [...new Set(queries)].slice(0,18)){
    if(query!==unit.title && keywords(unit.title).includes(query) && searches.some(s=>s.query===unit.title && s.codes.length)) continue;
    signal?.throwIfAborted();
    let tool='search_standards';
    const args={...scope,query,limit:8};
    let result=await call(tool,args);
    if(!result.total){
      tool='search_standard_text';
      result=await call(tool,args);
    }
    searches.push({query,tool,total:result.total,codes:result.total<=8?result.results.map(r=>r.code):[]});
    // Broad keyword hits alone do not establish which standards a teacher intended.
    if(result.total>8) continue;
    for(const hit of result.results) selected.add(hit.code);
  }
  const previous=prior?.records??unit.turns.at(-1)?.trace?.officialSources??[];
  for(const s of stable?[]:previous){
    if(s.provider==='curriculum-kr' && s.subject===scope.subject && s.gradeBand===band) selected.add(s.code);
  }
  const records=new Map((refresh?[]:prior?.records??[]).map(s=>[s.code,s]));
  const requested=[...selected].filter(code=>!records.has(code)).slice(0,10);
  if(refresh && !stable) for(const s of previous) if(!requested.includes(s.code)) requested.push(s.code);
  const excluded=[];
  for(const code of requested){
    const s=await call('get_standard',{code});
    if(s.code!==code || s.subjectKorean!==scope.subject || s.gradeBand!==band ||
      !s.officialText?.trim() || s.verificationStatus!=='official-source-checked' || !s.sourceRefs?.length) continue;
    const [standard,...activities]=s.officialText.split(/\s*[<〈]\s*탐구 활동\s*[>〉]\s*/);
    if(/(?:지식\s*[·ㆍ]\s*이해|과정\s*[·ㆍ]\s*기능|가치\s*[·ㆍ]\s*태도|성취기준 해설)/.test(standard)){
      excluded.push({code,reason:'PDF 추출 문구 혼입 가능 · 원문 대조 필요'});continue;
    }
    records.set(code,{provider:'curriculum-kr',code,subject:s.subjectKorean,gradeBand:band,edition:'2022 개정',retrievedAt:new Date().toISOString(),
      title:[s.unit??s.module,s.domainKorean].filter(Boolean).join(' · '),text:standard.trim(),
      inquiryActivities:activities.join(' ').trim(),strand:s.strandKorean,location:s.evidence?.map(e=>e.locator)??s.sourceLocator??s.sourcePage,
      sourceRefs:s.sourceRefs,verificationStatus:s.verificationStatus});
  }
  const tableSources=unit.teacherSources.filter(s=>/내용\s*체계/.test(s.title)).map(s=>s.title);
  let domains=prior?.subjectDomains;
  if(/내용\s*체계|영역/.test(question) || !records.size){
    const curricula=await call('list_curricula',{});
    domains=curricula.find(c=>c.subjectKorean===scope.subject && c.gradeBands.includes(band))?.domains;
  }
  const unresolvedCodes=[...new Set([...codes(question),...codes(sourceText),...stateCodes])].filter(code=>!records.has('['+code+']'));
  return {records:[...records.values()],searches,excluded,unresolvedCodes,status:records.size?'조회됨':'연관 성취기준 미확인',scope,
    subjectDomains:domains,teacherTableSources:tableSources,
    note:'교과 영역 목록은 내용체계표 전문이 아니다. 조회된 성취기준 중 이번 설계 판단에 관련된 문장을 근거로 선택하고 교사의 자료·설계 제안과 구별한다. 내용체계표는 해당 교사 제공 자료를 확인하고 근거가 부족하면 필요한 부분을 요청한다.'};
}

export async function curriculumForTurn(unit,question,signal,log=()=>{},stable=false){
  const band=gradeBand(unit.meta.grade);
  if(!unit.meta.subject || !band) return {records:[],status:'교과·학년군 미지정',note:'/meta 로 교과와 학년군을 지정하면 MCP를 조회할 수 있다.'};
  const saved=unit.curriculumEvidence;
  const prior=saved?.scope.subject===unit.meta.subject && saved.scope.gradeBand===band?saved:undefined;
  const fingerprint=createHash('sha256').update(JSON.stringify(unit.teacherSources)).digest('hex');
  const desiredCodes=codes(JSON.stringify([question,unit.items,unit.notes,unit.proposals.filter(p=>p.status==='검토 중')]));
  const refresh=/정합성|재조회|다시\s*(?:조회|대조)|교육과정.{0,12}(?:부합|일치|맞는지)/.test(question);
  const extend=/추가.{0,6}(?:기준|조회)|(?:다른|새로운)\s*(?:단원|주제|기준)|(?:도|까지)\s*(?:연결|연계)|찾아|검색/.test(question);
  const reason=!prior?'첫 조회':refresh?'교육과정 재대조':prior.materialHash!==fingerprint?'교사 자료 변경':
    desiredCodes.some(code=>!prior.records.some(s=>s.code==='['+code+']') && !prior.unresolvedCodes?.includes(code))?'새 성취기준 코드':
    extend?'추가 근거 탐색':/영역/.test(question) && !prior.subjectDomains?'교과 영역 확인':
    !prior.records.length && prior.question!==question?'기존 검색 결과 없음':'단원 근거 재사용';
  if(reason==='단원 근거 재사용') return {...prior,reason,status:prior.records.length?'저장 근거 활용':'저장 근거 없음'};
  const entry=resolve(process.env.CBI_CURRICULUM_MCP_ENTRY || join(homedir(),'.codex','mcp','korean-elementary-learning-map',
    'node_modules','korean-elementary-learning-map-mcp','src','cli.mjs'));
  let client;
  try {
    const require=createRequire(realpathSync(entry));
    const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
    const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
    client=new Client({name:'cbi-design',version:'1.0'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:[entry],stderr:'ignore'}),{timeout:10000,signal});
    const call=async(name,args)=>{
      log('MCP 요청',{name,args});
      const r=await client.callTool({name,arguments:args},undefined,{timeout:5000,signal});
      log('MCP 응답',{name,args,response:r.content,isError:!!r.isError});
      if(r.isError) throw Error(name+' 조회 실패');
      return JSON.parse(r.content[0].text);
    };
    const evidence=await findEvidence(unit,question,call,band,signal,prior,refresh,stable);
    return {...evidence,reason,question,materialHash:fingerprint,server:client.getServerVersion(),packageVersion:require('../package.json').version,at:new Date().toISOString()};
  } catch(error){
    throw Error('로컬 교육과정 MCP 조회 중단 · '+error.message+' · MCP 설치 경로나 CBI_CURRICULUM_MCP_ENTRY를 확인하세요.');
  }finally{await client?.close();}
}
