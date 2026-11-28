# 개념기반 탐구수업 AI 에이전트 외부 검토본

**검토 대상** · 2026-11-28 기준 v0.3, 커밋 9dad1f3. 교사가 실제로 납득할 교육적 판단과 코드가 보장하는 범위를 함께 평가하기 위한 자료다.

## 추천 읽기 순서와 검토 요청

1. [개발결과 종합보고서](05_초기_에이전트_개발결과_종합보고서.md)와 [변경 요약](교육설계_변경요약.md)을 읽고 project/04에서 마음 짐작·에너지·실험 사례를 선택한다. 잠정 일반화가 새로운 장면을 설명하는가? 자료 부족을 이유로 교육과정 목표를 성급히 낮추는 지점은 없는가?
2. [실제 적용 대조](모델호출_실제적용_대조.md)와 evidence/01~05에서 위 판단에 필요한 내용이 모델 입력에 실제로 들어가는지, 우선순위가 달라지는 교사 표현은 무엇인지 살핀다.
3. 발견을 **교육적 타당성 / 기술적 정합성 / 관찰된 응답 품질 / 검증 공백**으로 나누고 파일·문장 또는 실제 상태값을 근거로 든다. 실제 모델 발화가 필요한 평가는 ‘미실행’으로 두고 우선할 다음 실험과 성공·실패 기준을 제안해 달라.

## 재현과 증거 해석

압축을 풀고 project 폴더에서 Node.js 24로 아래 명령을 실행한다. 외부 npm 의존성은 0개여서 설치용 manifest·lock 파일이 없다. 설정 예시는 project/README.md의 PowerShell 입력 및 curriculum.json 예시에 있다. 별도 키·실제 .env 파일은 들어 있지 않다.

~~~powershell
cd project
node --test test/agent.test.mjs
node test/compare.mjs
node agent/cli.mjs
~~~

첫 명령은 CLI와 로컬 상태·모의 전송을 검사하고, 둘째는 비교 시험을 무료로 준비한다. 셋째는 무료 미리보기로 열린다. 실제 모델 답변과 A/B 비교 결과는 **미실행**이다. 승인된 환경에서 키와 결제 조건을 확인한 뒤 project/README.md의 --live 명령을 사용한다. T02 한 문항은 2회, 전체는 정상 완료 시 22회 호출한다. 검토본에 실린 축소 사례 집합으로 얻은 결과는 원프로젝트의 전체 사례 집합 결과와 구별해야 한다.

## 원본과 외부 검토본의 경계

최신 교육 문서·기술 설계·소스·테스트는 복사 시 해시로 일치 여부를 검사했다. 지식의 일반 원칙과 실제 런타임 지침은 포함했다. 원프로젝트의 cases/01~09 본문, 비공개 상담·수업 원자료, 실제 학생·교사 자료, 인증 정보, 로컬 DB, Git 이력, 캐시·설치물은 담지 않았다. cases/03에는 무료 재현을 위한 독립적인 가상 사례만 있다. 프로젝트 문서 안의 과거 사례 링크는 원프로젝트 경로를 설명하며, 제외된 사례 파일은 이 사본에서 열리지 않는다. cases/03 링크로 열리는 가상 사례를 과거 판단의 출처로 사용하지 말아 달라. 원프로젝트의 실제 검색 경로는 evidence/03의 파일명·해시로 제시한다.

## 전체 파일 목록 (46개)

