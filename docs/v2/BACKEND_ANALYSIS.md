# Breakdoze V2 백엔드 현황

> 2026-12-06: 이 문서는 V2 구현 전(`a903fe5`)의 분석이다. 구현 결과와 현재 상태는 [인수인계](BACKEND_HANDOFF.md), [API 계약](API_CONTRACT.md), [DB 설계](DATABASE_DESIGN.md)를 본다. 이후 Spring Security와 OAuth 2.0 소셜 로그인이 추가되었다.

기준은 `v2/backend`의 `a903fe5`다. 작업을 시작할 때 백엔드 Worktree와 별도 `v2/frontend` Worktree가 이 커밋을 가리켰다. 프런트 Worktree에는 이후 별도 작업이 생겼으며, 현황 분석의 근거는 기준 커밋에 있는 V1 파일이다. 아래 DB 구조는 Flyway SQL과 Entity를 대조한 결과다. 로컬 Docker 소켓 접근이 거부되어 실행 중인 DB의 카탈로그는 확인하지 못했다. 운영 DB의 적용 버전, 실제 행 수, 추가 제약 및 수동 운영 SQL 적용 상태는 확인 범위 밖이다.

## 요청이 처리되는 경로

Java 21, Spring Boot 4.1.3, Spring MVC, Spring Data JPA, Bean Validation, WebSocket과 Flyway를 사용한다. PostgreSQL JDBC 드라이버와 Flyway PostgreSQL 모듈을 포함한다. 패키지는 `com.breakground` 아래 기능별로 나뉜다. Caddy가 브라우저의 `/api` 접두사를 제거하므로 아래 Controller 경로는 Spring 기준이다. [Gradle 설정](../../build.gradle) · [Java 패키지](../../src/main/java/com/breakground) · [Caddy 설정](../../deploy/Caddyfile)

| 영역 | 구현과 흐름 |
| --- | --- |
| `room` | `RoomController`의 `GET /rooms`가 `RoomService`와 `RoomRepository`를 통해 열린 방을 반환한다. `Room`이 요일, 자정 통과 및 일회성 운영 시간을 판단한다. |
| `anonymoususer` | `POST /anonymoususer`에서 `AnonymousUserService`가 `AnonymousUserRepository`로 쿠키 해시를 조회하거나 새 사용자를 저장한다. 쿠키는 `anonymous_user_token`이며 32바이트 무작위 토큰의 SHA-256 해시만 DB에 저장한다. 쿠키는 호스트 전용, HttpOnly, SameSite=Lax, HTTPS 요청에서 Secure다. 유휴 만료는 7일이며 차단 기간도 검사한다. |
| `chat` | `POST /rooms/{roomId}/messages`와 `/ws/rooms/{roomId}`가 `ChatService`의 트랜잭션을 공유한다. 서비스가 익명 세션, 요청 한도 및 방 상태를 확인한 뒤 `MessageRepository`에 저장한다. 본문은 서버에서 공백과 NUL을 검사하고 Unicode 코드 포인트 60자로 제한한다. WebSocket은 저장 트랜잭션이 성공한 뒤 해당 방에 전달한다. |
| `report` | `POST /rooms/{roomId}/reports`에서 `ReportService`가 방과 익명 신고자를 확인한다. 아직 신고 가능한 메시지를 DB에서 읽고 이유와 함께 원문을 복사한다. 자기 신고를 거부하고 DB 유일 제약으로 동시 중복 제출도 방지한다. V1 후기 운영 절차는 수동 신고 검토를 설명한다. 이 서비스는 신고 접수만으로 새 차단을 적용하지 않는다. |
| `config`, `common` | `WebSocketConfiguration`이 방 핸들러와 학습용 `/ws/echo`를 등록한다. 방 핸드셰이크는 출처, 익명 쿠키 및 방 상태를 검사한다. `ChatConfiguration`이 KST `Clock`과 스케줄을 등록한다. `ChatApiExceptionHandler`와 `AnonymousUserException`은 각 API의 오류를 변환한다. `RateLimiter`는 단일 JVM의 토큰 버킷이다. |
| 스케줄 | `RoomConnectionCloser`는 1초마다 닫힌 방의 연결을 정리한다. `MessageCleanup`과 `ReportCleanup`은 기본 60초마다 기한이 지난 행을 삭제한다. `RateLimiter`도 60초마다 유휴 버킷을 정리한다. |

Spring Security 의존성, 이메일·비밀번호 계정, 가입·로그인·로그아웃 API는 기준 커밋에서 발견되지 않았다. V1 익명 쿠키는 브라우저를 구분하는 자격 증명이다. `Cafe.tsx`와 `bubble-motion.ts`의 비눗방울은 방 채팅을 표시하며, 장소별 저장·조회 API는 없다. 메일비행기 점수는 프런트의 `mail-plane-score.ts`와 `PaperPlanePrototype.tsx`에서 계산·표시한다. `Game`과 `GamePlay`는 과거 계획에 등장하며, 기준 커밋에는 해당 백엔드 패키지, 저장 API 또는 Flyway 테이블이 없다. [V1 프런트 설명](../../frontend/README.md) · [V1 신고 운영](../beta-report-response.md)

## Flyway 기준 DB 구조

