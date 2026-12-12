# Next

작업을 이어받을 때(Claude든 Codex든) 이 파일부터 확인한다.
자세한 논의/이유는 `docs/devlog/<날짜>.md`를 참고한다.

## 다음 시작 지점 (2026-12-13 자동 배포 켜짐)

운영은 `6d523ae`(자동 배포 경로로 시험 배포, `release state consistent`)다. 기록은 [261213.md](261213.md).

- 시험 성공: 백엔드 19.7초에 healthy, API 약 23초 중단, 데이터 그대로, `.env` 이미지 두 줄만 변경, `SPRING_FLYWAY_ENABLED=false`(설계대로, 다음 수동 배포 때 원래대로).
- **자동 배포 켜짐(사용자 최종 승인, 00:26 KST).** `LIGHTSAIL_AUTO_DEPLOY=true`. 이제 main 병합 → CI → Release images 성공 시 자동으로 배포된다. 배포마다 API 약 20초 중단과 로그인 세션 유실이 생기므로, 이용자가 많은 시간에는 main 병합 시점을 고른다. DB·설정 파일 변경(`MANUAL_PATHS`)은 자동 배포가 거부하고 수동 절차로 한다.
- **사고 후속.** 점검 출력에 `SPRING_FLYWAY_PASSWORD`가 노출됐다. 교체 여부와 시점은 사용자 결정(운영 DB 변경).

## 다음 시작 지점 (2026-12-12 자동 배포 시험 실패 → 대기 시간 수정 PR)

운영은 `4f7c539` 그대로다(`release state consistent`). 자동 배포 시험(`0d17bee`, 앱 코드 동일)이 건강 확인 대기(약 17초)가 V2 백엔드 시작(약 18초)보다 짧아 실패했고 이전 이미지로 되돌렸다. 기록은 [261211.md](261211.md)의 "자동 배포 시험 배포", 이후 조치는 [261212.md](261212.md).

- **정리 완료(사용자 승인).** 잠금 아래 상태 재확인 후 `pending.json`을 `pending.trial-0d17bee.20261211T155923Z.json`으로 보존하고, 스크립트가 복구 성공 때 남기는 `failed.json`(`0d17bee`)을 썼다. `0d17bee`는 다시 배포되지 않는다.
- **수정 PR(병합 전).** 건강 확인을 최대 120초까지 2초 간격으로 확인하고, 통과하면 바로 진행한다. 앱 컨테이너가 종료·재시작·`unhealthy`면 즉시 멈춘다. 신규 배포와 롤백이 같은 함수를 쓴다. 회귀 테스트 20개.
- **다음(각각 사용자 승인).** PR 병합 → 서버 배포 프로그램 재교체 → 새 커밋으로 시험 배포 → 검증 → 자동 배포 켜기 최종 승인.
- 서버 배포 프로그램은 지금 `0d17bee` 버전(17초 대기)이다. 이전 사본 `….bak-20261211T150630Z`.
- `LIGHTSAIL_AUTO_DEPLOY`는 `false`.

### 후속 과제: 로그인 세션 유실과 무중단 배포 (기록만, 이번에는 구현하지 않음)

- **로그인 세션.** Spring 세션이 백엔드 메모리에만 있어, 백엔드를 다시 만들거나 재시작하면 로그인해 있던 회원이 모두 로그아웃된다. 12-12 시험에서는 두 번 재시작해 실제로 일어났다. 방법 후보: 세션을 PostgreSQL에 두기(Spring Session JDBC, 새 테이블이라 DB 변경과 수동 배포 필요), 또는 서명된 쿠키 기반 인증.
- **중단 시간.** 지금 배포는 컨테이너를 교체하는 동안 API가 끊긴다(백엔드 시작 약 18초, 12-12 시험에서는 두 번 교체로 약 37초). 홍보로 이용자가 늘면 배포 때마다 오류가 보인다. 방법 후보: 새 백엔드를 옆에 띄워 건강해지면 Caddy가 넘기는 방식(blue-green), 메모리 2GB에서 두 백엔드가 함께 뜰 수 있는지 먼저 확인해야 한다.
- 세션을 먼저 바깥으로 빼야 무중단 배포에서도 로그인이 유지된다.

## 다음 시작 지점 (2026-12-11 시행일 배포)

