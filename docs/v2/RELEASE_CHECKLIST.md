# V2 첫 운영 전환 체크리스트

[출시 준비](RELEASE_READINESS.md)의 절차를 실행 순서대로 정리한 문서다. 자동 배포는 이 릴리스를 거부한다(`MANUAL_PATHS`). 사용자가 승인한 수동 절차로만 진행한다. 비밀값은 화면, 문서, Git에 남기지 않는다.

모든 명령은 운영 호스트에서 실행한다. 운영자가 임시 SSH 인증서로 접속해 **root 셸 하나**를 열고, 그 셸이 자동 배포와 같은 배포 잠금을 잡은 채 끝까지 진행한다. 명령은 자동 배포와 같은 Compose 인자를 쓴다.

### 운영 디렉터리 구조 (2026-12-08 확인)

- `P=/home/ubuntu/breakground`는 **git 작업 트리가 아니다.** 그 git 디렉터리는 bare 저장소 `/var/lib/breakground-release/history.git`이다. 자동 배포가 커밋을 비교하려고 `main`을 여기에 fetch한다. 그래서 `git checkout`은 쓰지 않는다. 파일은 `git -C $P show <SHA>:<경로>`로 꺼낸다.
- 운영 파일 `compose.production.yml`(`32587057…`)과 `deploy/Caddyfile`(`37823575…`)은 `a903fe5`와 같다. `deploy/limit-db-roles.sql`은 호스트에 없다. 역할 분리 자체는 이미 적용돼 있다.
- 이미지 참조는 `.env`의 `BREAKGROUND_FRONTEND_IMAGE`·`BREAKGROUND_BACKEND_IMAGE`에도 있다. 자동 배포는 이미지를 명령의 환경 변수로만 넘기고 `.env`는 고치지 않는다. 그래서 `.env`가 실행 중인 이미지와 어긋날 수 있다. 어긋난 채로 두면 누군가 `docker compose up`만 해도 다른 이미지로 바뀐다.

### 일관성을 지키는 네 가지 기록

배포와 롤백의 모든 단계는 다음 넷이 같은 릴리스를 가리키게 한다. 넷을 바꾸고 대조하는 일은 [`scripts/release-state.sh`](../../scripts/release-state.sh)만 한다.

| 기록 | 위치 | 바꾸는 명령 |
| --- | --- | --- |
| 운영 파일 | `$P/compose.production.yml`, `$P/deploy/Caddyfile`, `$P/deploy/limit-db-roles.sql`, gateway가 읽는 Caddyfile | `$R place-files <SHA>` (파일마다 이름 바꾸기로 교체), gateway 재생성 |
| `.env` 이미지 | `BREAKGROUND_FRONTEND_IMAGE`, `BREAKGROUND_BACKEND_IMAGE` | `$R set-images <frontend> <backend>` (두 줄만 바꾸고 권한·소유자 유지, 다른 값은 출력하지 않음) |
| 실행 중인 컨테이너 | frontend·backend 컨테이너의 이미지 ID | `$C up -d --no-deps --no-build --pull never <서비스>`. 이미지는 `.env`에서만 읽는다. 명령 앞에 이미지 환경 변수를 붙이지 않는다 |
| 릴리스 기록 | `$STATE/active.json` | `$R record <SHA> <frontend> <backend>` (임시 파일, fsync, rename) |

`$R check <SHA>`가 넷을 대조한다.
- `active.json`의 SHA가 `<SHA>`인지 본다.
- `.env` 이미지가 `active.json`과 같은지 본다.
- 실행 중인 이미지 ID가 `active.json` 참조의 ID와 같은지 본다.
- 세 파일이 `<SHA>`의 파일과 같은지, gateway 안의 Caddyfile이 디스크의 파일과 같은지 본다.
- 하나라도 다르면 `MISMATCH`를 출력하고 실패한다.

### 셸 준비

