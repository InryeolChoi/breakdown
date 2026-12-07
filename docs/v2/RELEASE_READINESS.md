# V2 출시 준비: 운영 배포 절차

`v2/integration`(프런트 `e412ed5`와 백엔드 `f583ba9`의 통합, 그 뒤 리뷰 수정 포함)을 운영에 올리기 위한 절차다. **이 문서는 운영 환경을 바꾸지 않는다.** 아래 Caddy·Compose 변경안은 저장소 파일에 아직 적용하지 않았다. 적용은 main 병합과 함께 사용자가 승인한 뒤 한다. 비밀값은 이 문서와 Git에 넣지 않는다.

관련 문서: [API 계약 9절](API_CONTRACT.md#9-배포-연동-운영-적용-전-필요-이번-작업-범위-밖) · [백엔드 인수인계](BACKEND_HANDOFF.md) · [인프라 계획](INFRA_PLAN.md#첫-수동-전환과-롤백) · [베타 배포 운영](../beta-release.md)

## 왜 지금 main에 그대로 올리면 안 되나

- 통합 브랜치의 프런트 이미지는 운영 빌드 기본값인 `NEXT_PUBLIC_TRAVEL_API=http`로 빌드된다. 공항 화면은 처음에 `GET /api/auth/me`를 부른다.
- 현재 Caddy는 `/api/`에서 V1 경로만 통과시킨다. 그래서 새 프런트만 배포되면 첫 요청이 404가 되고 공항이 "연결이 불안정해요"에서 멈춘다.
- 현재 `compose.production.yml`은 `BREAKDOZE_PUBLIC_URL`을 넘기지 않는다. 그러면 백엔드가 기본값 `http://127.0.0.1:13000`을 쓴다. 이 경우 OAuth Redirect URI가 틀리고, 로그인 쿠키의 `Secure` 보정과 HTTPS 개발 로그인 차단도 꺼진다.
- 자동 배포 경로는 이 릴리스를 거부한다. `src/main/resources/db`와 `application.yml`이 바뀌었기 때문이다(`scripts/deploy-verified-release.py`의 `MANUAL_PATHS`). V12 이후 마이그레이션은 **수동 배포 경로**로 적용한다.

## 1. OAuth 설정

### Google (먼저 활성화)

1. Google Cloud Console에서 프로젝트를 만들고 **OAuth 동의 화면**을 설정한다.
   - 요청 범위는 `openid` 하나다. 서버는 제공자의 `sub`만 저장한다.
   - 비공개 베타 동안은 게시 상태를 "테스트"로 두고 테스트 사용자를 등록할 수 있다. 공개하려면 "프로덕션"으로 바꾼다.
2. **사용자 인증 정보 → OAuth 클라이언트 ID**를 만든다. 유형은 "웹 애플리케이션"이다.
3. 승인된 리디렉션 URI에 다음을 등록한다. 주소는 정확히 일치해야 한다(끝 `/` 없음).
   - 운영: `https://breakdoze.com/api/login/oauth2/code/google`
   - 로컬 개발(선택): `http://127.0.0.1:13000/api/login/oauth2/code/google`
4. 승인된 JavaScript 원본은 필요 없다. 인가 코드는 서버가 교환하고 PKCE(S256)를 쓴다.
5. 발급된 클라이언트 ID와 보안 비밀은 운영 서버 `.env`에만 넣는다.

### Apple (나중에 활성화)

1. Apple Developer Program 계정이 필요하다.
2. Certificates, Identifiers & Profiles에서 **App ID**를 만들고 Sign in with Apple을 켠다.
3. **Services ID**를 만든다. 이 값이 `client_id`다.
   - Sign in with Apple을 구성한다. 도메인은 `breakdoze.com`이다.
   - Return URL은 `https://breakdoze.com/api/login/oauth2/code/apple`이다.
   - Apple은 HTTPS가 아닌 주소나 localhost를 받지 않는다. 그래서 Apple 로그인은 로컬에서 시험할 수 없다.
4. **Keys**에서 Sign in with Apple 키를 만든다. `.p8` 파일, Key ID, Team ID를 기록한다. `.p8`은 한 번만 내려받을 수 있다.
5. `.p8` 본문은 `.env`에 한 줄로 넣는다. 줄바꿈을 `\n`으로 바꿔도 된다. 서버가 `\n`을 해석하고 BEGIN/END 줄을 제거한다(`AppleClientSecret`).

### Google만 먼저 켜는 방식: 가능

- 백엔드는 자격 증명이 모두 있는 제공자만 등록한다(`OAuthClientRegistrations`). `GET /api/auth/me`의 `loginProviders`에도 그 제공자만 담긴다. 프런트는 이 목록에 있는 버튼만 보여 준다.
- 그래서 Apple 변수를 비워 두면 Google 버튼만 보인다. 프런트를 다시 빌드할 필요는 없다.
- 로컬에서 운영 jar를 `BREAKDOZE_PUBLIC_URL=https://breakdoze.com`과 임의의 Google 값만으로 띄워 확인했다.
  - `loginProviders`는 `["google"]`이었다.
  - Google 인가 리다이렉트는 `redirect_uri=https://breakdoze.com/api/login/oauth2/code/google`, `code_challenge_method=S256`이었다.
- **주의:** Apple을 설정하지 않은 상태에서 `/oauth2/authorization/apple`을 직접 열면 백엔드가 `500`을 낸다. 화면에서는 이 경로로 가지 않는다. 1단계에서는 아래 Caddy 변경안의 Google 전용 정규식으로 게이트웨이에서 404 처리한다.
- **Apple을 나중에 켤 때:**
  1. `.env`에 Apple 변수 네 개를 넣는다.
  2. Caddy 정규식의 `google`을 `(google|apple)`로 바꾸고, `POST login/oauth2/code/apple`을 추가한다.
  3. 백엔드를 재시작하고 Caddy를 reload한다.
  - 로그인 세션은 메모리에 있어서, 재시작하면 회원은 다시 로그인해야 한다. 여행 세션은 DB에 있으므로 `401` 뒤 재로그인으로 이어진다.
  - DB·프런트 변경은 없다.
  - Apple form_post 복귀(303으로 GET 전환 뒤 SameSite=Lax 세션 쿠키가 실리는지)는 실제 브라우저로 확인해야 한다. 아직 검증하지 않았다.

## 2. 운영 환경 변수

| 변수 | 대상 | 값 | 비고 |
| --- | --- | --- | --- |
| `BREAKGROUND_SITE`, `BREAKGROUND_TLS`, `BREAKGROUND_PUBLIC_SITE` | gateway | 기존 유지 | |
| `BREAKGROUND_DB_PASSWORD`, `BREAKGROUND_APP_DB_*`, `BREAKGROUND_FLYWAY_DB_*` | postgres·backend | 기존 유지 | V15는 이미 생성된 `breakground_app`에 V2 권한을 준다. V15 이후 역할을 생성할 때는 `deploy/limit-db-roles.sql`로 V2 소유권과 앱 권한을 설정한다. Flyway는 소유자 계정으로 실행한다. |
| `SERVER_FORWARD_HEADERS_STRATEGY` | backend | `framework`(Compose에 이미 있음) | 지우면 CSRF·게스트 쿠키에 `Secure`가 빠진다(로컬 확인). |
| **`BREAKDOZE_PUBLIC_URL`** | backend | `https://breakdoze.com` | **필수.** 끝에 `/`를 붙이지 않는다. OAuth Redirect URI, 로그인 후 복귀, 세션 쿠키 `Secure`, 개발 로그인 차단의 기준이다. |
| `BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID`, `BREAKDOZE_OAUTH_GOOGLE_CLIENT_SECRET` | backend | 비밀값 | 둘 다 있어야 Google이 켜진다. |
| `BREAKDOZE_OAUTH_APPLE_CLIENT_ID`, `_TEAM_ID`, `_KEY_ID`, `_PRIVATE_KEY` | backend | 비밀값 | 2단계. 네 개가 모두 있어야 Apple이 켜진다. |
| `BREAKDOZE_DEV_LOGIN_ENABLED` | backend | **설정하지 않는다** | 기본값 false다. HTTPS 공개 주소에서 true면 서버가 기동을 거부한다(로컬 확인). |
| `NEXT_PUBLIC_TRAVEL_API` | frontend 빌드 | **설정하지 않는다** | 빌드 시점 상수다. 운영 빌드 기본값은 `http`다. 프런트 `Dockerfile`에 `ARG`가 없고 `.env*`는 `.dockerignore`로 빠지므로, 릴리스 이미지를 Mock으로 바꿀 경로가 없다. |
| `NEXT_PUBLIC_DEV_LOGIN` | frontend 빌드 | 설정하지 않는다 | 운영 빌드(`NODE_ENV=production`)에서는 값과 무관하게 개발 로그인 코드가 없다. |

`.env`는 운영자만 읽을 수 있게 둔다(`chmod 600`). 백업과 로그에 비밀값이 남지 않는지 확인한다.

## 3. 운영 Compose 변경안

`compose.production.yml`의 `backend.environment`에 추가한다. 공개 URL은 `:?`로 필수로 만든다. 빠뜨리면 Compose가 기동 전에 멈춘다.

```yaml
      SPRING_FLYWAY_PASSWORD: ${BREAKGROUND_FLYWAY_DB_PASSWORD:-${BREAKGROUND_DB_PASSWORD}}
      # V2 login. The public HTTPS URL is required: it builds OAuth redirect URIs, forces Secure on
      # the login cookie and keeps the development login off. Unset providers are simply not offered.
      BREAKDOZE_PUBLIC_URL: ${BREAKDOZE_PUBLIC_URL:?Set the public HTTPS URL, e.g. https://breakdoze.com}
      BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID: ${BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID:-}
      BREAKDOZE_OAUTH_GOOGLE_CLIENT_SECRET: ${BREAKDOZE_OAUTH_GOOGLE_CLIENT_SECRET:-}
      BREAKDOZE_OAUTH_APPLE_CLIENT_ID: ${BREAKDOZE_OAUTH_APPLE_CLIENT_ID:-}
      BREAKDOZE_OAUTH_APPLE_TEAM_ID: ${BREAKDOZE_OAUTH_APPLE_TEAM_ID:-}
      BREAKDOZE_OAUTH_APPLE_KEY_ID: ${BREAKDOZE_OAUTH_APPLE_KEY_ID:-}
      BREAKDOZE_OAUTH_APPLE_PRIVATE_KEY: ${BREAKDOZE_OAUTH_APPLE_PRIVATE_KEY:-}
```

이 변경안을 사본에 적용해 `docker compose config`로 확인했다.

- 공개 URL이 없으면 거부된다.
- Google 값만 주면 Apple 값은 빈 문자열로 전달된다.

로그인 세션은 단일 인스턴스 메모리 세션이다(`server.servlet.session`). 컨테이너를 교체하면 회원은 다시 로그인해야 한다.

## 4. Caddy 허용 경로·메서드 변경안

`handle_path /api/*`가 `/api`를 떼어 낸 뒤의 경로로 판단한다. V1 규칙은 그대로 두고, V2는 경로와 메서드를 함께 제한한다. `auth/dev-login`은 넣지 않는다.

```caddyfile
	handle_path /api/* {
		request_body {
			max_size 16KB
		}
		# V1 chat: unchanged.
		@v1 path_regexp v1 ^/(anonymoususer|rooms|rooms/[0-9]+/(messages|reports))$
		# V2 (API contract section 9). auth/dev-login is deliberately absent.
		# Phase 1 (Google only). Phase 2: google → (google|apple) and add POST login/oauth2/code/apple.
		@v2_read {
			method GET
			path_regexp v2_read ^/(auth/me|destinations|destinations/[a-z0-9-]+|destinations/[a-z0-9-]+/bubbles|travel/sessions/[0-9a-fA-F-]{36}|oauth2/authorization/google|login/oauth2/code/google)$
		}
		@v2_write {
			method POST
			path_regexp v2_write ^/(auth/logout|travel/roll|travel/sessions/[0-9a-fA-F-]{36}/end|destinations/[a-z0-9-]+/bubbles|bubbles/[0-9a-fA-F-]{36}/reports)$
		}
		@v2_account {
			method PATCH DELETE
			path /auth/me
		}
		handle @v1 {
			reverse_proxy backend:8080
		}
		handle @v2_read {
			reverse_proxy backend:8080
		}
		handle @v2_write {
			reverse_proxy backend:8080
		}
		handle @v2_account {
			reverse_proxy backend:8080
		}
		handle {
			respond 404
		}
	}
```

- slug 정규식은 DB 제약 `^[a-z0-9]+(-[a-z0-9]+)*$`에 맞췄다. 세션 ID와 비눗방울 ID는 UUID다.
- 헤더(`X-XSRF-TOKEN`, `Idempotency-Key`, `X-Roll-Subject`, `X-Withdrawal-Member-Id`)는 Caddy가 그대로 넘긴다. 같은 출처 요청이라 CORS 설정은 필요 없다.
- `(google|apple)` 버전으로 검증했다.
  - `caddy:2-alpine`에서 `caddy validate`가 통과했다.
  - 테스트용 사본에서 `reverse_proxy`를 고정 응답으로 바꾸고 24개 요청을 보냈다. 모두 기대대로 응답했다.
  - V1·V2 허용 경로는 200이었다.
  - 다음 요청은 404였다: `POST auth/dev-login`, `GET oauth2/authorization/github`, `POST login/oauth2/code/google`, `DELETE travel/sessions/{id}`, `GET travel/roll`, `GET actuator/health`.
- 기존 V1 규칙은 메서드를 제한하지 않는다. 이번에는 바꾸지 않는다.

## 5. DB 백업과 복원

[베타 배포 운영](../beta-release.md)의 백업 조건(24시간 이내 custom-format, `pg_restore --list` 통과)을 따른다. 이번 릴리스는 스키마가 바뀌므로 **적용 직전에** 새로 백업한다.

```sh
# 운영 서버, Compose 프로젝트 디렉터리에서. 파일은 운영자만 읽을 수 있는 경로에 둔다.
umask 077
docker compose -f compose.production.yml exec -T postgres \
  pg_dump -U breakground -Fc breakground > /path/to/backups/breakground-$(date +%Y%m%d-%H%M)-pre-v2.dump
pg_restore --list /path/to/backups/breakground-*-pre-v2.dump > /dev/null
```

**역할 분리와 복원 순서.** 운영 DB의 객체 소유자는 `breakground_flyway`이고 앱은 `breakground_app`으로 접속한다. 두 역할은 `breakground`(Compose의 `POSTGRES_USER`, 슈퍼유저) 아래에 있다. 역할은 클러스터 전역 객체라 `pg_dump`에 들어가지 않는다. 그런데 덤프의 `ALTER ... OWNER TO`와 `GRANT`는 이 역할을 가리킨다. **빈 클러스터에 역할 없이 복원하면 `pg_restore --exit-on-error`가 `role "breakground_flyway" does not exist`에서 멈춘다**(리허설에서 확인).

빈 클러스터에 복원하는 순서(비밀번호는 `.env`의 값을 psql 프로세스 환경으로만 넘긴다):

```sh
# 1. 역할 준비: 빈 DB에서는 역할과 스키마 권한만 만든다(객체 블록은 건너뛴다).
docker compose -f compose.production.yml exec -T \
  -e BREAKGROUND_APP_DB_PASSWORD -e BREAKGROUND_FLYWAY_DB_PASSWORD postgres \
  psql -X -U breakground -d postgres -f - < deploy/limit-db-roles.sql
# 2. 새 DB를 만들고 소유자·권한을 보존해 복원한다(--no-owner, --no-acl을 쓰지 않는다).
docker compose -f compose.production.yml exec -T postgres createdb -U breakground -O breakground breakground_restore
docker compose -f compose.production.yml exec -T postgres \
  pg_restore -U breakground --exit-on-error -d breakground_restore < /path/to/backups/<file>.dump
# 3. 같은 스크립트를 복원한 DB에 다시 실행해 비밀번호, 소유권과 권한을 다시 맞춘다(반복 실행 안전).
docker compose -f compose.production.yml exec -T \
  -e BREAKGROUND_APP_DB_PASSWORD -e BREAKGROUND_FLYWAY_DB_PASSWORD postgres \
  psql -X -U breakground -d breakground_restore -f - < deploy/limit-db-roles.sql
```

복원 뒤 확인:

- 행 수가 원본과 같은지 확인한다(방, 익명 사용자, 메시지, 신고, 카탈로그, 회원, 여행, 비눗방울, 비눗방울 신고).
- `select max(version::int) from flyway_schema_history where success`가 백업 시점의 버전인지 확인한다. 적용 전 백업이면 `11`, 적용 후 백업이면 `17`이다.
- `select distinct tableowner from pg_tables where schemaname = 'public'`가 `breakground_flyway` 하나인지 확인한다.
- 6절의 권한 쿼리를 실행한다. `breakground_app`으로 `CREATE TABLE`을 시도하면 `permission denied for schema public`이어야 한다.
- 앱 계정으로 백엔드를 붙인다. `GET /rooms`, `GET /destinations`(7개), V1 쓰기(`POST /anonymoususer`, 메시지), V2 쓰기(추첨, 비눗방울)가 되는지 본다.

**복원 리허설(2026-12-07, 운영 DB 미접촉).** 이 세션에서만 쓴 `postgres:17` 컨테이너 두 개를 썼다. 하나는 원본, 하나는 빈 클러스터다. 비밀번호는 테스트용 값을 썼고, 끝난 뒤 두 컨테이너를 지웠다.

1. 원본 준비
   - 운영과 같은 V1 백엔드(`680b3e1`의 백엔드 소스. `7d3ae32`·`a903fe5`·`54ee152`와 소스가 같다)를 소유자 계정으로 띄워 V1–V11을 적용했다.
   - `limit-db-roles.sql`로 역할을 나눈 뒤 앱 계정으로 V1 쓰기를 했다.
   - 릴리스 후보 백엔드를 `breakground_flyway`(Flyway)와 `breakground_app`(앱)으로 띄웠다. V12–V17이 적용됐다.
   - 게스트 추첨, 회원 추첨, 비눗방울 작성과 V1 쓰기를 만들었다.
2. 백업: 소유자 계정으로 `pg_dump -Fc`(약 40KB)를 받았다. `pg_restore --list`가 통과했다.
3. 역할 없이 복원(대조군): `ALTER TYPE public.user_status OWNER TO breakground_flyway`에서 실패했다.
   - 수정 전 `limit-db-roles.sql`은 빈 DB에서 `type "public.user_status" does not exist`로 전체 롤백돼 역할을 만들지 못했다.
   - 그래서 V1 객체 블록도 V2 블록처럼 객체가 있을 때만 실행하도록 바꿨다.
4. 위 1–3단계 순서로 복원했다.
   - 열 개 집계(Flyway 이력 포함)가 원본과 같았다.
   - Flyway 최대 버전은 17, 테이블 소유자는 `breakground_flyway` 하나였다.
   - 앱 계정 권한은 다음과 같았다.
     - 여행 INSERT, 비눗방울 신고 DELETE, 회원 시퀀스 USAGE: 있다.
     - 카탈로그 UPDATE, Flyway 이력 INSERT, 스키마 CREATE: 없다. `CREATE TABLE`은 거부됐다.
5. 복원 DB에 릴리스 후보를 앱 계정으로 붙였다.
   - Flyway는 "up to date"였다. 카탈로그는 7개였다.
   - 복원된 게스트 여행은 원래 쿠키로 `200` 조회됐다.
   - 게스트 재추첨(기존 여행 대체), 회원 로그인·비눗방울 조회·재추첨, V1 쓰기가 모두 성공했다.
6. 같은 DB에 V1 백엔드(롤백 대상)를 Flyway를 켠 채 붙였다. "up to date"로 기동했고 `GET /rooms`와 V1 쓰기가 성공했다.
7. 걸린 시간은 원본 준비부터 끝까지 약 25초였다(로컬, 데이터 수십 행). 실제 복구 목표 시간은 운영 데이터 크기로 다시 잰다.

## 6. Flyway 적용과 DB 권한

V11 복원본에서는 먼저 관리자 자격 증명으로 [역할 설정 SQL](../../deploy/limit-db-roles.sql)을 실행한 다음 `breakground_flyway`로 V12–V17을 적용한다. 역할을 V15 이후에 구성하는 경우에도 같은 SQL을 관리자 권한으로 실행한다. 이미 적용된 V15는 수정하거나 다시 실행하지 않는다. 배포 전 `breakground_app`으로 V1·V2 조회와 쓰기를 점검하고 Flyway 이력 쓰기, 카탈로그 변경 및 DDL 권한이 없는지 확인한다.

| 버전 | 내용 | V1 영향 |
| --- | --- | --- |
| V12 | `destination` 카탈로그와 시드 7행 | 없음(새 테이블) |
| V13 | `member`, `travel_session` | 없음 |
| V14 | `bubble`, `bubble_report` | 없음 |
| V15 | `breakground_app` 역할이 있으면 V2 테이블·시퀀스 권한 부여 | 없음 |
| V16 | 같은 주체의 활성 여행이 여러 건이면 최신 한 건만 남기고 나머지를 `REPLACED`로 종료(`UPDATE`). 그 뒤 주체당 활성 여행 하나를 강제하는 부분 유일 인덱스 두 개 | 없음. **구형 HTTP V2 백엔드와 호환되지 않는다**(아래 롤백) |
| V17 | V13의 비유일 활성 여행 인덱스 두 개 삭제(`DROP INDEX`, V16 인덱스가 대신함). 회원 발권 브라우저 해시용 nullable 컬럼과 CHECK 제약 추가 | 없음. 기존 회원 여행의 값은 NULL |

- V12–V15는 새 객체만 추가한다. V16·V17은 V2 테이블인 `travel_session`의 행과 인덱스를 바꾼다. 하지만 **V1 테이블을 바꾸거나 지우는 문장은 없다.** 그래서 V1 백엔드는 V17 스키마에서도 그대로 동작한다(5절 리허설). 구형 HTTP V2 백엔드는 V16 이후 동작하지 않는다(롤백 계획).
- V16의 `UPDATE`가 닫은 중복 활성 여행은 되돌리지 않는다. 사용자는 이미 새 여행으로 대체된 상태였다.
- 적용은 새 백엔드 컨테이너가 기동할 때 Flyway가 한다(`SPRING_FLYWAY_USER`, 소유자 계정). 별도 수동 SQL은 없다.
- **적용 완료 기준.** 다음이 모두 맞아야 다음 단계로 간다.
  - 백엔드 로그에 `Successfully applied 6 migrations ... now at version v17`이 있다. 재기동이면 `Schema "public" is up to date`다.
  - `select version, success from flyway_schema_history where version::int >= 12 order by installed_rank`가 `12`부터 `17`까지 모두 `t`다. 최대 버전은 `17`이다.
  - `select indexname from pg_indexes where tablename = 'travel_session' and indexname like 'uq_travel_session_%_open'`이 두 행이다.
  - `select 1 from information_schema.columns where table_name = 'travel_session' and column_name = 'member_browser_hash'`이 한 행이다.
  - 다음 쿼리가 모두 true다. `\dp destination`으로 권한 표를 봐도 된다.

    ```sql
    select has_table_privilege('breakground_app','travel_session','INSERT'),
           has_table_privilege('breakground_app','bubble_report','DELETE'),
           has_sequence_privilege('breakground_app','member_id_seq','USAGE');
    ```

- 로컬 검증(통합 브랜치):
  - 빈 `*_it` DB에 V1→V17을 적용한 뒤 Spring 테스트가 모두 통과했다. CI 스크립트도 새 `*_it` DB에 V1→V17을 적용한다.
  - 운영과 같은 역할 분리 상태의 V11 DB에 `breakground_flyway`로 V12→V17을 적용했다(5절 리허설). V15 중복 데이터 사본의 V16 정리는 [독립 리뷰 후속 검증](INTEGRATION_REVIEW.md)에 있다.

## 7. 배포 순서

방이 닫힌 시간에, 운영자 SSH와 공유 배포 잠금 아래에서 진행한다. **순서가 중요하다.** 새 프런트는 V2 API가 열린 뒤에 올린다.

0. **사전 준비**
   - Google OAuth 클라이언트를 만든다.
   - 저장소 변수 `LIGHTSAIL_AUTO_DEPLOY`를 `false`로 둔다.
   - 현재 운영 상태를 기록한다: 활성 SHA, 프런트·백엔드 digest, Caddyfile, Compose, `.env` 키 목록(값 제외).
     - `cat /var/lib/breakground-release/active.json`, `docker inspect --format '{{.Image}} {{.Config.Image}}'`로 실제 실행 이미지를 확인한다. 이 값이 롤백 대상이다.
1. **병합과 이미지 준비**
   - main 병합 PR을 승인한다. 이때 위 Caddy·Compose 변경을 같은 PR에 넣는다.
   - 필수 CI(`Required CI`: Mock·실제 API·스캔)를 확인한다.
   - Release images가 digest를 발행하고 이미지 검증 결과가 나오는지 확인한다.
2. **백업**: 5절의 백업과 복원 리허설을 한다.
3. **`.env`**: `BREAKDOZE_PUBLIC_URL`과 Google 값을 추가한다.
4. **백엔드 교체**
   - 체크아웃을 릴리스 SHA로 옮긴다.
   - `docker compose -f compose.production.yml up -d --no-deps backend`를 실행한다. 새 백엔드 digest를 쓰고 Flyway는 켠다.
   - 대상 Flyway 버전까지 적용된 로그와 `GET /api/rooms`(V1)를 확인한다.
   - 이 시점의 운영 프런트는 이전 이미지(V1이나 Mock 기반 V2)라 V2 API를 부르지 않는다. 화면은 그대로다.
   - 6절의 적용 완료 기준을 확인한다. 하나라도 맞지 않으면 롤백 계획의 4단계 행으로 간다.
5. **Caddy 전환**
   - `docker compose exec gateway caddy validate --config /etc/caddy/Caddyfile`가 통과해야 한다.
   - 그다음 `caddy reload`를 한다. 컨테이너 재생성이 아니므로 인증서 볼륨이 유지된다.
   - `curl https://breakdoze.com/api/auth/me`가 `200`이어야 한다. `POST /api/auth/dev-login`은 `404`여야 한다.
6. **프런트 교체**: `up -d --no-deps frontend`를 실행한다. 새 프런트 digest를 쓴다.
7. **검증**
   - 8절의 HTTPS 체크리스트를 통과한다.
   - 통과한 뒤에만 활성 릴리스 기록(`active.json`)을 새 SHA로 갱신한다.
   - 자동 배포는 다음 릴리스부터 다시 켠다.

## 롤백 계획

**롤백 대상은 V1/Mock 이미지다.** 운영은 HTTP V2 백엔드를 실행한 적이 없다. 따라서 되돌아갈 HTTP V2 이미지가 없다.

- **구형 HTTP V2 백엔드(`f583ba9`, 그리고 `9bee0d1` 이전의 모든 V2 백엔드)로 되돌리지 않는다.**
  - 이 백엔드는 새 여행 행을 먼저 저장한 뒤 이전 활성 여행을 닫는다.
  - 그래서 V16의 부분 유일 인덱스와 충돌한다.
  - 격리 DB(V17)에서 활성 여행이 있는 게스트와 회원의 재추첨이 모두 `500`이었다(`duplicate key ... uq_travel_session_guest_open`). 새 게스트도 첫 추첨 뒤 두 번째 추첨부터 `500`이었다.
  - `SPRING_FLYWAY_ENABLED=false`로 띄워도 결과가 같았다. Flyway를 켜도 기동은 된다. 적용된 미래 버전(V16·V17)은 검증에서 무시되기 때문이다. 그래서 기동 성공이 호환성을 뜻하지 않는다.
- **Flyway를 끄는 것은 스키마 롤백이 아니다.** V12–V17은 그대로 남는다. V16·V17을 되돌리는 마이그레이션, 인덱스 삭제, 운영 데이터 삭제는 하지 않는다. 운영자 승인 없이 수동 SQL로 스키마를 바꾸지 않는다.
- **V1 백엔드는 V17 스키마와 호환된다.** V1 백엔드는 V2 테이블을 쓰지 않는다. 복원 리허설에서 Flyway를 켠 채 기동했고, 방 조회와 V1 쓰기가 성공했다. 그래서 롤백할 때 `SPRING_FLYWAY_ENABLED=false`가 필요 없다. 넣어도 해가 없다.

후보 이미지(GitHub `Release images`의 `release-manifest`, 2026-12-07 조회). 운영 활성 SHA는 저장소에서 확정할 수 없다. 0단계에서 `active.json`과 `docker inspect`로 확인한 값을 쓴다.

| SHA | 배포 기록 | frontend | backend |
| --- | --- | --- | --- |
| `7d3ae32` | 마지막 자동 배포 성공(2026-11-29) | `sha256:1840ebc63e5f975edc30e3b09db2f2a088d71b643f936d1e1a866a0d1b44a2d8` | `sha256:85db5ba6a4091867e26c2de6730b5809cab6eb5cbe5ac987a5b5917445902b4d` |
| `a903fe5` | 자동 배포 건너뜀(2026-12-02). 도메인 전환은 수동 절차 | `sha256:7a3267d5d1b59776cef2bd3a14d63dd6bac2befac13a0b004148404a01a07afa` | `sha256:41d4eb2fe4c58477f2445f9e7daf53ed196396636cb5df16e3019caa47453bed` |
| `54ee152` | 자동 배포 건너뜀(2026-12-05) | `sha256:f06c50bf01fe1138b0b8d1148ccb0d69dab1ab09d2f24d1b916f4073c7941467` | `sha256:05cc77be66b3740e29665e726197e59d865db5a315f04c2cf150d55a404c48cb` |
| `680b3e1` | 자동 배포 거부(2026-12-05, `deploy/Caddyfile` 변경) | `sha256:0c215da5a2f9dde726c25ab7d89526e22d38c901c5d080d1bb994bb907fe9f6d` | `sha256:1b5dbac46b458a142eb0585df4d91c5c09eaf7c5d00ccaf465b956e10479bbe4` |

- 네 SHA의 백엔드 소스(`src`, 빌드 파일)는 모두 같다. 모두 V1 전용이고 마이그레이션은 V11까지다.
- 프런트는 `7d3ae32`·`a903fe5`가 V1 화면이고, `54ee152`·`680b3e1`이 Mock 기반 V2 공항이다. 어느 쪽도 V2 API를 부르지 않는다.
- 이미지 이름은 `ghcr.io/inryeolchoi/breakdown-<frontend|backend>@<digest>`다.

| 실패 지점 | 조치 | 데이터 |
| --- | --- | --- |
| 6–7단계 프런트 | 0단계에서 기록한 이전 프런트 digest로 되돌린다. 이전 프런트는 V2 API를 부르지 않으므로 백엔드·Caddy와 무관하게 동작한다. | 영향 없음 |
| 5단계 Caddy | 이전 Caddyfile로 `caddy reload`. 새 프런트가 이미 올라갔다면 프런트도 함께 되돌린다. | 영향 없음 |
| 4단계 백엔드 기동 실패, 적용 완료 기준 불충족 | 0단계에서 기록한 이전(V1) 백엔드 digest로 기동한다. Flyway 설정은 그대로 둔다. 실패 원인과 `flyway_schema_history`, 적용된 객체를 대조한다. 그다음 같은 릴리스로 재시도할지, 5절 복원을 할지 결정한다. | 지우지 않는다. V2 테이블은 남는다 |
| 7단계 이후 V2 기능 결함 | 프런트, Caddy, 백엔드 순서로 V1/Mock 이미지와 이전 설정으로 되돌린다. 회원·여행·비눗방울 데이터는 DB에 남는다. 다음 V2 배포에서 다시 쓴다. | 지우지 않는다 |
| DB 손상 | 5절의 실제 복원(역할 준비 → 복원 → 역할 스크립트). 사용자 승인이 필요하다. | 백업 이후 쓰기 손실 |

- 롤백 뒤에는 실제 컨테이너 이미지 ID와 `active.json`을 대조한다. 그다음 새 배포를 다시 시작한다.
- 마이그레이션에 실패하면 오류 로그와 Flyway 이력, 적용된 DB 객체를 대조한다. 실패 이력이나 부분 적용이 남았을 때 복구 방법을 결정한다.
- 롤백 뒤 V2 HTTP 백엔드를 다시 올릴 때는 V17 이상을 아는 이미지(이 릴리스 또는 그 뒤)만 쓴다.

## 8. HTTPS 최종 검증 체크리스트

데스크톱 Chrome과 실제 휴대전화(iOS Safari, Android Chrome)에서 확인한다.

- [ ] `https://breakdoze.com/` 공항이 열린다. 첫 요청은 `GET /api/auth/me 200`이다.
- [ ] 첫 응답 쿠키를 확인한다. `breakdoze_guest`에 `Secure; HttpOnly; SameSite=Lax`가 있다. `XSRF-TOKEN`에 `Secure; SameSite=Lax`가 있고 HttpOnly가 아니다.
- [ ] 전광판이 여섯 줄이다. 비회원에게는 꾸이년만 "탑승 가능"이다.
- [ ] 비회원 추첨은 꾸이년이나 결항만 나온다. 새로고침하면 여행이 복구되고, 공항 복귀가 된다.
- [ ] `POST /api/auth/dev-login`은 `404`다. 화면에 개발 로그인 입력이 없다.
- [ ] 로그인 창에 Google 버튼만 있다(1단계).
- [ ] Google 로그인 왕복 후 `?newMember=true`로 돌아오고 닉네임 창이 열린다. `BREAKDOZE_SESSION` 쿠키에 `Secure; HttpOnly; SameSite=Lax`가 있다.
- [ ] 회원 전광판 여섯 곳이 열리고, 회원 여행지 추첨과 비눗방울 작성이 된다. 내 글에 "내 이야기"가 표시된다.
- [ ] 다른 브라우저(비회원)에서 그 회원 여행지의 비눗방울이 `403`이다.
- [ ] 로그아웃하면 전광판이 다시 잠긴다.
- [ ] 백엔드를 재시작해 로그인이 풀리는 경우를 확인한다. 여행 중 새로고침하면 `401` 안내가 뜨고, 다시 로그인하면 여행이 이어진다.
- [ ] 탈퇴 흐름(10분 이내 재로그인)이 된다.
- [ ] V1 경로가 회귀하지 않는다. 채팅 방 목록이 뜨고, WebSocket이 `wss://`로 연결되고, 메일 비행기가 동작한다.
- [ ] 응답 헤더(CSP `frame-ancestors 'none'`, `X-Frame-Options DENY`)가 유지된다.
- [ ] Apple(2단계): form_post 복귀 후 로그인 세션이 유지된다.

## 출시 전 결함 검토 (2026-12-07)

최신 결함별 재현, 수정과 검증 결과는 독립 리뷰 후속 기록을 따른다. 아래 표는 독립 리뷰 이전 통합 검증 이력이다. [독립 리뷰 후속 검증](INTEGRATION_REVIEW.md)

| 항목 | 결과 | 판단 |
| --- | --- | --- |
| 타인 세션 존재 여부가 401/404로 드러남 | 비로그인 요청자가 **회원 세션 ID**를 조회하면 `401`, 없는 ID는 `404`다. 그래서 ID를 이미 아는 사람은 그 ID가 회원 세션인지 알 수 있다. 다른 회원·게스트·로그인 회원 사이에서는 모두 `404`라 드러나지 않는다. | 차단 아님. ID는 `UUID.randomUUID()`(122비트)라 추측할 수 없다. 드러나는 정보는 "회원 세션 여부" 1비트뿐이다. 이 `401`은 계약상 의도다. 로그인이 풀린 본인이 여행을 이어가는 데 필요하다. 404로 바꾸면 그 복구가 깨진다. 후속 과제: 세션을 만든 게스트 쿠키를 회원 세션에도 기록하고, 그 쿠키가 있을 때만 `401`을 주는 방식을 검토한다(계약 변경). |
| 자기 세션의 인증 만료 복구 | `401`이면 키를 유지하고 로그인을 안내한다. 재로그인하면 복구된다. | 실제 API E2E(개발 로그인)로 통과 |
| 여행 중 로그아웃 | 서버가 회원 세션 조회·종료를 `401`, 회원 여행지 비눗방울을 `403`으로 막는다. 남은 세션은 12시간 뒤 만료된다. | 2차 리뷰 뒤 브라우저는 로그아웃·탈퇴 즉시 진행 중인 추첨·항공권·여행 장면을 닫는다. [독립 리뷰 후속 검증](INTEGRATION_REVIEW.md#2차-독립-리뷰-후속-2026-12-07) |
| 개발 로그인 운영 비활성화 | 서버 기본값은 off이고, 꺼져 있으면 `404`다. HTTPS 공개 주소에서 켜면 기동이 실패한다. 프런트 운영 번들에는 코드가 없다. Caddy 변경안에도 경로가 없다. | 4중 차단. **`BREAKDOZE_PUBLIC_URL` 설정이 전제다**(빠지면 HTTPS 가드가 동작하지 않는다 → Compose `:?`로 강제) |
| 운영 빌드의 Mock 전환 | 빌드 시점 상수다. 런타임 전환이나 대체 경로가 없다. 릴리스 Dockerfile에 `ARG`가 없고 `.env*`는 제외된다. `?previewTrip`은 `NODE_ENV=development`에서만 동작한다. | 차단 아님 |
| CSRF·세션 소유권·권한 우회·중복 추첨 | 백엔드 `V2SecurityTest`·`TravelApiTest`·`BubbleApiTest`(동시 12회 roll → 1행)가 통과했다. 실제 API E2E에서 중복 클릭은 요청 1건, 응답 유실 시 같은 키로 재전송하면 같은 세션이 왔다. 남의 세션은 `404`, 회원 비눗방울은 `403`이었다. | 통과 |
| 미설정 Apple 인가 경로 | `/oauth2/authorization/apple`이 `500`이다. | 차단 아님. 1단계 Caddy에서 404. 후속: 백엔드에서 404로 정리 |
| 꾸이년 이동 테스트 실패 | [통합 기록](../devlog/261207.md)의 Mock 회귀 결과 참고 | 기존 3D 회귀로 별도 추적 |
