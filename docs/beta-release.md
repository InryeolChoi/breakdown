# 베타 이미지 릴리스와 운영 배포

## GitHub 검사

CI는 작업 브랜치(`codex/**`, `v2/**`)와 main 대상으로 열린 PR, main 푸시에서 실행된다. 검증은 두 환경으로 나뉜다. **Mock 검증**(`scripts/ci-frontend-mock.sh`)은 `NEXT_PUBLIC_TRAVEL_API=mock`으로 타입 검사, Node 단위 테스트, Mock 프로덕션 빌드의 `production-travel.spec.ts`(공항에서 꾸이년 또는 내 방으로 이동한 뒤 복귀)를 실행한다. **실제 API 통합 검증**(`scripts/ci-live.sh`)은 출시 전 필수 기준이다. PostgreSQL 17에 Spring 전체 테스트를 실행한 뒤, 별도 일회용 `*_it` DB에 Flyway로 V1–V15를 적용하고 동일 Spring 아티팩트를 띄운다. 이 백엔드만 시험용으로 개발 로그인을 켜고 결항 확률을 1/2로 두며 요청 한도를 넓힌다. 운영 시간과 무관하게 열리는 테스트 방을 준비한다. `NEXT_PUBLIC_TRAVEL_API=http` 프로덕션 빌드에서 기존 Node 계약 검사와 HTTP/WSS 연동 검사, Chromium 데스크톱·모바일의 카페 진입과 메일비행기 배달, `live-v2.spec.ts`의 비회원·오류 시나리오를 실행한다. 회원 시나리오는 같은 백엔드에 붙인 http 개발 서버(개발 로그인 포함)에서 실행한다. 개발 전용 여행지와 조작 검사는 개발 서버에서 별도로 실행한다. 테스트 보고서가 없거나 필수 테스트가 건너뛰어져도 실패한다. `Required CI`는 Mock 검증·실제 API 검증·저장소 검사·두 이미지의 Critical 검사가 모두 성공해야 통과한다.

main 보호는 GitHub Actions의 `Required CI`를 필수로 지정한다. 최신 main을 기준으로 확인된 PR을 요구하고 관리자 우회, 강제 푸시, 브랜치 삭제를 막는다. 자동 머지를 활성화하기 전에 실제 PR에서 검사 이름과 발행 주체를 확인한다. 성능 수치와 5~10인 제품 실험 결과는 별도로 기록한다.

## 이미지 릴리스

main push의 CI가 성공한 경우에만 해당 SHA를 체크아웃한다. Linux amd64 프런트·백엔드 이미지를 빌드하고 Critical 이미지 검사를 통과한 뒤 GHCR에 게시한다. SHA 태그는 워크플로에서 덮어쓰지 않는다. 배포 입력은 `release.json`의 SHA와 두 `@sha256:` digest다. 이전 검증 릴리스는 비교용이며, 실제 롤백 대상은 운영자가 마지막으로 정상임을 확인한 서버의 배포 기록이다.

검증 작업은 읽기 전용 GitHub 토큰을 사용한다. 이미지 게시 작업에는 `packages: write`, 체크아웃에는 `contents: read`, 직전 릴리스 매니페스트 조회에는 `actions: read`를 사용한다. 외부 PR에서는 운영 비밀값이나 AWS 권한을 쓰지 않는다. 첫 GHCR 게시 후 패키지 공개 범위와 저장소 연결을 확인한다. 공개 이미지면 서버 pull에 레지스트리 비밀값이 필요 없다. 비공개이면 승인 후 운영 서버에 해당 패키지의 읽기 권한만 있는 자격 증명을 등록한다.

## Lightsail 자동 배포 흐름

`main`의 CI → `Release images`에서 GHCR 게시 → `Deploy to Lightsail`에서 전용 계정으로 직접 SSH 접속 → 앱 이미지 교체 및 HTTPS 점검.

배포 워크플로는 게시가 성공한 뒤 실행한다. 러너가 기본 `GITHUB_TOKEN`의 `actions: read`로 `release.json`을 읽고, 파일의 SHA와 같은 main push CI가 성공했는지 대조한다. 검증된 JSON만 기존 SSH 고정 명령의 표준 입력으로 전달한다. Lightsail은 루트 소유 설정에 따라 공개 Git 이력과 GHCR에 접근하며, Actions 아티팩트를 내려받는 PAT는 보관하지 않는다. GitHub의 배포 동시 실행 제한과 호스트의 공유 잠금이 교체 작업을 보호한다.