```sh
# 운영자 노트북에서: 임시 인증서로 접속해 root 셸을 연다(2단계 점검과 같은 방법).
sudo -i
P=/home/ubuntu/breakground
STATE=/var/lib/breakground-release
C="docker compose --project-directory $P --env-file $P/.env -f $P/compose.production.yml"
PREV=a903fe513a5eafcdeb6de8b92d4f02318922b886          # active.json의 sha (2026-12-08 확인)
SHA=<main에 병합된 릴리스 SHA, 40자>
# 자동 배포와 같은 잠금. 이 셸이 끝날 때까지 잡는다. 실패하면 다른 배포가 진행 중이니 멈춘다.
exec 9>>"$STATE/deploy.lock" && flock -n 9 || echo "STOP: another deployment holds the lock"
# 릴리스 이력을 받아 오고, 릴리스 SHA가 main에 있는지 확인한다(자동 배포와 같은 fetch).
git -C $P fetch --no-tags https://github.com/InryeolChoi/breakdoze.git refs/heads/main   # 2026-12-11 저장소 이름 변경
git -C $P merge-base --is-ancestor $SHA FETCH_HEAD && git -C $P merge-base --is-ancestor $PREV $SHA
# 도우미 스크립트는 검토된 릴리스 커밋에서 꺼낸다.
git -C $P show $SHA:scripts/release-state.sh > /root/release-state.sh
export P STATE; R="bash /root/release-state.sh"
```

