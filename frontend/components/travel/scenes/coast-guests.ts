import * as THREE from 'three';
import {box, ellipse, type Spot} from './model';
import type {CoastTraveler, CoastTravelerFactory} from './quaternius-traveler';
import {createCoastTraveler, type CoastOutfit} from './coast-traveler';
import {createBubbleArm} from './bubble-gesture';
import {solidFromMesh, type Solid} from './character-collision';
import {terrainHeight} from './beach-landscape';

const beachClock = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Ho_Chi_Minh', hour: 'numeric', hourCycle: 'h23'});
export function beachShift(now = new Date()) {
  const hour = Number(beachClock.format(now));
  return hour >= 6 && hour < 12 ? 0 : hour >= 12 && hour < 18 ? 1 : 2;
}

// The row order follows the same service window and seven gathering places.
const guests = [
  [
    ['안', '카페 직원', '좋은 아침이에요. 어떤 음료를 드릴까요?', '#729989'],
    ['린', '아침 산책객', '아침에는 바람이 선선해서 맨발로 걷기 좋아요.', '#9ebf80'],
    ['바오', '어선 선주', '오른쪽에 묶인 어선은 타도 괜찮아요. 부표 바깥도 둘러보세요.', '#77a4c0'],
    ['지우', '달리기 동호인', '야자수 길 한 바퀴만 더 돌고 쉴 생각이에요.', '#dc795e'],
    ['수안', '카페 단골', '해가 높아지기 전에 그늘 자리를 맡아 뒀어요.', '#dac187'],
    ['민', '새를 보는 사람', '선착장 끝에 가면 바닷새가 가까이 지나가요.', '#b799c7'],
    ['하', '모래를 빗는 관리인', '비치베드를 펴 뒀어요. 맘에 드는 자리에 누워 보세요.', '#83ad9e'],
    ['유나', '일출 사진을 찍는 사람', '얕은 바다에서 빛이 반사되는 게 사진에 제일 잘 나와요.', '#267a78'],
  ],
  [
    ['마이', '카페 직원', '어서 오세요. 시원한 음료 한 잔 어떠세요?', '#529086'],
    ['다나', '조개를 줍는 여행자', '모래 사이를 가만히 보면 작은 분홍 조개가 보여요.', '#315fa1'],
    ['현', '어선을 살피는 사람', '배에 타면 이 근처를 돌아보고 다시 선착장에 묶어 주세요.', '#a3b97d'],
    ['니', '해변에 놀러 온 대학생', '조금 걷다가 해먹에서 쉬고 가려고요.', '#d589a0'],
    ['리오', '사진을 고르는 여행자', '오늘은 카페 창문 너머 바다색이 특히 예뻐요.', '#b091c6'],
    ['투', '모자를 파는 동네 주민', '햇볕이 강하면 야자수 아래 쉬었다 가요.', '#d7b564'],
    ['보라', '수영하고 나온 사람', '이쪽 바다는 발이 닿는 데까지 물이 참 맑아요.', '#6caabb'],
    ['펑', '해변에서 쉬는 도예가', '물수제비는 납작한 돌이 제일 멀리 가더라고요.', '#afa0d2'],
  ],
  [
    ['타오', '카페 직원', '산책하고 오셨나요? 어떤 음료로 준비해 드릴까요?', '#a57655'],
    ['수', '퇴근 후 산책객', '일이 끝나고 이 길을 걷고 나면 머리가 맑아져요.', '#a095c0'],
    ['득', '귀항한 어부', '배는 해안 가까이에서만 돌고, 여기로 다시 돌아오면 돼요.', '#729ab3'],
    ['은', '쉬러 나온 여행자', '바람 때문에 해먹이 조금씩 흔들리는 게 좋아요.', '#b99275'],
    ['훈', '동네 카페 손님', '바다 쪽 창에 앉아 있으면 시간이 느리게 가는 것 같아요.', '#679588'],
    ['비', '해안 풍경을 그리는 사람', '저 멀리 섬이 안 보일 듯 보이는 색을 그리고 있어요.', '#dfb66e'],
    ['아라', '모래성을 구경하는 사람', '같은 양동이로도 조금씩 다른 모양이 나와서 재미있어요.', '#a43f74'],
    ['남', '하루를 마친 해변 관리인', '한 바퀴 더 돌고 선착장 쪽부터 정리해야겠어요.', '#8aaf87'],
  ],
] as const;

