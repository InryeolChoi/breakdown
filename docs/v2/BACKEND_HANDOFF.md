# Breakdoze V2 백엔드 인수인계

2026-12-06 기준. `v2/backend`에 V2 백엔드(카탈로그, 소셜 로그인, 서버 추첨과 여행 세션, 비눗방울과 신고)를 구현했다. 프런트와 공유하는 단일 계약은 [API 계약](API_CONTRACT.md)이고, 스키마는 [DB 설계](DATABASE_DESIGN.md)다. 이전 설계 초안의 판단 근거는 [백엔드 현황](BACKEND_ANALYSIS.md)과 Git 이력(`d36301a`)에 있다.

## 확정한 제품 결정

| 항목 | 결정 |
| --- | --- |
| 카탈로그 | 프런트 `catalog.ts`의 여섯 정상 여행지(면 1–6) + 결항 `stay-home`. `greek-island` 4, `morocco-desert` 6. `alps-train`·`china-teahouse`는 없다. |
| 접근 | 비회원: 꾸이년 + 내 방. 회원: 여섯 곳 + 내 방. 서버 `destination.access_level`이 유일한 기준이며 모든 API가 요청마다 다시 판단한다. |
| 회원 | OAuth 2.0 소셜 로그인(Google, Apple). OpenID Connect `openid` 범위만 요청해 제공자 계정 식별자만 저장한다. 닉네임은 서비스에서 따로 정한다(첫 로그인 시 임의 닉네임). 탈퇴 포함. |
| 추첨 | 서버가 결항 1/7(잠정) 후 접근 가능한 정상 여행지에서 균등 추첨. `Idempotency-Key`로 같은 주체의 재시도는 한 행. 새 추첨은 이전 진행 여행을 대체 종료. |
| 세션 | 조회는 404(없음·타인)·401(회원 세션·비로그인)·410(종료·여행지 비활성)·403(권한 없음)으로 구분. 종료는 반복 호출에 안전하고 권한이 사라져도 가능. 미종료 여행은 12시간 뒤 만료. |
| 비눗방울 | 회원 작성, 접근 가능한 사람 열람·신고. 1–100자(코드 포인트), 24시간 노출(잠정), `stay-home` 포함. 서로 다른 신고자 3명이면 숨김. 증거 30일 보존. |

## 구현 구조

| 패키지 | 역할 |
| --- | --- |
| `destination` | 카탈로그 엔티티·조회(`GET /destinations`, `/destinations/{slug}`), 접근 판단 `Destination.isAccessibleTo` |
| `member` | 회원 엔티티, 소셜 계정 연결(`MemberService.login`), 닉네임, 탈퇴 |
| `auth` | Spring Security OAuth2 로그인 연결, 게스트 쿠키(`GuestIdentity`), 요청 주체(`Viewer`·`ViewerResolver`), Apple client secret과 form_post 처리, `/auth/*` |
| `travel` | 서버 추첨(`TravelService.draw`, 난수 경계 `TravelRandom`), 멱등 roll, 복구·종료, 만료 스케줄(`TravelCleanup`) |
| `bubble` | 작성·조회·신고·자동 숨김, 만료 스케줄(`BubbleCleanup`) |
| `common.api` | 오류 코드(`ErrorCode`)와 `{code,message}` 변환, 입력 문자열 규칙(`TextRules`), V2 요청 한도(`V2RateLimit`) |
| `config.SecurityConfiguration` | V2 경로 체인(CSRF·세션·OAuth)과 V1 통과 체인 분리 |

V1(익명 채팅·신고·WebSocket·방)은 코드·테이블·동작을 바꾸지 않았다. V1 컨트롤러 슬라이스 테스트 하나는 보안 필터를 빼고 실행하도록 바꿨고, 실제 체인이 V1 경로를 CSRF 없이 통과시키는지는 `V2SecurityTest`가 전체 컨텍스트로 확인한다.

## 로컬 실행

```bash
make up                                   # PostgreSQL 17 (127.0.0.1:5432)
BREAKDOZE_DEV_LOGIN_ENABLED=true ./gradlew bootRun
# 프런트(v2/frontend): PORT=13000 BACKEND_URL=http://127.0.0.1:8080 node server.mjs
#   13000은 breakdoze.auth.public-url 기본값과 같다. 다른 포트면 BREAKDOZE_PUBLIC_URL도 맞춘다.
```

