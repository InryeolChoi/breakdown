# Breakdoze V2 API 계약 (확정판)

2026-12-06 확정. 프런트(`v2/frontend` `bae2221`)와 백엔드(`v2/backend`)가 공유하는 **단일 계약 문서**다. 이전 문서 [`BACKEND_API_PROPOSAL.md`](BACKEND_API_PROPOSAL.md)와 프런트의 `API_CONTRACT.md`·`docs/v2/API_CONTRACT_REVIEW.md`는 이 문서로 대체한다. 계약을 바꿀 때는 이 문서를 먼저 고치고 두 Worktree에 반영한다.

## 0. 확정된 제품 결정

| 항목 | 결정 | 근거 |
| --- | --- | --- |
| 여행지 카탈로그 | 프런트 `catalog.ts`의 여섯 정상 여행지 + `stay-home`. `alps-train`·`china-teahouse`는 시드하지 않는다(어떤 DB에도 적용된 적 없는 설계안이었다). | 사용자 지시, 프런트 카탈로그 |
| 회원 인증 | **OAuth 2.0 소셜 로그인(Google, Apple)**. 이메일·비밀번호를 받지 않는다. 닉네임만 서비스에서 따로 설정한다. | 사용자 결정 (2026-12-06) |
| 회원 탈퇴 | 포함. `DELETE /api/auth/me` | 사용자 결정 |
| 신고 자동 숨김 | 서로 다른 신고자 3명이 신고하면 비눗방울을 공개 목록에서 숨긴다(설정값). | 사용자 결정 |
| 접근 정책 | 비회원: `quy-nhon` + `stay-home`. 회원: 정상 여행지 여섯 곳 + `stay-home`. 서버의 `destinations.access_level`이 단일 기준이다. | 사용자 지시 |
| 결항 확률 | 1/7 (설정값, 잠정) | 기존 설계 |
| 비눗방울 노출 | 작성 후 24시간 (설정값, 잠정). 꽝(`stay-home`)에서도 허용한다. | 기존 설계, 프런트는 이미 내 방에서 비눗방울을 제공 |

## 1. 공통 규칙

- 기본 URL은 같은 출처의 `/api`다. Caddy와 프런트 개발 프록시(`frontend/server.mjs`)가 `/api` 접두사를 제거하고 Spring에 전달한다. 아래 경로는 **브라우저 기준**(`/api` 포함)으로 적는다.
- 요청·응답 본문은 JSON(`application/json`)이다. 시각은 UTC ISO 8601 문자열이며 소수점 이하 초(최대 6자리)가 붙을 수 있다(`2026-12-06T03:00:00Z`, `2026-12-06T14:20:47.033172Z`). `Date.parse`·`new Date()`로 읽는다. ID는 불투명 문자열(세션·비눗방울은 UUID)이다.
- 사용자 상태가 들어간 모든 V2 응답에는 `Cache-Control: no-store`가 붙는다.
- 글자 수는 **Unicode 코드 포인트** 기준이다(이모지 하나 = 1자, 결합 문자는 각각 1자). JS에서는 `[...text].length`로 센다.

### 오류 형식

모든 V2 오류는 다음 형식이다. 프런트는 **`code`로 분기**하고 `message`는 사용자 안내 문구로 쓸 수 있다.

```json
{"code": "DESTINATION_FORBIDDEN", "message": "회원만 갈 수 있는 여행지예요."}
```

