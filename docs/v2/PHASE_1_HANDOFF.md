# Breakdoze V2 Phase 1 체험과 검증 기록

`v2/frontend`에서 국제공항, 꾸이년 해변, 결항 시 내 방을 방문하는 흐름을 보존한다. 브라우저의 Mock으로 항공권, 세션, 비눗방울과 체험 계정을 확인할 수 있다. [제품 명세](../../PRODUCT_SPEC.md) · [백엔드 계약 검토](API_CONTRACT_REVIEW.md)

## 체험 경로

- [공항](http://127.0.0.1:13000/)에서 주사위를 던지고 항공권을 받아 출발한다. 꾸이년행과 결항이 추첨 대상이다. 출발 연출은 건너뛸 수 있다.
- 개발 모드에서는 [꾸이년행](http://127.0.0.1:13000/?previewTrip=beach)과 [결항](http://127.0.0.1:13000/?previewTrip=home) 결과를 각각 지정할 수 있다. 이미 여행 중이면 공항으로 돌아온 뒤 주사위를 던진다.
- 해변에서 해먹, 조개 줍기, 물수제비를 이용한다. 내 방에서는 침대, 창문, 이불과 기존 메일비행기를 이용한다.
- 설정에서 환경음과 저사양 그래픽을 바꾼다. 체험 닉네임을 만든 뒤 비눗방울을 작성할 수 있다. 기존 채팅은 `/minimal`에서 연다.

[실행 방법](../../frontend/README.md) · [에셋과 라이선스](../../PRODUCT_SPEC.md#참고-경험과-에셋)

## Phase 1 구현 시 검증 기록

| 검증 | 결과 |
| --- | --- |
| `npm run typecheck`, `npm run build`, `git diff --check` | 통과. 프로덕션 빌드로 `/`와 `/minimal`의 응답 200 및 페이지 제목도 확인했다. |
| `npm test` | 단위·계약 6건 통과. 실제 Spring 연동 2건은 기본 설정에서 건너뛰었다. |
| `npm run test:e2e -- travel.spec.ts` | Chromium 데스크톱 3건과 모바일 에뮬레이션 3건 통과. 공항에서 두 목적지로 이동·복귀, 해변 세션 복구와 물수제비, 내 방 상호작용과 메일비행기 시작·종료, 비눗방울 작성·신고 및 HTML 평문 표시, 이동·카메라·WebGL 복구·저사양 설정을 확인했다. |
| 기존 `beta.spec.ts`의 Spring 독립 시나리오 | 데스크톱·모바일 10건 중 9건이 첫 선별 실행에서 통과했다. 데스크톱 메일비행기의 조준 타이밍 검사는 동시 실행 중 실패했고 단독 재실행에서 통과했다. 열린 Spring 채팅방에 의존하는 기존 브라우저 시나리오는 통과로 집계하지 않았다. |

브라우저 검증은 로컬 환경 기준이다. 실제 휴대전화, 운영 HTTPS, 실제 계정·DB 연동은 검증 전이다. 다음 구현은 사용자 체험 피드백과 API 계약 합의 후 진행한다. [여행 브라우저 시나리오](../../frontend/e2e/travel.spec.ts)

## 꾸이년 캐릭터 교체 상태 (2026-12-03, Claude Code → 다음 담당)

플레이어와 NPC는 Quaternius Ultimate Modular 모델로 교체됐다. 미커밋 상태다. [후보 검토와 결정](COAST_CHARACTER_ART_REVIEW.md) · [작업 기록](../devlog/261203.md)

| 항목 | 상태 |
| --- | --- |
| 모델 | 남성 Beach, 여성 Casual·Formal. 플레이어 기본 Beach, NPC는 성별·시간대별로 배정 |
| 동작 | 원본 Idle·Walk·Run·Wave, UAL1·2에서 리타게팅한 jump·fall·land·sit·lie·swim·tread |
| 리타게팅 | `frontend/scripts/prepare-coast-characters.mjs`가 빌드 전에 미리 굽는다. 원본 GLB는 저장소에 없고 `characters/LICENSE.md`의 출처에서 다시 받는다 |
| 보행 속도 | `quaternius-traveler.ts`의 `nativeGait` 표. 모델 추가 시 `tests/coast-characters.test.mjs`가 실측값과 대조한다 |
| 플레이어 모델 선택 | `?avatar=beach\|casual\|formal`. UI는 없다 |
| 복구 | `?avatar=legacy`는 기존 자체 제작 캐릭터. GLB 로드 실패 시 자동으로 기존 캐릭터를 쓴다 |
| NPC | 8명 중 5명이 정류 지점 사이를 산책하고 바다를 바라본다. 1명은 벤치에 앉았다 일어난다. 플레이어가 벤치 근처에 오면 자리를 비운다 |
| 전송량 | GLB 3종 원본 3.15 MB, gzip 약 867 KB. 해변 진입 시 3개를 모두 받는다 |
| 셰이딩 | 로드 시 `character-shading.ts`가 노멀만 재계산(피부 70°, 머리 42°, 의상 38°)하고 재질을 무광·비금속으로 바꾼다. `?shading=original`로 원본과 비교 |
| 점프 | 가벼운 제자리 뛰기(최고 약 0.5 m). Idle/Walk/Run을 유지하고 두 관절 IK로 다리를 굽힌다(준비 하강 → 공중 무릎 접기 → 충격 비례 착지). UAL의 Jump_* 클립은 액션 점프이고 T-pose→A-pose 손목·비틀림 문제가 있어 쓰지 않는다. `quaternius-traveler.ts`의 `hopUpdate`·`shapeBody`, `character-locomotion.ts`의 `windup`·`takeoffSpeed` |
| 물장구 | 물이 0.34 m보다 얕으면 한 발로 물을 차고, 깊으면 상체를 숙여 한 손으로 물을 앞으로 퍼 올린다(좌우 번갈아 0.8초). 물보라는 엔진이 `effector()`로 받은 손발 위치에서 수면을 지나는 동안(0.24~0.35초) 매 프레임 부채꼴로 뿜는다. 기존 캐릭터는 이전 방식 유지. `quaternius-traveler.ts`의 `gesture`, `shore-effects.ts`의 `spray`·`ring` |
| 물수제비 | 던질 때마다 대기열에 넣고 약 1초짜리 사이드암 투구(웅크림·몸통 비틀기 → 휘두름 → 0.48초에 손에서 놓기 → 팔로스루)를 한다. 손에는 납작한 돌이 보인다. 돌은 던진 방향으로 물가 너머 약 3 m에 첫 착수하고, 튈 때마다 거리 75%·시간 84%로 줄어든다. 닿을 때마다 동심원과 물줄기, 마지막에 가라앉는 물소리. 착수 횟수는 `data-stone-touches`. `beach.ts`의 `launch`, `engine.ts`의 `stoneQueue` |
| 검증 | `npm test`, `npm run typecheck`, `npx playwright test coast-character.spec.ts` |

### 다음 후보

1. 여성 수영복·해변 의상 메시. Casual은 긴 바지와 신발로 수영한다. Formal 원피스는 앉으면 치마가 판처럼 뻗어 벤치 NPC에서 제외했다.
2. 실제 휴대전화의 프레임과 첫 로드 시간. 필요하면 meshopt 양자화로 GLB 크기를 줄인다.
3. 키·헤어 커스터마이징은 팩토리의 `model`·`height`·색 인자를 그대로 확장한다. 헤어 메시 교체는 같은 62관절 스켈레톤을 쓰는 파츠만 허용한다.
4. 사람이 직접 체험한 뒤의 동작 피드백(전환 속도, 착석 위치, 여성 플레이어 걸음 속도).
