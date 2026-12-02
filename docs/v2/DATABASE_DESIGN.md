# V2 PostgreSQL 설계 초안

같은 PostgreSQL 17과 Flyway 이력에 V2 테이블을 추가하는 설계 초안이다. V1 방과 메시지는 일정, 익명 작성자, 신고 기한에 묶여 있다. V2는 장소와 회원을 기준으로 쓰기 때문에 신규 테이블을 두고 V1 데이터와 FK를 분리하는 안을 제안한다. 이메일과 비밀번호가 있는 기존 회원 테이블은 기준 커밋에서 발견되지 않았다. [기존 스키마](BACKEND_ANALYSIS.md) · [임시값과 구현 초안](BACKEND_HANDOFF.md#임시값과-구현-초안)

## 관계

```mermaid
erDiagram
    USERS o|--o{ TRAVEL_SESSIONS : owns
    DESTINATIONS ||--o{ TRAVEL_SESSIONS : records
    USERS ||--o{ BUBBLE_MESSAGES : writes
    DESTINATIONS ||--o{ BUBBLE_MESSAGES : contains
    USERS o|--o{ BUBBLE_REPORTS : files
    DESTINATIONS ||--o{ BUBBLE_REPORTS : identifies
```

| 테이블 | 제안 컬럼과 불변 조건 |
| --- | --- |
| `users` | `id bigint` identity PK, `email`, `password_hash`, `nickname`, `created_at timestamptz`. 이메일의 앞뒤 공백 제거 및 소문자 정규화 규칙을 가입·로그인·재설정에 공유하고, 정규화한 이메일에 DB UNIQUE를 둔다. 이메일 검증을 도입할 때 `email_verified_at`을 추가한다. |
| `destinations` | `id bigint` identity PK, `slug`, `name`, `type`, `access_level`, `dice_face smallint`, `scene_key`, `is_active boolean`, `created_at timestamptz`. slug는 소문자 URL 형식과 UNIQUE를 적용한다. CHECK로 유형과 접근 수준을 제한하고, `TRAVEL`이면 `dice_face IS NOT NULL` 및 1–6, `STAY_HOME`이면 NULL 및 PUBLIC을 강제한다. 정상 주사위 번호는 UNIQUE이며, `STAY_HOME`은 유형 조건부 유일 인덱스로 최대 하나를 허용한다. 존재 여부와 기본 장소 설정은 시드 검증과 readiness가 확인한다. |
| `travel_sessions` | `id uuid` PK, `user_id bigint` FK 또는 `guest_owner_hash`, `destination_id bigint` FK, `roll_request_id uuid`, `started_at`, `ended_at` nullable. 소유자 둘 중 정확히 하나만 존재하며 `ended_at >= started_at`을 강제한다. 회원 또는 게스트별 `roll_request_id` 조건부 UNIQUE로 재시도를 같은 행에 연결한다. `started_at`과 `ended_at`은 서버가 기록한다. |
| `bubble_messages` | `id uuid` PK, `user_id bigint` 필수 FK, `destination_id bigint` 필수 FK, `content varchar(100)`, `status`는 `VISIBLE`, `HIDDEN`, `DELETED`, `created_at`, `expires_at`. DB에서 타입·길이·기본 공백·상태·시각 순서를 검사한다. 서비스에서 Unicode 공백과 NUL을 추가 검사한다. 숨김·삭제·만료된 행은 공개 조회에서 즉시 제외하며, 소프트 삭제를 사용한다면 물리 정리 시점을 별도로 둔다. |
| `bubble_reports` | 신고 기능과 함께 추가한다. `id uuid` PK, `bubble_id uuid` 사본, `destination_id bigint` FK, `reporter_user_id bigint` FK 또는 `reporter_guest_hash`, `reason`, `evidence_content`, `bubble_created_at`, `created_at`, `evidence_expires_at`. 접수 시 신고자 둘 중 하나가 필수다. 회원과 게스트 각각 `bubble_id`와 신고자 조합에 조건부 UNIQUE를 둔다. 원문에서 증거를 복사하고 Bubble FK 없이 보존한다. |

공항은 프런트가 관리한다. 초기 시드에 아래 일곱 행을 넣는 안이다. `quy-nhon`은 비회원 기본값이고 이후 변경할 수 있다. `scene_key`는 프런트와 매핑을 정하고 파일 버전과 별도로 유지한다. [여행지 노출과 권한](BACKEND_API_PROPOSAL.md#여행지와-권한)

| slug | 이름 | type | access_level | dice_face |
| --- | --- | --- | --- | --- |
| `bangkok` | 태국 방콕 도심 리조트 | TRAVEL | MEMBER | 1 |
| `quy-nhon` | 베트남 꾸이년 해변 | TRAVEL | PUBLIC | 2 |
| `japan-onsen` | 일본 산속 온천 | TRAVEL | MEMBER | 3 |
| `alps-train` | 알프스 열차 | TRAVEL | MEMBER | 4 |
| `hong-kong-park` | 홍콩 놀이동산 | TRAVEL | MEMBER | 5 |
| `china-teahouse` | 중국 전통 찻집 | TRAVEL | MEMBER | 6 |
| `stay-home` | 꽝! 방콕 | STAY_HOME | PUBLIC | NULL |

## 시간과 조회

- V2의 시각 컬럼은 `timestamptz`로 저장하고 Java `Instant`와 API의 UTC ISO 8601 문자열로 주고받는다. V1 KST 일정과 `timestamp`는 그대로 해석한다. [PostgreSQL 17 날짜와 시간 타입](https://www.postgresql.org/docs/17/datatype-datetime.html)
- `started_at`은 서버가 주사위 결과와 함께 기록하는 시각이다. 씬 도착이나 참여 시작보다 앞설 수 있다. `ended_at`은 서버가 명시적 종료를 받은 시각이며 탭 종료·네트워크 끊김은 NULL로 남는다. 첫 종료 요청만 시각을 기록하고 반복 요청에는 동일 값을 반환한다. 종료 시각이 없는 여행은 별도로 집계한다.
- 비눗방울은 `status = 'VISIBLE' AND expires_at > now` 조건과 `created_at DESC, id DESC` 순서를 사용한다. 보이는 행에 대한 `(destination_id, created_at DESC, id DESC)` 부분 인덱스를 우선 검토한다. 만료 정리에는 `expires_at`, 증거 정리에는 `evidence_expires_at` 인덱스를 둔다. `now`는 조회 조건에 둔다. 방문자별 여행 이력 인덱스는 이력 화면 또는 관리자 조회가 확정될 때 추가한다. FK 컬럼은 회원 탈퇴·정리 쿼리의 접근 경로를 검증해 보완한다.
- 세션 조회와 종료에서 회원 ID 또는 V2 게스트 토큰 해시를 UUID와 함께 검증한다. 비회원용 독립 난수 쿠키는 기존 익명 닉네임, 차단, 7일 유휴 정책과 V1 테이블에 대한 FK를 피한다. 쿠키를 잃으면 기존 게스트 기록의 소유권도 잃는다. DB에는 원문 토큰을 저장하지 않는다. [API 계약](BACKEND_API_PROPOSAL.md)

## 보존과 개인정보 처리

| 데이터 | 정책 제안 및 미결 사항 |
| --- | --- |
| V1 데이터 | 기존 기한에 따른 메시지와 증거 정리를 유지한다. 테이블·이력 보존은 V1 복구를 위한 것이며 만료된 메시지의 보존 연장으로 이어지지 않는다. |
| V2 비눗방울 | 초기 노출 24시간을 검토한다. 노출 종료, 숨김, 사용자 삭제와 물리 삭제를 구분한다. 서버가 `expires_at`을 작성 시 확정한다. 기본안은 해당 메시지가 노출 중이고 볼 권한이 있는 경우에만 신고를 접수하는 것이다. 운영자가 숨긴 원본의 정리 기한과 삭제 UI는 별도 합의한다. 신고가 열린 동안 접수와 숨김·삭제가 경합하면 같은 원본 행을 잠가 시점과 상태를 확인한 뒤 증거를 복사한다. |
| 신고 증거 | 접근을 운영 담당자로 제한한다. 대상·시각·내용을 처리 목적에 필요한 정도로 보존하고 본문에 포함된 개인정보도 증거 만료와 함께 삭제한다. V1의 30일은 비교 기준이다. V2 증거 보존 기간과 처리 절차는 공개 전 승인한다. |
| 여행 세션과 게스트 식별 | 게스트 쿠키 유효 기간, 재시도 보장 기간, 세션·신고 해시별 삭제 기한을 별도로 정한다. 쿠키 삭제와 재발급으로 발생하는 별도 게스트 ID는 IP 한도와 운영 검토로 보완한다. 실제 사용자 단위 중복 제거를 보장하지 않는다. |
| 회원 탈퇴 | 재인증 후 회원 세션을 모두 무효화하고 비밀번호·이메일·닉네임·회원 여행 기록·작성 메시지와 발행한 계정 토큰을 삭제하는 안이다. 신고 증거의 독립 보존이 승인되면 회원 신고자 FK를 떼고 식별자 없이 증거만 남긴다. 이 경우 DB에 비식별 상태를 명시하고, 새 접수에는 여전히 정확히 한 신고자를 강제한다. 회원 식별 정보를 계속 보존할 근거가 없다면 관련 신고도 삭제한다. 백업은 정한 수명에 따라 폐기하고 복원 전후 탈퇴·삭제 요청을 재적용하는 방식을 운영 절차에 넣는다. |

초기에는 단일 인스턴스의 서블릿 인증 세션을 검토한다. 이메일 검증·재설정이 활성화되면 목적, 토큰 해시, 사용자, 만료 및 사용 여부를 가진 일회용 토큰 테이블을 추가할 수 있다. 3D 파일은 정적 에셋으로 취급한다.

## 적용 순서

1. 합의 후 기준 커밋의 V1–V11과 실제 대상의 Flyway 이력 및 DB 역할을 대조한다. 새 번호는 그때의 다음 가용 버전을 사용한다. V1–V11 파일과 체크섬을 보존한다.
2. 격리 PostgreSQL 17에서 새 테이블·시드·인덱스를 추가한다. Flyway 소유권과 앱 역할의 테이블·identity 시퀀스 최소 권한을 확인한다. 기존 권한 스크립트는 V1 객체를 개별 열거한다. [V1 DB 권한 스크립트](../../deploy/limit-db-roles.sql)
3. 빈 DB와 V1 데이터가 있는 복원본 모두에서 업그레이드를 검증한다. 제약 위반, 재시도 경쟁, 권한, 만료 경계, 개인정보 삭제를 점검한다. 신·구 코드가 같은 스키마에서 동작하는지 검증하고, V1 이미지로 복귀할 때는 Flyway 자동 실행과 검증을 끈 상태를 따로 재현한다.
4. 승인 후 수동 릴리스에서 전진 마이그레이션을 한 번 적용한다. 앱 롤백 시 추가 테이블과 V2 쓰기를 보존한다. 별도 변경으로 V1 진입 경로와 쓰기를 중단한 뒤 사용처, 롤백 기간, 보존 기한을 확인하고 향후 Flyway 버전에서 정리한다. [배포와 복구 계획](INFRA_PLAN.md)