- 소셜 자격 증명이 없으면 `loginProviders`가 빈 배열이다. 회원 흐름은 `POST /api/auth/dev-login {"subject":"alice"}`로 개발한다(CSRF 헤더 필요).
- Google 로컬 테스트: Google Cloud 콘솔에서 웹 클라이언트를 만들고 `http://127.0.0.1:13000/api/login/oauth2/code/google`을 등록한 뒤 `BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID`/`_SECRET`을 넣는다. Apple은 HTTPS 도메인이 필요해 로컬에서 시험할 수 없다.
- 테스트: `./gradlew test`(로컬 PostgreSQL 필요). 테스트는 자기가 만든 V2 행만 지운다.

## 운영 적용 전 할 일 (이번 작업 범위 밖, 승인 필요)

1. Google OAuth 클라이언트와 Apple Services ID·Sign in with Apple 키를 만들고 리다이렉트 URI `https://breakdoze.com/api/login/oauth2/code/{google|apple}`을 등록한다.
2. 운영 `.env`·Compose에 `BREAKDOZE_PUBLIC_URL=https://breakdoze.com`과 제공자 비밀값을 넣는다(`compose.production.yml`의 backend `environment`에 전달 항목 추가 필요). 기존 `SERVER_FORWARD_HEADERS_STRATEGY=framework`를 유지한다.
3. Caddy `/api` 허용 목록에 V2 경로를 추가하고 `PATCH`·`DELETE`를 허용한다. `auth/dev-login`은 넣지 않는다. 목록은 [API 계약 9절](API_CONTRACT.md#9-배포-연동-운영-적용-전-필요-이번-작업-범위-밖).
4. [DB 적용 순서](DATABASE_DESIGN.md#검증)와 [수동 전환 계획](INFRA_PLAN.md#첫-수동-전환과-롤백)에 따라 백업·복원 리허설 후 `V12`–`V17`을 적용한다. 역할 분리 복원과 롤백 호환성은 [출시 준비](RELEASE_READINESS.md#5-db-백업과-복원)를 따른다.
5. 실제 Google·Apple 계정으로 HTTPS 스테이징에서 로그인 왕복을 확인한다(아래 미검증 항목).

## 미검증·남은 위험

| 항목 | 상태 |
| --- | --- |
| 실제 Google·Apple 로그인 왕복 | 자격 증명이 없어 미검증. 인가 요청(파라미터, PKCE, form_post), Apple client secret 서명, 콜백 이후 회원 연결은 테스트했다. 토큰 교환과 ID 토큰 서명 검증은 Spring Security 표준 경로를 쓴다. Apple form_post를 303 GET으로 넘길 때 SameSite=Lax 세션 쿠키가 실리는지는 실제 브라우저로 확인해야 한다. |
| 로그인 세션 수명 | 단일 인스턴스 메모리 세션. 배포·재시작 시 회원은 다시 로그인한다(여행 세션 복구는 `401` 후 재로그인으로 이어진다). |
| 요청 한도 | 단일 JVM 토큰 버킷, 재시작 시 초기화. 비회원 추첨·신고에는 IP 한도도 있다. |
| 신고 남용 | 쿠키를 지운 게스트 3명분 신고로 비눗방울을 숨길 수 있다. IP 한도로 완화하며, 숨김 해제는 운영자 SQL(`update bubble set status='VISIBLE'`)이다. |
| 비눗방울 목록 페이지 | 커서 없이 `limit`(최대 50)만 지원한다. |
| 운영 DB·Caddy·Compose | 변경하지 않았다. 운영 Flyway 이력과 역할은 확인하지 않았다. |
| 회원 에셋 보호 경로 | 설계(INFRA_PLAN)만 있고 구현하지 않았다. 현재 프런트 장면은 코드로 그린 공개 에셋이다. |

## 프런트 담당자에게

[API 계약 8절](API_CONTRACT.md#8-mock-api와-실제-api의-차이-프런트-수정-사항)의 표가 수정 목록이다. 우선순위:

1. HTTP 클라이언트: 앱 시작 시 `GET /api/auth/me`, 상태 변경 요청에 `X-XSRF-TOKEN`(쿠키 `XSRF-TOKEN` 값), 오류는 `code`로 분기.
2. roll에 `Idempotency-Key`(UUID) 추가, 응답 유실 시 같은 키로 재시도.
3. 세션 복구 분기: 5xx·네트워크 오류에서 탭 키를 지우지 않는다(계약 1절).
4. 전광판은 서버 `accessible` 사용, `{items}` 래퍼, `stay-home` 항목 포함.
5. 소셜 로그인 버튼(`loginProviders`), 복귀 쿼리 `login`·`newMember` 처리, 닉네임 설정(`PATCH /api/auth/me`), 로그아웃 후 `/auth/me` 재호출, 탈퇴 UI.
6. 비눗방울 `content`·`{items}`·최신순, 카운터를 코드 포인트로.
