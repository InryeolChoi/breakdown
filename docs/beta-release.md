# 베타 이미지 릴리스와 운영 배포

## GitHub 검사

CI는 작업 브랜치와 main 대상으로 열린 PR, main 푸시에서 실행된다. PostgreSQL 17에 Spring 전체 테스트를 실행한다. 별도 일회용 DB에 동일 Spring 아티팩트를 띄우고 운영 시간과 무관하게 열리는 테스트 방을 준비한다. 기존 Node 계약 검사와 HTTP/WSS 연동 검사를 실행하고 Chromium 데스크톱·모바일에서 카페 진입과 메일비행기 배달을 확인한다. 테스트 보고서가 없거나 필수 테스트가 건너뛰어져도 실패한다. `Required CI`는 테스트·저장소 검사·두 이미지의 Critical 검사가 모두 성공해야 통과한다.

main 보호는 GitHub Actions의 `Required CI`를 필수로 지정한다. 최신 main을 기준으로 확인된 PR을 요구하고 관리자 우회, 강제 푸시, 브랜치 삭제를 막는다. 자동 머지를 활성화하기 전에 실제 PR에서 검사 이름과 발행 주체를 확인한다. 성능 수치와 5~10인 제품 실험 결과는 별도로 기록한다.

## 이미지 릴리스

main push의 CI가 성공한 경우에만 해당 SHA를 체크아웃한다. Linux amd64 프런트·백엔드 이미지를 빌드하고 Critical 이미지 검사를 통과한 뒤 GHCR에 게시한다. SHA 태그는 워크플로에서 덮어쓰지 않는다. 배포 입력은 `release.json`의 SHA와 두 `@sha256:` digest다. 이전 검증 릴리스는 비교용이며, 실제 롤백 대상은 운영자가 마지막으로 정상임을 확인한 서버의 배포 기록이다.

검증 작업은 읽기 전용 GitHub 토큰을 사용한다. 이미지 게시 작업에는 `packages: write`, 체크아웃에는 `contents: read`, 직전 릴리스 매니페스트 조회에는 `actions: read`를 사용한다. 외부 PR에서는 운영 비밀값이나 AWS 권한을 쓰지 않는다. 첫 GHCR 게시 후 패키지 공개 범위와 저장소 연결을 확인한다. 공개 이미지면 서버 pull에 레지스트리 비밀값이 필요 없다. 비공개이면 승인 후 운영 서버에 해당 패키지의 읽기 권한만 있는 자격 증명을 등록한다.

## Lightsail 자동 배포 흐름

GitHub Actions가 검증된 이미지와 릴리스 매니페스트를 게시한다. Lightsail의 systemd 타이머가 로컬 승인 파일이 가리키는 릴리스를 확인하고 배포 가능 시간에 앱 이미지 두 개만 교체한다. 서버에서 GitHub와 GHCR로 HTTPS 연결을 사용하므로 기존 SSH 허용 IP를 유지한다. GitHub에 AWS 배포 키나 운영 SSH 키를 등록할 필요가 없다.

베타는 승인된 운영 시험과 복구 연습이 끝날 때까지 수동 배포를 유지한다. 타이머 활성화 이후에도 운영자는 배포 대상 SHA·릴리스 실행 번호, 백업과 변경 창을 지정한다. 이미지 게시와 운영 배포 성공은 각각 기록한다.

## 승인된 시험 배포 한 번과 복구 훈련