| HTTP | `code` | 의미 | 프런트 동작 |
| --- | --- | --- | --- |
| 400 | `INVALID_REQUEST` | JSON 형식·필드 오류 | 입력 확인 안내 |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | 추첨에 `Idempotency-Key`(UUID)가 없거나 형식 오류 | 버그. 새 UUID로 재요청 |
| 400 | `INVALID_NICKNAME` | 닉네임 규칙 위반 | 입력 안내 |
| 400 | `INVALID_BUBBLE_CONTENT` | 비눗방울 본문 규칙 위반 | 입력 안내 |
| 400 | `INVALID_REPORT_REASON` | 신고 사유 규칙 위반 | 입력 안내 |
| 400 | `CANNOT_REPORT_OWN_BUBBLE` | 자기 비눗방울 신고 | 안내 |
| 401 | `AUTHENTICATION_REQUIRED` | 로그인 필요(비회원의 작성, 발권 브라우저에서 로그아웃한 상태의 회원 세션 조회 등) | 로그인 안내. **여행 세션 키는 유지** |
| 409 | `ROLL_SUBJECT_CHANGED` | 초기화 때의 여행 주체와 현재 주체가 다름 | 이전 추첨 키를 폐기하고 다시 초기화 |
| 409 | `WITHDRAWAL_ACCOUNT_CHANGED` | 탈퇴 확인 당시 계정과 현재 로그인 계정이 다름 | 탈퇴 의도를 폐기하고 계정 변경을 안내 |
| 401 | `REAUTHENTICATION_REQUIRED` | 탈퇴 전 최근 로그인 필요 | 소셜 로그인을 다시 거친 뒤 재시도 |
| 403 | `CSRF_INVALID` | CSRF 토큰 없음·불일치 | `GET /api/auth/me`로 토큰을 새로 받고 1회 재시도 |
| 403 | `DESTINATION_FORBIDDEN` | 현재 사용자에게 여행지 접근 권한 없음 | 세션 복구 중이면 종료 후 공항, 그 외엔 안내 |
| 404 | `DESTINATION_NOT_FOUND` | 없는 slug 또는 비활성 여행지 | 안내 |
| 404 | `SESSION_NOT_FOUND` | 없는 세션 또는 **다른 사용자의 세션**(존재 여부를 숨김) | 탭 세션 키 삭제 후 공항 |
| 404 | `BUBBLE_NOT_FOUND` | 없음·만료·숨김 비눗방울 | 목록에서 제거 |
| 404 | `NOT_FOUND` | 그 밖의 없는 경로 | — |
| 409 | `ALREADY_REPORTED` | 같은 신고자의 중복 신고 | "이미 신고했어요" |
| 410 | `SESSION_ENDED` | 이미 종료된 세션(사용자 종료·새 추첨으로 대체·시간 만료) | 탭 세션 키 삭제 후 공항. 종료 호출 불필요 |
| 410 | `DESTINATION_UNAVAILABLE` | 진행 중 세션의 여행지가 비활성화됨 | `end` 호출 후 공항 |
| 429 | `RATE_LIMITED` | 요청 빈도 초과. `Retry-After`(초) 헤더 포함 | 잠시 후 재시도 안내 |
| 503 | `NO_DESTINATION_AVAILABLE` | 추첨 가능한 정상 여행지가 없음(카탈로그 설정 문제) | 공항 유지, 안내 |
| 500 | `INTERNAL_ERROR` | 서버 오류 | 일시 오류로 취급 |

#### 일시 오류와 영구 오류의 구분 (필수)

여행 세션 복구(`GET /api/travel/sessions/{id}`)와 종료에서 프런트는 다음 규칙을 따른다.

- **세션 키를 지우는 응답은 `404 SESSION_NOT_FOUND`, `410 SESSION_ENDED`, `410 DESTINATION_UNAVAILABLE`, `403 DESTINATION_FORBIDDEN`뿐이다.** `410 DESTINATION_UNAVAILABLE`과 `403 DESTINATION_FORBIDDEN`은 `end`를 호출한 뒤 키를 지운다(`end`가 실패해도 키는 지운다).
- **`5xx`, `429`, 네트워크 오류·타임아웃, `code`가 없는 응답(프록시의 502 등)은 일시 오류다.** 세션 키를 남기고 "연결이 불안정해요. 다시 시도"를 안내한다. 권한 회수나 세션 삭제로 해석하지 않는다.
- `401 AUTHENTICATION_REQUIRED`는 회원 여행을 발권한 브라우저의 게스트 쿠키가 남아 있고 로그인이 풀린 경우다. 타 브라우저·다른 회원·없는 세션은 모두 `404 SESSION_NOT_FOUND`다. 기존 브라우저 정보가 없는 여행을 복구하려면 먼저 로그인한다. 키를 남기고 로그인을 안내한다. 사용자가 공항으로 가기를 고르면 키를 지운다(로그아웃 상태에서는 회원 세션을 종료할 수 없으며, 서버의 시간 만료가 정리한다).

## 2. 쿠키, CSRF, 방문자 식별

| 쿠키 | 용도 | 속성 |
| --- | --- | --- |
| `BREAKDOZE_SESSION` | 회원 로그인 세션(서블릿 세션) | HttpOnly, SameSite=Lax, Path=/, HTTPS에서 Secure, 유휴 7일 |
| `breakdoze_guest` | 비회원 방문자 식별. 32바이트 난수. DB에는 SHA-256 해시만 저장 | HttpOnly, SameSite=Lax, Path=/, HTTPS에서 Secure, 180일(조회 때 갱신) |
| `XSRF-TOKEN` | CSRF 토큰(이중 제출) | **JS에서 읽을 수 있음**, SameSite=Lax, Path=/ |

