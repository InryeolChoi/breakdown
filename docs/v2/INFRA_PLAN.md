# V2 Lightsail 인프라 및 전환 계획

Lightsail 인스턴스, Docker Compose, Caddy, PostgreSQL, GitHub Actions, GHCR와 SSH 경로를 사용한다. 3D 렌더링은 브라우저가 담당한다. 초기 계획은 기존 인스턴스의 디스크와 전송량으로 검증하며 GPU, CDN 및 오브젝트 스토리지 도입은 측정 뒤 별도로 검토한다.

## 저장소에서 확인한 구성

| 영역 | 현재 구성 |
| --- | --- |
| 컨테이너 | 운영 Compose의 서비스는 `gateway`, `frontend`, `backend`, `postgres`다. Caddy만 호스트 HTTP·HTTPS 포트를 연다. Spring은 Java 21 멀티스테이지 이미지의 비루트 런타임이며, 프런트는 Next.js와 Node 24 비루트 런타임이다. PostgreSQL 17은 내부 DB 네트워크와 `postgres_data` 볼륨을 사용한다. 개발 Compose는 PostgreSQL만 루프백에 노출한다. |
| HTTPS 및 라우팅 | Caddy는 `BREAKGROUND_SITE`의 기존 운영 호스트와 `BREAKGROUND_PUBLIC_SITE` 기본값 `breakdoze.com`을 구성한다. 인증서·설정 볼륨은 `caddy_data`와 `caddy_config`다. `/`는 `/minimal`로 302 리다이렉트한다. `handle_path /api/*`는 접두사를 제거하고 익명·방·채팅·신고 경로만 허용하며 본문을 16KB로 제한한다. `/ws/rooms/*`는 Spring으로, 나머지는 Next.js로 보낸다. |
| 설정과 비밀 | Compose는 `BREAKGROUND_DB_PASSWORD` 및 선택적인 앱·Flyway 사용자와 비밀번호를 조합해 데이터소스와 Flyway 자격 증명을 주입한다. 역할 분리용 SQL은 저장소에 있으며 실제 운영 적용은 확인 대상이다. GitHub production 환경의 `LIGHTSAIL_HOST` 변수 및 `LIGHTSAIL_SSH_KEY`, `LIGHTSAIL_KNOWN_HOSTS` Secret의 이름만 확인했다. |
| CI와 이미지 | CI 성공한 main push를 대상으로 Release 워크플로가 Linux amd64 프런트·백엔드 이미지를 빌드하고 Critical 스캔 후 GHCR로 게시한다. 배포용 `release.json`에 Git SHA와 고정 digest 두 개를 기록한다. |
| SSH 배포 | Actions의 수동 실행과 변수 조건부 자동 트리거가 같은 배포 작업을 호출한다. Actions에서 릴리스 매니페스트와 CI를 대조하고 host key를 검증해 SSH 고정 명령에 전달한다. 서버는 main 계보·이미지 revision·공유 잠금·최근 백업을 검사하고, 열린 방이 없을 때 Flyway를 끈 채 앱 이미지만 교체한다. DB·앱 기본 설정·Compose·Caddy·운영 SQL 변경은 수동 실행 버튼을 눌러도 서버 스크립트가 거부한다. |
| 헬스와 복구 | PostgreSQL에 `pg_isready`가 있다. 앱의 Compose readiness나 전용 Actuator 경로는 없다. 현재 스크립트는 `/minimal`, `/api/rooms`, 이미지 ID, DB·게이트웨이 컨테이너 ID를 확인한다. 실패하면 이전 이미지로 돌아가며 중단된 교체 기록은 운영자가 확인한다. |
| 백업 | 서버 스크립트는 지정된 절대 경로에 24시간 이내의 백업이 있는지 확인하고 `pg_restore --list`로 목록을 읽는다. 격리 복구 리허설 스크립트가 별도 DB 복원과 이미지 복귀를 점검한다. 목록 확인과 실제 복원 성공은 별개의 검증이다. |

근거는 운영 선언과 배포 구현에 있다. [운영 Compose](../../compose.production.yml) · [Caddy 설정](../../deploy/Caddyfile) · [백엔드 Dockerfile](../../Dockerfile) · [프런트 Dockerfile](../../frontend/Dockerfile) · [CI](../../.github/workflows/ci.yml) · [릴리스](../../.github/workflows/release.yml) · [배포 워크플로](../../.github/workflows/deploy-lightsail.yml) · [SSH 스크립트](../../scripts/deploy-lightsail-ssh.sh) · [서버 배포 스크립트](../../scripts/deploy-verified-release.py) · [복구 리허설](../../scripts/rehearse-beta-recovery.sh)

2026-12-02 운영 기록에는 기존 IP HTTPS와 첫 자동 배포 성공 이력, 이후 `LIGHTSAIL_AUTO_DEPLOY=false` 전환 재확인, 새 도메인의 공개 TLS 적용·검증 대기가 남아 있다. 이번 공개 웹 조회에서도 `breakdoze.com`의 HTTPS 상태를 확인하지 못했다. 운영 AWS·GitHub 설정과 SSH 호스트에는 접근하지 않았으므로 현재 TLS, 배포 SHA, Secret, 자동 배포 변수, 인스턴스 사양·리전, 실제 백업 주기·보존·복구 상태는 미검증이다. [2026-12-02 기록](../devlog/261202.md) · [V1 운영 절차](../beta-release.md)