1. 격리 환경에서 운영과 동일한 Compose·Caddy 구성을 준비한다. 호스트 아키텍처를 확인하고, 정상 버전과 시험 이미지의 digest를 기록한다. 백업을 별도 DB에 복원해 애플리케이션이 읽는지 확인한다.
2. 운영자가 승인한 변경 창에서 Asia/Seoul 운영 시간과 방 API를 확인한다. 다음 개장까지 시험·복구 시간을 확보하고 최신 DB 백업 상태와 사용 가능한 디스크를 확인한다. 운영 수동 배포와 미래 Pull 작업은 같은 서버 잠금을 사용한다.
3. Flyway 마이그레이션 파일 및 운영 DB 구성의 변화가 있는 릴리스는 중단한다. 자동 경로에서는 `SPRING_FLYWAY_ENABLED=false`로 운영 앱 기동 시 스키마 변경을 막고, Hibernate 스키마 검증이 실패하면 복구한다. 스키마·데이터 변경은 별도 승인 절차로 처리한다.
4. 정상 버전 두 digest와 Compose 설정을 기록한 뒤 `--no-deps`로 프런트와 백엔드만 교체한다. HTTPS 홈·방 목록·프록시 경로·쿠키 및 컨테이너 상태를 확인한다. 운영 방이 닫혀 있는 동안의 WSS는 정상적인 거절까지 확인할 수 있다. 채팅 왕복은 격리 환경 또는 승인된 운영 방에서 검증한다.
5. 시험용 검증 실패를 한 번 유도해 이전 두 digest로 복구하고 같은 점검을 반복한다. 시험 단계에서 DB는 제자리 복원하지 않는다. 승인자, 시각, 배포·복구 SHA, digest 및 결과를 비밀값과 채팅 내용 없이 남긴다.
6. 운영자가 시험 결과와 수동 배포 충돌 여부를 검토한 뒤 자동 실행 활성화를 별도로 승인한다.

## 로컬 복구 리허설

Docker Desktop에서 현재 후보와 이전 정상 프런트·백엔드 이미지가 로컬에 있을 때 실행한다.

```sh
bash scripts/rehearse-beta-recovery.sh FRONTEND BACKEND PREVIOUS_FRONTEND PREVIOUS_BACKEND
```

별도 Compose 프로젝트, 루프백 포트와 자체 테스트 인증서를 사용한다. 포트가 사용 중이면 `REHEARSAL_HTTP_PORT`와 `REHEARSAL_HTTPS_PORT`를 지정한다. 테스트 DB를 별도 DB에 복원한 뒤 방과 Flyway 이력 수를 대조한다. 앱 이미지를 이전 이미지로 바꿔 두 컨테이너의 이미지 ID와 HTTPS 응답을 확인하고 PostgreSQL 컨테이너가 유지됐는지 확인한다. 생성한 테스트 프로젝트와 볼륨은 종료 시 정리된다.

운영의 실제 TLS, 접근 제어, SSH 제한 및 승인된 시험 배포는 BG-01과 BG-06에서 별도로 기록한다. 로컬 리허설의 성공 여부를 운영 배포 승인으로 사용하지 않는다.

## 승인된 릴리스 Pull 도구

`scripts/deploy-approved-release.py`는 Lightsail 쪽에서 실행한다. Actions의 기존 Release images가 입력을 만들고 서버는 승인한 실행 하나만 조회한다. GitHub의 성공한 Release images 실행과 그 매니페스트가 가리키는 동일 SHA의 성공한 main push CI를 확인한다. Images 두 개는 GHCR digest로 받는다. 서버에 SSH로 들어오는 새 경로는 필요 없다.

운영 시험 전 호스트에서 준비할 항목은 다음과 같다.