- **앱 시작 시 `GET /api/auth/me`를 먼저 호출한다.** 이 응답이 `breakdoze_guest`와 `XSRF-TOKEN` 쿠키를 발급·갱신한다. 이 호출이 끝난 뒤 추첨·신고 등 상태 변경 요청을 보낸다.
- `POST`·`PATCH`·`DELETE` V2 요청에는 `XSRF-TOKEN` 쿠키 값을 그대로 **`X-XSRF-TOKEN` 헤더**에 넣는다. 없거나 틀리면 `403 CSRF_INVALID`. 토큰은 바뀔 수 있으므로 매 요청 직전에 쿠키에서 읽는다.
- **로그아웃과 탈퇴 응답은 `XSRF-TOKEN` 쿠키를 지운다.** 그 뒤에는 `GET /api/auth/me`를 다시 호출해 새 토큰을 받는다. 소셜 로그인은 페이지 전체가 다시 열리므로 앱 시작 시의 `/auth/me` 호출로 충분하다.
- 로그아웃·탈퇴가 성공하면 브라우저는 계정 조회를 기다리지 않고 진행 중인 추첨, 항공권, 여행 장면을 닫는다. 회원으로 연 여행은 그 자리에서 키를 지운다. 비회원은 회원 여행을 이어가거나 종료할 수 없다. 로그인 전에 게스트로 출발한 여행(같은 탭에서 로그인했다 로그아웃한 경우)은 키를 남겨 두고, 계정·카탈로그를 다시 받은 뒤 게스트 쿠키로 `GET /api/travel/sessions/{id}`를 다시 묻는다. `200`이고 게스트 카탈로그에서 열린 곳이면 그 장면을 다시 연다. `401`, 종료·없음(`410 SESSION_ENDED`/`404`), 닫힌 여행지(`403`/`410`, 서버에서도 종료)는 키를 지운다. 서버에 묻지 못하면(네트워크·5xx) 장면은 닫은 채 키만 남긴다. 이전 계정으로 보낸 요청의 응답은 버리고, 그 추첨의 잠금도 함께 풀어 새 계정이 바로 추첨할 수 있다. 늦게 끝난 이전 추첨은 새 추첨의 잠금을 풀지 않는다. 전광판은 다시 받은 `GET /api/destinations`의 `accessible`을 따른다. 계정 조회가 실패해도 카탈로그는 따로 다시 받고, 그마저 실패하면 마지막으로 받은 `accessLevel`이 `PUBLIC`인 곳만 연다.
- 로그인 상태가 바뀌어도 `breakdoze_guest`는 유지된다. 로그인 전 게스트로 시작한 여행은 로그인 후에도 같은 브라우저에서 조회·종료할 수 있다(회원 이력으로 이관하지 않는다).
- 신규 추첨과 신고의 주체는 **로그인 회원이 우선**이고, 비로그인이면 게스트다.
- 서버 재시작·배포 시 회원 로그인 세션이 사라질 수 있다(단일 인스턴스 메모리 세션). 프런트는 `401`에서 재로그인 경로를 제공한다.

## 3. 인증 API (OAuth 2.0)

### 로그인 시작과 복귀

로그인은 fetch가 아니라 **브라우저 이동**이다.

```
location.href = '/api/oauth2/authorization/google'   // 또는 /apple
```

1. 서버가 제공자 동의 화면으로 리다이렉트한다(OpenID Connect, scope `openid`만 요청. 이메일·이름을 받지 않는다).
2. 제공자가 `/api/login/oauth2/code/{google|apple}`로 돌아온다. 서버가 제공자 계정(`sub`)으로 회원을 찾거나 새로 만들고 로그인 세션을 연다.
3. 성공하면 `/?login=success`로, 처음 가입한 회원이면 `/?login=success&newMember=true`로 리다이렉트한다. 실패·취소는 `/?login=failed`.
4. 새 회원에게는 임의 닉네임이 붙는다. 프런트는 `newMember=true`이면 닉네임 설정 창을 띄우고 `PATCH /api/auth/me`로 저장한다.

서버에 설정되지 않은 제공자(`/api/oauth2/authorization/facebook` 등)는 리다이렉트하지 않고 오류로 끝나므로, 버튼은 `loginProviders`에 있는 제공자만 보여 준다. 진행 중인 여행의 탭 세션 키(`sessionStorage`)는 같은 탭의 리다이렉트를 거쳐도 남으므로 로그인 후 복구가 가능하다. 사용할 수 있는 제공자 목록은 `/api/auth/me`의 `loginProviders`로 받는다(서버에 자격 증명이 설정된 제공자만 나온다).

### `GET /api/auth/me`

인증 불필요. 게스트·CSRF 쿠키를 발급한다.

```json
{"authenticated": false, "member": null, "loginProviders": ["google", "apple"]}
```

