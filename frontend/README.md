# 히든라운지 Breakdoze V2 프런트엔드

`/`에서 3D 공항을 연다. 주사위를 던지고 항공권을 받은 뒤 여행지나 내 방을 방문할 수 있다.

## 여행 API 선택 (Mock · 실제 V2 API)

여행·계정·비눗방울 요청은 빌드할 때 정한 구현 하나로만 보낸다. 실행 중에 한쪽이 실패해도 다른 쪽으로 바꾸지 않는다.

| `NEXT_PUBLIC_TRAVEL_API` | 동작 |
| --- | --- |
| 지정 안 함 | 개발 서버(`npm run dev`)는 `mock`, 프로덕션 빌드(`npm run build`)는 `http` |
| `mock` | 브라우저 Mock(`components/travel/mock-api.ts`). Spring·DB 없이 장면과 흐름을 확인한다. `?previewTrip=`과 닉네임 체험 계정은 이 모드에서만 동작한다. |
| `http` | V2 Spring API(`components/travel/http-api.ts`). 같은 출처의 `/api`로 보내며 쿠키·CSRF·`Idempotency-Key`를 계약대로 쓴다. |

다른 값이면 빌드가 실패한다. 계약은 `v2/backend`의 `docs/v2/API_CONTRACT.md`다.

실제 백엔드로 개발하려면 백엔드를 개발 로그인과 함께 띄운다(`BREAKDOZE_DEV_LOGIN_ENABLED=true ./gradlew bootRun`, 포트 8080).

```sh
PORT=13000 BACKEND_URL=http://127.0.0.1:8080 NEXT_PUBLIC_TRAVEL_API=http NEXT_PUBLIC_DEV_LOGIN=true npm run dev
```

`NEXT_PUBLIC_DEV_LOGIN=true`는 개발 빌드에서만 로그인 창에 **개발용 로그인**을 보여 준다. 프로덕션 빌드에는 이 요청 경로가 들어가지 않는다. 소셜 로그인 버튼은 서버의 `loginProviders`에 있는 제공자만 보인다.

## 로컬 여행 시작

```sh
cd frontend
npm ci
PORT=13000 npm run dev
```