| 패키지 루트 기준 경로 | 검토할 내용 |
|---|---|
| [README.md](README.md) | 검토 순서, 재현 방법, 공유 범위와 전체 파일 목록. |
| [05_초기_에이전트_개발결과_종합보고서.md](05_초기_에이전트_개발결과_종합보고서.md) | 요청한 10개 관점에서 결과·한계·다음 실험 정리. |
| [evidence/01_원프로젝트_미전송_API요청.json](evidence/01_원프로젝트_미전송_API요청.json) | 원프로젝트 prepare가 구성한 실제 형식의 요청 전문. 미전송. |
| [evidence/02_런타임_instructions_전체.md](evidence/02_런타임_instructions_전체.md) | 전문 모드 instructions 전체를 조립값 그대로 추출. |
| [evidence/03_사례검색_대조.json](evidence/03_사례검색_대조.json) | 원본 사례 선택 메타데이터 및 가상 사례가 포함된 검토본 요청. |
| [evidence/04_모의_부분수정_상태변화.json](evidence/04_모의_부분수정_상태변화.json) | 모의 후보가 들어온 뒤 검토·보류·확정·후속 맥락 값. |
| [evidence/05_범위인식_재현.json](evidence/05_범위인식_재현.json) | 범위 오인식과 명시적 대상 지정 대조. |
| [evidence/06_원프로젝트_무료회귀.txt](evidence/06_원프로젝트_무료회귀.txt) | 원프로젝트 자동 테스트 재실행 표준 출력. |
| [evidence/07_비교시험_준비점검.txt](evidence/07_비교시험_준비점검.txt) | 원프로젝트 무료 비교 준비 점검 출력. |
| [evidence/08_검토본_무료회귀.txt](evidence/08_검토본_무료회귀.txt) | 검토본에서 재실행한 자동 테스트 출력. |
| [evidence/09_검토본_준비점검.txt](evidence/09_검토본_준비점검.txt) | 검토본 무료 비교 준비 점검 출력. |
| [evidence/10_교육설계_변경내역.diff](evidence/10_교육설계_변경내역.diff) | 두 커밋 사이의 실제 02~04 문서 변경 줄. |
| [project/.gitignore](project/.gitignore) | 프로젝트의 로컬 기록·비밀 설정 제외 규칙. |
| [project/01_전문지식_분석_및_에이전트_개발방향.md](project/01_전문지식_분석_및_에이전트_개발방향.md) | 1단계 분석 및 원 프로젝트 패키지 구조. |
| [project/02_에이전트_교육적_설계_명세서.md](project/02_에이전트_교육적_설계_명세서.md) | 교육적 설계 명세 최신 사본. |
| [project/03_에이전트_기능_정의서.md](project/03_에이전트_기능_정의서.md) | 11개 요청 유형의 입력·출력·실패 및 초기 범위. |
| [project/04_대표_응답_사례_및_판단기준.md](project/04_대표_응답_사례_및_판단기준.md) | 설계자가 작성한 가상 기대 대화 5편과 반례. |
| [project/05_초기_에이전트_기술설계.md](project/05_초기_에이전트_기술설계.md) | 소프트웨어 구조·비용·상태 관리에 관한 3단계 설계서. |
| [project/README.md](project/README.md) | 개발 당시의 설치·무료·유료 실행 및 환경 변수 설정 안내. |
| [project/agent/cli.mjs](project/agent/cli.mjs) | 입력 명령, 단원 선택, 자료 등록, 미리보기와 실제 대화 진입점. |
| [project/agent/core.mjs](project/agent/core.mjs) | 요청 분석, 근거 선택, Responses API, 제안 검증·상태 전이. |
| [project/agent/store.mjs](project/agent/store.mjs) | SQLite 단원 저장·버전 충돌 검사. |
| [project/agent/teaching.md](project/agent/teaching.md) | 3단계 교육적 행동 기준. 실제 instructions에 포함. |
| [project/cbi-agent-v1/cbi-agent-v1/AGENTS.md](project/cbi-agent-v1/cbi-agent-v1/AGENTS.md) | Codex 구현 규칙. 운영 모델 입력과 구분. |
| [project/cbi-agent-v1/cbi-agent-v1/CODEX_START.md](project/cbi-agent-v1/cbi-agent-v1/CODEX_START.md) | 패키지 초기 개발 요청 예시. |
| [project/cbi-agent-v1/cbi-agent-v1/README.md](project/cbi-agent-v1/cbi-agent-v1/README.md) | 전문 지식 패키지의 근거·자료 구분과 이용 범위. |
| [project/cbi-agent-v1/cbi-agent-v1/cases/03_국어_마음짐작.md](project/cbi-agent-v1/cbi-agent-v1/cases/03_국어_마음짐작.md) | 검토본 전용 가상 사례. 원프로젝트의 동일 이름 사례를 대체. |
| [project/cbi-agent-v1/cbi-agent-v1/evals/rubric.md](project/cbi-agent-v1/cbi-agent-v1/evals/rubric.md) | 10영역 평가자 루브릭 및 중대 실패 기준. |
| [project/cbi-agent-v1/cbi-agent-v1/evals/test-cases.md](project/cbi-agent-v1/cbi-agent-v1/evals/test-cases.md) | 평가자용 초기 문항과 기대 판단. |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/01_설계철학.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/01_설계철학.md) | 교육과정과 학생 사고 중심의 설계 철학 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/02_이론적기반.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/02_이론적기반.md) | 사실·개념·일반화·렌즈 등 작업 정의 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/03_단원설계원칙.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/03_단원설계원칙.md) | 설계 절차와 연결 매트릭스 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/04_핵심아이디어_일반화.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/04_핵심아이디어_일반화.md) | 상위 이해와 개념 관계 판단 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/05_탐구질문설계.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/05_탐구질문설계.md) | 학생의 탐구질문과 선행 이해 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/06_차시별수업설계.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/06_차시별수업설계.md) | 차시·발문·학생 증거 연결 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/07_평가와전이.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/07_평가와전이.md) | 평가와 새 맥락 전이 설계 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/08_컨설팅판단기준.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/08_컨설팅판단기준.md) | 컨설팅 우선순위와 최소 수정 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/09_에이전트응답지침.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/09_에이전트응답지침.md) | 협의와 원문 보존 기준 |
| [project/cbi-agent-v1/cbi-agent-v1/knowledge/10_교과별설계.md](project/cbi-agent-v1/cbi-agent-v1/knowledge/10_교과별설계.md) | 교과별 증거 및 학년 조정 |
| [project/cbi-agent-v1/cbi-agent-v1/runtime/system-prompt.md](project/cbi-agent-v1/cbi-agent-v1/runtime/system-prompt.md) | 전문 모드에서 상시 전달되는 역할·행동 원문. |
| [project/cbi-agent-v1/cbi-agent-v1/skills/consulting/SKILL.md](project/cbi-agent-v1/cbi-agent-v1/skills/consulting/SKILL.md) | 컨설팅 개발 절차. |
| [project/cbi-agent-v1/cbi-agent-v1/skills/unit-design/SKILL.md](project/cbi-agent-v1/cbi-agent-v1/skills/unit-design/SKILL.md) | 신규 설계 개발 절차. |
| [project/test/agent.test.mjs](project/test/agent.test.mjs) | 무료 회귀 테스트 10개와 모의 전송. |
| [project/test/compare.mjs](project/test/compare.mjs) | T01~T10 기본·전문 조건 비교 및 결과 기록. |
| [교육설계_변경요약.md](교육설계_변경요약.md) | 02~04의 2단계·3단계 차이를 교사 요청별로 요약. |
| [모델호출_실제적용_대조.md](모델호출_실제적용_대조.md) | 기획상 기준과 실제 입력·검색·검사 동작 비교. |