CI 성공과 아티팩트 출처는 Actions를 신뢰한다. 배포 워크플로 또는 SSH 개인키가 탈취되면 서버가 제공받은 JSON의 CI 성공을 독립적으로 입증할 수 없다. 서버는 전달된 SHA가 공개 main에 속하고 현재 버전의 후속인지, 허용된 저장소의 두 이미지 digest가 고정됐는지, 각 이미지의 OCI revision이 SHA와 일치하는지 확인한다. 이미지 라벨은 CI 서명이나 게시 권한 탈취에 대한 방어가 아니다. 보호된 main, production 환경의 main 제한과 고정 SSH 명령이 배포 권한의 경계다.

신선한 PostgreSQL 백업이 없거나 방이 열려 있으면 교체를 시작하지 않는다. 이 경우 조건을 해결한 뒤 배포 실행을 다시 실행한다. Flyway 경로, Spring 기본 설정, 운영 Compose, Caddy 또는 운영 SQL이 달라진 버전은 수동 경로로 배포한다. 자동 경로는 Flyway를 끄고 프런트·백엔드만 교체한다.

## 로컬 복구 리허설

Docker Desktop에서 현재 후보와 이전 정상 프런트·백엔드 이미지가 로컬에 있을 때 실행한다.

```sh
bash scripts/rehearse-beta-recovery.sh FRONTEND BACKEND PREVIOUS_FRONTEND PREVIOUS_BACKEND
```

별도 Compose 프로젝트, 루프백 포트와 자체 테스트 인증서를 사용한다. 포트가 사용 중이면 `REHEARSAL_HTTP_PORT`와 `REHEARSAL_HTTPS_PORT`를 지정한다. 테스트 DB를 별도 DB에 복원한 뒤 방과 Flyway 이력 수를 대조한다. 앱 이미지를 이전 이미지로 바꿔 두 컨테이너의 이미지 ID와 HTTPS 응답을 확인하고 PostgreSQL 컨테이너가 유지됐는지 확인한다. 생성한 테스트 프로젝트와 볼륨은 종료 시 정리된다.

운영의 실제 TLS, 접근 제어, SSH 제한 및 승인된 시험 배포는 BG-01과 BG-06에서 별도로 기록한다. 로컬 리허설의 성공 여부를 운영 배포 승인으로 사용하지 않는다.

## 운영 승인 후 한 번 설정할 항목

### Lightsail

