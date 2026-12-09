import React from 'react';
import {AbsoluteFill, Composition, Img, Sequence, interpolate, registerRoot, useCurrentFrame} from 'remotion';
import start from '../../screenshots/conversation-height-2026-12-06/07-public-start.jpg';
import writing from '../../screenshots/conversation-height-2026-12-06/08-public-writing-dialog.jpg';
import flow from '../../screenshots/teacher-use-2026-12-06/09-after-wide-flow-confirmed.jpg';
import checks from '../../screenshots/workspace-navigation-2026-12-06/07-public-grouped-issues.jpg';

const fps = 24;
const ink = '#173d32';
const mint = '#cce7b2';
const paper = '#f7f6eb';
const scenes = [
  {seconds: 9, tag: '개념기반 탐구수업을 준비하는 교사에게', title: '질문과 평가가\n한 흐름으로', body: '성취기준에서 출발해 탐구 질문, 차시, 평가의 연결을 한눈에 살펴보세요.'},
  {seconds: 10, tag: '교육과정 근거', title: '첫 단추는\n교육과정에서', body: '근거를 찾거나 내 수업 자료를 등록하고, 단원이 나아갈 방향을 협의하세요.', image: start, label: '단원 설계 시작 화면'},
  {seconds: 10, tag: '설계 협의', title: '교사의 질문이\n설계를 이끕니다', body: '일반화나 탐구 질문처럼 함께 검토할 항목을 고르세요. 긴 요청은 별도 창에서 다듬을 수 있습니다.', image: writing, label: '교사의 요청 작성 창'},
  {seconds: 12, tag: '단원 전체 흐름', title: '차시 사이의 연결을\n따라가 보세요', body: '4학년 과학 단원 사례에서 성취기준, 일반화, 탐구 질문이 어느 차시와 평가로 이어지는지 확인합니다.', image: flow, label: '기후변화 단원 · 시험용 자료 복제본', wide: true},
  {seconds: 11, tag: '점검과 내보내기', title: '확정하기 전에\n한 번 더', body: '설계 상태와 연결 정보, 준비할 자료를 점검하세요. 교사가 확정한 내용을 최종안으로 내려받을 수 있습니다.', image: checks, label: '확인할 사항 · 무료 구조 점검'},
  {seconds: 8, tag: '개념기반 탐구수업 설계 에이전트', title: '다음 단원은\n탐구 설계실에서', body: '공개 모의 체험   ybs5546-design.github.io/cbi-design-studio/'},
];

function Scene({scene, index}) {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [0, 10], [0, 1], {extrapolateRight: 'clamp'});
  const dark = !scene.image;
  const accent = dark ? mint : '#446b51';
  const entrance = {opacity: progress, transform: `translateY(${(1-progress)*15}px)`};
  return <AbsoluteFill style={{opacity: index ? progress : 1, background: dark ? ink : paper, color: dark ? paper : ink,
    fontFamily: '"Malgun Gothic", sans-serif', padding: dark ? '40px 62px' : '23px 38px', boxSizing: 'border-box'}}>
    <div style={{display:'flex', justifyContent:'space-between', borderBottom:'1px solid '+accent, paddingBottom:18, fontSize:23}}>
      <b>탐구 설계실</b><span style={{color:accent}}>개념기반 탐구수업</span>
    </div>
    <div style={{display:'flex', flex:1, alignItems:'center', gap:26, ...(dark ? entrance : {})}}>
      <div style={{width:dark ? '100%' : '30%'}}>
        <b style={{fontSize:24,color:accent}}>{scene.tag}</b>
        <div style={{fontSize:dark ? 80 : 43, fontWeight:800, lineHeight:1.22, letterSpacing:-3, whiteSpace:'pre-line', margin:'23px 0 29px'}}>{scene.title}</div>
        <div style={{fontSize:dark ? 31 : 23, lineHeight:1.65, wordBreak:'keep-all', maxWidth:dark ? 1000 : 465}}>{scene.body}</div>
      </div>
      {scene.image && <div style={{flex:1,minWidth:0}}>
        <div style={{height:540, overflow:'hidden', background:'#e4e8dd', borderRadius:12, display:'flex',alignItems:'center',justifyContent:'center'}}>
          <Img src={scene.image} style={{width:'100%',height:'100%',objectFit:'contain',
            transform:`scale(${(scene.wide ? 1.13 : 1.16) + Math.min(frame/(fps*scene.seconds),1)*(scene.wide ? 0.035 : 0.025)})`}}/>
        </div>
        <div style={{color:accent,fontSize:19,marginTop:12}}>{scene.label}</div>
      </div>}
    </div>
    <div style={{display:'flex',gap:8}}>{scenes.map((s,i)=><div key={s.tag} style={{height:4,flex:s.seconds,background:i<=index ? accent : dark ? '#486453' : '#d4dacc'}}/>)}</div>
  </AbsoluteFill>;
}

function Trailer() {
  let from = 0;
  return scenes.map((scene,index) => {
    const duration = scene.seconds*fps;
    const sequence = <Sequence key={scene.tag} from={from} durationInFrames={duration + (index < scenes.length - 1 ? 10 : 0)}>
      <Scene scene={scene} index={index}/>
    </Sequence>;
    from += duration;
    return sequence;
  });
}

registerRoot(() => <Composition id="InquiryTrailer" component={Trailer} width={1280} height={720}
  fps={fps} durationInFrames={scenes.reduce((total,s)=>total+s.seconds*fps,0)}/>);