운영은 `4f7c539`(PR #38: 처리방침·약관 시행일 2026-12-11)다. `release state consistent: 4f7c539…`. 자동 배포는 꺼져 있다. 기록은 [261211.md](261211.md)의 "시행일 2026-12-11".

- 이미지: frontend `ghcr.io/inryeolchoi/breakdoze-frontend@sha256:1b670433754a36084148ffdf3d82975a2ef648e51374efb5cb67d03eeaa5150a`, backend `ghcr.io/inryeolchoi/breakdoze-backend@sha256:d9520cfb245aaba63a5837b6c2ec3087a7165db89502f6cb27a0e83d44009258`. 롤백 대상(직전)은 `7d44581`(아래 절의 이미지). 배포 직전 백업 `breakground-20261211T132623Z.dump`.
- **남은 일(사용자가 저녁에 집에서):**
  1. ~~Google 브랜딩 → 브랜드 인증 → 앱 게시~~ **완료(12-11).** 브랜드 인증 통과, 앱이 프로덕션으로 게시됐고 테스트 사용자가 아닌 계정으로 로그인을 확인했다(사용자).
  2. 자동 배포 재개(아래 12-10 절 5번의 0–3). 서버의 `/usr/local/libexec/breakground-deploy-release`에 새 사본 설치가 0번이다.
- **가끔 실패하는 테스트.** `e2e/beta.spec.ts:308`(V1 신고 실패 후 재시도)이 문서만 바꾼 `3dfc3e9`의 push CI에서 한 번 실패했다. 재시도 제출 뒤 신고 창이 5초 안에 닫히지 않았다. 같은 코드가 앞뒤 실행 다섯 번에서는 통과했다. 테스트는 그대로 두고, 다시 나면 원인을 조사한다.
- **운영 SSH 도우미 주의.** Lightsail 접속 정보의 `hostKeys[].publicKey`는 알고리즘 없이 키만, `certKey`는 `ecdsa-sha2-nistp256-cert-v01@openssh.com …` 형식이다. 인증서는 받은 그대로 쓴다.

## 다음 시작 지점 (2026-12-11 링크 미리보기·파비콘 배포)

운영은 `7d44581`(PR #36: OG 이미지, 여행 파비콘)이다. `release state consistent: 7d44581…`. 자동 배포는 꺼져 있다. 기록은 [261211.md](261211.md).

- **이미지 이름이 바뀌었다.** 저장소 이름이 `breakdown` → `breakdoze`로 바뀌어 Release images가 `ghcr.io/inryeolchoi/breakdoze-{frontend,backend}`로 게시한다(공개 pull 가능 확인).
  - frontend `ghcr.io/inryeolchoi/breakdoze-frontend@sha256:f9cc132f4e6aaffeadb2e5825311abfe0ed58fb0016e52881766053391b4119c`
  - backend `ghcr.io/inryeolchoi/breakdoze-backend@sha256:3fad16ac6acfa8eec202907f2c2e84109f0192625cb9d7b798734be9a3afdcc5`
  - 롤백 대상(직전): `ba75dad`, frontend `…breakdown-frontend@sha256:373c3755…`, backend `…breakdown-backend@sha256:fa5e2304…`(전체 값은 아래 12-10 절).
- **저장소 이름 변경 정리(12-11 사용자 결정: 제안대로).**
  - 로컬 `origin`을 `https://github.com/InryeolChoi/breakdoze.git`으로 바꿨다(저장소 설정이라 메인 체크아웃에도 적용).
  - `scripts/deploy-verified-release.py`, `scripts/prepare-lightsail-release.py`의 `REPO`를 `InryeolChoi/breakdoze`로 고쳤다. **서버에 설치된 사본 `/usr/local/libexec/breakground-deploy-release`는 아직 옛 이름이다.** 자동 배포를 다시 켤 때 새 사본을 설치한다(아래 자동 배포 재개 0번).
- **CI의 Maven 429 대책(12-11).** 429는 백엔드 이미지 빌드(`./gradlew bootJar`가 캐시 없이 모든 jar를 받음)에서 났다. Dockerfile에 의존성만 받는 층(`downloadDependencies`)을 따로 두고, CI 이미지 빌드는 buildx + GitHub Actions 층 캐시(`scope=image-<service>`)를 읽고 쓴다. Release images는 main에서 CI가 쓴 캐시를 읽기만 한다. 로컬에서 의존성 층만으로 `bootJar --offline`이 네트워크 없이 성공함을 확인했다. 그래도 429가 나면 기존 규칙대로 원인 확인 후 한 번 재실행한다.
- **PR #37 병합(12-11, 사용자 승인).** main `7dac117`. PR CI의 Spring job이 Maven 429로 한 번 실패했다(`build.gradle`이 바뀌어 setup-java Gradle 캐시 키가 새로 생김). 로그로 확인하고 한 번 재실행해 통과. main CI, Release images 성공, 배포 워크플로 `skipped`. Release의 백엔드 `downloadDependencies` 층과 프런트 `npm ci` 층이 `CACHED`였다(Maven Central 호출 없음). 앱 코드는 `7d44581`과 같아서 운영 반영은 하지 않는다. 이미지: frontend `ghcr.io/inryeolchoi/breakdoze-frontend@sha256:87413afb312263db1c91871ddad06f22142b635be5b3ffaad0b69566f372e162`, backend `ghcr.io/inryeolchoi/breakdoze-backend@sha256:605a8475e747b241f97c6bc2ee9df222f2c4d92e35b8ec147ffd1855ce7426d9`.
- ~~배포 후 사용자 확인: 카카오 캐시 초기화, 카카오톡·디스코드·스레드·Fairy 미리보기~~ **완료(12-11, 사용자 확인).**

## 다음 시작 지점 (2026-12-10 V2 운영 전환 완료)

운영이 V2(`ba75dad`)로 바뀌었다. `active.json`, `.env`, 실행 중인 이미지, 릴리스 파일이 모두 `ba75dad`를 가리킨다(`release state consistent`). 첫 화면은 V2 공항이고, V1 채팅(`/minimal`, `/spatial`)과 메일 비행기는 주소로 그대로 열린다. 자동 배포는 꺼져 있다. 기록은 [261210.md](261210.md)의 "V2 운영 전환"에 있다.

- **롤백 대상**(전환 전 V1): frontend `ghcr.io/inryeolchoi/breakdown-frontend@sha256:7a3267d5d1b59776cef2bd3a14d63dd6bac2befac13a0b004148404a01a07afa`, backend `ghcr.io/inryeolchoi/breakdown-backend@sha256:41d4eb2fe4c58477f2445f9e7daf53ed196396636cb5df16e3019caa47453bed`, sha `a903fe5`. 전환 직전 백업은 `breakground-20261210T133256Z.dump`다(7일 보관). DB는 V17이라 이전 백엔드로 롤백할 때는 체크리스트의 롤백 절을 따른다.

남은 일(각각 사용자 결정):

1. 며칠 운영을 지켜본다: 메모리, 재시작 횟수, 04:00 정기 백업.
2. 공개일을 정하면 시행일(`effectiveDate`, 초안의 `【미정】`)을 넣고 같은 수동 절차로 다시 배포한다.
3. 그다음 Google 브랜딩 → 브랜드 인증 → 앱 게시(DECISION_BRIEF 4절 2–6번). Search Console 확인은 끝났다.
4. 결정됨(12-10): V1은 지금처럼 둔다(공항에 입구 없음, 주소로만). PR #30은 닫고 내용을 `v2/integration`으로 옮겼다(다음 main 병합에 포함).
5. **자동 배포 재개(12-11 결정한 순서).** 시행일 배포와 Google 공개까지는 끈 채로 수동 배포한다. 그 뒤 V2 수정을 시작하기 전에 다음을 끝내고 다시 켠다. 자세한 이유는 [261211.md](261211.md).
   0. ~~`REPO`를 새 저장소 이름으로 바꾼다.~~ 코드는 고쳤다(12-11). 서버의 `/usr/local/libexec/breakground-deploy-release`에 새 사본을 설치한다(root 소유, 배포 계정 쓰기 금지).
   1. ~~자동 배포가 `.env` 이미지 값과 `active.json`도 갱신~~ **코드 완료(12-11).** 실패하면 `.env`도 되돌린다. 테스트 14개.
   2. **결정(12-11): 열린 채팅방 조건을 없앤다.** 채팅 중인 사람은 교체 때 몇 초 끊길 수 있다.
   3. 격리 리허설 대신: 이 수정을 main에 병합하고 서버 사본을 설치한 뒤, 배포 워크플로를 수동 실행(`workflow_dispatch`, 변수와 무관)해 실제 자동 배포 경로로 한 번 배포하고 `release-state.sh check`가 일치하는지 본다. 바뀐 것이 스크립트뿐이라 앱 코드는 같다. 그다음 `LIGHTSAIL_AUTO_DEPLOY=true`(사용자 승인).
   - 그 전에 급한 코드 수정이 생기면 체크리스트의 짧은 수동 절차(0·1·2·3(Flyway 확인 생략)·5·6·7단계, 약 10–15분)로 배포한다. DB·Compose·Caddy가 바뀌면 자동 배포를 켠 뒤에도 항상 수동이다.
6. 출시 후 백로그: 약관·방침 변경 고지 배너, 전문가 검토(권장).

## 다음 시작 지점 (2026-12-10 저녁, 사용자 귀가 후)

코드는 `d7568f3` 기준 CI 통과 상태이고, 이후 문서만 바뀌었다(main 기준 빈 줄 검사 수정 포함). main 병합, 운영 배포, 백업 삭제는 하지 않았다. 자동 배포는 꺼져 있다. 기록은 [261210.md](261210.md)의 "외출 중 정리"에 있다.

사용자가 직접 할 일(순서대로):

1. ~~**Search Console TXT 등록**~~ **완료(12-10 저녁).**(AWS 불필요, 먼저 해 두면 DNS 반영을 기다리는 시간이 줄어든다). [DECISION_BRIEF 4절](../v2/legal/DECISION_BRIEF.md) 1번. 확인 버튼은 반영 뒤에 누른다.
2. ~~**AWS 청구서 확인.**~~ **완료(12-10 저녁): Amazon Web Services Korea LLC, 처리방침 변경 없음.** 결제 권한이 있는 계정으로 Billing and Cost Management → Bills → 최근 달 → 청구 주체. 회사명만 알려 준다. Korea LLC가 아니면 병합 전에 처리방침 8절을 고친다.
3. ~~**수동 백업 삭제 전 확인**~~ **완료(12-10 저녁): 세 조건 모두 통과, 사용자 승인으로 두 파일 삭제.**
4. ~~**main 병합**~~ **완료(12-10 저녁).** PR #35 → `main` `ba75dad950870f69f82557a15d9c0d3d6bc0ed06`(squash). main CI 48552766112, Release images 48556018918 성공, 배포 워크플로는 `skipped`. **전환할 이미지**(revision 라벨 `ba75dad` 확인)
   - frontend `ghcr.io/inryeolchoi/breakdown-frontend@sha256:373c37558bd116b9d9db4482698e3d474a9d41f51cf8b1319478e6c1615e9f15`
   - backend `ghcr.io/inryeolchoi/breakdown-backend@sha256:fa5e23044ba3fccf65c506515c138429f85993b8ae74a581a8d50b760c1a4b57`
   - 체크리스트의 `SHA`는 `ba75dad950870f69f82557a15d9c0d3d6bc0ed06`이다.
5. **전환 시간대 정하고 전환 승인.** RELEASE_CHECKLIST 0–7단계. 6단계 HTTPS 점검 중 Google 로그인 왕복과 휴대전화 확인은 사용자가 한다(Google은 아직 테스트 모드라 테스트 사용자 계정으로).
6. **시행일 결정.** 공개일을 정하면 에이전트가 `effectiveDate`와 초안의 `【미정】`을 채우고 CI·배포 절차를 다시 밟는다.
7. **Google 브랜딩 → 브랜드 인증 → 앱 게시.** DECISION_BRIEF 4절 2–6번. 테스트 사용자가 아닌 계정으로 로그인을 확인하고 결과를 알려 준다.

## 다음 시작 지점 (2026-12-10 최종 정책 결정 반영, 전환 전)

`v2/integration`에 처리방침과 약관 최종 문안(보호책임자 최인렬, 약관 제3조 개정)을 넣었다. V1 채팅 경로에도 연령 확인과 링크를 적용했고, 운영 절차 문서를 추가했다. main에는 아직 없다. 운영은 `a903fe5`이고 자동 배포는 꺼져 있다. 기록은 [261210.md](261210.md), 결정은 [POLICY_REVIEW.md](../v2/legal/POLICY_REVIEW.md) 1·6절에 있다.

순서(각 단계는 사용자 승인 뒤):

1. **사용자 작업:** AWS 청구서로 계약 주체를 확인한다(POLICY_REVIEW 3절). 다르면 처리방침 8절을 고친다.
2. main 병합(B안) → Release images → 새 digest를 기록한다. 12-09에 적은 `6dc32f7` 이미지는 쓰지 않는다.
3. 새 SHA로 V2 전환(RELEASE_CHECKLIST 0–7단계). V1 방이 닫힌 시간에 한다. HTTPS에서 다음을 확인한다.
   - `/privacy`, `/terms`
   - 공항과 채팅(`/minimal`)의 연령 확인
4. 수동 백업 2개: 삭제 전 확인 조건(POLICY_REVIEW 5절)을 운영에서 확인한 뒤, 승인을 받아 지운다.
5. 일반 공개 전: 시행일을 정한다(`site.ts`의 `effectiveDate`, 초안의 `【미정】`). 그다음 Google 브랜딩, Search Console, 앱 게시를 한다(DECISION_BRIEF 4절).
6. 출시 후 백로그
   - 약관·방침 변경 고지 배너와 이전 버전 페이지(첫 변경 전까지)
   - 전문가 검토(권장)

## 다음 시작 지점 (2026-12-09 V2 운영 전환 직전)

출시 후보 앱 코드는 `b8c268e`이고, PR #34는 `main` `6dc32f7`로 병합됐다. 운영은 바뀌지 않았다(`a903fe5`). 자동 배포는 꺼져 있다(`LIGHTSAIL_AUTO_DEPLOY=false`). 절차는 [RELEASE_CHECKLIST.md](../v2/RELEASE_CHECKLIST.md), 오늘 기록은 [261209.md](261209.md)에 있다.

순서(각 단계는 사용자 승인 뒤):

1. **병합 완료.** `main` `6dc32f7`(PR #34, squash). Release images 성공(3차 실행). 배포 워크플로는 `skipped`다.
2. **전환할 이미지** (revision 라벨 `6dc32f7`)
   - frontend `ghcr.io/inryeolchoi/breakdown-frontend@sha256:bb365dea8c6d01ca97ea289cc52d1e28cac7f63c6cdb5222283023a6d419e309`
   - backend `ghcr.io/inryeolchoi/breakdown-backend@sha256:4d0c67c06ad574a1039aca618d4e2567c39a41c078c01f4a083196ac33d524c9`
   - 체크리스트의 `SHA`는 `6dc32f7bd32d908d082db4244711b3cd06479356`이다.
3. **사용자 작업**
   - 운영 `.env`에 `BREAKDOZE_PUBLIC_URL`, Google client ID·secret을 넣는다. 값은 채팅에 붙이지 않는다.
   - 정기 백업 설치를 승인한다. 잠금 없는 root 셸에서 설치한다.
   - 방이 닫힌 시간대를 정하고 전환을 승인한다.
4. **수동 전환(체크리스트 0–7단계).** 잠금을 쥔 root 셸 하나에서 진행한다.
   - `check a903fe5`. `limit-db-roles.sql`만 없으면 그 파일만 놓는다.
   - 백업 `--lock-fd 9`
   - `place-files`
   - 백엔드와 Flyway V12–V17
   - Caddy, 프런트
   - HTTPS 확인
   - `record` + `check`
5. **실제 검증.** HTTPS에서 Google 로그인 왕복, iOS Safari·Android Chrome.
   - Google 앱은 테스트 모드라 등록된 테스트 사용자만 로그인할 수 있다.
6. **개인정보처리방침.** [PRIVACY_INVENTORY.md](../v2/PRIVACY_INVENTORY.md)를 근거로 운영자가 작성하고 공개한다. 공개 위치(사이트의 페이지인지 외부 문서인지)도 정한다. 사이트 페이지라면 코드 변경이 필요하다. 그다음 Google 브랜딩에 링크를 넣고 앱을 프로덕션으로 게시한다.
7. **자동 배포 재개는 따로 결정한다.** 자동 배포가 `.env` 이미지 값을 고치지 않는 차이가 남아 있다.

## 다음 시작 지점 (2026-12-06 V2 백엔드 구현)

`v2/backend`에 V2 백엔드를 구현했다. 단일 계약은 [API 계약](../v2/API_CONTRACT.md), 현재 상태와 운영 전 할 일은 [인수인계](../v2/BACKEND_HANDOFF.md)에 있다. 회원은 Google·Apple OAuth 2.0이고 로컬에서는 `BREAKDOZE_DEV_LOGIN_ENABLED=true`의 개발 로그인을 쓴다. 다음은 프런트 HTTP 클라이언트 연동 후 로컬 통합 브라우저 시험, 그다음 OAuth 자격 증명·Caddy·Compose 준비와 HTTPS 스테이징 로그인 확인이다. [작업 기록](261206.md)

## 다음 시작 지점 (2026-11-22 Lightsail 첫 배포)

서울 Lightsail 2GB에 Compose로 첫 배포했다. 공인 HTTPS 화면·API·쿠키·WSS 인증 거절을 확인했다. 비교한 프런트 파일과 Spring JAR 구성은 로컬 빌드와 일치했다. 11월 23일 우선 작업은 첫 화면과 모바일 채팅 UI를 다듬고, 수정본을 배포해 평일 운영 중인 방에서 실제 휴대폰과 PC로 입장·채팅 왕복·신고까지 확인하는 것이다. GitHub Actions 자동 배포는 후속 작업이다. 11월 23일 00시에 빈도 제한을 운영에 배포했고, AWS 운영을 root에서 MFA가 있는 IAM 사용자로 전환했다. 평일 방에서 메시지 한도(10초에 5개)도 함께 확인한다. [빈도 제한과 운영자 계정](261123.md) [배포 결과와 테스트 버전 완료 기준](261122.md)

도메인 구매·DNS 연결도 테스트 버전 작업에 포함한다. 채팅 입력창의 상태를 대화 목록과 분리했고, 격리 환경에서 연결 24개와 메시지 480개, 반복 재접속, 중복 신고를 검증했다. 실제 휴대폰에서 입력 지연과 키보드를 확인하고 첫 화면 시안을 고른다. 게임 개선과 추가 서비스 후보도 [261122.md](261122.md)에 기록했다.

게임 목록에는 메일비행기만 남겼다. 새 게임은 짧게 시작할 수 있고 반복 플레이할 이유가 생기는 조작이나 규칙부터 다시 구상한다.

## 다음 시작 지점 (2026-11-20 배포 전 테스트)

시간대 결함을 수정했다. RoomController와 AnonymousUserService가 기존 Asia/Seoul Clock을 생성자로 주입받는다. UTC에서 열린 방 목록이 사라지던 회귀 검사와 익명 사용자 생성·7일 직전 재방문·정확히 7일 만료 검사까지 포함한 Spring 테스트 101개가 통과했다. 푸시 후 Spring 101개와 프런트·실제 연동 16개를 다시 실행해 모두 통과했다. 실제 연동은 JVM 기본 시간대가 UTC인 Spring과 production build한 프런트에서 확인했다. 다음은 실제 휴대전화와 HTTPS 환경의 쿠키·WebSocket 검증이다. 자세한 실행 결과는 [261120.md](261120.md)에 기록한다.

기존 Spring 테스트 97개, 빈 스키마의 V1~V10 및 JPA 초기화, 프런트 계약·게임 규칙·실제 프록시 연동 검사 16개를 확인했다. 새 연동 검사는 8개 연결의 메시지 80건 전달, 잘못된 입력 후 복구, 동시 신고 12건의 단일 접수를 검증한다. 실제 휴대전화·HTTPS·느린 수신자와 운영 규모 부하는 후속 검증이다.

## 다음 시작 지점 (2026-11-07 게임 시제품 비교)

채팅의 게임 링크에서 /games를 열면 종이비행기와 추가 시제품 여섯 개를 체험한다. 점심 카페 러시는 손님 8명의 주문을 처리하는 시뮬레이션이고, 퇴근 정리는 서류함 세 개로 업무 카드 12장을 정리하는 퍼즐이다. 의자 컬링·서류 도미노·고무줄 당구는 2D 조준·힘 조절, 골프 솔리테어는 15장 숫자 잇기다. 다음은 직접 플레이하고 재미·조작·난이도를 비교하는 단계다. 점수는 브라우저 메모리에 있다. 상세 검증은 261107.md 참고.

## 다음 시작 지점 (2026-11-06 미니멀 방향 선택)

사용자가 냉기 구름의 사각 경계 보정 후 긍정 피드백을 주고 공간형은 없어도 되겠다고 했다. 이후 디자인은 미니멀을 중심으로 진행하며 공간형 비교는 종료하는 방향이다. 현재 코드에는 비교 홈·/spatial 라우트가 남아 있다. 미니멀 화면의 비교 링크와 장식 문구는 제거했고 주요 글씨를 굵게 했다. 브랜드 링크는 /minimal로 연결한다. 라우트 삭제는 아직 하지 않았다.

현재 테마 후보는 빙하·온기·대나무숲·블랙이다. 건물위는 사용자 요청으로 제거했다. 빙하는 넓은 흰 구름이 오른쪽 위→왼쪽 아래로 이동하며 먼 층 7초·가까운 층 4.8초다. 이미지 사각 경계는 투명 마스크로 보정했다. 온기는 사용자 긍정 피드백을 받은 상태를 유지한다. 기본 테마·선택 저장 정책은 미정이다.

입장 후 소개를 접고 대화 폭·높이를 넓히며 입력창과 스크롤 목록을 분리했다. 체험 입장/140자 긴 문장/신고창/나가기, 360px 가로 넘침 없음과 본문 굵기 600을 확인했다. 타입 검사·계약 검사 4개 통과. 다음은 사용자에게 실제 채팅 배치를 검토받고 열린 방 없음·연결 종료 화면을 같은 디자인으로 확인하는 작은 작업이다. 실제 휴대전화 키보드는 아직 검증하지 않았다.

후속 요청으로 Docker 접근을 허용한 make 실행이 성공했고 PostgreSQL·Spring·프런트를 켰다. 실제 연동 검사 포함 5개 테스트·타입 검사·빌드가 통과했다. 브라우저 실제 야근메뉴방 입장/메시지 수신/테마 전환 후 연결 유지도 확인했다. 테마는 하단으로 이동했고 360px에서 입력창과 겹치지 않는다. 게임은 단순 기억/반응 테스트보다 플래시게임 같은 깊이를 원한다는 정정이 있었다. 새 보고서는 docs/research/flash-style-game-candidates-2026-11-06.md다. 웨이브 디펜스·주문 타이쿤·짧은 방 액션을 비교했고 AI는 디펜스 우선을 제안했다. 후속 답변에서 사용자는 “액션·물리 퍼즐 — 조작과 타격감”과 빠르고 쉬운 이용을 선택했다. 디펜스 우선 추천은 더 이상 다음 구현 기준이 아니다. 사용자는 상사 때리기·퇴사 내버리기·회사 컴퓨터 박살내기를 묶는 아이디어를 제안했다. 다음은 이 묶음에서 타격/투척/물리 파괴 중 첫 시제품 하나와 핵심 조작을 정하는 것이다. 사용자는 게임 종류에 따라 전면적인 3D 사용도 허용했다. 이름·그림체·엔진·점수식·보상은 미정이며 게임은 구현하지 않았다.

게임 후속: 사용자 승인으로 `/games/mail-plane`에 Three.js 종이비행기 시제품을 구현했다. 메인 상단의 게임 목록에서 종이비행기를 선택한다. 2026-11-07 조준 피드백으로 드래그 이동량 대신 화면에서 가리킨 좌표로 조준/클릭 투척하도록 변경했다. 전진 속도 고정·낙하 보정·조준점과 궤적을 제공하며 자동 추적은 없다. 다음은 사용자가 수정된 조준감을 확인하는 것이다. 메일 꺼내기/자동 접기/드래그·방향키 조준/투척/명중·실패/5회 결과/재시작/일시정지를 체험한다. 브라우저에서 명중·빗나감·모바일 360px 드래그·5회 종료·초기화를 확인했다. 점수는 메모리뿐이며 Game/GamePlay API는 연결하지 않았다. 5회·점수식·표적 속도는 임시값이고 실제 종이비행기 공기역학이나 최종 아트가 아니다. 다음에는 사용자가 조작과 명중 손맛을 보고 수정 방향을 정한다.

카드 후보와 추가 물리 아이디어는 docs/research/short-card-games-2026-11-06.md에 있다. 골프 솔리테어·포커 스퀘어를 추천하되 미선택·미구현이다. 게임 후보 추가 보고서와 종이비행기 시제품은 30e40bb 푸시 이후 생긴 변경이며 아직 커밋·푸시하지 않았다.

## 다음 시작 지점 (2026-11-05 실제 디자인 비교)

사용자가 두 디자인을 직접 사용하고 기존 서버와 연결해 보자고 요청해 frontend에 로컬 Next.js·TypeScript 비교 환경을 만들었다. 비교 기준은 픽셀풍 레트로가 아니라 '단순한 배경·넓은 여백의 미니멀형' 대 '실내 공간에 앉은 듯한 공간형'이다. 최종 디자인은 아직 선택하지 않았다.

- 비교 시작: http://127.0.0.1:3000/
- 미니멀형: http://127.0.0.1:3000/minimal
- 공간형: http://127.0.0.1:3000/spatial

기본 체험 모드와 실제 Spring 연결을 전환한다. 실제 모드는 기존 방 운영 정책을 따르며, 익명 쿠키 → WebSocket → 신고를 연결했다. 실행·검증 방법은 frontend/README.md, 상세 결과는 261105.md를 본다. 자동 계약 검사 4개·실제 연동 검사 1개·타입 검사·production build가 통과했고 브라우저에서 실제 입장/전송과 두 스타일의 체험·모바일 배치를 확인했다.

이후 사용자가 공간형의 3D 느낌을 요청해 /spatial을 Three.js 도형 기반 공간감 시안으로 바꿨다. 앉은 자리에서 드래그·방향키·방향 버튼으로 시선만 돌린다. 입장·대화 열기를 누르면 시선 조작을 멈춘다. 브라우저 회전·전환·체험 채팅과 360px 렌더링을 확인했다. 기본 모델·재질의 초안이며 사진 수준의 완성도를 뜻하지 않는다. 미니멀은 그대로 유지하고 최종 디자인은 선택 전이다.

현재 비교를 위해 Spring(8080), 프런트(3000), PostgreSQL을 시작했다. GitHub 게시·커밋·배포는 하지 않았다. 다음은 두 화면을 실제로 써본 사용자 피드백을 받아 디자인을 고르는 것이다. AI의 미니멀 기본 추천은 사용자 결정과 구분한다.

## 다음 시작 지점 (2026-10-16 공간 기준 승인)

현재는 디자인에만 집중한다. 사용자가 [사내 카페 기준 이미지](../drafts/frontend/assets/lounge-approved-view.png)를 승인했다. 탁자에 앉은 시점, 바로 등 뒤 햇살, 왼쪽 깊은 공간을 벽으로 닫은 배치, 셀프바의 커피 머신·정수기·간식 상자를 유지한다. 식물·보이는 업무공간은 제외한다. 공간을 자유 이동하는 대신 앉아서 고개를 돌리는 느낌이다.

다음 디자인 검토는 이 공간에서 방 선택·닉네임·채팅을 어떻게 배치할지다. 이미지 속 폼 위치와 모양·모바일 구도·움직임의 조작법은 아직 확정하지 않았다. 구현·추가 설치·티켓 발행으로 넘어가지 않는다. Docker는 사용자 요청으로 종료했다.

## 다음 시작 지점 (2026-10-15 프런트 디자인 준비)

첫 화면에는 방 선택과 닉네임 입력을 함께 둔다. 분위기는 개방된 오피스 사이의 사내 카페다. 다음에는 코드 없이 화면 구성안 두 개를 비교하고 세부 배치를 결정한다. 열린 방이 없는 상태의 운영 시간 안내는 추천 후보이며 아직 확정하지 않았다. 질문을 한꺼번에 늘리지 않는다.

Vercel 공식 web-design-guidelines와 vercel-react-best-practices도 사용자 요청으로 설치했다. 세 디자인/프런트 스킬은 사용자 Codex 폴더에 설치되어 있으며 다른 AI 환경에 자동 설치되는 것은 아니다. 2026-10-15 종료 시 make fclean이 성공해 PostgreSQL 컨테이너·네트워크와 Docker Desktop을 종료했다.

사용자가 frontend-design 스킬부터 사용하고 Stitch 연결은 보류하기로 승인했다. Anthropic 공식 스킬을 `/Users/inchoi/.codex/skills/frontend-design`에 설치했다. 다음은 첫 화면·입장 흐름을 정하고 라운지 디자인 계획을 비교하는 단계다. Stitch의 [조사 근거](../research/design-mcp-comparison.md)는 유지하며 실제 인증·등록·연결 검증은 하지 않았다. 접속 경로·라벨/세부 setup 결정은 별도다.

앞서 사용자가 요청한 GitHub 티켓 발행을 완료했다. [실제 이슈 인계](../frontend-issues.md)에서 부모 지도·명세와 설계/준비 티켓·구현 티켓을 확인한다. 총 11개 이슈이며 9개 자식의 native 부모·선행 관계와 OPEN 상태를 검증했다. 미결정 티켓은 해결 완료나 ready-for-agent로 표시하지 않았다. 준비 문서는 이번 커밋·푸시 대상으로 정리한다.

## 다음 시작 지점 (2026-10-13 준비)

사용자가 Next.js + TypeScript와 디자인 도구만 MCP로 추가하는 방향을 확정했다. 현재는 코드 구현보다 GitHub Issues·PR·Matt Pocock 스킬 작업 흐름을 준비하는 단계다. 먼저 [준비 초안](../drafts/frontend/README.md)과 [모아둔 질문](../drafts/frontend/questions.md)을 읽고 setup 파일 내용·기본 triage 라벨·작업 단위와 테스트 경계를 확인한다.

설정은 아직 활성화하지 않았고 GitHub 이슈·PR도 게시하지 않았다. 작은 기능 이슈 하나 / PR 하나, 모바일 360px·데스크톱 1280px 검토, 첫 공개의 채팅+신고, 기존 API로 열린 방·로딩·빈 상태·오류 후 재시도를 보여주는 첫 기능과 테스트 경계에 사용자 동의를 받았다. 디자인은 탁 트인 창문이 보이는 라운지 느낌으로 수정했다. 첫 화면·디자인 도구·접속 경로·기본 라벨과 세부 setup은 미정이다. docs/devlog/261013.md에 확인한 사실과 준비 범위가 있다.

프런트 저장 위치는 같은 저장소 루트 `frontend/`로 사용자 승인됐다. 기존 Spring 구조는 유지한다. 아직 프로젝트를 생성하지 않았으며 같은 출처의 HTTP/쿠키/WebSocket 연결 여부는 별도 결정이다.

## 다음 시작 지점 (2026-10-11 마무리)

채팅 서버의 핵심 흐름과 방 종료 안내·연결 종료를 구현했으며, 최근 전체 테스트는 97개 통과다. 다음에는 최소 브라우저 화면의 범위를 정하고 닉네임 준비 → 열린 방 목록 → 양방향 채팅 → 종료 안내를 연결한다. 사용자도 연결·전송 동작을 프론트와 함께 확인하는 방향에 동의했다. React/Next.js는 아직 선택하지 않았다.

느린 수신자·연결/전송 한도와 실제 지연·경합 검증, 신고 관리·게임·AWS 운영 준비는 남아 있다. 프론트 연결과 함께 확인할 사항과 서버 자체 검증을 구분한다. 아래 예전 기록의 당시 미구현 상태보다 최신 검증과 이 시작 지점을 우선한다.

## 지금까지

- Room → RoomRepository → RoomService → RoomController 흐름 완성 (2026-09-18)
  - `Room.isOpen(LocalTime now)`: 자정을 넘는 운영 시간(예: 18:00~02:00) 처리 포함
  - `RoomService.findOpenRooms(now)`: 스트림 필터링, 생성자 주입
  - `GET /rooms`: `RoomController`에서 열려있는 방 목록을 `RoomResponse` DTO로 반환
  - 자세한 Q&A: `docs/devlog/260918.md`
- Room API 응답과 운영 시간 정책 정리 (2026-09-19)
  - `RoomResponse`: Entity를 API에 직접 노출하지 않기 위한 응답 DTO
  - 운영 시간은 `[open_at, close_at)`: 시작 시각 포함, 종료 시각 제외
  - 시작·종료 시각이 같은 24시간 방은 제공하지 않음
  - `V2__add_room_operating_time_constraint.sql`: `CHECK (open_at <> close_at)` 제약 추가
  - 자세한 Q&A: `docs/devlog/260919.md`
- Room의 평일·주말 운영 정책 적용 (2026-09-20)
  - `weekday_open`, `weekend_open`: Room이 평일·주말에 열리는지 저장
  - V4가 기존 초기 Room 세 건을 평일 전용으로 설정
  - `Room.isOpen(LocalDateTime now)`: 자정 통과 시 전날 운영 여부까지 판단
  - 자세한 Q&A: `docs/devlog/260920.md`
- Room 운영 규칙 단위 테스트 작성 (2026-09-21)
  - 일반 구간의 시작 포함·종료 제외를 검증
  - 자정 통과 방의 금요일 시작, 토요일 새벽 연장, 토요일 밤 차단을 검증
  - 자세한 Q&A: `docs/devlog/260921.md`

## AnonymousUser 완료 범위

- 생성·재방문 API, 선택 입력 닉네임 검증과 한국어 오류 응답 구현
- 쿠키 원문 토큰은 브라우저에, SHA-256 해시는 DB에 저장
- 마지막 방문 후 7일 비활성 만료, 유효한 재방문 시 방문 시각과 쿠키 만료 갱신
- V8의 banned_until과 7일 임시 차단 구현; 초기화 API는 차단 사용자 정보를 반환
- 전체 테스트 24개 통과 (2026-10-05)
- 운영 전 토큰 절대 만료/교체 및 프록시 뒤 HTTPS 쿠키 설정 검토는 남음

## 채팅 임시 보관·신고 API 완료 범위

- Message 테이블에 DB 임시 보관으로 전환 완료(2026-10-06). 신고 가능 기한과 실제 삭제 기한을 분리했다.
- HTTP 메시지 작성·신고 API, 쿠키 작성자 검증, 운영 중인 방·차단·내용 검증 구현.
- V9 Report 테이블에 서버 원본 증거만 복사하며 같은 메시지 중복 신고를 DB UNIQUE로 차단.
- 신고 증거는 접수 후 30일을 보관 기한으로 기록하고 정리 작업으로 삭제.
- 코드 검토 순서와 제한은 `docs/reviews/chat-report.md` 참고. 구현은 사용자가 요청해 AI가 작성했으며 사용자 검토가 다음 순서다.

## 다음에 할 일 — 구현 이해와 실시간 전달

**이전 검증 (2026-10-11):** 사용자가 Registry에 `synchronized (s)`를 적용했고 동시 방송 회귀 테스트가 통과했다. 사용자 위임으로 단일 서브에이전트가 읽기 전용 리뷰·테스트를 담당하고 AI가 Handler의 오류 처리를 수정했다. 잘못된 JSON·공백·141자 입력은 보낸 연결만 오류 JSON을 받은 뒤 같은 연결에서 재입력할 수 있다. 접속 후 사용자 만료·차단·방 종료는 오류 JSON 후 종료 코드 1008로 닫는다. 실제 네트워크 테스트 6개는 각각 실패 → 구현 → 통과를 확인했다. 당시 `./gradlew test --rerun-tasks` 전체 88개 통과, 실패·오류·건너뛰기 0이며 리뷰의 actionable 지적은 없었다.

**이전 검증 — 운영 구간 종료 메서드:** 사용자가 핸드셰이크에 closesAt을 추가하고 Registry의 순회·종료 조건·안내·등록 해제·close를 작성했다. 초기 IOException 미처리와 안내 실패 시 정리 누락을 리뷰로 발견한 뒤 사용자가 세션 잠금 안의 try/finally와 바깥 연결별 catch를 작성했다. 사용자 요청으로 AI가 catch에 roomId/sessionId/예외를 남기는 SLF4J WARN 로그만 추가했다. 같은 서브에이전트의 리뷰는 지적 없음이며 Registry 테스트 6개·`./gradlew test --rerun-tasks` 전체 89개가 통과했다. 실패·오류·건너뛰기 0이다. 첫 정상 종료 테스트는 red → 사용자 구현 → green을 확인했다. 당시 자동 종료 스케줄링은 미구현이었다.

**이전 검증 — 1초 정기 작업 추가 후:** 사용자가 RoomConnectionCloser의 생성자 주입과 @Scheduled(fixedDelay = 1000), Clock → Codec → Registry 흐름을 작성했다. encodeError의 String 인자를 ResponseStatusException으로 수정해 컴파일 오류를 해결했다. Registry·Broadcast 대상 15개는 통과했지만 당시 전체 ./gradlew test는 89개 중 88개 통과·1개 실패였다. roomClosed 경우 bob.assertNoFurtherEvents()가 자동 방 종료 안내와 충돌했다.

**이전 검증 — 오류 안내 데이터 분리와 유휴 종료:** 사용자 위임으로 AI가 Codec.encodeError의 입력을 ChatErrorResponse로 바꾸고 Handler·RoomConnectionCloser를 수정했다. 안내용 예외 생성은 제거했고 실제 Service 예외와 JSON 형식·기본 문구·종료 정책은 유지한다. 방 종료를 발신자 전용 테스트에서 분리해 채팅을 보내지 않은 실제 두 연결 모두 안내 403과 종료 코드 1008을 받도록 검증했다. 변경 전 Broadcast 9개 통과, 변경 후 Codec·Broadcast·Registry 35개 통과, 당시 `./gradlew test --rerun-tasks` 전체 92개 통과·실패/오류/건너뛰기 0이었다. 동일 서브에이전트의 리뷰는 actionable 지적 없으며 git diff --check도 통과했다.

**최신 검증 — Clock과 방송 직전 종료 검사:** 사용자가 Registry의 Clock 생성자 주입과 synchronized 안의 현재 시각/종료 검사·continue를 작성했다. AI는 기존 테스트 6곳의 생성자와 모의 연결 closesAt 준비를 맞췄다. 종료 직전·정각·종료 후 방송과 유효 다른 연결 수신, 건너뛴 연결의 이후 종료 안내 유지 검증을 추가했다. Registry·Broadcast 19개 통과, `./gradlew test --rerun-tasks` 전체 96개 통과·실패/오류/건너뛰기 0이며 4개 작업 모두 새로 실행했다. 동일 서브에이전트 리뷰는 actionable 지적 없으며 git diff --check도 통과했다.

**최신 검증 — 종료 안내 전송 실패:** 사용자 위임으로 AI가 실패 연결의 종료 시도와 정상 연결의 안내·종료 지속을 검증하는 테스트 하나를 추가했다. Alice.sendMessage(notice)에만 IOException을 주입하고 실제 Registry를 호출한다. 프로덕션 수정 없이 Registry 11개 통과, `./gradlew test --rerun-tasks` 전체 97개 통과·실패/오류/건너뛰기 0이다. Gradle 작업 4개 모두 새로 실행됐고 동일 서브에이전트 리뷰는 actionable 지적 없음, diff check도 통과했다. WARN 로그는 의도한 전송 실패 기록이다.

**바로 다음 작업:** 최소 브라우저 채팅 화면의 구현 범위를 정한다. 종료 전 연결 유지·close 자체 실패·종료 후 목록 제거, 실제 DB 커밋 지연이나 잠금 대기 중 종료 정각 통과 검증은 별도 후속 범위다. 느린 수신자의 전송 시간·버퍼 한도는 별도 후속 설계다. 기존 HTTP 작성 API 유지 여부와 프론트 연결은 계속 미정이다.

wayfinder의 [방 운영 종료 감지와 연결 종료 시점](../../.scratch/websocket-chat/issues/02-room-closing-contract.md)은 사용자 답변으로 해결했다. 핸드셰이크의 closesAt 준비·Registry 정상 종료 경계·1초 정기 호출·실제 유휴 연결 종료·방송 직전 종료 검사·안내 전송 실패 후 정리 지속을 구현하고 위 범위로 검증했다. [WebSocket 오류 안내 생성 경계](../../.scratch/websocket-chat/issues/03-error-notice-boundary.md)도 위임 범위로 구현했다. close 자체 실패·종료 전 유지·제거 경계와 실제 지연·경합 검증은 남아 있다.

사용자가 작성한 Handler 성공 흐름에 AI가 ChatHandshakeInterceptor·공유 Bean·`/ws/rooms/{roomId}` 등록을 연결했다. 연결 속성 roomId/rawToken은 서버가 준비하고 원문 토큰은 요청 JSON에 추가하지 않는다. 핸드셰이크 8개, 실제 같은 방 방송·두 방 분리·재접속 3개, 입력 오류·종료 오류 6개, Registry 동시 방송 회귀 테스트를 유지한다. 기존 `/ws/echo`는 실제 채팅 Handler와 구분된다.

1. 사용자는 Report를 재작성하는 대신 분석했고, DB·Map 경계 검토 후 Message를 DB 임시 저장으로 전환하기로 합의했다. 질문·답변은 `261005.md`, 검토 이력은 `docs/design/message-db-proposal.md`에 있다.
2. 사용자가 V10을 작성·수정한 뒤 최종 정리와 다음 검증을 AI에게 요청했다. `V10__create_message.sql`을 Flyway로 로컬 DB에 적용하고 실제 구조를 확인했다(2026-10-06). 기존 테스트 39개 통과. 앞으로도 학습용 새 파일 준비는 AI가 맡고 핵심 내용은 사용자 작성 기회를 우선한다. 적용된 V9/V10은 수정하지 않는다.
3. 사용자 위임에 따라 Entity/Repository, Service DB 저장/신고 조회, MessageCleanup까지 전환했다. Map/상한/실패 제거 콜백을 삭제했다. 읽는 순서와 발견한 경계 문제는 `docs/reviews/chat-report.md`에 있다.
4. 합의 정책: 신고 가능 기한=min(작성+15분, 해당 운영 구간 종료), 원본 삭제 기한=운영 구간 종료+10분, 삭제 작업=1분 간격. 재시작 후에도 원래 기한까지 신고 가능. Report에 Message FK 없음. 전역 10,000개 상한 제거. 원본 확인 시 유효하면 만료 후 커밋도 접수.
5. 실제 HTTP 채팅/신고 API는 DB를 사용한다. 전체 48개 테스트 통과. 커밋/롤백·다른 트랜잭션의 커밋 전 미조회·만료 후 신고 커밋·자정 통과·마이크로초 정밀도·원본 삭제 후 증거 유지 검증 완료.
6. WebSocket 스타터 의존성을 사용자가 추가하고 학습용 Echo 설정·핸들러·실제 연결 테스트를 작성했다(2026-10-09~10). onError 전달과 불필요한 빌더 호출 수정 후 Echo 테스트 1개를 재실행해 통과했다(2026-10-10). 실제 채팅은 양방향 WebSocket으로 진행하기로 사용자가 결정했다. ChatService를 재사용하며, 연결·메시지·방별 전달의 핵심 흐름은 사용자가 작성하고 AI는 반복 작업과 검증을 지원하는 분담안을 제안했다. RoomSessionRegistry는 unregister의 null 처리와 broadcast의 연결별 IOException 처리·실패 연결 제거까지 사용자가 작성했다. code-review 두 축 검토에서 Standards 0건, Spec 0건이며, 합의한 공개 register/broadcast 경계에 AI가 첫 정상 테스트를 추가해 통과했다(2026-10-10). 실제 Registry와 모의 WebSocketSession을 사용해 같은 방의 A/B에 본문 전달을 확인한다. 다음은 제거·다른 방 미수신·전송 실패 등에서 한 행동씩 추가 검증하는 것이다. 실제 WS 접속을 검증하는 테스트와 다르며 첫 Registry 테스트가 실패했던 red 단계는 확인하지 않았다. 구체 분담과 메시지 성공/오류 형식, 쿠키 갱신, 방 종료 시 연결 처리 정책은 후속 확정이 필요하다. Registry는 아직 실제 채팅 Handler에 연결하지 않았으며 세션별 동시 전송 보호도 후속 작업이다. 실시간 전달은 커밋 이후 수행한다.
7. 관리자 신고 검토/자동 차단, 전송 제한, AWS 백업 보존과 디스크 모니터링은 별도 후속 기능/운영 설계로 남긴다.

## 유지 중인 원칙

- 2026-10-11 WebSocket 계약: 접속 전 HTTP로 익명 쿠키 준비·갱신, 본문만 담은 JSON 전송, 방 종료 안내 후 연결 종료. 입력 오류는 보낸 연결만 안내 후 유지하고 사용자 만료·차단·방 종료는 종료한다. source of truth는 decisions.md이며 논의 지도는 .scratch/websocket-chat/map.md다. Codec 단독 테스트 17개와 실제 접속·메시지 왕복을 유지한다. 메시지 작성 시 오류·종료 정책은 구현했고, 유휴 연결의 운영 종료 처리는 남아 있다.

- 사용자가 ChatWebSocketHandler의 연결·종료 콜백과 메시지 처리 성공 흐름을 작성했다(2026-10-11). 연결·종료 콜백은 같은 Registry를 사용한다. AI가 핸드셰이크에서 방 ID·익명 쿠키를 검증하고 연결 속성에 roomId/rawToken을 넣는 준비, 공유 Registry/Handler Bean과 채팅 URL 등록을 완성했다. 사용자가 방송의 동시 전송 보호를 적용했고 AI가 같은 잠금으로 오류 응답·종료 처리까지 연결했다. 유휴 연결의 운영 종료는 남아 있다.

- 네 번째 전송 실패 테스트의 isOpen 설정·verify 완성·두 본문 assertion을 사용자가 수정했고 Registry 테스트 4개가 통과했다(2026-10-11). 재검토는 Standards 선택적 이름 개선 1건·Spec 0건이다. alice의 전송 실패 후 정상 bob 수신과 다음 방송의 alice 제외를 검증했다. 남은 닫힌 연결 처리 검증과 실제 채팅 Handler 연결이 후속 범위다. 실제 네트워크·세션별 동시 전송 보호 검증은 아직 아니다.

- Registry의 제거 테스트를 사용자가 작성한 뒤, 리뷰에서 빠져 있던 bob 수신 본문 검증을 사용자 요청으로 AI가 추가했다(2026-10-10). 다른 방 미수신 테스트도 사용자가 완성했고 Registry 테스트 3개가 실제 실행에서 통과했다(2026-10-11). 같은 방 전달, 제거한 alice 미전송과 남은 bob 수신, 다른 방 미수신을 확인한다. 다음은 IOException 전송 실패 연결을 제거하면서 정상 연결에 전달을 계속하고 이후 방송에서도 실패 연결을 제외하는 동작 검증이다. 변수 A를 registry로 바꾸는 것은 선택적 이름 개선이다. 실제 소켓·실패 경로 검증은 아직 남아 있다. 2026-10-11 새벽 make fclean 후 오후 make로 개발 환경을 재시작했고 기록은 261011.md에 있다.

- Claude와는 페어 코딩 스타일 유지: 코드를 대신 작성하지 않고 힌트/리뷰 중심 (`CLAUDE.md`, `AGENTS.md` 참고)
- SSR은 이 프로젝트에서 다루지 않음. Spring=API, Next.js=SSR/CSR 담당. Thymeleaf/JSP 실험은 별도 프로젝트(Java_101)에서 진행
