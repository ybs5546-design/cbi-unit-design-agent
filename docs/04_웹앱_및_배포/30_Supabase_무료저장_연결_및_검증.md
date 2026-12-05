# Supabase 무료 저장 연결 준비 및 검증

작성일: 2026-12-05. 현재 상태는 **코드 준비 및 무료 모의 검증 완료, 실제 프로젝트 연결·배포 전**이다. 실제 생성 API 호출은 0회다.

## 먼저 현재 단원 백업

1. 현재 사용하던 브라우저에서 https://cbi-unit-design-agent.onrender.com 을 연다.
2. 왼쪽에서 작업 중인 단원을 선택한다.
3. 오른쪽 **설계안 내보내기**를 누르고 **전체 협의 기록**, **기술 감사 자료**를 각각 PC에 저장한다. 여러 단원이면 각각 반복한다.
4. 가능하면 교사용 최종 설계안도 저장한다. 업로드했던 PDF·이미지 원본도 PC에 별도로 보관한다. 내보내기 파일을 원본 첨부 파일의 완전한 백업으로 간주하지 않는다.
5. 다운로드 폴더에서 파일이 실제로 만들어졌는지 확인한다. 백업 전에 Render 재배포나 환경 변수 저장을 하지 않는다.

이미 무료 Render의 임시 저장소가 사라졌다면 Supabase 연결이 과거 자료를 되살리지는 못한다. 기존 내보내기 파일의 자동 전체 복원 기능도 이번 변경에 포함되지 않는다. 기존 서버 디스크가 유지될 때만 최초 연결 과정에서 기존 SQLite를 자동 이전할 수 있다. 무료 Render 재배포에서는 디스크 유지를 보장할 수 없으므로 백업을 먼저 확보한다.

## 가입과 프로젝트 생성

1. https://supabase.com/dashboard 에서 GitHub 계정으로 가입·로그인한다.
2. 무료 조직을 만들고 Free 요금제에서 새 프로젝트를 만든다. 프로젝트 이름은 `cbi-design`처럼 정한다.
3. 데이터베이스 암호는 별도로 안전하게 보관한다. 암호와 API 키를 채팅이나 GitHub에 올리지 않는다.
4. 프로젝트 준비가 끝나면 **SQL Editor → New query**에서 프로젝트의 `deploy/supabase.sql` 전체를 붙여 넣고 실행한다.
5. **Storage**에서 `cbi-private` 버킷이 생성되었고 **Private**인지 확인한다. 공개 읽기 정책을 추가하지 않는다.
6. 프로젝트 설정의 API 관련 화면에서 Project URL과 서버 전용 **Secret 키(`sb_secret_…`) 또는 legacy service_role 키**를 확인한다. `anon`·publishable 키는 이 구현에 사용하지 않는다. 새 Secret 키는 apikey 헤더로만 전송하고 legacy 키는 기존 Bearer 방식도 함께 사용한다.

SQL은 두 제어 테이블, 세 RPC 함수, 비공개 버킷을 생성한다. 테이블 RLS를 켜고 anon/authenticated 접근을 취소하며 service_role에만 서버 접근 권한을 부여한다. service_role은 강한 권한을 가지므로 Render 서버의 비밀 환경 변수에만 둔다.

## 백업 확인 후 Render 연결

새 코드의 배포 준비와 기존 단원의 백업이 확인된 뒤 진행한다. 현재 문서는 배포 완료를 뜻하지 않는다.

Render의 해당 Web Service → Environment → Edit에서 다음 항목을 추가한다.

