# V2 PostgreSQL 스키마

2026-12-06 구현 기준. Flyway `V12`–`V15`가 같은 PostgreSQL 17과 Flyway 이력에 V2 테이블을 추가한다. 통합 리뷰 뒤 `V16`(주체당 활성 여행 하나)과 `V17`(회원 발권 브라우저 해시)이 `travel_session`을 바꾼다. [마이그레이션 표](RELEASE_READINESS.md#6-flyway-적용과-db-권한) V1 `room`·`anonymous_user`·`message`·`report`와 FK를 공유하지 않으므로 V1 앱은 같은 DB에서 그대로 동작한다. V1–V11 파일은 수정하지 않았다. API 동작은 [API 계약](API_CONTRACT.md)을 따른다. [마이그레이션 SQL](../../src/main/resources/db/migration)

## 관계

```mermaid
erDiagram
    MEMBER o|--o{ TRAVEL_SESSION : owns
    DESTINATION ||--o{ TRAVEL_SESSION : records
    MEMBER ||--o{ BUBBLE : writes
    DESTINATION ||--o{ BUBBLE : contains
    MEMBER o|--o{ BUBBLE_REPORT : files
    DESTINATION ||--o{ BUBBLE_REPORT : identifies
```

게스트는 테이블이 없다. `breakdoze_guest` 쿠키 원문의 SHA-256 해시(소문자 hex 64자)를 `travel_session.guest_hash`와 `bubble_report.reporter_guest_hash`에 둔다.

## 테이블

| 테이블 | 마이그레이션 | 컬럼과 불변 조건 |
| --- | --- | --- |
| `destination` | V12 | `id smallint` identity, `slug`(UNIQUE, 소문자-하이픈), `name`, `airport_code`(대문자 3–8), `scene_key`, `type`(`TRAVEL`·`STAY_HOME`), `access_level`(`PUBLIC`·`MEMBER`), `dice_face`, `active`, `created_at timestamptz`. CHECK: `TRAVEL`이면 면 1–6, `STAY_HOME`이면 면 NULL이고 `PUBLIC`. 부분 UNIQUE: 활성 정상 여행지의 `dice_face`, 활성 `STAY_HOME`은 하나. 여행지는 지우지 않고 `active=false`로 내린다. 내린 여행지의 면은 새 여행지가 다시 쓸 수 있다. |
| `member` | V13 | `id bigint` identity, `provider`(`GOOGLE`·`APPLE`·`DEV`), `provider_subject`(제공자의 `sub`), `nickname varchar(20)`, `created_at`, `last_login_at`. UNIQUE `(provider, provider_subject)`. 이메일·이름·제공자 토큰은 저장하지 않는다. |
| `travel_session` | V13 | `id uuid`, `member_id`(FK, ON DELETE CASCADE) 또는 `guest_hash` 중 정확히 하나, `destination_id`(FK), `outcome`, `dice_face`, `idempotency_key uuid`, `started_at`, `ended_at`, `end_reason`(`USER`·`REPLACED`·`EXPIRED`). CHECK: 소유자 하나, 결과와 면의 일치, 종료 시각과 사유는 함께 있고 `ended_at >= started_at`. 부분 UNIQUE `(member_id, idempotency_key)`, `(guest_hash, idempotency_key)`로 같은 주체의 재시도가 한 행으로 수렴한다. 미종료 세션 부분 인덱스(주체별, 시작 시각)와 `started_at` 인덱스. |
| `bubble` | V14 | `id uuid`, `destination_id`(FK), `member_id`(FK, CASCADE), `content varchar(100)`(공백만·줄바꿈 금지), `status`(`VISIBLE`·`HIDDEN`), `created_at`, `expires_at > created_at`. 공개 조회용 부분 인덱스 `(destination_id, created_at DESC, id DESC) WHERE status='VISIBLE'`, `expires_at`·`member_id` 인덱스. |
| `bubble_report` | V14 | `id bigint` identity, `bubble_id uuid`(FK 없음: 원본이 지워져도 증거 보존), `destination_id`(FK), `reporter_member_id`(FK, CASCADE) 또는 `reporter_guest_hash` 중 정확히 하나, `reported_member_id`(FK, ON DELETE SET NULL), `reason varchar(500)`, `evidence_content`, `bubble_created_at`, `created_at`, `evidence_expires_at`. 부분 UNIQUE `(bubble_id, reporter_member_id)`, `(bubble_id, reporter_guest_hash)`. 자기 신고 금지 CHECK. |

`V15`는 `breakground_app` 역할이 있을 때만 V2 테이블 권한을 준다(`destination` SELECT, `member`·`travel_session`·`bubble` SELECT/INSERT/UPDATE/DELETE, `bubble_report` SELECT/INSERT/DELETE, identity 시퀀스 USAGE). 개발·CI DB에는 역할이 없어 아무것도 하지 않는다. FK의 CASCADE·SET NULL은 테이블 소유자(Flyway 역할) 권한으로 실행된다.

## 시드

| slug | 이름 | 코드 | 면 | 접근 |
| --- | --- | --- | --- | --- |
| `bangkok` | 태국 방콕 도심 리조트 | BKK | 1 | MEMBER |
| `quy-nhon` | 베트남 꾸이년 해변 | UIH | 2 | PUBLIC |
| `japan-onsen` | 일본 산속의 눈 내리는 온천 | JPN | 3 | MEMBER |
| `greek-island` | 그리스 산토리니 절벽 마을 | JTR | 4 | MEMBER |
| `hong-kong-park` | 홍콩 놀이동산 | HKG | 5 | MEMBER |
| `morocco-desert` | 모로코 사하라 사막 캠프 | ERH | 6 | MEMBER |
| `stay-home` | 꽝! 방콕 | HOME | — | PUBLIC |

`scene_key`는 slug와 같다. 이전 설계의 `alps-train`·`china-teahouse`는 어떤 DB에도 적용된 적이 없어 시드하지 않았다. 프런트 카탈로그(`catalog.ts`)와 같은 값이며 `V2SchemaTest`가 고정한다.

## 시간과 보존

| 데이터 | 정책 | 설정 |
| --- | --- | --- |
| 시각 | 모든 V2 시각은 `timestamptz`, Java `Instant`(마이크로초로 자름), API는 UTC ISO 8601 | — |
| 진행 중 여행 | 시작 12시간 뒤 만료. 조회·종료 시 즉시 판정하고 스케줄러가 10분마다 `EXPIRED`로 기록 | `breakdoze.travel.session-max-duration` |
| 여행 세션 행 | 시작 90일 뒤 삭제(게스트 해시 포함) | `breakdoze.travel.session-retention` |
| 비눗방울 | 작성 24시간 뒤 공개 목록에서 빠지고 스케줄러가 삭제 | `breakdoze.bubble.visible-duration` |
| 신고 증거 | 접수 30일 뒤 삭제. 원본 삭제·작성자 탈퇴와 무관하게 보존 | `breakdoze.bubble.evidence-retention` |
| 회원 탈퇴 | 회원 행, 작성한 비눗방울, 회원 소유 여행, 회원이 접수한 신고를 한 트랜잭션에서 삭제. 다른 사람이 접수한 증거는 `reported_member_id`만 NULL | — |

## 검증

- 빈 DB(`V1`→`V15`)와 V1 데이터가 있는 로컬 DB 복사본(`V11`→`V15`) 모두에서 Flyway 적용과 Hibernate `validate`가 통과했다.
- `breakground_app` 역할을 만든 격리 DB에서 `V15` 권한이 위 표대로 부여되는 것을 확인했다.
- 실제 운영 DB의 Flyway 이력, 역할, 데이터는 확인하지 않았다. 운영 적용 전에 [인프라 계획](INFRA_PLAN.md#첫-수동-전환과-롤백)의 백업·복원 리허설을 따른다.
