# 교육과정 공통 자료층

NCIC의 `2022 개정 시기 → 초등학교(2022.12)` 목록에서 내려받은 원본과 초등학교(2026.01)의 후속 개정본을 관리한다. 유료 AI를 호출하지 않고 자료를 조회하는 기반이다.

- `catalog.json`: 화면에서 확인한 자료명·교과·목록 버전·NCIC 파일 식별자.
- `acquisition.json`: 빌드 완료 시 생성하는 원본/추출본 해시, 크기, PDF 쪽수와 핵심 아이디어 검색 후보 쪽 목록. PDF나 원문 전체는 포함하지 않는다.
- 실제 PDF·쪽별 추출 텍스트·위치 블록·manifest는 `local-materials/교육과정공통자료/`에 있다. 이 폴더는 기존 Git 제외 정책을 따른다.
- `agent/curriculum-library.mjs`: 출처 해시를 검증한 뒤 문서 단위로 무료 검색하고 PDF 쪽을 반환한다. 모델 호출이나 단원 데이터 변경은 없다.

## 사용

프로젝트 폴더의 PowerShell에서 실행한다.

```powershell
& 'C:\Program Files\nodejs\node.exe' tools/curriculum-library.mjs list
& 'C:\Program Files\nodejs\node.exe' tools/curriculum-library.mjs search science-2022 '핵심 아이디어'
& 'C:\Program Files\nodejs\node.exe' tools/curriculum-library.mjs page science-2022 14
```

검색은 문서 ID를 명시한다. 다른 교과나 다른 버전을 자동 대체하지 않는다. 한 번에 최대 10쪽을 보여 주며 전체 일치 개수와 잘림 여부를 함께 반환한다. PDF의 물리적 쪽수와 문서에 인쇄된 쪽수를 혼동하지 않는다.

## 재현

`tools/build-curriculum-library.py`는 기존 원본을 바꾸지 않고 자료층을 다시 만든다. Python에 pypdf, 선택적으로 PyMuPDF가 필요하다. 현재 로컬 도구는 `.cbi-local/pdf-runtime/`의 PyMuPDF 1.26.7을 사용한다. 로컬 실행 시 해당 경로를 PYTHONPATH에 설정한다. 다운로드 파일 수입은 `--import-downloads` 옵션으로 명시한다. 다운로드 폴더의 과거 동명 파일 대신 카탈로그에 기록된 이번 다운로드 이름을 사용한다.

## 검증과 연결 상태

원본 파일 형식·해시·쪽수 및 쪽별 텍스트 연결을 검증한다. 표는 원본 PDF와 텍스트 블록 좌표를 함께 보존한다. 자동 추출한 표의 열 관계나 모든 문장의 정확성을 완전히 검증했다는 의미는 아니다. 핵심 아이디어 후보 쪽에는 개요나 중등 내용도 포함되므로 교과·영역·학교급을 원문과 대조해야 한다.

초기 원본 구축 이후 초등 종합 별책의 핵심 아이디어 표에서 118개 영역 발췌를 대조하여 `core-ideas.json`으로 분리했다. 이 작은 자료만 웹앱의 무료 원문 조회에 제공하며 전체 PDF와 추출 전문은 로컬 보관을 유지한다. 상세 검증은 `core-verification.json`과 개발 보고서 32번에 있다. 교육적 프롬프트는 변경하지 않으며 기존 교육과정 MCP와 전문 지식을 대체하지 않는다.

NCIC 목록상 2022 분류라고 해서 문서 고시가 모두 2022년인 것은 아니다. 한국어는 제2017-131호이며, 총론 해설도 고시 원문과 별도 종류다. 2026 개정본은 별도 보관하며 시행 시점을 확인하지 않은 채 과거 시험 조건을 바꾸지 않는다.
