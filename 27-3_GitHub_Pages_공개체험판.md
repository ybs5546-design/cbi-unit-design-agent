# GitHub Pages 공개 체험판 구현 및 배포

2026-12-05. 공개 체험판은 기존 web 화면을 재사용한 pages/에 있다. 운영 엔진·프롬프트·판단 지식은 수정하지 않았다.

- 공개 저장소 https://github.com/ybs5546-design/cbi-design-studio
- 배포 주소 https://ybs5546-design.github.io/cbi-design-studio/
- 단원 생성·브라우저 영속 저장, 텍스트 자료, 무료 고정 모의 협의, 후보 수용·보류·거절, 직접 확정, 판단 메모, Markdown 내보내기 지원.
- 화면 상단과 답변 본문에 공개 체험 및 모의임을 표시한다. 실제 AI, 서버 DB, 교육과정 MCP, PDF·이미지 판독은 Pages에서 제공되지 않는다.
- 브라우저마다 데이터가 분리된다. 같은 브라우저의 다른 사용자는 같은 자료를 볼 수 있으므로 개인정보를 입력하지 않는다. 다른 기기로 자동 동기화되지 않으며 사이트 저장 데이터를 지우면 삭제된다.
- 별도 공개 저장소에는 기존 개발 이력이 포함되지 않는다. 기존 비공개 저장소의 7일 커밋 증빙에 대한 과제 인정은 별도로 확인해야 한다.
- 실제 API·DB 가산점과 영상·개선 세 건·최종 체크리스트는 남은 평가 항목이다. 실제 AI를 공개 웹에서 사용하려면 승인된 예산과 사용자별 접근·비용 제한이 있는 Node 서버 배포가 추가로 필요하다.

무료 신규 시험은 브라우저 저장 복원, 단원 격리, 승인 전 확정안 유지, 후보 채택, 오래된 후보 차단, 실제 API 모드 거부, 내보내기를 확인한다.

~~~powershell
& 'C:\Program Files\nodejs\node.exe' --test test/pages.test.mjs
~~~

변경 파일은 pages/index.html, app.js, pages-store.js, style.css, README.md, .nojekyll 및 test/pages.test.mjs다. 실제 모델 호출은 0회다. 공개본에는 기존 비공개 운영 자료나 과거 ZIP을 복사하지 않았다.

참고한 공식 문서는 https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages 이며 GitHub Pages는 정적 호스팅이다.

## 배포 후 실제 확인

Pages 빌드 built 및 공개 HTTP 200, 저장소 PUBLIC 확인. 로그인 없는 새 Edge 프로필에서 실제 공개 URL의 단원 생성·모의 협의·후보 표시·새로고침 복원·중복 단원명 오류 확인. 모바일 창 폭 및 문서 폭 모두 390px. 증거는 screenshots/pages-live-2026-12-05T02-18-14-714Z/의 7장이다. 전체 무료 시험 93개 통과, 실패·건너뜀 0. 실제 모델 호출 0회.