- Docker Compose, Python 3.11 이상, PostgreSQL 17 아카이브를 읽을 수 있는 `pg_restore`, Git, GitHub CLI를 준비한다. `breakground-deploy` 계정이 신뢰된 Compose 체크아웃과 백업에 접근하고 로컬 Docker를 사용할 수 있게 한다. Docker 접근 권한을 운영자 권한으로 취급한다.
- GitHub 조회에는 이 저장소의 Actions 읽기 권한을 사용한다. 비공개 GHCR 이미지 인증은 해당 계정의 Docker 설정에 별도로 준비한다. 자격 증명은 Git에 저장하지 않는다. Git 체크아웃의 fetch 인증이 필요한 경우 읽기 권한만 제공한다.
- 로컬에서 검증한 스크립트를 `/opt/breakground-deploy/deploy-approved-release.py`에 설치한다. `/etc/breakground-release.env`에 `BREAKGROUND_PROJECT_DIR`, `BREAKGROUND_ORIGIN`과 필요 시 읽기 전용 GitHub 자격 증명을 설정한다. Compose 체크아웃의 운영 `.env`와 기존 프로젝트 이름을 유지한다. 로컬 수동 실행용 systemd 서비스도 함께 제공한다.
- `/var/lib/breakground-release/active.json`에는 실제 동작 중이라고 확인한 `sha`와 `images.frontend`, `images.backend`를 저장한다. 첫 기준선은 운영 컨테이너와 같은 로컬 이미지 ID 또는 GHCR digest를 사용할 수 있다. 게시 기록의 이전 SHA는 실제 운영 기준선으로 사용하지 않는다.
- 승인할 때는 동일 상태 디렉터리에 `approval.json`을 원자적으로 저장한다. 키는 `sha`, `release_run`, `backup_file`, `backup_sha256`, `window_starts_at`, `window_ends_at`이다. `backup_file`은 이전 24시간 이내의 실제 로컬 PostgreSQL custom-format 백업 절대 경로이며 `backup_sha256`에 그 파일의 SHA-256을 적는다. 두 시각은 오프셋을 포함한 ISO 8601로 쓰고, 종료는 다음 방 개장 전으로 잡는다.

운영자의 승인 후 서비스만 한 번 실행하고 `journalctl -u breakground-release.service`로 확인한다. 승인 창이 3분 미만 남았거나 방 API에 열린 방이 있으면 교체를 거절한다. Flyway 경로, Spring 기본 설정, 운영 Compose, Caddy 설정 또는 운영 SQL이 달라진 SHA는 수동 경로로 보낸다. 앱 이미지 두 개만 교체하며 Flyway를 끈다. HTTPS 홈과 방 API, 앱 이미지 ID, PostgreSQL과 Caddy의 컨테이너 ID를 점검한다.

후보 점검이 실패하면 로컬에 남아 있는 이전 이미지로 복구하고 `failed.json`에 실패한 SHA를 남긴다. 같은 SHA를 다시 승인하려면 원인을 보고 이 파일을 정리한다. 프로세스가 중단되었거나 복구도 실패했으면 `pending.json`이 남고 다음 실행은 중단한다. 운영자가 기록된 이전 이미지 ID와 현재 컨테이너를 확인하고 공유 잠금 아래 수동 복구한 후에만 상태 파일을 정리한다. 수동 Compose 작업도 같은 `deploy.lock`을 사용하고 현재 이미지 참조와 Flyway 설정을 명시한다. Docker가 이전 이미지들을 정리하기 전에 복구 가능 여부를 확인한다.

## Lightsail 타이머 설치와 활성화

1. 운영 적용 승인 후 검증한 SHA에서 `deploy/systemd/breakground-release.service`와 `deploy/systemd/breakground-release.timer`를 `/etc/systemd/system/`에 설치한다. 서비스 파일의 사용자·프로젝트 경로·상태 디렉터리와 읽기 권한을 확인한 뒤 `systemctl daemon-reload`를 실행한다.
2. 최신 main의 성공한 Release images 실행 번호와 SHA를 확인하고, 호스트의 `approval.json`에 백업과 변경 창을 함께 기록한다.
3. 첫 시험은 타이머를 끈 상태에서 `sudo systemctl start breakground-release.service`로 진행한다. `journalctl -u breakground-release.service`, `active.json` 및 실제 HTTPS·컨테이너 상태를 확인하고 복구 연습을 한다.
4. 타이머 활성화 승인 후 `sudo systemctl enable --now breakground-release.timer`를 실행한다. 타이머는 1분마다 서비스를 시작한다. 승인 파일이 없거나 이미 배포한 SHA이거나 변경 창 밖이면 배포하지 않는다. 열린 방이 있으면 다음 검사까지 미룬다. 만료된 승인에는 새 변경 창을 기록한다. `systemctl list-timers breakground-release.timer`와 서비스 로그로 다음 검사와 결과를 확인한다.
5. 자동 검사를 중단하려면 `sudo systemctl disable --now breakground-release.timer`를 실행한다. 진행 중인 서비스는 현재 작업을 마치도록 두고 로그와 공유 잠금을 확인한 뒤 수동 작업을 시작한다.