```json
{
  "authenticated": true,
  "member": {"id": "42", "nickname": "느긋한 여행자", "provider": "GOOGLE"},
  "loginProviders": ["google", "apple"],
  "rollSubject": "member:42"
}
```

응답의 `rollSubject`는 현재 회원이나 게스트를 구분하는 불투명한 추첨 식별자다. 인증과 세션 조회 권한에는 사용하지 않는다.

### `PATCH /api/auth/me` — 닉네임 변경

회원 전용, CSRF 필요. 본문 `{"nickname": "바다 보는 사람"}` → `200`, `/auth/me`와 같은 `member` 객체를 담은 `{"member": {...}}`.

닉네임: 앞뒤 공백 제거 후 1–20자(코드 포인트), 제어 문자 금지. 중복을 허용한다(공개 화면에 표시하지 않는다). 오류: `400 INVALID_NICKNAME`, `401 AUTHENTICATION_REQUIRED`.

### `POST /api/auth/logout`

CSRF 필요. 로그인 세션을 무효화하고 `204`. `BREAKDOZE_SESSION`과 `XSRF-TOKEN` 쿠키를 지우며 게스트 쿠키는 유지된다. 비로그인 상태에서 호출해도 `204`. 이후 `GET /api/auth/me`를 다시 호출한다.

### `DELETE /api/auth/me` — 회원 탈퇴

회원 전용이며 CSRF가 필요하다. `X-Withdrawal-Member-Id`에 탈퇴 확인 화면을 처음 연 회원 ID를 보낸다. 누락은 `400 INVALID_REQUEST`, 인증 주체와 다르면 `409 WITHDRAWAL_ACCOUNT_CHANGED`다. 서버는 일치한 인증 주체만 삭제한다.

최근 10분 이내 로그인 기록이 없으면 `401 REAUTHENTICATION_REQUIRED`다. 프런트는 원래 회원 ID를 탭에 보존하고, 재인증 뒤 `/auth/me`의 회원 ID와 같을 때만 대상 계정을 표시한 확인 화면을 다시 연다. 다른 계정으로 로그인했거나 서버에서 불일치를 받으면 이전 의도를 폐기한다.

성공 시 `204`이며, 같은 트랜잭션에서 회원 행, 작성한 비눗방울, 회원 소유 여행 세션, 회원이 접수한 신고를 삭제하고 로그인 세션을 무효화한다. 다른 사람이 이 회원의 비눗방울을 신고하며 복사한 증거는 작성자 연결을 끊고 증거 보존 기한(30일)까지 남는다. 다른 기기의 로그인 세션은 다음 요청부터 비회원으로 처리된다. 서버는 제공자 토큰을 저장하지 않으므로 별도로 철회할 것이 없다.

### 개발 전용 로그인 `POST /api/auth/dev-login`

`breakdoze.auth.dev-login-enabled=true`일 때만 열린다(기본값 false, 운영에서 켜면 서버가 기동을 거부한다). 소셜 자격 증명 없이 로컬에서 회원 흐름을 개발·테스트하기 위한 경로다. 본문 `{"subject": "alice", "nickname": "앨리스"}`(nickname 선택) → `200 {"member": {...}, "newMember": true}`. 꺼져 있으면 `404 NOT_FOUND`.

## 4. 여행지 카탈로그

| slug | name | code | sceneKey | type | diceFace | accessLevel |
| --- | --- | --- | --- | --- | --- | --- |
| `bangkok` | 태국 방콕 도심 리조트 | BKK | `bangkok` | TRAVEL | 1 | MEMBER |
| `quy-nhon` | 베트남 꾸이년 해변 | UIH | `quy-nhon` | TRAVEL | 2 | PUBLIC |
| `japan-onsen` | 일본 산속의 눈 내리는 온천 | JPN | `japan-onsen` | TRAVEL | 3 | MEMBER |
| `greek-island` | 그리스 산토리니 절벽 마을 | JTR | `greek-island` | TRAVEL | 4 | MEMBER |
| `hong-kong-park` | 홍콩 놀이동산 | HKG | `hong-kong-park` | TRAVEL | 5 | MEMBER |
| `morocco-desert` | 모로코 사하라 사막 캠프 | ERH | `morocco-desert` | TRAVEL | 6 | MEMBER |
| `stay-home` | 꽝! 방콕 | HOME | `stay-home` | STAY_HOME | null | PUBLIC |

- `stay-home`은 결항으로만 들어가는 특별 목적지다. 주사위 면이 없고 직접 추첨 대상이 아니다.
- 여행지를 없앨 때는 행을 지우지 않고 `active = false`로 바꾼다(기존 세션을 종료할 수 있어야 하므로 FK를 보존한다). 비회원 무료 여행지를 바꾸려면 `access_level`을 바꾼다.