## V2 백엔드 운영 설정 (2026-12-06 구현 반영)

- 환경 변수: `BREAKDOZE_PUBLIC_URL`(운영 `https://breakdoze.com`), `BREAKDOZE_OAUTH_GOOGLE_CLIENT_ID`/`_SECRET`, `BREAKDOZE_OAUTH_APPLE_CLIENT_ID`/`_TEAM_ID`/`_KEY_ID`/`_PRIVATE_KEY`. 현재 `compose.production.yml`은 이 값을 backend에 전달하지 않으므로 전환 작업에서 추가한다. `BREAKDOZE_DEV_LOGIN_ENABLED`는 운영에서 설정하지 않는다(HTTPS 공개 주소이면 켜도 기동이 거부된다).
- Caddy `/api/*` 허용 목록에 V2 경로와 `PATCH`·`DELETE`를 추가한다. 경로 목록은 [API 계약 9절](API_CONTRACT.md#9-배포-연동-운영-적용-전-필요-이번-작업-범위-밖)이다. OAuth 콜백도 `/api` 아래라 Caddy의 접두사 제거 규칙을 그대로 쓴다.
- 로그인 세션은 백엔드 메모리에 있으므로 백엔드 컨테이너 교체 때 회원이 다시 로그인한다. `-Xmx384m`에서 세션 수가 문제가 되는지는 운영 지표로 확인한다.

## V2 라우팅과 readiness

이 절부터는 Phase 1과 API 합의 이후 검증할 구성 초안이다. [작업 재개 절차](BACKEND_HANDOFF.md#작업-재개-절차)

- Caddy에서 `/`를 공항 진입으로 연결하고 V2 API 허용 목록을 메서드·경로 계약에 맞춘다. `/api` 제거 규칙을 개발 프록시에도 맞춘다. V1 라우트와 WebSocket은 복구 번들에 포함하고 공개 유지 기간은 전환 시 정한다. V2 인증 필터 범위는 신규 내부 API와 에셋 인가 경로로 제한한다. `DELETE`와 CSRF 헤더, HTTPS 전달 헤더 및 쿠키를 격리 환경에서 검증한다.
- readiness 후보는 Spring 기동 완료, DB 앱 역할의 실제 조회, 필요한 Flyway 버전 및 새 기본·꽝 카탈로그를 검사한다. 내부 점검 경로는 상세 상태와 비밀을 외부에 노출하지 않는다. 외부 스모크는 공식 HTTPS의 공항, 공개 목적지, 회원 알림과 권한 차단, 공개 에셋, 인증 후 회원 에셋을 검사한다. 컨테이너가 떠 있는 상태와 기능 준비 완료를 구분한다.
- 장애와 사용량 확인에는 롤 상태 코드, API 지연, 에셋 경로별 응답 바이트, Caddy 5xx, DB·백업·이미지 디스크 사용량을 본다. 쿠키, 토큰, 주소가 담긴 계정 경로의 쿼리, 신고 본문을 수집하지 않는다.

## 3D 파일 제공

공항, 공개 목적지, 꽝 공간의 에셋은 해시가 들어간 파일명으로 프런트의 공개 경로에 배포하는 안이다. 첫 진입은 공항과 공용 코드만 불러온다. 주사위 결과에 맞는 씬의 GLB, 텍스처, 애니메이션과 음원을 지연 로딩한다. 캐시 수명이 긴 파일은 내용이 바뀌면 URL을 바꾸고, 파일을 가리키는 HTML과 목록은 짧은 재검증 정책을 쓴다.

회원 에셋은 Next `public/`, 빌드 산출물 및 공개 GHCR 이미지에서 제외한다. 승인된 SSH 운영 경로로 체크섬을 확인한 버전별 번들을 기존 호스트에 설치하고, Caddy에 별도 읽기 전용 경로로 마운트하는 안을 제안한다. 권한이 맞는 서버 경로에서만 번들에 접근하도록 하고 릴리스 SHA와 에셋 버전을 같이 기록한다.

1. `/assets/member/{slug}/{version}/...`에 대한 GET, HEAD, Range 요청은 Caddy가 Spring 내부 인가 엔드포인트로 확인한 뒤 파일을 제공한다. 인가 서비스는 쿠키, 정규화된 원 요청 경로와 현재 여행지 권한을 검사한다. 인가 엔드포인트는 외부에서 바로 호출할 수 없게 두고 인가 실패나 백엔드 장애에서는 제공을 중단한다.
2. glTF 외부 텍스처, 오디오와 애니메이션도 동일한 보호 경로를 사용한다. 경로 탈출, 공개 URL 우회, 세션 만료, 잘못된 slug·버전, 파일 없음과 Range 요청을 점검한다. 회원용은 `Cache-Control: private, no-store`로 시작한다. 브라우저에 전달된 파일은 사용자가 복제할 수 있다.
3. GLB는 `model/gltf-binary`, glTF는 `model/gltf+json`으로 제공하며 텍스처와 음원은 확장자별 MIME 응답을 확인한다. 실제 브라우저의 요청으로 `Content-Type`, Range의 `206`, 캐시 재사용과 전송량을 확인한다. 공개 파일과 멤버 파일의 헤더를 따로 검증한다. [Caddy 인가 위임](https://caddyserver.com/docs/caddyfile/directives/forward_auth) · [Caddy 정적 파일](https://caddyserver.com/docs/caddyfile/directives/file_server) · [IANA 미디어 유형](https://www.iana.org/assignments/media-types)

## 전송량과 디스크 산정

- 월 에셋 송신량은 `Σ(장소별 요청 수 × 요청당 실제 전송 바이트)`로 산정한다. 첫 방문·재방문 캐시 적중, 중도 이탈, Range 및 재전송을 따로 측정하고 HTML·JS·API 기본 트래픽을 더한다. 운영 청구는 실제 번들 허용량과 지역 요금으로 확인한다. AWS 문서 기준 수신과 송신이 포함량에 반영되며 초과 요금에는 과금 대상 송신이 적용된다. [Lightsail 전송량 규칙](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-data-transfer-allowance.html)
- 디스크는 현재·직전 앱 이미지 및 에셋 버전, 풀·압축 해제 중 임시 공간, DB와 WAL, 백업과 로그를 합산해 가장 큰 순간을 본다. 앱과 에셋 롤백 사본을 지우기 전에 복구 기간을 확인한다. V2 번들의 크기, 방문 횟수, 모바일 다운로드 시간과 현재 Lightsail 여유 공간 수치가 아직 없어 월 비용과 처리량은 미산정이다.

## 첫 수동 전환과 롤백

1. 합의한 커밋의 CI와 GHCR digest를 검증한다. 운영 적용이 승인되면 실제 V1 SHA, 프런트·백엔드 digest, Caddy·Compose 버전, 볼륨과 마지막 정상 상태를 기록한다. 자동 배포 변수의 실제 값과 공식 도메인 인증서를 읽기 전용으로 대조한다.
2. 승인된 범위에서 `pg_dump` custom-format 백업을 생성하고 접근 제한과 보존 기간을 설정한다. 격리 PostgreSQL 17에서 실제 복원, Flyway 이력·핵심 제약·대표 데이터 및 앱 역할 조회를 확인한다. 복원본에 V2 마이그레이션을 적용하고 같은 DB에 V1 앱을 Flyway 비활성으로 붙여 복귀를 검증한다. 운영 DB 복구 시점과 데이터 유실 허용 범위는 실제 백업·복원 시간으로 정한다.
3. 첫 V1 전환에는 열린 방이 없는 작업 시간을 제안한다. 이후 V2 릴리스에서는 예정된 작업 시간에 새 여행 생성만 일시 중지하고 기존 조회·종료를 한동안 허용하는 운영안을 검토한다. 최근 시작한 미종료 세션 수는 참고값이다. 종료 이벤트의 누락을 고려해 합의한 최대 대기 시간을 둔다.
4. 운영자 SSH와 공유 배포 잠금 아래 후보 이미지와 에셋을 미리 준비한다. 전진 마이그레이션을 한 번 수행하고 앱 서비스를 교체한다. Caddy 후보를 검증하고 전환하며 PostgreSQL 볼륨과 Caddy 인증서 볼륨을 보존한다. 준비 확인 후 HTTPS 스모크를 통과했을 때만 활성 릴리스 기록을 갱신한다. V1 검사기를 V2에 그대로 사용하면 공항과 신규 API의 준비 상태를 판정할 수 없다.
5. 단일 백엔드 컨테이너 교체 중 기존 업스트림이 종료되고 새 앱이 뜨기 전까지 `502`가 발생할 수 있다. 첫 회원 에셋 마운트 추가로 Caddy 컨테이너까지 교체할 경우 HTTPS 연결 중단도 측정한다. 작업 시간과 재로그인 가능성을 공유하고, 필요하면 Caddy가 짧은 유지보수 응답과 재시도 안내를 제공하는 안을 검증한다. 예상 중단 시간은 격리 리허설에서 교체 시작부터 정상 HTTPS 응답까지 실측 후 제시한다.
6. 검증 실패 시 이전 프런트·백엔드 digest와 Caddy·Compose 및 에셋 버전을 복구한다. 이전 백엔드는 운영에서 실행 중이던 V1 이미지이며 같은 볼륨으로 기동하고 V2 추가 테이블과 쓰기 기록은 유지한다. Flyway를 끄는 것은 스키마 롤백이 아니며, V16 이후에는 구형 HTTP V2 백엔드(`f583ba9`)로 되돌릴 수 없다. [롤백 계획](RELEASE_READINESS.md#롤백-계획) DB 손상이나 데이터 복원이 필요한 경우에만 승인된 백업 복구 절차를 사용하고, 시점 이후 쓰기 손실을 확인한다. 실패나 중단 시 실제 컨테이너·볼륨과 릴리스 기록을 대조한 뒤 새 배포를 재개한다.