const followups = [
  ['코코넛 워터는 드실 때 가장 차가운 걸 골라 드릴게요.', '이 시간에는 발자국이 저하고 갈매기 것뿐일 때도 있어요.',
    '파도 속에서도 부표 색은 잘 보여요. 검은 바위 쪽만 조금 비켜 가세요.', '사실 달리기보다 끝나고 마시는 망고 주스 때문에 나와요.',
    '매일 와도 그늘은 항상 조금씩 다른 데 생겨요.', '아까 흰 새가 수면을 스치더니 작은 물고기를 낚았어요.',
    '바람이 바다에서 불면 이쪽 모래부터 결이 생겨요.', '오늘 찍은 사진은 집에 가서 엽서로 보내려고요.'],
  ['조금 더 가벼운 걸 원하면 연꽃차가 좋아요.', '가장 예쁜 건 가져가지 않고 물가에 그대로 뒀어요.',
    '저 섬 뒤는 바람이 달라요. 저는 물결을 보고 선착장 쪽으로 일찍 돌아와요.', '친구랑 왔는데 그 친구는 카페 메뉴를 정하느라 아직도 안 나왔어요.',
    '비행기 창에서 내려다본 바다랑 가까이서 보는 색이 전혀 달라요.', '저는 얇은 끈이 달린 모자가 좋아요. 두 손을 비우고 걸을 수 있거든요.',
    '물이 깊어지기 전까지는 모래 물결이 발밑에서 다 보여요.', '돌을 던질 때 세기보다 손목 각도가 어렵더라고요.'],
  ['산책 뒤엔 연꽃차가 잘 어울려요.', '오늘은 신발을 들고 발에 파도가 닿는 데까지 갈 생각이에요.',
    '다음 손님도 탈 수 있게 내릴 땐 배를 선착장에 붙여 주세요.', '잠깐만 쉬려고 왔는데 해먹에선 자꾸 눈이 감겨요.',
    '지난번엔 빗소리를 들으면서 창가에서 한 시간을 보냈어요.', '파도를 흰색으로만 그리면 물결이 멈춘 것처럼 보여요.',
    '아까 누가 탑을 만들다 무너뜨렸는데, 오히려 더 그럴듯한 성벽이 됐어요.', '모래 위 자국은 내일이면 바람이 정리해 주겠죠.'],
];

const looks: CoastOutfit[][] = [
  [{hairStyle: 'bun', silhouette: 'slim'}, {hairStyle: 'pony', silhouette: 'slim'}, {}, {hairStyle: 'bob', silhouette: 'slim', clothes: 'rashguard'},
    {}, {hairStyle: 'bun', silhouette: 'slim'}, {hairStyle: 'crop'}, {hairStyle: 'pony', clothes: 'two-piece', silhouette: 'slim'}],
  [{hairStyle: 'bob', silhouette: 'slim'}, {hairStyle: 'bun', silhouette: 'slim', clothes: 'two-piece'}, {},
    {hairStyle: 'pony', silhouette: 'slim'}, {hairStyle: 'crop'}, {}, {hairStyle: 'pony', silhouette: 'slim', clothes: 'one-piece'},
    {hairStyle: 'crop', clothes: 'rashguard'}],
  [{hairStyle: 'pony', silhouette: 'slim'}, {hairStyle: 'crop'}, {}, {hairStyle: 'bob', silhouette: 'slim', clothes: 'one-piece'},
    {hairStyle: 'crop'}, {hairStyle: 'bun', silhouette: 'slim'}, {hairStyle: 'pony', silhouette: 'slim', clothes: 'two-piece'}, {}],
];

