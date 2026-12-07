# V2 첫 운영 전환 체크리스트

[출시 준비](RELEASE_READINESS.md)의 절차를 실행 순서대로 정리한 문서다. 자동 배포는 이 릴리스를 거부한다(`MANUAL_PATHS`). 사용자가 승인한 수동 절차로만 진행한다. 비밀값은 화면, 문서, Git에 남기지 않는다.

모든 명령은 운영 호스트에서, 운영자 계정(임시 SSH 인증서)으로 실행한다. 배포 잠금은 `deploy-verified-release.py`와 공유한다. 아래 `P`는 `/etc/breakground-release.json`의 `project_dir`이다. 명령은 자동 배포와 같은 Compose 인자를 쓴다.

```sh
P=<project_dir>                     # /etc/breakground-release.json 의 project_dir
STATE=/var/lib/breakground-release
C="docker compose --project-directory $P --env-file $P/.env -f $P/compose.production.yml"
```

각 단계는 이 순서와 명령으로 [격리 리허설](#격리-리허설-결과)에서 실행했다. 운영에서는 실행하지 않았다.

## 사용자가 직접 할 일

이 항목들은 권한이나 결정이 필요해 에이전트가 대신하지 않는다.

- [ ] Google Cloud에서 OAuth 클라이언트를 만든다. 승인된 리디렉션 URI는 `https://breakdoze.com/api/login/oauth2/code/google` 하나다.
- [ ] 운영 `.env`에 `BREAKDOZE_PUBLIC_URL=https://breakdoze.com`, `BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID`, `BREAKDOZE_OAUTH_GOOGLE_CLIENT_SECRET`을 넣는다. Apple 변수는 비워 둔다. `BREAKDOZE_OAUTH_PROVIDERS`는 넣지 않는다(기본 `google`).
- [ ] `aws login`(MFA) 뒤 `scripts/inspect-production.sh`로 운영 스냅숏을 받는다. 결과는 커밋하지 않는다.
- [ ] 저장소 변수 `LIGHTSAIL_AUTO_DEPLOY`를 `false`로 바꾼다. 전환이 끝나고 `active.json`이 새 릴리스를 가리킨 뒤 다시 켠다.
- [ ] `v2/integration` → `main` 병합 PR을 검토하고 승인한다. `Required CI`와 `Release images`가 통과해야 한다.
- [ ] 방이 닫힌 시간대를 정하고, 전환·롤백·복구 실행을 승인한다.
- [ ] 실제 Google 로그인 왕복과 휴대전화(iOS Safari, Android Chrome) 확인을 한다. 개발 로그인 테스트는 이것을 대신하지 않는다.

## 0. 사전 점검(읽기만)

- [ ] `cat $STATE/active.json`. 롤백 대상 SHA와 이미지 참조를 적는다.
- [ ] 실행 중인 이미지가 기록과 같은지 확인한다. 다르면 멈춘다. 자동 배포도 같은 조건으로 거부한다.

  ```sh
  for s in frontend backend; do
    ref=$(python3 -c "import json; print(json.load(open('$STATE/active.json'))['images']['$s'])")
    echo "$s running=$(docker inspect --format '{{.Image}}' $($C ps -q $s)) recorded=$(docker image inspect --format '{{.Id}}' "$ref")"
  done
  ```

- [ ] 2026-12-07에 외부에서 확인한 운영 프런트는 `a903fe5`(`sha256:7a3267d5…`)다. 백엔드는 밖에서 구별할 수 없다. 위 값으로 확정한다. 예상 값은 `a903fe5` 백엔드 `sha256:41d4eb2f…`다.
- [ ] `sha256sum $P/compose.production.yml $P/deploy/Caddyfile`를 적는다. 이전 파일은 `git -C $P show <이전 SHA>:<경로>`로 다시 꺼낼 수 있다.
- [ ] `$C exec -T postgres psql -U breakground -d breakground -Atc "select max(version::int) from flyway_schema_history where success"`가 `11`이다.
- [ ] `curl -s https://breakdoze.com/api/rooms`가 `[]`다(방이 닫혀 있다).

## 1. 백업

```sh
umask 077
B=/path/to/backups/breakground-$(date +%Y%m%d-%H%M)-pre-v2.dump
$C exec -T postgres pg_dump -U breakground -Fc breakground > "$B"
$C exec -T postgres pg_restore --list < "$B" > /dev/null && ls -l "$B"
```

- [ ] 파일 크기가 0이 아니고 `pg_restore --list`가 통과한다. 걸린 시간을 적는다(복구 시간 추정에 쓴다).

## 2. 체크아웃과 이미지

- [ ] `git -C $P fetch && git -C $P checkout --detach <릴리스 SHA>`.
- [ ] `$C config --quiet`가 통과한다. 공개 URL이 없으면 여기서 멈춘다.
- [ ] 새 이미지 두 개를 `docker pull`한다. `org.opencontainers.image.revision` 라벨이 릴리스 SHA인지 확인한다.

```sh
NEW_FRONTEND=ghcr.io/inryeolchoi/breakdown-frontend@sha256:<frontend>
NEW_BACKEND=ghcr.io/inryeolchoi/breakdown-backend@sha256:<backend>
OLD_FRONTEND=<active.json images.frontend>
OLD_BACKEND=<active.json images.backend>
```

## 3. 백엔드와 Flyway

```sh
BREAKGROUND_FRONTEND_IMAGE=$OLD_FRONTEND BREAKGROUND_BACKEND_IMAGE=$NEW_BACKEND \
  $C up -d --no-deps --no-build --pull never --wait backend
```

`--wait`는 Compose 헬스체크(`/actuator/health`)가 healthy가 될 때까지 기다린다. 이 시점의 프런트와 Caddy는 이전 것이라 화면은 V1 그대로다.

다음 쿼리를 `$C exec -T postgres psql -U breakground -d breakground -At -c "<쿼리>"`로 실행한다. 모두 기대값이어야 4단계로 간다.

| 확인 | 쿼리 | 기대값 |
| --- | --- | --- |
| 로그 | `$C logs backend \| grep -m1 'Successfully applied'` | `Successfully applied 6 migrations ... now at version v17` |
| V12–V17 성공, 실패 행 없음 | `select count(*) filter (where version::int between 12 and 17 and success) \|\| '/' \|\| count(*) filter (where not success) from flyway_schema_history` | `6/0` |
| V16 부분 유일 인덱스: 유일, 유효, 조건 | `select c.relname, i.indisunique, i.indisvalid, pg_get_expr(i.indpred, i.indrelid) from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname like 'uq_travel_session_%_open' order by 1` | `guest_open \| t \| t \| ((ended_at IS NULL) AND (guest_hash IS NOT NULL))`, `member_open \| t \| t \| ((ended_at IS NULL) AND (member_id IS NOT NULL))` |
| V17이 V13 인덱스를 지웠다 | `select count(*) from pg_class where relname in ('ix_travel_session_member_open','ix_travel_session_guest_open')` | `0` |
| V17 컬럼 | `select data_type, character_maximum_length, is_nullable from information_schema.columns where table_name='travel_session' and column_name='member_browser_hash'` | `character varying \| 64 \| YES` |
| V17 CHECK 제약(검증됨) | `select convalidated, pg_get_constraintdef(oid) from pg_constraint where conname='ck_travel_session_member_browser_hash'` | `t \| CHECK (((member_browser_hash IS NULL) OR ((member_id IS NOT NULL) AND ((member_browser_hash)::text ~ '^[0-9a-f]{64}$'::text))))` |
| 앱 역할: 허용 | `has_table_privilege('breakground_app', t, p)`. `travel_session`·`member`·`bubble`의 SELECT/INSERT/UPDATE/DELETE, `bubble_report`의 SELECT/INSERT/DELETE, `destination` SELECT | 모두 `t` |
| 앱 역할: 거부 | 같은 함수. `destination` INSERT/UPDATE/DELETE, `bubble_report` UPDATE, `travel_session` TRUNCATE, `flyway_schema_history` INSERT/UPDATE. `has_schema_privilege('breakground_app','public','CREATE')` | 모두 `f` |
| 앱 역할: 시퀀스 | `has_sequence_privilege('breakground_app','member_id_seq','USAGE')`, `bubble_report_id_seq` | `t` |
| 백엔드 V1 | `curl -s -o /dev/null -w '%{http_code}' https://breakdoze.com/api/rooms` | `200` |

권한 전체를 한 번에 보는 쿼리는 `scripts/rehearse-v2-cutover.sh`의 `app_privileges`에 있다.

## 4. Caddy 전환

**`caddy reload`만 하면 안 된다.** `deploy/Caddyfile`은 파일 하나를 바인드 마운트한다. `git checkout`은 파일을 새 inode로 바꾸지만, 실행 중인 컨테이너는 이전 inode를 계속 본다. 리허설에서 체크아웃 뒤 컨테이너의 `/etc/caddy/Caddyfile` 해시는 **이전 파일**이었다. 그래서 검증은 새 컨테이너로 하고, 전환은 gateway를 다시 만든다. 인증서는 `caddy_data` 볼륨에 있어 유지된다.

```sh
# 후보 파일을 gateway와 같은 이미지·마운트·환경으로 검증한다(실행 중인 gateway는 건드리지 않는다).
$C run --rm --no-deps -T gateway caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
$C up -d --no-deps --force-recreate gateway
# 컨테이너가 후보 파일을 읽는지: 두 해시가 같아야 한다.
sha256sum $P/deploy/Caddyfile; $C exec -T gateway sha256sum /etc/caddy/Caddyfile
```

- [ ] `Valid configuration`이 나오고 두 해시가 같다.
- [ ] `curl -s https://breakdoze.com/api/auth/me`가 `200`이고 `loginProviders`가 `["google"]`이다.
- [ ] `POST /api/auth/dev-login`이 `404`다. `GET /api/oauth2/authorization/apple`이 `404`다. `GET /api/actuator/health`가 `404`다.
- [ ] 인증서 발급자와 만료일이 0단계와 같다(`curl -vI https://breakdoze.com 2>&1 | grep -E 'issuer|expire'`).

## 5. 프런트

```sh
BREAKGROUND_FRONTEND_IMAGE=$NEW_FRONTEND BREAKGROUND_BACKEND_IMAGE=$NEW_BACKEND \
  $C up -d --no-deps --no-build --pull never frontend
```

## 6. HTTPS 확인

- [ ] [출시 준비 8절](RELEASE_READINESS.md#8-https-최종-검증-체크리스트)의 항목을 모두 통과한다. Google 로그인 왕복은 사용자가 한다.
- [ ] 백엔드를 한 번 재시작한다(`$C restart backend`). 게스트 여행이 이어지고, 회원은 다시 로그인해야 한다.

## 7. 릴리스 기록

HTTPS 확인을 통과한 뒤에만, 자동 배포와 같은 방식(임시 파일, fsync, rename)으로 기록한다.

```sh
sudo python3 - "$STATE/active.json" <릴리스 SHA> "$NEW_FRONTEND" "$NEW_BACKEND" <<'PY'
import json, os, sys, tempfile
path, sha, frontend, backend = sys.argv[1:]
with tempfile.NamedTemporaryFile("w", dir=os.path.dirname(path), delete=False) as tmp:
    json.dump({"sha": sha, "images": {"frontend": frontend, "backend": backend}}, tmp)
    tmp.flush(); os.fsync(tmp.fileno())
os.replace(tmp.name, path)
PY
```

- [ ] 0단계의 대조 명령을 다시 실행한다. 실행 중인 이미지와 기록이 같아야 한다.
- [ ] 그다음 `LIGHTSAIL_AUTO_DEPLOY`를 다시 켠다.

## 롤백(V1/Mock 이미지로)

구형 HTTP V2 백엔드(`f583ba9` 등)로는 되돌리지 않는다(V16 이후 재추첨 500). 스키마와 V2 데이터는 그대로 둔다. V1 백엔드는 V17 스키마에서 동작한다.

**롤백 조건.** 3단계 확인 실패, 4단계 이후 `/api/rooms`나 WebSocket 회귀, 공항이 열리지 않음, HTTPS·쿠키·인증서 이상, 5xx 급증. 하나라도 있으면 원인 분석보다 롤백을 먼저 한다.

```sh
git -C $P checkout --detach <이전 SHA>          # 이전 compose.production.yml과 Caddyfile
BREAKGROUND_FRONTEND_IMAGE=$OLD_FRONTEND BREAKGROUND_BACKEND_IMAGE=$OLD_BACKEND \
  $C up -d --no-deps --no-build --pull never frontend backend
$C run --rm --no-deps -T gateway caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
$C up -d --no-deps --force-recreate gateway
sha256sum $P/deploy/Caddyfile; $C exec -T gateway sha256sum /etc/caddy/Caddyfile
```

- [ ] 두 해시가 같다(이전 Caddyfile).
- [ ] `https://breakdoze.com/`이 이전과 같다(`a903fe5`면 `/minimal`로 302). `/api/rooms` 200, 익명 사용자·메시지 쓰기, `wss://` WebSocket 101.
- [ ] `/api/auth/me`가 다시 `404`다. Flyway 최대 버전은 `17` 그대로다.
- [ ] 확인을 통과한 뒤 7단계의 명령으로 `active.json`을 **이전 SHA와 이전 이미지**로 기록한다. 그리고 0단계의 대조 명령으로 실행 중인 이미지와 기록이 같은지 확인한다. 기록을 고치지 않으면 다음 자동 배포가 "Running images differ" 로 멈춘다.

## 장애 복구(백업에서 DB 되살리기)

DB가 손상됐을 때만 한다. 사용자 승인이 필요하다. 백업 이후의 쓰기는 사라진다. 원본 DB는 지우지 않고 이름만 바꿔 남긴다.

```sh
# 1. 쓰기 중지: 백엔드만 멈춘다(gateway, frontend, postgres는 그대로).
$C stop backend
# 2. 백업 검증
$C exec -T postgres pg_restore --list < "$B" > /dev/null && ls -l "$B"
# 3. 새 DB에 복원하고 역할 스크립트로 소유권·권한을 맞춘다.
$C exec -T postgres psql -X -U breakground -d postgres -c "CREATE DATABASE breakground_restore OWNER breakground"
$C exec -T postgres pg_restore -U breakground --exit-on-error -d breakground_restore < "$B"
$C exec -T -e BREAKGROUND_APP_DB_PASSWORD -e BREAKGROUND_FLYWAY_DB_PASSWORD postgres \
  psql -X -q -U breakground -d breakground_restore -f - < $P/deploy/limit-db-roles.sql
```

- [ ] 4. 권한 검증: 복원 DB(`-d breakground_restore`)에서 3단계 표의 Flyway·인덱스·권한 쿼리가 모두 기대값이다. `select distinct tableowner from pg_tables where schemaname='public'`이 `breakground_flyway` 하나다. 행 수가 백업 시점과 맞다.

```sh
# 5. 앱이 쓰는 DB를 바꾼다. 백엔드는 jdbc:.../breakground에 접속하므로 이름을 바꾼다.
#    접속이 남아 있으면 RENAME이 실패한다. 0이어야 한다.
$C exec -T postgres psql -X -U breakground -d postgres -Atc "select count(*) from pg_stat_activity where datname='breakground'"
$C exec -T postgres psql -X -U breakground -d postgres -c "ALTER DATABASE breakground RENAME TO breakground_before_restore_$(date +%Y%m%d%H%M)"
$C exec -T postgres psql -X -U breakground -d postgres -c "ALTER DATABASE breakground_restore RENAME TO breakground"
BREAKGROUND_FRONTEND_IMAGE=<현재 frontend> BREAKGROUND_BACKEND_IMAGE=<현재 backend> \
  $C up -d --no-deps --no-build --pull never --wait backend
```

- [ ] 6. HTTPS 검증: 6단계(또는 롤백 상태면 롤백 확인 항목)를 다시 한다. 복원 이후에 만든 게스트 여행이 `404`인 것은 정상이다.
- [ ] 7. 원본 보존: `breakground_before_restore_*`는 원인 분석이 끝나고 사용자가 승인할 때까지 지우지 않는다. 디스크 여유를 확인한다.

Compose 파일과 `.env`는 바꾸지 않는다. 앱 접속 문자열은 그대로이고 DB 이름만 바뀐다.

## 격리 리허설 결과

`scripts/rehearse-v2-cutover.sh`가 위 단계를 실행한다(2026-12-07, 로컬 Docker). 운영 서버, 운영 DB, AWS에는 접근하지 않았다.

- **격리 대상.** Compose 프로젝트는 실행마다 새로 정한다(`breakdoze-cutover-tmp-*`, 시작할 때 출력). 네트워크 `<project>_default`와 볼륨 `<project>_postgres_data`, `<project>_caddy_data`, `<project>_caddy_config`를 쓰고 끝나면 `down --volumes`로 지운다. 포트는 `127.0.0.1:19080/19443`, DB는 그 프로젝트의 `postgres` 컨테이너 안의 `breakground`다. 사이트 파일은 임시 디렉터리에 두고, `active.json`도 그 안의 파일이다.
- **이전 상태.** 운영과 같은 `a903fe5` 파일(`compose.production.yml`, `Caddyfile`)과 이미지(frontend `sha256:7a3267d5…`, backend `sha256:41d4eb2f…`)다. 소유자 계정으로 V1–V11을 적용하고 `limit-db-roles.sql`로 역할을 나눴다.
- **후보.** 현재 작업 트리에서 빌드한 이미지 `breakdoze-candidate-{frontend,backend}:staging`이다. 릴리스 digest는 main 병합 뒤 `Release images`에서 나온다.
- **결과(전 단계 통과).**
  - 백업 → 백엔드: Flyway가 `Successfully applied 6 migrations ... v17`을 기록했다. 3단계 표의 확인이 모두 기대값이었고 헬스체크는 healthy였다.
  - Caddy: 체크아웃 뒤 실행 중인 gateway는 **이전 파일**을 읽었다. `run --rm` 검증 뒤 다시 만들자 후보 해시와 같아졌다. 인증서는 유지됐다.
  - HTTPS: 쿠키 플래그, 보안 헤더, 개발 로그인·actuator 404, CSRF 403, 카탈로그 7, 게스트 추첨과 소유권, 비눗방울, Google `redirect_uri`·PKCE S256, Apple 시작 404, V1 회귀가 모두 통과했다. Apple 콜백 POST는 설정이 없을 때 303이었다(5xx 아님).
  - 재시작: 게스트 여행이 이어졌고, 종료와 재추첨이 됐다.
  - 롤백: 이전 Caddyfile 해시, `/`가 302, V1 쓰기와 WebSocket 101, V2 404, Flyway 17 유지, V2 행 유지를 확인했다. `active.json`을 이전 기록으로 바꾸고 실행 이미지와 대조했다.
  - 재전환: 롤백 전 게스트 여행이 200이었고 대체 추첨이 됐다.
  - 장애 복구: 백업 뒤 쓴 여행 하나는 복원된 DB에서 404였다. 서비스 DB의 여행 수는 백업 시점과 같았고, 원본은 `breakground_before_restore`에 한 건 더 많은 채 남았다. 복원 DB에서 게스트 추첨과 V1 쓰기가 됐다.
- **브라우저.** `CUTOVER_BROWSER=1`이면 HTTPS 스택에서 `live-v2.spec.ts`의 production build 게스트 시나리오를 데스크톱과 모바일로 실행한다. 2026-12-08 최종 이미지 실행에서 6개 시나리오, 12건이 통과했다(검사 90개, 약 3분). 카탈로그를 바꾸는 시나리오와, 이 스택이 일부러 거부하는 개발 로그인이나 "로그인 제공자 없음"을 전제로 하는 세 시나리오는 제외하고 `scripts/ci-live.sh`에서 실행한다. 그 동작은 이 스택에서 curl 검사로 확인한다(개발 로그인 404, 제공자 `['google']`).

이 리허설은 운영 데이터 크기를 반영하지 않는다. 운영 백업 시간과 복원 시간은 1단계에서 직접 잰다.