[히든라운지 국제공항](http://127.0.0.1:13000/)에서 **주사위 던지기**를 누른다. 배정은 기본적으로 무작위다. 개발 모드에서 [해변 티켓](http://127.0.0.1:13000/?previewTrip=beach)이나 [결항 티켓](http://127.0.0.1:13000/?previewTrip=home)을 지정해 체험할 수 있다.

- 바닥을 클릭하거나 터치해 이동한다. PC에서는 WASD 또는 방향키도 쓸 수 있다.
- 드래그로 시점을 바꾼다. 마우스 휠로 확대하거나 축소한다.
- **소리 켜기**를 누르면 공간별 환경음을 들을 수 있다.
- **설정**에서 저사양 그래픽을 켤 수 있다.
- 비눗방울 작성을 체험하려면 상단에서 닉네임을 입력해 체험 회원을 연다. 기록은 브라우저에 저장된다.

`npm run test:e2e -- travel.spec.ts`는 위 개발 서버에서 여행 브라우저 테스트를 실행한다. 브라우저가 없으면 `npx playwright install chromium`으로 설치한다.

[제품 명세](../PRODUCT_SPEC.md)와 [API 계약 초안](../API_CONTRACT.md)을 참고한다.

## 기존 화면과 게임

이전 채팅은 `/minimal`, 공간형 비교 화면은 `/spatial`, 메일비행기는 `/games/mail-plane`에서 확인할 수 있다. `/retro`는 `/minimal`로 이동한다. 기존 채팅을 실제 서버와 사용하려면 Spring, PostgreSQL, 기존 운영 시간에 열리는 방이 필요하다.

## 체험과 실제 연결

미니멀 첫 화면은 **실제 방 목록**을 조회한다. 입장 시 익명 사용자 HTTP API에서 HttpOnly 쿠키를 준비한 뒤 WebSocket으로 연결한다. 채팅 체험하기를 누르면 예시 대화를 이용할 수 있으며 체험 사용자·메시지·신고는 DB에 저장하지 않는다.

실제 모드의 방 운영 시간은 기존 서버 정책을 따른다. 열린 방이 없으면 실제 입장은 할 수 없고, 그 상태를 명확히 표시하며 체험 모드를 안내한다. 쿠키를 JS/localStorage에 저장하지 않는다. 재방문 닉네임은 기존 서버 정책대로 유지한다. 동일 브라우저 탭들은 같은 익명 쿠키를 공유한다. 서로 다른 사용자로 비교하려면 다른 브라우저 또는 시크릿 창을 쓴다.

HTTP `/api/*`와 `/ws/rooms/*`는 Node 개발 게이트웨이를 통해 Spring으로 전달한다. Host·Origin을 함께 유지해 브라우저와 Spring 사이에 동일 출처 조건을 만든다. Spring의 WebSocket 허용 출처를 wildcard로 바꾸지 않는다. Next rewrite만으로 WS 중계를 가정하지 않았다. 이 custom server는 로컬 검증용이며 운영 프록시·HTTPS 구조를 확정하지 않는다.

## 검증

실제 V2 API 브라우저 시나리오(`e2e/live-v2.spec.ts`)는 `LIVE_V2`가 있을 때만 실행한다. 백엔드는 운영과 분리된 `*_it` 데이터베이스를 쓰고, 개발 로그인을 켜고, 결항 확률을 1/2로 둔다(`--breakdoze.travel.cancellation-one-in=2`). 권한 회수 시나리오는 그 데이터베이스의 `destination` 행을 잠깐 바꿨다가 되돌린다.

```sh
# 프로덕션 빌드(NEXT_PUBLIC_TRAVEL_API 미지정 → http): 비회원·오류 시나리오
LIVE_V2=production LIVE_V2_DB=breakdoze_v2_fe_it COMPARE_URL=http://127.0.0.1:13100 npx playwright test live-v2.spec.ts
# NEXT_PUBLIC_TRAVEL_API=http NEXT_PUBLIC_DEV_LOGIN=true 개발 서버: 회원 시나리오
LIVE_V2=development LIVE_V2_DB=breakdoze_v2_fe_it COMPARE_URL=http://127.0.0.1:13101 npx playwright test live-v2.spec.ts
```

```sh
npm test
npm run typecheck
npm run build
RUN_LIVE_TESTS=1 node --test tests/live.test.mjs
RUN_LIVE_TESTS=1 RUN_LIVE_DEPTH_TESTS=1 npm test
```

깊은 연동 검사는 열린 기존 방에서 8개 연결의 동시 메시지 전달, 입력 오류 후 복구, 60자 이모지 경계, 재방문 쿠키, 동시 중복 신고를 확인한다. 다른 연동 검사와 함께 실행할 수 있도록 실행별 메시지 표식을 사용한다. 테스트용 사용자·메시지·신고가 로컬 DB에 남는다. 기본 `npm test`에서는 두 연동 검사를 건너뛰고 채팅 계약 검사를 실행한다.

부하 검사는 운영과 분리된 로컬 DB와 열린 테스트 방 두 개를 준비한 뒤 실행한다. 24개 연결에서 메시지 480개를 보내고 모든 수신 결과를 확인한다. 반복 재접속과 다른 방으로의 메시지 전달 여부도 검증한다.

```sh
COMPARE_URL=http://127.0.0.1:13000 RUN_LIVE_DEPTH_TESTS=1 RUN_LIVE_CHAT_STRESS=1 npm test
```

실제 연동 테스트는 현재 열린 기존 방이 있어야 한다. 별도 익명 사용자와 메시지, 테스트 신고를 로컬 DB에 생성한다. 컨테이너 볼륨이나 기존 기록을 삭제하지 않는다. 저장·쿠키·Origin·두 연결 수신·입력 오류 후 연결 유지·신고와 중복 신고를 확인한다. 개발 중인 서버에서 production build를 동시에 반복 실행하지 않는 편이 좋다.

사용자 메시지는 서버가 전달한 후 표시한다. `send()` 호출만으로 성공 표시하지 않으며 자동 재전송하지 않는다. 메시지 목록은 최대 200개 표시, 화면을 떠나면 연결을 닫고 대화를 복원하지 않는다. 이 200개는 브라우저 표시 버퍼로 서버 메시지 정책을 바꾸는 것이 아니다.

공간형 비교는 종료 방향이다. 미니멀은 네 가지 테마를 화면 하단에서 전환하며 같은 방·메시지·작성 중인 입력을 유지한다. 모든 글씨는 600 굵기로 맞췄다. 입장 후에는 소개 제목을 접고 대화 목록을 넓히며, 목록 스크롤과 입력창을 분리한다. 냉기는 먼 구름 7초·가까운 구름 4.8초가 오른쪽 위에서 왼쪽 아래로 흐른다. 멈춤 버튼과 reduced-motion 정지를 지원한다. 모바일 화면은 별도로 확인하며 검증 결과는 devlog에 남긴다. 서버의 익명 사용자·신고 증거 정책은 바꾸지 않았다.

## 이미지

`public/images/cafe-spatial.png`는 승인한 카페 구도를 유지하고 UI를 제거하도록 기본 이미지 생성 도구로 만든 배경이다. 기존 승인 이미지는 덮어쓰지 않았다. 레트로 픽셀 배경 실험은 사용자가 원하는 비교 기준과 달라 현재 화면에서 사용하지 않는다.

`public/images/cafe-panorama.png`는 중단한 파노라마 실험 자산으로 현재 화면에서는 사용하지 않는다. 생성된 이미지는 검증된 360도 촬영물이 아니다. 현재 공간형은 cafe-spatial.png만 사용한다.


## 메일비행기

`http://127.0.0.1:3000/games/mail-plane`에서 메일비행기를 플레이할 수 있다. 메인 화면의 선반에서 게임을 골라도 같은 화면으로 들어간다. 기존 `npm run dev`로 실행하며 별도 게임 서버나 DB는 필요 없다.

화살표로 표시한 동료를 누르면 자동으로 조준해 메일을 날린다. 화살표는 걷거나 앉는 동료를 따라간다. 화살표가 빨갛게 바뀌면 곧 동료가 돌아본다는 뜻이다. 미리 날리거나 일하는 척 버튼을 누르면 넘어갈 수 있다. 일하는 척하면 모니터가 업무 화면으로 바뀌고 시선이 지나간 뒤 메일이 다시 나온다. 눈이 마주쳤을 때 메일을 들고 있으면 게임이 끝난다. 게임 화면에 포커스를 두고 Enter나 Space로 발사하고 F로 일하는 척할 수 있다. 탭을 벗어나면 멈추고 돌아와서 계속하기로 재개한다. 한 판에 메일 5통을 배달하며 점수는 현재 게임 화면에서만 유지한다.

2026-11-06 브라우저에서 접기·키보드 조준/명중·빗나감·일시정지·360px 드래그·5회 종료·다시 하기 초기화를 확인했다. 실제 휴대전화의 터치/성능과 재미·난이도는 미검증이다. 프런트 타입 검사·계약 검사 4개·빌드를 통과했다. 이 계약 검사는 채팅 검증이며 게임의 자동 테스트라고 부르지 않는다. 실제 채팅 연동은 이 게임 작업에서 다시 실행하지 않았다.

게임 렌더링의 기준 API는 [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer)의 setAnimationLoop를 따르며 이동·탭 이탈·리사이즈와 종료 시 GPU 리소스 해제를 처리한다.