type GuestStop = {x: number; z: number; face: number; pause: number; seat?: boolean};
const seaFace = Math.PI;
const guestWalks = new Map<number, GuestStop[]>([
  [1, [{x: -10.55, z: .15, face: seaFace, pause: 4.5}, {x: -8.35, z: .55, face: seaFace, pause: 6}]],
  [2, [{x: 21.28, z: -2.35, face: seaFace, pause: 6}, {x: 21.15, z: -.45, face: 1.9, pause: 4}]],
  [3, [{x: -5.86, z: 20.7, face: seaFace, pause: 3}, {x: -4.1, z: 19.4, face: 1.85, pause: 2}]],
  [5, [{x: 3.86, z: 21.7, face: -.7, pause: 3.5}, {x: 5.16, z: 22.23, face: seaFace, pause: 5}]],
  [6, [{x: 9.75, z: 6.6, face: seaFace, pause: 5}, {x: 13.3, z: 8.08, face: seaFace, pause: 3},
    {x: 16.4, z: 8.02, face: seaFace, pause: 1}, {x: 16.4, z: 9.12, face: seaFace, pause: 8, seat: true},
    {x: 16.4, z: 8.02, face: seaFace, pause: 1}, {x: 13.3, z: 8.08, face: seaFace, pause: 2}]],
]);
const guestBench = {x: 16.4, z: 9.12, y: terrainHeight(16.4, 9.17) + .315};

// The legacy preview uses the original patrol loops.
const strolls = new Map([[1, [1.45, .45, .58]], [3, [1.12, .52, .77]], [5, [.82, .51, .73]], [6, [.68, .31, .84]]]);