### `GET /api/destinations`

인증 불필요. **비회원에게도 모든 활성 여행지를 반환**하고, 사용자별 접근 가능 여부를 `accessible`로 구분한다. 순서는 `diceFace` 오름차순, `stay-home`은 마지막이다.

```json
{
  "items": [
    {"slug": "bangkok", "name": "태국 방콕 도심 리조트", "code": "BKK", "sceneKey": "bangkok",
     "type": "TRAVEL", "diceFace": 1, "accessLevel": "MEMBER", "accessible": false},
    {"slug": "quy-nhon", "name": "베트남 꾸이년 해변", "code": "UIH", "sceneKey": "quy-nhon",
     "type": "TRAVEL", "diceFace": 2, "accessLevel": "PUBLIC", "accessible": true},
    {"slug": "stay-home", "name": "꽝! 방콕", "code": "HOME", "sceneKey": "stay-home",
     "type": "STAY_HOME", "diceFace": null, "accessLevel": "PUBLIC", "accessible": true}
  ]
}
```

(예시는 일부만 표시)

### `GET /api/destinations/{slug}`

같은 항목 하나. 없는 slug·비활성은 `404 DESTINATION_NOT_FOUND`. 공개 메타데이터이므로 접근 권한이 없어도 `200`과 `accessible: false`다. 실제 이용(세션·비눗방울)에서 권한을 검사한다.

## 5. 여행 추첨과 세션

### 세션 생명주기

```
roll ──▶ ACTIVE ──(POST end)──────────────▶ ENDED (endReason USER)
            ├──(같은 주체의 새 roll)───────▶ ENDED (REPLACED)
            └──(시작 후 12시간 경과)───────▶ ENDED (EXPIRED)
```

- 주체(회원 또는 게스트)당 진행 중 세션은 하나다. 새 키로 추첨하면 이전 진행 세션이 `REPLACED`로 종료된다. 여러 탭에서 각각 추첨하면 마지막 탭만 이어진다.
- 종료되지 않은 세션은 **시작 12시간 후 만료**된다(설정값). 조회 시점에 즉시 판정하고, 스케줄러가 10분마다 일괄 종료를 기록한다. 탭 종료·네트워크 끊김으로 남은 세션도 이렇게 정리된다.
- 세션 행은 시작 90일 후 삭제된다(설정값). 그 뒤에는 같은 `Idempotency-Key`도 새 요청으로 처리된다.

### `POST /api/travel/roll`

인증 불필요(게스트 가능), CSRF 필요, 본문 없음. **헤더 `Idempotency-Key: <UUID>` 필수.**

- 서버가 결과를 정한다. 먼저 결항(1/7)을 뽑고, 아니면 **현재 사용자가 접근할 수 있는 활성 정상 여행지** 중 균등 선택한다. 비회원은 항상 `quy-nhon`(면 2) 또는 결항이다. 클라이언트가 보내는 어떤 값도 결과에 영향을 주지 않는다.
- 같은 주체가 같은 키로 다시 보내면 **새 세션을 만들지 않고** 처음 결과를 `200`으로 돌려준다(동시 요청 포함). 새 결과는 `201`.
- 재응답은 **그때 발권한 결과**이지 지금 입장할 수 있다는 뜻이 아니다. 그 사이 여행지가 회원 전용이 되거나 운항을 멈췄을 수 있다. 그래서 브라우저는 같은 키의 재응답(`200`)으로 받은 진행 중 여행을 열기 전에 `GET /api/travel/sessions/{id}`로 현재 접근 권한을 다시 묻는다. `403 DESTINATION_FORBIDDEN`·`410 DESTINATION_UNAVAILABLE`이면 그 여행을 종료하고 안내와 함께 공항에 머문다. 새 세션은 만들지 않는다.
- 키는 "주사위 던지기" 한 번마다 새로 만든다. 응답을 받지 못한 요청(네트워크 오류·5xx)은 **같은 키로 재시도**한다. 로그인·로그아웃으로 주체가 바뀌었으면 재시도하지 않고 새 키를 쓴다.

```json
{
  "sessionId": "129c8d3c-c6a8-4d91-bb7f-e50aebef9822",
  "outcome": "TRAVEL",
  "diceFace": 2,
  "destination": {"slug": "quy-nhon", "name": "베트남 꾸이년 해변", "code": "UIH", "sceneKey": "quy-nhon"},
  "startedAt": "2026-12-06T03:00:00Z",
  "endedAt": null
}
```

결항은 `"outcome": "STAY_HOME"`, `"diceFace": null`, `destination.slug: "stay-home"`.

오류: `400 IDEMPOTENCY_KEY_REQUIRED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`, `503 NO_DESTINATION_AVAILABLE`.

