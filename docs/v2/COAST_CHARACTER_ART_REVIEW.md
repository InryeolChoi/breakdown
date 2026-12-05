# 꾸이년 캐릭터 아트 후보 검토

2026-12-03 · 플레이어와 NPC의 모델 교체 방향을 결정하기 위한 조사다. 제작자의 프리뷰에서 비율과 복장을 비교했고, 접근 가능한 무료 샘플에서는 glTF/GLB의 스킨, 관절, 클립 목록과 파일 크기를 읽었다. 크기는 배포 ZIP과 개별 원본 파일을 구분한다. 최적화 후 웹 전송량과 꾸이년 장면에서 재생한 결과는 아직 측정하지 않았다.

## 현재 외형과 동작의 원인

- **모델의 영향이 가장 크다.** 둥근 상자와 구를 일반 `Mesh`로 만든 뒤 몸통, 얼굴, 옷, 사지에 따로 붙인다. 의상은 몸을 따라 주름지거나 접히는 메시보다 별도 도형과 색으로 표현된다. 어깨와 골반을 감싸는 표면이 분절되어 있어 가만히 서 있어도 조형 경계가 보인다. [몸통·얼굴 구성](../../frontend/components/travel/scenes/coast-traveler.ts#L33)
- **직접 구현한 관절 구조가 문제를 확대한다.** 위팔·아래팔·손과 허벅지·정강이·발이 각기 다른 `Group`과 회전축을 사용한다. 현재 캐릭터 모델에 정점 웨이트가 없어 팔꿈치와 무릎의 피부와 옷이 두 관절 사이에서 함께 굽지 않는다. 가중치를 갖는 `SkinnedMesh`가 이 부분을 해결하는 데 필요하다. [팔·다리 구성](../../frontend/components/travel/scenes/coast-traveler.ts#L121) · [Three.js SkinnedMesh](https://threejs.org/docs/pages/SkinnedMesh.html)
- **동작의 재생 방식에도 개선 여지가 있다.** 플레이어 보행 위상은 실제 이동 거리에 맞춰 진행되고, 발은 바닥 높이를 샘플링한다. 그래서 문제를 단순히 보행 속도로 설명할 수 없다. 특히 팔과 수영 킥이 주기 함수의 고정 패턴을 따르고, 앉기는 관절 각도를 즉시 지정한다. 이 구조에서는 보행 전환, 상체의 무게 이동, 착석 전후의 동작이 제한된다. [캐릭터 포즈와 앉기](../../frontend/components/travel/scenes/coast-traveler.ts#L161) · [이동 거리 기반 보행](../../frontend/components/travel/scenes/engine.ts#L803)
- **NPC가 반복적으로 보이는 원인은 행동 로직에 별도로 있다.** 8개 배치 중 4개가 짧은 타원 경로를 반복한다. 주변 인물을 피하고 대화 중에는 멈출 수 있지만, 구경할 목적지나 벤치 이용과 같은 상태가 없다. NPC 보행 포즈의 발 높이 보정도 현재 0으로 고정한다. 모델 교체와 별도로 행동 및 발 접지를 개선해야 한다. [NPC 이동](../../frontend/components/travel/scenes/coast-guests.ts#L137) · [NPC 보행 포즈](../../frontend/components/travel/scenes/coast-traveler.ts#L225)

## 후보 3개

| 후보 | 실제 외형과 꾸이년 적합성 | 라이선스와 원본 용량 | 관절·동작·의상 |
| --- | --- | --- | --- |
| **1. Quaternius Ultimate Modular Men + Women** | 성인 비율과 각진 로우폴리 표면. 남성 Beach와 여성 Casual·Formal 의상은 해변과 카페에 맞추기 쉽다. 어깨에서 팔로 이어지는 형태가 현재 모델보다 자연스럽다. 얼굴과 머리카락의 큰 면은 남아 있어, 부드러운 채색과 의상 색을 통일하면 해변에 더 어울린다. | 제작자의 두 팩 모두 CC0. 개별 CC0 GLB 실측은 Beach 1,505,104 B, Casual 1,530,616 B, Formal 1,491,780 B. 제작자 Drive의 Beach와 Casual glTF는 각각 3,166,143 B, 3,131,788 B로 표시된다. | 세 GLB에 각 4개의 스킨드 파츠와 스킨당 관절 62개가 있다. 세 샘플의 삼각형 수는 Beach 6,574개, Casual 6,424개, Formal 6,108개다. 세 파일 모두 내장 25클립에서 Idle·Walk·Run·Wave·Interact를 확인했다. 앉기와 수영은 별도 클립의 리타게팅이 필요하다. 머리·몸통·다리·신발을 바꿀 수 있다. 원피스, 캐주얼 상의는 기존 샘플에 있고, 해변용 수영복과 체형별 착용 호환성은 추가 작업 대상이다. |
| **2. Quaternius Universal Base Characters + Universal Animation Library** | 얼굴과 몸은 연속적이다. Standard의 남녀 기본체에는 근육 표현이 뚜렷하고 성인 실사에 가까운 비율이 적용되어 있다. 꾸이년과 어울리게 얼굴·근육 명암을 단순화하고 린넨 셔츠·반바지·원피스·수영복을 제작할 여지가 있다. | 제작자 페이지와 샘플 ZIP의 License_Standard.txt가 CC0를 명시한다. 제작자 표기는 Standard ZIP 122 MB, 애니메이션 Standard ZIP 15 MB다. 확인한 미러 사본의 캐릭터 ZIP 실측은 128,968,391 B다. | Standard에서 기본체 남녀 각 1개와 헤어 5종을 확인했다. 분석한 남녀 glTF의 스킨은 각각 관절 65개이며 본체에 동작이 들어 있지 않다. 별도 무료 애니메이션 GLB에서 Walk·Jog·Sprint·Sitting·Swim을 포함한 43클립을 확인했다. 휴양지 의상은 따로 제작해야 한다. |
| **3. KayKit Adventurers** | 둥근 얼굴과 손, 큰 머리 및 짧은 팔다리의 치비 스타일. 표정은 친근하지만 장비, 장화, 갑옷을 포함한 던전 의상이 대부분이고 기존 사용자가 지적한 비율 과장을 줄이기 어렵다. | 제작자 표기 Free 2.0 ZIP 12 MB, CC0. 별도로 제작자 공식 GitHub 1.0 소스에서 검증한 Barbarian·Rogue GLB는 각각 3,613,268 B와 3,616,284 B다. 2.0 개별 파일 실측값은 아니다. | 1.0 샘플에서 각각 41개 관절과 76개 클립을 확인했다. 걷기·달리기·의자 앉기·눕기는 있고 수영은 빠져 있다. 기본 패키지의 장비 교체와 텍스처 수정은 가능하다. 공통 휴양지 의상 슬롯은 확인되지 않아 별도 의상 제작과 수영 리타게팅 부담이 크다. |

- **Ultimate Modular** 원본은 제작자 사이트가 두 팩 모두 CC0라고 표시한다. 위 GLB는 각 모델 페이지에서도 CC0를 별도로 확인했다. Poly Pizza의 여성 팩 묶음에는 CC BY 항목도 섞여 있으므로 개별 파일 기록을 유지해야 한다. 원본 Drive의 개별 glTF는 메타데이터까지 확인했고, 다운로드 응답의 할당량 제한으로 GLB 샘플을 분석했다. [Men 제작자 페이지](https://quaternius.com/packs/ultimatemodularcharacters.html) · [Women 제작자 페이지](https://quaternius.com/packs/ultimatemodularwomen.html) · [남성 공식 이미지](https://quaternius.com/assets/images/fullres/modularcharacters.jpg) · [여성 공식 이미지](https://quaternius.com/assets/images/fullres/modularwomen.jpg) · [Beach 미리보기](https://poly.pizza/m/DojKLcO34E) · [Casual 미리보기](https://poly.pizza/m/qJ2gsTUBHL) · [Formal 미리보기](https://poly.pizza/m/nIItLV9nxS)
- **Universal Base**의 공식 이미지에 나온 남녀는 Standard에 들어 있는 Superhero 체형이다. Regular와 Teen, 헤어 총 20종은 전체판 설명이다. 검토한 무료 Godot/UE glTF에서 눈과 일부 헤어 노멀 텍스처가 패키지 안에 존재하지 않는 파일명으로 참조돼 재패키징 전에 경로를 검증해야 한다. 포함된 참조 파일의 합계는 남성 약 11.1 MB, 여성 약 16.0 MB로, 누락된 참조 파일은 합산하지 않았다. 동작 분석은 별도 Standard의 root motion 없는 GLB 7,618,436 B에서 수행했다. 무료 동작 표에서 테이블 물건 집기는 확인되며, 카운터 건네기와 음료 마시기는 Standard 바깥에 있다. 꾸이년의 컵 동작은 이번 비교에서 별도 검증 대상으로 둔다. 두 사본의 SHA-256을 미러 공개값과 대조했다. [공식 Standard 외형](https://quaternius.com/assets/images/fullres/universalbasecharacters/standard.jpg) · [기본체·무료판 크기](https://quaternius.itch.io/universal-base-characters) · [Universal Animation Library](https://quaternius.itch.io/universal-animation-library) · [Standard 동작 표](https://quaternius.com/assets/images/fullres/universalanimationlibrary/standard.jpg) · [검사 사본과 체크섬](https://github.com/WaviestSun/atelier-packs#readme)
- **KayKit** 제작자 공식 커버는 여러 배포 등급의 캐릭터를 포함한다. 팔레트는 꾸이년에도 어울리지만, 사람이 자연스럽게 걷는 실루엣과 남녀 공통의 해변 의상을 함께 갖추는 데 필요한 작업이 세 후보 중 가장 크다. [제작자 공식 커버](https://img.itch.zone/aW1nLzIzODA4Mjg4LnBuZw==/original/WI%2FL4z.png) · [Free 2.0 배포 페이지](https://kaylousberg.itch.io/kaykit-adventurers) · [검사한 제작자 GitHub 1.0 사본](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47) · [별도 KayKit 동작 라이브러리](https://kaylousberg.itch.io/kaykit-character-animations)

## 추천 방향

**첫 교체 후보는 Ultimate Modular Men + Women이다.** Beach·Casual·Formal의 성인형 실루엣으로 플레이어와 NPC를 한 스타일로 비교할 수 있고, 휴양지 의상 제작 범위도 가장 작다. 우선 남성 Beach와 여성 Casual 또는 Formal을 같은 햇빛과 카메라에서 검토한다. 특히 어깨를 올렸을 때와 팔꿈치·무릎을 크게 굽혔을 때 피부와 옷이 붙어 보이는지, 여성 원피스가 앉는 자세에서 허벅지와 겹치지 않는지 확인한다. 이 후보의 각진 얼굴이 꾸이년의 부드러운 휴양지 분위기에 맞지 않으면, Universal Base의 리그를 두고 비율·얼굴·의상을 다시 아트 작업하는 방향이 두 번째 선택이다.

1. **모델과 이동 엔진을 분리한다.** 현재 충돌, 점프, 수심, 조작 코드가 월드 위치를 계속 관리한다. 새 모델에는 제자리 보행 클립을 적용하고 실제 이동 속도로 재생률을 조절한다. 걷기·달리기·정지를 전환할 때 클립을 블렌딩하고, 앉기와 수영은 기존 위치를 기준으로 접지·수면 높이를 각각 확인한다. 파일에서 클립의 존재를 확인한 단계이며, 서로 다른 리그로 옮긴 후의 관절 떨림과 발 미끄러짐은 장면에서 검증한다. [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) · [AnimationAction](https://threejs.org/docs/pages/AnimationAction.html) · [SkeletonUtils](https://threejs.org/docs/pages/module-SkeletonUtils.html)
2. **꾸이년 고유 동작을 보존한다.** 비눗방울이 나오는 위치와 머리 위 말풍선을 머리 본에, 컵은 손 본에, 벤치와 해먹은 골반과 시선 기준점에 연결한다. 탑승·하선, 눕기·일어나기, 수영·육지 전환도 각각 시험한다. 달라진 체형에 맞춰 충돌 캡슐과 카메라 높이를 확인한다. 사용자 커스터마이징에는 기본 체형과 리그를 먼저 정하고, 의상·헤어·가방을 호환 범위가 명시된 파츠로 등록할 수 있다.
3. **NPC는 몇 가지 장소를 골라 생활한다.** 산책로 이동, 바다 전망 지점에서 멈추기, 빈 벤치에 앉고 일어나기, 선착장 둘러보기, 해변 휴식을 작은 상태 목록으로 구성한다. NPC마다 산책 속도와 머무는 시간 범위를 주고, 말을 걸면 멈춰 상대를 바라본 뒤 다음 행동을 이어간다. 벤치는 플레이어 조작이 우선하며 NPC가 점유 중이면 다른 지점을 고른다. 시간대별 주민 구성은 활용하고, 이름이나 대화 버튼에 `NPC`를 함께 표시해 실제 방문자와 구분한다.
4. **교체 결정은 실제 해변 화면으로 내린다.** 먼저 서 있는 모습, 걷기·달리기, 앉기, 수영, 컵 받기 화면을 같은 거리에서 비교한다. 그 다음 PC와 모바일에서 8명 동시 표시, 첫 로드 전송량, 프레임, 마찰·옷 관통을 확인한다. 웹에서는 선정한 몸체·의상·동작만 내보내고 동일 인물의 텍스처와 지오메트리는 공유한다.

이번 결과물은 조사 문서다. 애플리케이션 코드와 운영 환경 변경, 유료 에셋 구매는 발생하지 않았다.

## 적용 결과 (2026-12-03)

1번 후보를 적용했다. 남성 Beach, 여성 Casual·Formal을 해변에 넣고 앉기·눕기·수영·점프는 UAL1·2에서 리타게팅했다. 남녀 리그의 고유 보폭이 달라 보행 재생률을 모델별로 계산한다. Formal 원피스는 앉으면 치마 메시가 허벅지 웨이트를 따라 납작한 판처럼 앞으로 뻗는다. 그래서 벤치에 앉는 NPC는 Casual로 바꿨고, 플레이어가 `?avatar=formal`로 앉으면 이 문제가 그대로 보인다. 해변용 여성 수영복은 여전히 없다. 현재 상태와 다음 후보는 [인수인계 문서](PHASE_1_HANDOFF.md#꾸이년-캐릭터-교체-상태-2026-12-03-claude-code--다음-담당)를 본다.