export function createCoastGuests(scene: THREE.Scene, hut: THREE.Group, solids: Solid[], createTraveler?: CoastTravelerFactory) {
  const places = [
    {x: -3.38, y: .26, z: 2.18, yaw: .04, host: hut, prompt: [3.42, 16.21]},
    ...[[-9.6, .15, 2.1], [21, -1.9, .52], [-4.9, 20.25, .52], [12.98, 16.38, .42],
      [4.5, 22.0, -1.52], [7.5, 4.7, 2.45], [-27.4, .32, 2.8]].map(([x, z, yaw]) =>
      ({x, y: terrainHeight(x, z), z, yaw, host: scene, prompt: [x, z]})),
  ];
  const positions = places.map((place, index) => {
    const position = new THREE.Group();
    position.position.set(place.x, place.y, place.z);
    position.rotation.y = place.yaw;
    place.host.add(position);
    const collider = index ? box(position, '#ffffff', .47, 1.44, .34, 0, .72, 0) : undefined;
    const solid = collider && solidFromMesh('해변 방문자', collider);
    if (collider && solid) {
      collider.visible = false;
      solids.push(solid);
      ellipse(position, '#baaa87', .27, 0, .014, 0, 1, .08, .78, 12);
    }
    const spot: Spot = {id: `coast-guest-${index}`, label: '', x: place.prompt[0], z: place.prompt[1],
      radius: index ? 1.8 : 2.1, action: index ? 'npc' : 'cafe'};
    return {position, spot, place, collider, solid};
  });
  let shift = beachShift();
  let nextReview = 30;
  let currentTime = 0;
  let staffHolding = false;
  let speech: {name: string; text: string; anchor: THREE.Object3D; endsAt: number} | undefined;
  const handPoint = new THREE.Vector3();
  const speechPoint = new THREE.Vector3();
  const grip = new THREE.Vector3(.13, 1.02, .38);
  function enterShift() {
    return positions.map(({position, place, spot, collider, solid}, index) => {
      const [name, , dialogue, shirt] = guests[shift][index];
      const appearance = looks[shift][index];
      const female = index === 0 || appearance.silhouette === 'slim';
      // Guest 6 sits on the bench; the Formal dress skirt stretches into a flat panel when seated.
      const model = female ? (index === 1 && shift !== 1 ? 'formal' : 'casual') : 'beach';
      const outfit = {shirt,
        showBag: !appearance.clothes && (index === 3 || index === 5 || index === 7),
        showHat: index !== 0 && !appearance.hairStyle && (index + shift) % 3 !== 0,
        shorts: ['#566b6f', '#486e75', '#63734f'][shift],
        stripe: ['#e9c38d', '#f1e7c7', '#d8ba8f'][index % 3],
        skin: ['#c8845b', '#b77e5a', '#dda480'][(index + shift) % 3], ...appearance};
      const traveler: CoastTraveler = createTraveler?.(position, {...outfit, model, height: index === 0 ? 1.61 : 1.62 + index % 3 * .035})
        ?? createCoastTraveler(position, outfit);
      traveler.idle(0);
      traveler.root.traverse(object => { if (object instanceof THREE.Mesh) object.castShadow = false; });
      spot.label = index ? `${name}에게 말 걸기` : `${name}에게 음료 주문하기`;
      const walk = strolls.get(index);
      const stops = createTraveler && guestWalks.get(index);
      const pace = .8 + ((index + shift) % 4) * .15;
      let stop = stops ? (index === 6 ? 0 : (index + shift) % stops.length) : 0;
      let waiting = (index % 4) * .75;
      let seated = false;
      let visiting = false;
      let restHeading = place.yaw;
      let presence = 'idle';
      let route = index;
      let gait = 0;
      let last = currentTime;
      let spoken = -Infinity;
      let answer = false;
      return {spot, traveler, arm: index === 0 ? createBubbleArm(traveler.root, traveler.root, 'L') : undefined,
        talk() {
          spoken = currentTime;
          const text = answer && index ? followups[shift][index] : dialogue;
          if (index) speech = {name: createTraveler ? `NPC · ${name}` : name, text, anchor: traveler.speechAnchor, endsAt: currentTime + 6};
          else {
            speech = undefined;
            spot.feedback = `${name} · ${text}`;
          }
          answer = !answer;
        },
        animate(time: number, reduced: boolean, player: THREE.Vector3) {
          const elapsed = Math.min(.05, time - last);
          last = time;
          const age = time - spoken;
          const distance = Math.hypot(player.x - position.position.x, player.z - position.position.z);
          let heading = place.yaw;
          let stride = 0;
          const playerAtSeat = Math.hypot(player.x - guestBench.x, player.z - guestBench.z) < 2.25;
          function move(x: number, z: number, speed: number) {
            const dx = x - position.position.x, dz = z - position.position.z;
            const length = Math.hypot(dx, dz);
            if (length < .07) return true;
            heading = Math.atan2(dx, dz);
            const step = Math.min(length, elapsed * speed);
            const px = position.position.x + dx * step / length;
            const pz = position.position.z + dz * step / length;
            if (Math.hypot(px - player.x, pz - player.z) <= .73 && Math.abs(player.y - position.position.y) < 1.45) return false;
            position.position.set(px, terrainHeight(px, pz), pz);
            gait += step / .79;
            stride = elapsed > 0 ? step / elapsed : 0;
            return false;
          }
          if (seated && playerAtSeat) {
            seated = false;
            visiting = false;
            position.position.set(16.4, terrainHeight(16.4, 8.02), 8.02);
            stop = (stop + 2) % stops!.length;
            waiting = 0;
          }
          if (index && age < 3 && distance < 3.2) {
            heading = Math.atan2(player.x - position.position.x, player.z - position.position.z);
          } else if (stops) {
            if (waiting > 0) {
              waiting -= elapsed;
              heading = restHeading;
            } else {
              const next = stops[stop];
              if (next.seat && playerAtSeat) {
                stop = (stop + 2) % stops.length;
              } else if (move(next.x, next.z, pace)) {
                restHeading = next.face;
                heading = restHeading;
                waiting = next.pause + (index + shift) % 3;
                if (next.seat) {
                  position.position.set(guestBench.x, guestBench.y, guestBench.z);
                  seated = true;
                  visiting = true;
                  traveler.rest('sit');
                } else if (visiting) {
                  visiting = false;
                  seated = false;
                }
                stop = (stop + 1) % stops.length;
              } else if (seated) {
                seated = false;
                visiting = false;
              }
            }
          } else if (walk) {
            const [width, depth, tempo] = walk;
            const next = route + elapsed * tempo;
            const x = place.x + Math.sin(next) * width;
            const z = place.z + Math.cos(next) * depth;
            const dx = x - position.position.x, dz = z - position.position.z;
            const delta = Math.hypot(dx, dz);
            if (delta > .001) {
              heading = Math.atan2(dx, dz);
              const step = Math.min(1, elapsed * 1.03 / delta);
              const px = position.position.x + dx * step;
              const pz = position.position.z + dz * step;
              if (Math.hypot(px - player.x, pz - player.z) > .67 || Math.abs(player.y - position.position.y) > 1.45) {
                position.position.set(px, terrainHeight(px, pz), pz);
                spot.x = px;
                spot.z = pz;
                if (collider && solid) Object.assign(solid, solidFromMesh(solid.name, collider));
                route = next;
                gait += delta * step / .79;
                stride = elapsed ? Math.min(.8, delta * step / elapsed) : 0;
              }
            }
          }
          const turn = Math.atan2(Math.sin(heading - position.rotation.y), Math.cos(heading - position.rotation.y));
          position.rotation.y += turn * (1 - Math.exp(-elapsed * 7));
          const greet = index && !reduced ? THREE.MathUtils.smoothstep(age, 0, .2) *
            (1 - THREE.MathUtils.smoothstep(age, 1.0, 1.55)) : 0;
          if (createTraveler && index) {
            spot.x = position.position.x;
            spot.z = position.position.z;
            if (collider && solid) Object.assign(solid, solidFromMesh(solid.name, collider));
          }
          presence = seated ? 'bench' : stride > .08 ? 'walking' : waiting > 0 ? 'watching' : 'idle';
          if (seated) traveler.updateRest?.(elapsed);
          else traveler.idle(createTraveler ? time : reduced ? 0 : time + place.x, greet, gait % 1, stride);
        },
        presence() { return presence;
        },
      };
    });
  }

  let actors = enterShift();
  return {
    spots: positions.map(place => place.spot),
    talk(spot: Spot) { actors.find(actor => actor.spot === spot)?.talk(); },
    speech() { return speech; },
    guestStates() { return actors.map(actor => actor.presence()); },
    hold(active: boolean) { staffHolding = active; },
    offer(amount: number, result: THREE.Vector3) {
      const {traveler, arm} = actors[0];
      traveler.idle(currentTime);
      arm?.reach(grip, amount, handPoint);
      traveler.root.localToWorld(result.copy(handPoint));
    },
    update(time: number, reduced: boolean, player: THREE.Vector3) {
      currentTime = time;
      if (speech && (time >= speech.endsAt || player.distanceToSquared(speech.anchor.getWorldPosition(speechPoint)) > 64)) speech = undefined;
      if (time >= nextReview && !staffHolding) {
        nextReview = time + 30;
        const now = beachShift();
        if (now !== shift) {
          shift = now;
          speech = undefined;
          for (const {traveler} of actors) traveler.dispose();
          actors = enterShift();
        }
      }
      actors.forEach((actor, index) => { if (index !== 0 || !staffHolding) actor.animate(time, reduced, player); });
    },
  };
}