브라우저는 추첨 직전에 `/auth/me`를 조회하고 응답의 `rollSubject`를 `X-Roll-Subject`로 보낸다. 쿠키의 현재 주체와 다르면 서버는 `409 ROLL_SUBJECT_CHANGED`를 반환하고 세션을 만들지 않는다. 탭은 미완료 키를 주체와 함께 보관하고 네트워크 오류, 5xx, 429 후 같은 주체에만 재시도한다. 재시도의 `endedAt`이 있으면 새 항공권을 열지 않는다.

### `GET /api/travel/sessions/{id}` — 조회·복구

소유자만 볼 수 있다. 소유자 판정: 세션이 회원 소유면 로그인 회원 ID가 같아야 하고, 게스트 소유면 `breakdoze_guest` 쿠키 해시가 같아야 한다.

| 상황 | 응답 |
| --- | --- |
| 진행 중이고 지금도 접근 가능 | `200` 세션 표현(`endedAt: null`) |
| 없음, 형식이 틀린 ID, 다른 사람의 세션, 게스트 쿠키 분실 | `404 SESSION_NOT_FOUND` |
| 회원 소유인데 로그인되지 않음 | `401 AUTHENTICATION_REQUIRED` |
| 종료됨(사용자 종료·대체·만료) | `410 SESSION_ENDED` |
| 진행 중이나 여행지가 비활성화됨 | `410 DESTINATION_UNAVAILABLE` |
| 진행 중이나 지금 사용자에게 접근 권한이 없음 | `403 DESTINATION_FORBIDDEN` |

`stay-home` 세션은 비활성화하지 않는 한 항상 접근 가능하다.

### `POST /api/travel/sessions/{id}/end` — 종료

소유자만, CSRF 필요, 본문 없음. `200`과 세션 표현(`endedAt` 채움)을 반환한다.

- **반복 호출해도 안전하다.** 이미 종료된 세션(어떤 사유든)은 처음 기록된 `endedAt`과 함께 `200`.
- 여행지가 비활성화됐거나 접근 권한이 사라진 세션도 `200`으로 종료된다.
- 오류: `404 SESSION_NOT_FOUND`, `401 AUTHENTICATION_REQUIRED`(회원 여행을 발권한 브라우저·비로그인), `403 CSRF_INVALID`.

## 6. 비눗방울

정상 여행지와 `stay-home`에서 쓸 수 있다. 공항은 해당 없음.

| 동작 | 비회원 | 회원 |
| --- | --- | --- |
| 조회 | 접근 가능한 여행지에서 가능 | 접근 가능한 여행지에서 가능 |
| 작성 | `401 AUTHENTICATION_REQUIRED` | 접근 가능한 여행지에서 가능 |
| 신고 | 가능(게스트 쿠키 기준 중복 방지) | 가능 |

### `GET /api/destinations/{slug}/bubbles?limit=20`

노출 중(숨김 아님, `expiresAt` 이전)인 항목을 **최신순**으로 반환한다. `limit` 기본 20, 범위 1–50(벗어나면 가까운 값으로 맞춘다). 페이지 커서는 출시 범위에서 제공하지 않는다.

```json
{
  "items": [
    {"id": "5f0e…", "content": "파도 소리 듣다가 한참 쉬고 가요.",
     "createdAt": "2026-12-06T03:00:00Z", "expiresAt": "2026-12-07T03:00:00Z", "mine": false}
  ]
}
```

작성자 닉네임·ID는 응답에 넣지 않는다. 오류: `404 DESTINATION_NOT_FOUND`, `403 DESTINATION_FORBIDDEN`.

### `POST /api/destinations/{slug}/bubbles`

회원 전용, CSRF 필요. 본문 `{"content": "…"}` → `201`과 목록 항목 하나(`mine: true`).

본문 규칙: 앞뒤 공백 제거 후 1–100자(코드 포인트). 제어 문자(줄바꿈·NUL 포함) 금지. 보이는 글자 없이 공백·서식 문자(zero-width 등)만 있는 본문 금지. 서버는 HTML을 해석하거나 이스케이프하지 않고 원문을 그대로 저장·반환하므로 **프런트는 반드시 평문(텍스트 노드·Canvas)으로 그린다.**

오류: `400 INVALID_BUBBLE_CONTENT`, `401 AUTHENTICATION_REQUIRED`, `403 DESTINATION_FORBIDDEN`, `404 DESTINATION_NOT_FOUND`, `429 RATE_LIMITED`(회원당 1분 5개).

### `POST /api/bubbles/{id}/reports`