Flyway `V1`–`V11`이 아래 업무 테이블과 `user_status` 타입을 정의한다. Flyway 자체 이력은 `flyway_schema_history`에 기록된다. [실행 SQL](../../src/main/resources/db/migration)

| 테이블 | 구조와 제약 |
| --- | --- |
| `room` | 정수 identity PK, `name varchar(10)`, `open_at`, `close_at` 시간, `weekday_open`, `weekend_open` 및 선택적인 `event_starts_at`·`event_ends_at` timestamp. 반복 일정 또는 유효한 일회성 일정 CHECK. V3에 기본 방 세 곳을 넣는다. |
| `anonymous_user` | 정수 identity PK, `nickname varchar(30)`, `created_at date`, `last_seen_at timestamp`, `status user_status`와 `banned_until timestamp`. `token_hash varchar(64)`는 필수·유일이다. 상태와 차단 해제 시각을 CHECK로 묶는다. |
| `message` | UUID PK, `room_id` 및 `anonymous_user_id` FK, 닉네임 사본, `content varchar(140)`, `sent_at`, `expires_at`, `delete_after` timestamp. 공백 및 시간 순서 CHECK, `delete_after` 인덱스. 신고 가능 기한은 작성 후 15분과 방 종료 중 빠른 시점이다. 삭제 자격은 방 종료 10분 후에 생긴다. |
| `report` | 정수 identity PK, 방 FK, 신고자·대상 익명 사용자 FK, `message_event_id` UUID, `reason varchar(500)`, `evidence_content varchar(140)`, 원본 작성·접수·증거 만료 timestamp. UUID는 원본이 사라져도 남으며 Message FK가 없다. 신고자와 원본 UUID의 조합이 유일하고 자기 신고 금지 CHECK가 있다. 대상과 증거 만료 인덱스가 있으며 증거 기한은 접수 후 30일이다. |

## V2 재사용 초안

| 활용할 부분 | 적용 방향 |
| --- | --- |
| Spring MVC, JPA, Flyway, 검증과 트랜잭션 | 기존 애플리케이션에 V2 패키지를 추가한다. `Clock` 주입, 트랜잭션 경계, PostgreSQL 통합 테스트의 패턴을 가져온다. |
| 익명 식별·빈도 제한 | 무작위 쿠키와 해시 비교 방식을 V2 방문자에 적용한다. 기존 `RateLimiter`의 토큰 버킷을 검토하고 새 요청 유형과 별도 한도를 정의한다. 재시작이나 다중 인스턴스에 걸친 한도는 보장하지 않는다. |
| 메시지 검증·신고 증거·만료 정리 | 코드 포인트 검사, 원본에서 증거 복사, DB 중복 제약과 별도의 삭제 기한을 활용한다. 장소, 회원, 방문자에 맞춰 데이터 관계와 정책을 정한다. |
| V1 방·채팅·신고·WebSocket·방 종료 스케줄 | 여행 기능의 의존성에서 제외한다. V1 롤백이 가능한 동안 경로와 테이블을 유지한다. 사용처 및 보존 기한을 확인한 뒤 별도 작업으로 종료한다. |
| 기존 미니게임 | 클라이언트 기능과 테스트는 기존 릴리스에 보존한다. V2 점수 저장, 랭킹, 플레이 횟수 집계는 범위 밖이다. |

기존 `room`은 운영 일정과 강하게 결합돼 있고 `message`와 `report`에는 방과 익명 사용자 FK가 필수다. 그 테이블을 확장해 여행지와 회원도 담으면 두 정책이 각 쓰기 경로에 섞인다. 새 테이블을 추가하면 기존 행을 복사하지 않고도 V1을 같은 DB에서 실행할 수 있다. V1의 쿠키를 회원 권한으로 승격하는 경로는 두지 않는다. [V2 DB 설계](DATABASE_DESIGN.md)

재사용 범위와 V1 종료 시점은 후속 작업에서 확정한다. [착수 조건과 재개 절차](BACKEND_HANDOFF.md#작업-재개-절차)

## 설정과 검증 근거

- 기본 설정은 로컬 PostgreSQL 연결, Hibernate `ddl-auto: validate`, Flyway, 채팅·신고 보존 기한, 요청 제한을 정의한다. 운영 Compose는 `SPRING_DATASOURCE_*`, `SPRING_FLYWAY_USER`, `SPRING_FLYWAY_PASSWORD`, `SERVER_FORWARD_HEADERS_STRATEGY`를 주입한다. 테스트 설정은 고정 시계로 인한 요청 제한 간섭을 줄이기 위해 한도를 높인다. [앱 설정](../../src/main/resources/application.yml) · [테스트 설정](../../src/test/resources/config/application.yml) · [인프라 계획](INFRA_PLAN.md)
- 기존 JVM 테스트는 익명 쿠키·차단·시계·요청 한도, 방 일정, 메시지 저장 및 트랜잭션, 신고 증거·중복, WebSocket 핸드셰이크·방송·정리를 다룬다. 프런트 Node 계약 테스트와 Playwright V1 플로가 있으며 CI가 PostgreSQL 17과 브라우저 연동을 사용한다. 이번 단계에서는 테스트 코드와 CI를 읽었으며 애플리케이션 테스트나 마이그레이션을 실행하지 않았다. [백엔드 테스트](../../src/test/java/com/breakground) · [CI](../../.github/workflows/ci.yml)