1. 전용 키 쌍을 발급하고 `breakground-deploy` 계정을 만든다. 기존 운영자 키와 접속 경로는 검증 중에 유지한다. [SSH 서버 설정 예시](../deploy/ssh/sshd_config.example)를 적용하고 `sshd -t`, `sshd -T -C user=breakground-deploy,host=localhost,addr=127.0.0.1`로 실제 설정을 점검한다. `PermitRootLogin no`, `PasswordAuthentication no`, `KbdInteractiveAuthentication no`를 확인한 뒤 재로드한다.
2. 전용 공개키를 root 소유 `/etc/ssh/authorized_keys/breakground-deploy`에 `restrict` 옵션과 함께 설치한다. SSH는 이 계정을 고정 명령으로 연결하며 터미널·포워딩을 막는다. 계정을 `docker`나 관리자 그룹에 넣지 않는다. [sudoers 예시](../deploy/ssh/sudoers.example)를 설치하고 `visudo -cf`로 검사한다. 허용되는 sudo는 인수 없이 배포 프로그램을 실행하는 한 가지 명령이다.
3. 검증한 `scripts/deploy-verified-release.py`를 root 소유, 배포 계정 쓰기 금지인 `/usr/local/libexec/breakground-deploy-release`에 실행 가능하게 설치한다. 배포 프로그램이 읽는 Compose 체크아웃, `.env`, 설정과 상태 디렉터리는 운영자만 변경할 수 있게 한다. root 배포 프로그램에는 Docker Compose, Python 3.11 이상, PostgreSQL 17 아카이브를 읽는 `pg_restore`, Git을 준비한다. 현재 공개 GHCR 이미지는 익명으로 내려받는다.
4. root 소유 `/etc/breakground-release.json`에 `project_dir`, `origin`, `backup_file`을 기록한다. 프로젝트 경로는 현재 운영 Compose의 절대 경로이고 `origin`은 운영 HTTPS 주소다. `backup_file`에는 root나 신뢰된 백업 작업만 갱신할 수 있는 PostgreSQL custom-format 백업의 절대 경로를 지정한다. 프로그램은 24시간 이내에 생성된 백업인지 확인하고 `pg_restore --list`로 읽어 본다. 백업 작업은 완성된 파일만 해당 경로에 원자적으로 교체한다.
5. root 소유 `/var/lib/breakground-release/active.json`에 현재 운영 컨테이너에서 확인한 `sha`와 `images.frontend`, `images.backend`를 기록한다. 두 이미지는 실제 실행과 같은 로컬 이미지 ID 또는 GHCR digest를 사용한다.
6. GitHub 러너에서 TCP 22로 접속할 수 있는지 검증한다. 표준 호스티드 러너의 출발지 IP는 고정되어 있지 않으므로 Lightsail 방화벽 변경 범위는 운영 승인에 포함한다. [GitHub 호스티드 러너 IP 안내](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#ip-addresses)

### GitHub production 환경

- 배포 대상 브랜치를 `main`으로 제한한다. 환경의 `LIGHTSAIL_HOST` 변수는 호스트 이름 또는 IPv4 주소다.
- `LIGHTSAIL_SSH_KEY` Secret에 배포 전용 개인키를 넣는다. `LIGHTSAIL_KNOWN_HOSTS` Secret에는 신뢰된 운영 콘솔이나 기존 SSH 세션에서 대조한 호스트 공개키의 `known_hosts` 줄을 넣는다. 서버 인증은 이 키를 기준으로 하며, Actions가 미확인 키를 받아들이면 안 된다.
- 자동 시작 스위치 `LIGHTSAIL_AUTO_DEPLOY`는 저장소 변수다. 첫 시험이 끝날 때까지 비워 둔다.

### 시험과 활성화

기존 서버의 배포 실행 파일이 릴리스 번호를 받는 버전이면, 먼저 이 문서의 `deploy-verified-release.py`를 고정 명령 경로에 설치한다. SSH 설정과 키는 기존 값을 사용한다.

채팅방이 닫힌 승인된 시간에 `main`에서 **Deploy to Lightsail**을 수동 실행해 성공한 **Release images** 실행 번호를 입력한다. Actions 로그, `active.json`, 실제 HTTPS·컨테이너 상태와 이전 이미지 복구 경로를 확인한다. 운영 시험과 복구 결과를 검토한 뒤 `LIGHTSAIL_AUTO_DEPLOY=true`로 바꾸면 다음 성공한 릴리스부터 자동 배포한다.

후보의 HTTPS, 방 API, 이미지 ID 또는 보호 대상 컨테이너 ID 점검이 실패하면 이전 이미지로 복구한다. 같은 SHA를 다시 시도하려면 원인을 해결한 뒤 `failed.json`을 정리한다. 연결이 중단됐거나 복구에 실패해 `pending.json`이 남으면 다음 교체를 차단한다. 운영자는 공유 `deploy.lock` 아래 실제 컨테이너 상태를 확인한 뒤 복구한다. 이전 이미지는 롤백에 사용할 수 있도록 남겨 둔다.

## 히든라운지 공식 도메인 전환

Porkbun의 루트 도메인 A 레코드는 Host를 비우고 값에 운영 Lightsail 고정 IPv4를 넣는다. 공식 주소는 `https://breakdoze.com`이다. Caddy에서 이 호스트는 기존 IP 사이트와 같은 라우트를 사용하며 공개 인증서 발급·갱신과 HTTP 리다이렉트는 Caddy가 처리한다. 기존 IP 사이트는 배포 헬스 체크와 복구에 계속 사용한다.

운영 적용 전 공개 DNS가 고정 IPv4를 가리키는지, 해당하지 않는 AAAA 레코드가 없는지 확인한다. 자동 배포 스위치는 `false`로 설정한다. 방이 닫힌 시간에 운영자 경로와 공유 배포 잠금 아래 현재 Caddyfile, 활성 릴리스 SHA, 이미지 digest 및 PostgreSQL 백업을 확인한다. 이 변경은 Caddy 설정을 포함하므로 기존 수동 운영 절차로 적용한다.

기존 Caddyfile을 따로 보관하고 같은 Caddy 컨테이너에서 후보 구성을 검증한다. 기존 bind mount 파일의 내용을 갱신한 뒤 `caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`로 재로드한다. 새 도메인의 공개 HTTPS와 기존 IP 헬스 체크를 확인한 후, 검증된 프런트·백엔드 이미지를 기존 PostgreSQL 볼륨에 연결한다. Flyway를 끄고 앱 서비스만 교체한다.

PC와 모바일에서 HTTP 리다이렉트, 홈과 방 목록, 익명 쿠키 속성, WebSocket 입장과 메시지 왕복을 확인한다. 이전 IP에서 발급된 호스트 전용 익명 쿠키는 새 도메인으로 전달되지 않으므로 새 주소에서는 새 익명 세션이 시작된다.

검증에 실패하면 변경한 Caddyfile을 보관본으로 되돌려 재로드하고, 앱 이미지를 교체한 경우 이전 정상 이미지 digest로 앱 서비스만 복구한다. 기존 IP의 HTTPS와 PostgreSQL 컨테이너·볼륨 상태를 재확인한다.