회원·게스트, CSRF 필요. 본문 `{"reason": "…"}`(공백 제거 후 1–500자, 제어 문자 중 줄바꿈·탭만 허용) → `201 {"reportId": "17"}`.

- 서버가 원본 본문을 증거로 복사해 30일 보존한다. 원본이 만료돼도 증거는 남는다.
- 서로 다른 신고자 3명이 신고하면 비눗방울이 숨겨져 목록에서 빠진다.
- 오류: `400 INVALID_REPORT_REASON`, `400 CANNOT_REPORT_OWN_BUBBLE`, `403 DESTINATION_FORBIDDEN`, `404 BUBBLE_NOT_FOUND`(없음·만료·숨김), `409 ALREADY_REPORTED`, `429 RATE_LIMITED`(신고자당 10분 10건).

## 7. 요청 빈도 제한

단일 서버 메모리의 토큰 버킷이다(재시작 시 초기화). 초과 시 `429 RATE_LIMITED`와 `Retry-After` 헤더.

| 대상 | 기준 | 기본 한도 |
| --- | --- | --- |
| 추첨 | 주체(회원 ID 또는 게스트 해시) | 1분 20회 |
| 비회원 추첨 | IP(쿠키 없이 반복하는 요청 차단) | 1분 120회 |
| 비눗방울 작성 | 회원 | 1분 5개 |
| 신고 | 주체 | 10분 10건 |
| 비회원 신고 | IP | 10분 30건 |

게스트 쿠키 발급은 DB에 행을 만들지 않으므로 한도를 두지 않는다.

## 8. Mock API와 실제 API의 차이 (프런트 수정 사항)

| 항목 | 현재 Mock (`mock-api.ts`) | 실제 API |
| --- | --- | --- |
| 초기화 | 없음 | 앱 시작 시 `GET /api/auth/me` 먼저 호출. 이후 상태 변경 요청에 `X-XSRF-TOKEN` 헤더 |
| `me()` | `Member \| null` | `{authenticated, member, loginProviders}` |
| 회원가입·로그인 | 닉네임 폼, `signup`/`login` | 소셜 로그인 버튼 → `location.href = '/api/oauth2/authorization/{provider}'`. 복귀 URL의 `login`, `newMember` 쿼리 처리. 닉네임은 `PATCH /api/auth/me` |
| `Member` | `{id, nickname}` | `{id, nickname, provider}` |
| 탈퇴 | 없음 | `DELETE /api/auth/me`, `401 REAUTHENTICATION_REQUIRED` 처리 |
| `destinations()` | 배열 | `{items: [...]}`. 항목에 `type`, `diceFace`, `accessLevel`, `accessible` 추가. `stay-home` 포함 |
| 전광판 탑승 가능 여부 | `travelPolicy.available`과 회원 여부로 계산 | 서버의 `accessible`을 사용. 회원은 여섯 곳 모두 `true` |
| `roll()` | 인자 없음, 항상 `201` | `Idempotency-Key` 헤더 필수, 재시도는 같은 키. `201`/`200` 모두 성공. `startedAt` 추가. `previewTrip`은 개발 Mock 전용(서버로 보내지 않음) |
| 추첨 대상 없음 | `409 NO_DESTINATION` | `503 NO_DESTINATION_AVAILABLE` |
| `session(id)` 실패 | 모든 실패를 같게 처리하고 키 삭제 | 1절 "일시 오류와 영구 오류" 표대로 분기. **5xx·네트워크 오류에서는 키 유지** |
| 종료된 세션 조회 | `200`과 `endedAt` | `410 SESSION_ENDED` |
| `end(id)` | `200` 세션 | 같음(`200` 세션 표현, 반복 호출 안전) |
| `bubbles(slug)` | 최신 5개를 오래된 순 배열, `{id, text, createdAt}` | `{items}` 최신순, `{id, content, createdAt, expiresAt, mine}`. `?limit=5`로 받고 화면 순서는 클라이언트가 뒤집는다 |
| `postBubble` | `{text}`, UTF-16 길이 100 | `{content}`, 코드 포인트 100. 입력 카운터를 `[...text].length`로 바꾼다 |
| `reportBubble` | `204`, 브라우저에 기록 | `201 {reportId}`. 성공 후 화면에서 숨긴다. 안내 문구 "이 브라우저에 신고를 기록했어요"를 서버 접수 문구로 바꾼다 |
| 오류 코드 | `PROFILE_NOT_FOUND`, `NICKNAME_IN_USE`, `INVALID_MESSAGE`, `INVALID_REASON`, `MEMBER_REQUIRED` | 각각 없음, 없음, `INVALID_BUBBLE_CONTENT`, `INVALID_REPORT_REASON`, `AUTHENTICATION_REQUIRED` |