| KEY | VALUE |
|---|---|
| `CBI_STORAGE` | `supabase` |
| `SUPABASE_URL` | 해당 프로젝트 URL `https://프로젝트식별자.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | 서버 전용 Secret 키 또는 legacy service_role 키 |

기존 `OPENAI_API_KEY`, `CBI_ACCESS_CODE`, `CBI_ALLOW_LIVE`, 일일·세션 호출 상한은 유지한다. 사용자가 정한 10회 상한을 변경할 필요가 없다. **Save, rebuild, and deploy**는 서버를 다시 배포하므로 반드시 백업 후 실행한다.

## 유료 호출 없는 실제 연결 점검

같은 브라우저에서 페이지를 다시 열고 Supabase 영구 저장 완료 안내를 확인한다. 시험 단원 생성, 교사가 직접 작성한 설계 항목 저장, 판단 메모 추가, 작은 PNG 등록까지만 진행한다. **협의 전송·분석·재분석은 누르지 않는다.** 페이지를 다시 열고 내용이 유지되는지 확인한다. Supabase Storage에 비공개 스냅샷이 생겼는지도 확인한다.

시험 자료를 내보낸 뒤 Render 재시작 또는 임시 저장소가 없는 새 서버에서 같은 브라우저로 다시 열어 실제 복원 여부를 확인해야 연결 검증이 끝난다. 현재 검증은 모의 Supabase에서만 완료되었으므로 실제 SQL 실행·권한·Storage·네트워크는 이 단계에서 확인해야 한다.

## 저장 구조와 오류 처리

- 기존 SQLite 기반 교육적 엔진을 유지한다. 브라우저별 SQLite의 일관된 백업을 압축하여 비공개 Storage에 저장한다. 첨부 원본 BLOB과 판독 JSON, 대화, 확정안, 후보, 근거가 함께 보존된다.
- Postgres에는 접근 승인·호출 카운터·리소스 사용량과 스냅샷 위치·해시·버전을 저장한다. 새 서버는 이를 읽고 SHA-256 및 SQLite 무결성을 확인하여 복원한다.
- 모델 호출 전 호출 예약을 원격 저장한다. 저장 실패 시 모델 호출을 차단한다. 이미 생성된 답변의 저장이 실패하면 로컬 내용을 덮어쓰지 않고 열람·내보내기를 허용한다. 저장 재시도 버튼은 저장만 다시 수행하며 모델을 다시 호출하지 않는다.
- 성공 응답은 원격 저장 처리 뒤 브라우저에 전달한다. 서버 간 잠금과 버전 검증으로 덮어쓰기를 방지한다. 잠금 해제 통신이 실패하면 최대 15분의 잠금 만료를 기다려야 할 수 있다.
- 기존 모델·추론·교육적 프롬프트·전문 지식·확정안 보호 방식과 CLI 저장 방식은 바꾸지 않았다. Supabase를 설정하지 않으면 기존 로컬 방식으로 동작한다.

## 무료 검증 결과

기존 96개와 신규 4개를 합쳐 **100개 통과, 실패·건너뜀 0**. 실행 기록은 `.cbi-local/supabase-full-tests.log`에 있다. 외부 생성 API를 차단한 시험이다.

신규 시험은 `test/supabase.test.mjs`와 `test/supabase-mock.mjs`에 분리했다.

1. 빈 서버 저장 폴더에서 확정안·보류 후보·근거·첨부 원본·판독 복원 및 브라우저별 분리.
2. 모델 성공 후 원격 저장 실패 시 원문 유지, 저장만 재시도, 새 서버 복원 및 일일 호출 상한 유지.
3. 호출 예약의 원격 저장 실패 시 모델 호출 0회.
4. 손상 스냅샷과 공개 버킷 차단.

관련 코드는 `web/supabase-store.mjs`, `web/buffered-response.mjs`, `web/public-server.mjs`, `web/server.mjs`, `web/app.js`, `web/index.html`, `web/style.css`, `deploy/supabase.sql`이다. 작업 전 백업은 `.cbi-local/pre-supabase-20261205-184515/`에 있다. 이 로컬 백업에는 원격 Render의 현재 단원이 포함되지 않는다.

## 한계와 비용

현재 공식 Free 기준 DB 500MB, 파일 1GB, egress 5GB이며 1주 미사용 시 프로젝트가 일시 중지될 수 있다. 중지되면 대시보드에서 복원해야 한다. Supabase 무료 저장이 OpenAI 생성 비용을 무료로 만들지는 않는다.

브라우저 쿠키로 기존 작업 공간을 식별하며 로그인·다른 기기 간 공유는 구현하지 않았다. 같은 브라우저를 사용해야 하고 쿠키 삭제·만료 시 별도 복원 절차가 필요하다. 쿠키 수명은 기존 30일이다. 개인 PC용 소규모 시험을 위한 구현으로 다중 사용자 운영 체계를 제공하지 않는다.

스냅샷은 브라우저별 원본 DB 64MiB, 압축 파일 40MiB로 제한한다. 변경 시 첨부를 포함한 전체 스냅샷을 다시 업로드하므로 큰 자료를 자주 바꾸면 전송량이 증가한다. 정상 저장 뒤 이전 객체를 정리하지만 네트워크 오류로 고아 객체가 남을 수 있어 저장량 확인이 필요하다. 자동 유료 전환이나 자동 생성 재시도는 없다. 원격 저장 연결이 끊긴 동안 로컬에만 있는 결과는 Render가 종료되기 전에 내보내기로 보관해야 한다.

공식 근거: [요금 및 무료 한도](https://supabase.com/pricing), [API 키의 권한과 보관](https://supabase.com/docs/guides/getting-started/api-keys), [Storage 접근 제어](https://supabase.com/docs/guides/storage/security/access-control).
