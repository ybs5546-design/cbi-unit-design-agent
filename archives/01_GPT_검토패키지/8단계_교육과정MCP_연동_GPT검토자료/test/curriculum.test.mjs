import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,prepare,consult} from '../agent/core.mjs';
import {findEvidence} from '../agent/curriculum-mcp.mjs';

test('회차별 근거 선택 · 교과·학년·출처 대조 및 내용체계표 구분',async()=>{
  const u=blank('첫 주제');u.meta={subject:'시험교과',grade:'5~6학년군'};
  u.teacherSources=[{title:'내용체계표 발췌',text:'교사 자료',kind:'발췌'}];
  const code1='[6예99-01]',code2='[6예99-02]';
  const record=code=>({code,subjectKorean:'시험교과',gradeBand:'5-6',verificationStatus:'official-source-checked',
    officialText:'모의 본문 <탐구 활동> 모의 활동',sourceRefs:['fixture']});
  const call=async(tool,args)=>{
    if(tool==='get_standard') return {...record(args.code),...(args.code==='[4예99-03]'?{gradeBand:'3-4'}:{})};
    if(tool==='list_curricula') return [{subjectKorean:'시험교과',gradeBands:['5-6'],domains:['모의 영역']}];
    assert.equal(args.subject,'시험교과');assert.equal(args.gradeBand,'5-6');
    const matches=args.query==='첫 주제'?[code1,'[4예99-03]']:
      tool==='search_standard_text' && args.query==='다른주제'?[code2]:[];
    return {total:matches.length,results:matches.map(code=>({code}))};
  };
  const first=await findEvidence(u,'내용체계표 검토',call,'5-6');
  assert.deepEqual(first.records.map(s=>s.code),[code1]);assert.equal(first.records[0].text,'모의 본문');
  assert.equal(first.records[0].inquiryActivities,'모의 활동');assert.deepEqual(first.subjectDomains,['모의 영역']);
  assert.deepEqual(first.teacherTableSources,['내용체계표 발췌']);
  const next=await consult(u,'검토',{curriculum:first},async()=>({result:{answer:code1+' 모의 검토',proposals:[]}}));
  const second=await findEvidence(next,'다른주제를 비교',call,'5-6');
  const ctx=JSON.parse(prepare(next,'비교',{curriculum:second}).body.input).context;
  assert.deepEqual(ctx.officialSources.map(s=>s.code),[code1,code2]);
  await assert.rejects(consult(next,'검토',{curriculum:second},async()=>({result:{answer:'[6예99-09]',proposals:[]}})),/검증 자료/);
});