프런트가 유지할 것: `playableDestination()` 검사(서버가 이 빌드에 장면이 없는 여행지를 줄 때의 방어), 종료 실패 시에도 공항으로 돌아가는 동작.

## 9. 배포 연동 (운영 적용 전 필요, 이번 작업 범위 밖)

- Caddy `/api/*` 허용 목록에 V2 경로를 추가해야 한다: `auth/me`, `auth/logout`, `destinations…`, `travel/…`, `bubbles/{id}/reports`, `oauth2/authorization/(google|apple)`, `login/oauth2/code/(google|apple)`. `auth/dev-login`은 **추가하지 않는다.** `PATCH`, `DELETE` 메서드와 `X-XSRF-TOKEN` 헤더가 통과해야 한다.
- 운영 환경 변수: `BREAKDOZE_PUBLIC_URL=https://breakdoze.com`(HTTPS이면 로그인 세션 쿠키에 항상 `Secure`가 붙고 개발 로그인을 켤 수 없다. 기존 `SERVER_FORWARD_HEADERS_STRATEGY=framework`도 유지해야 CSRF·게스트 쿠키에 `Secure`가 붙는다), Google `BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID`/`_SECRET`, Apple `BREAKDOZE_OAUTH_APPLE_CLIENT_ID`(Services ID)/`_TEAM_ID`/`_KEY_ID`/`_PRIVATE_KEY`(p8 PEM). 비밀값은 저장소에 넣지 않는다.
- 제공자 콘솔에 등록할 리다이렉트 URI: `https://breakdoze.com/api/login/oauth2/code/google`, `https://breakdoze.com/api/login/oauth2/code/apple`. 로컬 개발(Google만 가능): `http://127.0.0.1:13000/api/login/oauth2/code/google`.
- DB 앱 역할(`breakground_app`)에 V2 테이블 권한을 주는 것은 Flyway `V15`가 처리한다(역할이 있을 때만).

## 10. 실제 요청 흐름 예시

2026-12-06 로컬 Spring(실제 Tomcat·PostgreSQL 17, 개발 로그인 켬)에서 받은 응답이다. 경로는 Spring 기준이며 브라우저에서는 앞에 `/api`가 붙는다.

```text
GET /auth/me
200  Set-Cookie: XSRF-TOKEN=1c49…; Path=/; SameSite=Lax
     Set-Cookie: breakdoze_guest=XZGx…; Path=/; Max-Age=15552000; HttpOnly; SameSite=Lax
     Cache-Control: no-cache, no-store, max-age=0, must-revalidate
{"authenticated":false,"member":null,"loginProviders":["google"]}

POST /travel/roll   (X-XSRF-TOKEN 없음)
403 {"code":"CSRF_INVALID","message":"요청을 확인할 수 없어요. 새로고침 후 다시 시도해 주세요."}

POST /travel/roll   Idempotency-Key: 11111111-1111-4111-8111-111111111111, X-XSRF-TOKEN: 1c49…
201 {"sessionId":"86f9050c-…","outcome":"TRAVEL","diceFace":2,
     "destination":{"slug":"quy-nhon","name":"베트남 꾸이년 해변","code":"UIH","sceneKey":"quy-nhon"},
     "startedAt":"2026-12-06T14:20:47.033172Z","endedAt":null}

POST /travel/roll   (같은 키로 재시도)
200 (위와 같은 sessionId와 결과)

POST /auth/dev-login {"subject":"smoke-1","nickname":"스모크"}
200  Set-Cookie: BREAKDOZE_SESSION=3833…; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax
{"member":{"id":"1","nickname":"스모크","provider":"DEV"},"newMember":true}

POST /destinations/japan-onsen/bubbles {"content":"한국어 비눗방울 🌊"}
201 {"id":"c99a893d-…","content":"한국어 비눗방울 🌊","createdAt":"2026-12-06T14:20:47.153156Z",
     "expiresAt":"2026-12-07T14:20:47.153156Z","mine":true}

GET /oauth2/authorization/google   (브라우저 이동)
302 Location: https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=…&scope=openid
     &state=…&redirect_uri=http://127.0.0.1:13000/api/login/oauth2/code/google&nonce=…&code_challenge=…

POST /auth/logout
204  Set-Cookie: BREAKDOZE_SESSION=; Expires=Thu, 01 Jan 1970 …   Set-Cookie: XSRF-TOKEN=; Expires=Thu, 01 Jan 1970 …
```

`X-Forwarded-Proto: https`(운영 Caddy)로 요청하면 세 쿠키 모두 `Secure`가 붙는다. 이 동작은 `HttpsSessionCookieTest`가 실제 Tomcat에서 확인한다.