각 단계는 이 순서와 명령으로 [격리 리허설](#격리-리허설-결과)에서 실행했다. 리허설은 운영 구조(작업 트리가 아닌 디렉터리, bare 이력, `.env`의 이미지 참조)를 재현한다. 운영에서는 실행하지 않았다.

## 사용자가 직접 할 일

이 항목들은 권한이나 결정이 필요해 에이전트가 대신하지 않는다.

- [x] Google Cloud에서 OAuth 클라이언트를 만든다. 승인된 리디렉션 URI는 `https://breakdoze.com/api/login/oauth2/code/google` 하나다. (2026-12-08 완료, 테스트 상태)
- [x] 운영 `.env`에 `BREAKDOZE_PUBLIC_URL=https://breakdoze.com`, `BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID`, `BREAKDOZE_OAUTH_GOOGLE_CLIENT_SECRET`을 넣는다. Apple 변수는 비워 둔다. `BREAKDOZE_OAUTH_PROVIDERS`는 넣지 않는다(기본 `google`). (2026-12-09 사용자 입력. 이름·형식만 확인: 세 변수 set, 공개 URL `https://breakdoze.com`, client ID 형식 정상, 공백·따옴표·중복 없음, 0600, `6dc32f7`의 compose `config` 통과)
- [x] `aws login`(MFA) 뒤 `scripts/inspect-production.sh`로 운영 스냅숏을 받는다. 결과는 커밋하지 않는다. (2026-12-08 완료)
- [x] AWS 청구서로 계약 주체 회사명을 확인한다([POLICY_REVIEW 3절](legal/POLICY_REVIEW.md)). Amazon Web Services Korea LLC가 아니면 병합 전에 처리방침 8절을 고친다. (2026-12-10 확인: Amazon Web Services Korea LLC, 문구 변경 없음)
- [ ] 개인정보처리방침·약관(`/privacy`, `/terms`)은 이 릴리스에 들어 있다. 전환 뒤 시행일을 정해 넣고(`site.ts`의 `effectiveDate`), Search Console 도메인 확인 → Google 브랜딩 → 앱 게시 순서로 진행한다([DECISION_BRIEF 4절](legal/DECISION_BRIEF.md#4-google-oauth-일반-공개를-위해-사용자가-할-일)).
- [x] 저장소 변수 `LIGHTSAIL_AUTO_DEPLOY`를 `false`로 바꾼다. (2026-12-08 15:06 UTC 완료, 다시 조회해 `false` 확인) 다시 켜는 것은 V2 배포 구조와 자동 배포의 호환성을 확인한 뒤 따로 정한다.
- [x] 백업 정책을 정한다. (2026-12-09) 매일 04:00 KST에 호스트 안에서 DB 덤프, 7일 보관, 배포 직전 덤프와 검증. Lightsail 자동·수동 스냅숏은 만들지 않고 S3 외부 백업은 나중에 검토한다. 인스턴스를 잃으면 같은 디스크의 덤프도 함께 잃는다는 위험은 받아들였다.
- [x] [정기 백업 설치](#정기-백업-설치-2026-12-09-설치-완료)를 승인한다. (2026-12-09 `6dc32f7`에서 설치)
- [x] 기존 수동 백업 2개의 삭제 전 확인을 운영에서 한다([POLICY_REVIEW 5절](legal/POLICY_REVIEW.md)). (2026-12-10 확인 통과, 사용자 승인으로 같은 날 삭제)
- [x] `v2/integration` → `main` 병합 PR을 검토하고 승인한다. (2026-12-10 PR #35 → `ba75dad`. 이미지 digest는 [NEXT.md](../devlog/NEXT.md) 맨 위) `Required CI`와 `Release images`가 통과해야 한다. 전환에는 이 병합으로 생기는 **새 SHA와 새 digest**를 쓴다. 12-09에 적은 `6dc32f7` 이미지는 법률 페이지가 없어 쓰지 않는다.
- [x] 방이 닫힌 시간대를 정하고, 전환·롤백·복구 실행을 승인한다. (2026-12-10 22:3x KST 사용자 승인으로 즉시 전환. 야근메뉴방이 열려 있었지만 시작 시 최근 30분 접속자 0, 443 연결 0을 확인했다)
- [x] 실제 Google 로그인 왕복과 휴대전화(iOS Safari, Android Chrome) 확인을 한다. 개발 로그인 테스트는 이것을 대신하지 않는다. (2026-12-10 사용자 확인, 테스트 모드의 테스트 사용자 계정)

## 정기 백업 설치 (2026-12-09 설치 완료)

`main` 병합 뒤, 전환 전에 한 번 설치한다. 설치할 파일은 운영의 릴리스 이력(`main`)에서 꺼내므로 병합 전에는 설치할 수 없다. [셸 준비](#셸-준비)처럼 root 셸을 열고 변수 설정, fetch, merge-base 확인까지 한다. **잠금(`exec 9>>…; flock`)은 잡지 않는다.** 서비스가 스스로 잠금을 잡기 때문이다. 잠금을 쥔 셸에서 `systemctl start`를 하면 서비스가 30분 기다린 뒤 실패한다.

| 파일 | 하는 일 |
| --- | --- |
| [`scripts/backup-postgres.py`](../../scripts/backup-postgres.py) → `/usr/local/libexec/breakground-backup` | 배포 잠금(`deploy.lock`, 최대 30분 대기)을 잡는다. 잠금을 이미 쥔 셸은 `--lock-fd`로 그 fd를 넘긴다. `backup_file`과 같은 디렉터리에 임시 파일(0600)로 `pg_dump -Fc`를 받고, `pg_restore --list`에 `flyway_schema_history` 데이터가 있는지 확인한다. 통과하면 `breakground-<UTC 시각>.dump`로 이름을 바꾸고 `backup_file`을 그 파일로 원자적으로 바꾼다(하드 링크 + rename). 그다음에만 7일이 지난 날짜별 덤프를 지운다. 실패하면 기존 파일을 하나도 바꾸지 않고 종료 코드 1로 끝난다. 처음 실행할 때 기존 `pre-ssh-release.dump`는 `.previous.<시각>`으로 보존한다. |
| [`deploy/systemd/breakground-backup.service`](../../deploy/systemd/breakground-backup.service) | 위 프로그램을 한 번 실행한다(oneshot). 실패하면 유닛이 `failed`가 되고, 이유는 저널에 남는다. |
| [`deploy/systemd/breakground-backup.timer`](../../deploy/systemd/breakground-backup.timer) | 매일 `04:00 Asia/Seoul`(19:00 UTC). 인스턴스가 꺼져 있어 놓친 실행은 다음 부팅 때 한다. |

```sh
B=/var/backups/breakground
stat -c '%a %U' $B                                        # 700 root (2026-12-08 확인)
git -C $P show $SHA:scripts/backup-postgres.py > /usr/local/libexec/breakground-backup.next
chmod 755 /usr/local/libexec/breakground-backup.next && mv -f /usr/local/libexec/breakground-backup.next /usr/local/libexec/breakground-backup
for unit in service timer; do
  git -C $P show $SHA:deploy/systemd/breakground-backup.$unit > /etc/systemd/system/breakground-backup.$unit
  chmod 644 /etc/systemd/system/breakground-backup.$unit
done
systemctl daemon-reload
systemctl start breakground-backup.service                # 지금 한 번
journalctl -u breakground-backup -n 20 --no-pager
ls -l $B
systemctl enable --now breakground-backup.timer
systemctl list-timers breakground-backup.timer
```

- [x] 저널에 `wrote …/breakground-<시각>.dump (… bytes, pg_restore --list ok)`가 있다. `pre-ssh-release.dump`가 그 파일과 같은 inode다(`ls -li`). 처음 실행했다면 `pre-ssh-release.dump.previous.<시각>`도 있다. 모든 파일이 `-rw------- root`다.
- [x] `list-timers`의 다음 실행이 다음 19:00 UTC다.
- [x] 확인 방법: `systemctl status breakground-backup.service`와 `ls -l $B`. 실패를 알리는 별도 알림은 없다. 백업이 24시간 넘게 갱신되지 않으면 자동 배포가 "A backup created within the last 24 hours is required"로 멈추는 것이 간접 신호다.

설치 결과(2026-12-09, `6dc32f7`에서 꺼냄): 설치 파일 해시가 저장소와 같다. `systemd-analyze verify` 통과. 첫 실행 `Result=success`, `breakground-20261209T134257Z.dump`(16,912바이트, 0.7초), `pre-ssh-release.dump`와 같은 inode. 기존 파일은 `pre-ssh-release.dump.previous.20261209T134257Z`로 보존됐다(12-02의 `.previous.20261202T111142Z`도 남아 있다). 다음 실행은 2026-12-09 19:00 UTC. 실제 복원: 같은 호스트의 임시 `postgres:17` 컨테이너(`--network none`, 256MB, 끝나고 삭제)에 운영의 두 역할 이름을 `NOLOGIN`으로 만든 뒤 `pg_restore --exit-on-error`로 복원했다. 테이블별 행 수와 Flyway `11/11`이 운영 DB와 같았다. 역할 없이 복원하면 `GRANT … TO breakground_app`에서 멈추는데, 운영 클러스터에는 그 역할이 있다.

## 0. 사전 점검

- [ ] `cat $STATE/active.json`의 sha가 `$PREV`이고 이미지가 frontend `…@sha256:7a3267d5…`, backend `…@sha256:41d4eb2f…`다(2026-12-08 확인값). 이 둘이 롤백 대상이다.

  ```sh
  OLD_FRONTEND=$(python3 -c "import json; print(json.load(open('$STATE/active.json'))['images']['frontend'])")
  OLD_BACKEND=$(python3 -c "import json; print(json.load(open('$STATE/active.json'))['images']['backend'])")
  $R check $PREV
  ```

- [ ] `$R check $PREV`의 결과를 판단한다.
  - `release state consistent`면 1단계로 간다.
  - 다음 두 경우는 기록을 실제 상태에 맞춘 뒤 다시 `check`한다. 두 경우 모두 실행 중인 컨테이너는 바뀌지 않는다.
    - **`deploy/limit-db-roles.sql differs`만 있으면**(호스트에 파일이 없음, 2026-12-08 확인) `$R place-files $PREV deploy/limit-db-roles.sql`로 **그 파일만** 놓는다. gateway가 마운트한 Caddyfile은 건드리지 않는다. 세 파일을 모두 교체하면 실행 중인 gateway가 마운트한 파일을 잃는다.
    - **`.env frontend`/`.env backend`만 다르고 `running … = active.json`이 ok면**(자동 배포가 `.env`를 고치지 않은 흔적) `$R set-images $OLD_FRONTEND $OLD_BACKEND`를 실행한다.
  - **그 밖의 불일치에서는 멈춘다.** 실행 중인 이미지가 기록과 다르거나, `active.json` sha가 `$PREV`가 아니거나, 다른 파일이 다른 경우다. 원인을 확인하기 전에는 진행하지 않는다.
- [ ] `$C exec -T postgres psql -U breakground -d breakground -Atc "select max(version::int) from flyway_schema_history where success"`가 `11`이다.
- [ ] `curl -s https://breakdoze.com/api/rooms`가 `[]`다(방이 닫혀 있다).
- [ ] 메모리 기준값을 적는다: `free -m`, `docker stats --no-stream`. 2026-12-08에는 사용 가능 약 920MB였고 스왑은 없었다.

## 1. 백업

정기 백업과 같은 프로그램을 지금 한 번 실행한다. 덤프 검증(`pg_restore --list`), 원자적 교체, 권한이 같다. 이 덤프도 7일 보관 규칙을 따른다. `systemctl start`는 쓰지 않는다. 이 셸이 fd 9로 배포 잠금을 쥐고 있어서, 서비스로 실행하면 잠금을 30분 기다린 뒤 실패한다. 그래서 프로그램을 이 셸에서 직접 실행하고 잠금 fd를 넘긴다(프로그램이 fd 9가 `deploy.lock`인지 확인한다).

```sh
/usr/local/libexec/breakground-backup --lock-fd 9
ls -li /var/backups/breakground
```

- [ ] 마지막 줄이 방금 시각의 `wrote … pg_restore --list ok`다. 파일 크기가 0이 아니다. 걸린 시간을 적는다(복구 시간 추정에 쓴다).
- [ ] 아래 [장애 복구](#장애-복구백업에서-db-되살리기)의 `B`는 이 파일(`/var/backups/breakground/pre-ssh-release.dump` 또는 그 날짜별 이름)이다.

## 2. 릴리스 파일과 이미지

```sh
$R place-files $SHA            # compose.production.yml, Caddyfile, limit-db-roles.sql을 릴리스 SHA의 것으로
$C config --quiet              # 공개 URL이 없으면 여기서 멈춘다(.env에 BREAKDOZE_PUBLIC_URL)
NEW_FRONTEND=ghcr.io/inryeolchoi/breakdoze-frontend@sha256:<frontend>   # 2026-12-11부터 breakdoze-*
NEW_BACKEND=ghcr.io/inryeolchoi/breakdoze-backend@sha256:<backend>
docker pull $NEW_FRONTEND && docker pull $NEW_BACKEND
docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' $NEW_FRONTEND $NEW_BACKEND
```

- [ ] `placed …` 세 줄이 나오고 `config`가 통과한다. 실행 중인 gateway는 메모리의 이전 설정으로 계속 응답한다. 디스크의 새 Caddyfile은 4단계에서 gateway를 다시 만들 때 읽는다.
- [ ] 두 이미지의 revision 라벨이 `$SHA`다.

## 3. 백엔드와 Flyway

```sh
$R set-images $OLD_FRONTEND $NEW_BACKEND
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

> **스크립트로 보낼 때 주의(2026-12-10 실제 전환).** 명령을 `ssh … 'sudo bash -s' < 스크립트`처럼 표준 입력으로 보내면 `$C run`과 `$C exec`가 나머지 스크립트를 읽어 버려 그 뒤 명령이 조용히 실행되지 않는다. 이때는 `$C run … < /dev/null`, `$C exec -T … < /dev/null`처럼 입력을 끊는다. 대화형 root 셸에서는 상관없다.

**`caddy reload`만 하면 안 된다.** `deploy/Caddyfile`은 파일 하나를 바인드 마운트한다. `place-files`는 파일을 이름 바꾸기로 교체하므로 새 inode가 된다. 단일 파일 바인드 마운트는 이름 바꾸기로 교체된 새 파일을 보지 못한다. Linux Docker는 이전 inode(이전 내용)를 계속 보고, 리허설의 Docker Desktop에서는 실행 중인 gateway가 파일을 아예 열지 못했다(`No such file`). 어느 쪽이든 `reload`로는 새 파일을 읽지 않는다. 리허설에서도 교체 뒤 gateway는 메모리의 설정으로 계속 응답했다. 그래서 검증은 새 컨테이너로 하고, 전환은 gateway를 다시 만든다. 인증서는 `caddy_data` 볼륨에 있어 유지된다.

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
$R set-images $NEW_FRONTEND $NEW_BACKEND
$C up -d --no-deps --no-build --pull never frontend
```

## 6. HTTPS 확인

- [ ] [출시 준비 8절](RELEASE_READINESS.md#8-https-최종-검증-체크리스트)의 항목을 모두 통과한다. Google 로그인 왕복은 사용자가 한다.
- [ ] 법률 페이지와 연령 확인(2026-12-10 추가분)
  - `https://breakdoze.com/privacy`, `/terms`가 `200`이고, 보호책임자 "최인렬(서비스 운영자)"과 문의 이메일이 보인다. 시행일 전이면 "시행 전 문서" 표시가 있다.
  - 새 브라우저(사이트 데이터 삭제)로 공항에서 처음 주사위를 던질 때와 로그인할 때 연령 확인이 뜬다. "미만"이면 추첨·로그인 요청이 나가지 않는다.
  - `/minimal`, `/spatial` 머리글에 이용약관·처리방침 링크가 있다. 새 브라우저로 채팅방에 들어갈 때 연령 확인이 뜨고, "미만"이면 `POST /api/anonymoususer`가 나가지 않는다(개발자 도구 네트워크 탭).
  - 한쪽에서 "이상"을 고르면 다른 쪽에서 다시 묻지 않는다(같은 브라우저 저장소).
  - 360px 폭 휴대전화에서 머리글 링크와 연령 확인 창이 겹치지 않는다.
- [ ] 백엔드를 한 번 재시작한다(`$C restart backend`). 게스트 여행이 이어지고, 회원은 다시 로그인해야 한다.
- [ ] `free -m`과 `docker stats --no-stream`을 0단계 값과 비교한다. 백엔드 재시작 횟수(`docker inspect --format '{{.RestartCount}}'`)는 0이어야 한다. 메모리 부족으로 컨테이너가 죽거나 반복해서 재시작하면 롤백 조건이다.

## 7. 릴리스 기록

HTTPS 확인을 통과한 뒤에만 기록한다. 쓰는 방식은 자동 배포와 같다(임시 파일, fsync, rename).

```sh
$R record $SHA $NEW_FRONTEND $NEW_BACKEND
$R check $SHA
```

- [ ] `release state consistent: $SHA`가 나온다. 파일, `.env`, 실행 중인 이미지, `active.json`이 모두 새 릴리스를 가리킨다.
- [ ] root 셸을 닫아 잠금을 푼다. `LIGHTSAIL_AUTO_DEPLOY`는 끈 채로 둔다. 다시 켜는 것은 V2 배포 구조와의 호환성을 확인한 뒤 따로 정한다.

## 롤백(V1/Mock 이미지로)

구형 HTTP V2 백엔드(`f583ba9` 등)로는 되돌리지 않는다(V16 이후 재추첨 500). 스키마와 V2 데이터는 그대로 둔다. V1 백엔드는 V17 스키마에서 동작한다.

**롤백 조건.** 3단계 확인 실패, 4단계 이후 `/api/rooms`나 WebSocket 회귀, 공항이 열리지 않음, HTTPS·쿠키·인증서 이상, 5xx 급증. 하나라도 있으면 원인 분석보다 롤백을 먼저 한다.

어느 단계에서 멈췄든 같은 명령으로 되돌린다. 같은 root 셸(잠금 유지)에서 실행한다.

```sh
$R place-files $PREV                       # 이전 compose.production.yml, Caddyfile, limit-db-roles.sql
$R set-images $OLD_FRONTEND $OLD_BACKEND
$C up -d --no-deps --no-build --pull never frontend backend
$C run --rm --no-deps -T gateway caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
$C up -d --no-deps --force-recreate gateway
sha256sum $P/deploy/Caddyfile; $C exec -T gateway sha256sum /etc/caddy/Caddyfile
```

- [ ] 두 해시가 같다(이전 Caddyfile).
- [ ] `https://breakdoze.com/`이 이전과 같다(`a903fe5`면 `/minimal`로 302). `/api/rooms` 200, 익명 사용자·메시지 쓰기, `wss://` WebSocket 101.
- [ ] `/api/auth/me`가 다시 `404`다. Flyway 최대 버전은 `17` 그대로다.
- [ ] 확인을 통과한 뒤 `$R record $PREV $OLD_FRONTEND $OLD_BACKEND`, `$R check $PREV`를 실행한다. `release state consistent`가 나와야 한다. 7단계 전에 멈췄다면 `active.json`은 이미 `$PREV`라 같은 내용을 다시 쓴다. 기록을 맞추지 않으면 다음 자동 배포가 "Running images differ"로 멈춘다.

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
$C up -d --no-deps --no-build --pull never --wait backend     # 이미지는 .env(= active.json)에서
```

- [ ] 6. HTTPS 검증: 6단계(또는 롤백 상태면 롤백 확인 항목)를 다시 한다. 복원 이후에 만든 게스트 여행이 `404`인 것은 정상이다.
- [ ] 7. 원본 보존: `breakground_before_restore_*`는 원인 분석이 끝나고 사용자가 승인할 때까지 지우지 않는다. 디스크 여유를 확인한다.

Compose 파일과 `.env`는 바꾸지 않는다. 앱 접속 문자열은 그대로이고 DB 이름만 바뀐다. 끝나면 `$R check <active.json의 sha>`로 네 기록이 그대로인지 확인한다.

## 출시 범위 밖으로 남긴 운영 메모 (2026-12-08)

- **자동 배포와 `.env`.** 2026-12-11부터 `deploy-verified-release.py`는 이미지 교체가 건강 확인을 통과하면 `.env`의 두 이미지 값을 바꾸고(다른 줄, 권한, 소유자는 그대로) 그다음 `active.json`을 쓴다. 중간에 실패하면 컨테이너와 `.env`를 원래대로 되돌린다. 그래서 자동 배포 뒤에도 `release-state.sh check`가 일치해야 한다. 교체 뒤 건강 확인은 최대 120초까지 2초 간격으로 하고(2026-12-12, V2 백엔드 시작 약 18초), 앱 컨테이너가 종료·재시작·`unhealthy`가 되면 기다리지 않고 바로 되돌린다. 자동 배포로 뜬 백엔드는 `SPRING_FLYWAY_ENABLED=false`로 실행된다(자동 배포는 DB 변경을 하지 않는다). 다음 수동 배포에서 원래 설정으로 돌아간다. 같은 날부터 열린 채팅방이 있어도 배포를 거부하지 않는다(사용자 결정).
- **메모리.** 2GB 인스턴스에 스왑이 없고, 사용 가능 메모리는 약 920MB다. 0·6단계에서 측정하고, 메모리 부족은 롤백 조건으로 둔다. 인스턴스 증설이나 스왑 추가는 측정 뒤에 결정한다.
- **SSH.** Lightsail 방화벽의 22번이 `0.0.0.0/0`이다(11-22에는 제한, 이후 변경 기록 없음, 자동 배포 러너 때문으로 추정). 접속은 키·인증서로만 되고, 배포 계정은 정해진 명령만 실행한다. 범위 축소는 출시 후 검토한다.
- **정기 백업.** 매일 04:00 KST에 호스트 안에서 덤프하고 7일 보관한다([설치](#정기-백업-설치-별도-승인)). 덤프는 DB와 같은 디스크에 있어서 인스턴스를 잃으면 함께 잃는다. 이 위험은 무료 베타 동안 받아들였다(2026-12-09 결정). S3 같은 외부 보관은 나중에 검토한다. Lightsail 스냅숏은 만들지 않는다.
- **자동 배포 재개.** 다시 켜기 전에 V2 배포 구조와 맞는지 확인한다. 알려진 차이: 자동 배포는 `.env`의 이미지 값을 고치지 않는다(위 항목). 자동 배포는 24시간 이내 백업을 요구하는데, 정기 백업이 이를 채운다.

## 격리 리허설 결과

### 정기 백업 (`scripts/rehearse-backup.sh`, 2026-12-09)

- 운영 Compose 파일의 PostgreSQL 17만 격리된 프로젝트로 띄운다. 운영과 같은 스키마(Flyway V1–V11과 이력)를 넣는다.
- 첫 실행: 날짜별 덤프와 `backup_file`이 같은 inode다. 손으로 만든 기존 백업은 `.previous`로 그대로 남는다. 파일은 0600, 디렉터리는 0700이고 임시 파일이 남지 않는다.
- `backup_file`을 새 DB에 `pg_restore --exit-on-error`로 실제 복원하고, 모든 테이블의 행 수와 Flyway 버전(11)을 원본과 비교한다.
- 보관: 지난 1–9일 이름의 덤프를 두고 실행하면 7–9일 것만 지워진다. 같은 시각에 만든 7일 전 덤프는 지워진다. 1–6일, 다른 이름의 파일, 1시간이 안 된 임시 파일은 남고, 오래된 임시 파일은 지워진다. 실패한 실행은 아무것도 지우지 않는다.
- 실패 네 가지(DB 중지, Flyway 이력이 없는 아카이브, 배포가 잠금을 쥠, 남이 읽을 수 있는 백업 디렉터리)는 모두 종료 코드 1과 한 줄 이유를 남긴다. 파일 목록과 `backup_file`은 바뀌지 않는다.
- 수동 배포 셸처럼 호출한 쪽이 잠금을 쥐고 fd를 넘기면(`--lock-fd 9`) 바로 백업한다. 다른 파일의 fd는 거부한다.
- systemd 유닛: Ubuntu 24.04에서 `systemd-analyze verify`를 통과한다. `04:00 Asia/Seoul`의 다음 실행은 매일 19:00 UTC다. 운영과 같은 Python 3.12에서 프로그램이 실행되고, 설정이 없으면 이유를 남기고 실패한다.

`scripts/rehearse-v2-cutover.sh`가 위 단계를 실행한다(2026-12-07, 로컬 Docker). 운영 서버, 운영 DB, AWS에는 접근하지 않았다.

- **격리 대상.** Compose 프로젝트는 실행마다 새로 정한다(`breakdoze-cutover-tmp-*`, 시작할 때 출력). 네트워크 `<project>_default`와 볼륨 `<project>_postgres_data`, `<project>_caddy_data`, `<project>_caddy_config`를 쓰고 끝나면 `down --volumes`로 지운다. 포트는 `127.0.0.1:19080/19443`, DB는 그 프로젝트의 `postgres` 컨테이너 안의 `breakground`다. 사이트 파일은 임시 디렉터리에 두고, `active.json`도 그 안의 파일이다.
- **운영 구조 재현(2026-12-08 추가).** 사이트 디렉터리는 작업 트리가 아니고, 그 git 디렉터리는 저장소의 bare 사본이다. 이미지 참조는 `.env`에만 두고 셸 환경에는 넣지 않는다. 파일, `.env` 이미지, `active.json`은 `scripts/release-state.sh`로만 바꾸고, 각 기록 시점마다 `check`로 넷을 대조한다. 기준선, 전환, 롤백, 재전환, 복구 뒤의 다섯 번 모두 `release state consistent`였다. 운영에서 본 두 상태도 재현했다. `.env`만 다른 이미지를 가리키게 하거나, `limit-db-roles.sql`을 지우면 `check`가 그 항목을 `MISMATCH`로 짚고 실패한다. 0단계의 정렬 명령으로 다시 일치한다. `a903fe5`에서 꺼낸 파일의 해시(`32587057…`, `37823575…`)는 운영에서 잰 값과 같다(2026-12-08, 검사 82개, 약 2분).
- **이전 상태.** 운영과 같은 `a903fe5` 파일(`compose.production.yml`, `Caddyfile`)과 이미지(frontend `sha256:7a3267d5…`, backend `sha256:41d4eb2f…`)다. 소유자 계정으로 V1–V11을 적용하고 `limit-db-roles.sql`로 역할을 나눴다.
- **후보.** 현재 작업 트리에서 빌드한 이미지 `breakdoze-candidate-{frontend,backend}:staging`이다. 릴리스 digest는 main 병합 뒤 `Release images`에서 나온다.
- **결과(전 단계 통과).**
  - 백업 → 백엔드: Flyway가 `Successfully applied 6 migrations ... v17`을 기록했다. 3단계 표의 확인이 모두 기대값이었고 헬스체크는 healthy였다.
  - Caddy: 파일 교체 뒤 실행 중인 gateway는 `/etc/caddy/Caddyfile`을 열지 못했다(Docker Desktop). 메모리의 설정으로는 계속 응답했다. `run --rm` 검증 뒤 다시 만들자 후보 해시와 같아졌다. 인증서는 유지됐다. 2026-12-07 기록은 이를 "이전 파일을 읽었다"고 잘못 적었다. 해시가 비어 있어 달랐던 것을 이전 파일로 해석했다.
  - HTTPS: 쿠키 플래그, 보안 헤더, 개발 로그인·actuator 404, CSRF 403, 카탈로그 7, 게스트 추첨과 소유권, 비눗방울, Google `redirect_uri`·PKCE S256, Apple 시작 404, V1 회귀가 모두 통과했다. Apple 콜백 POST는 설정이 없을 때 303이었다(5xx 아님).
  - 재시작: 게스트 여행이 이어졌고, 종료와 재추첨이 됐다.
  - 롤백: 이전 Caddyfile 해시, `/`가 302, V1 쓰기와 WebSocket 101, V2 404, Flyway 17 유지, V2 행 유지를 확인했다. `active.json`을 이전 기록으로 바꾸고 실행 이미지와 대조했다.
  - 재전환: 롤백 전 게스트 여행이 200이었고 대체 추첨이 됐다.
  - 장애 복구: 백업 뒤 쓴 여행 하나는 복원된 DB에서 404였다. 서비스 DB의 여행 수는 백업 시점과 같았고, 원본은 `breakground_before_restore`에 한 건 더 많은 채 남았다. 복원 DB에서 게스트 추첨과 V1 쓰기가 됐다.
- **브라우저.** `CUTOVER_BROWSER=1`이면 HTTPS 스택에서 `live-v2.spec.ts`의 production build 게스트 시나리오를 데스크톱과 모바일로 실행한다. 2026-12-08 최종 이미지 실행에서 6개 시나리오, 12건이 통과했다(검사 90개, 약 3분). 카탈로그를 바꾸는 시나리오와, 이 스택이 일부러 거부하는 개발 로그인이나 "로그인 제공자 없음"을 전제로 하는 세 시나리오는 제외하고 `scripts/ci-live.sh`에서 실행한다. 그 동작은 이 스택에서 curl 검사로 확인한다(개발 로그인 404, 제공자 `['google']`).

이 리허설은 운영 데이터 크기를 반영하지 않는다. 운영 백업 시간과 복원 시간은 1단계에서 직접 잰다.
