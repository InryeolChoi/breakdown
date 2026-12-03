import * as THREE from 'three';
import type {RestActivity, Spot, World} from './model';
import {sign} from './model';
import {relief} from './beach-landscape';
import {colliders, drifting, gradientSky, prepareTravelers, ridges, sunlight, terrain} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';
import {solidFromMesh} from './character-collision';

// Japan — a snowy mountain inn with an open-air hot spring. Snow falls the whole time, steam
// rolls off the spring, a bamboo spout knocks now and then, and a stepping-stone path loops past
// a small shrine and a lookout over the valley.

const bounds: World['bounds'] = [-24, 24, -21, 25];
const spring = {x: 10, z: -3, rx: 4.2, rz: 3.1};
const waterLevel = -.12;

function springRadius(x: number, z: number) {
  return Math.hypot((x - spring.x) / spring.rx, (z - spring.z) / spring.rz);
}
function inSpring(x: number, z: number) {
  return springRadius(x, z) < 1;
}
// Flat inn yard, rising snowbanks toward the edges, a bowl for the spring.
function ground(x: number, z: number) {
  const edge = Math.max(0, Math.max(Math.abs(x) - 17, z - 18, -z - 15));
  return edge * edge * .07 + ridges(x, z, 3) * .12;
}
export function elevation(x: number, z: number) {
  const r = springRadius(x, z);
  if (r < 1) return -.78 + r * r * .3;
  if (porch(x, z)) return .45;
  return ground(x, z);
}
function porch(x: number, z: number) {
  return x > -9 && x < 9 && z > -14.4 && z < -12.6;
}

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

function pine(scene: THREE.Scene, solids: ReturnType<typeof colliders>, x: number, z: number, height: number) {
  const base = ground(x, z);
  const trunk = solids.cylinder(scene, '소나무', '#5a4334', .14, .22, height * .35, x, base + height * .17, z, {sides: 6});
  for (let i = 0; i < 4; i++) {
    const tier = new THREE.Mesh(new THREE.ConeGeometry(height * (.34 - i * .065), height * .34, 7), solids.paint(i % 2 ? '#2f5a4a' : '#3a6a54', .9));
    tier.position.set(x, base + height * (.38 + i * .17), z);
    tier.rotation.y = i * .7 + x;
    tier.castShadow = true;
    scene.add(tier);
    const snow = new THREE.Mesh(new THREE.ConeGeometry(height * (.25 - i * .05), height * .13, 7), solids.paint('#f4f7fb', .95));
    snow.position.set(x, base + height * (.47 + i * .17), z);
    snow.rotation.y = tier.rotation.y;
    scene.add(snow);
  }
  return trunk;
}

function lantern(scene: THREE.Scene, kit: ReturnType<typeof colliders>, x: number, z: number, glow: THREE.Material) {
  const y = ground(x, z);
  kit.cylinder(scene, '석등', '#9a978f', .16, .2, .5, x, y + .25, z, {sides: 6});
  kit.box(scene, undefined, '#a6a39a', .48, .1, .48, x, y + .55, z);
  const light = new THREE.Mesh(new THREE.BoxGeometry(.3, .28, .3), glow);
  light.position.set(x, y + .74, z);
  scene.add(light);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(.42, .3, 4), kit.paint('#8f8c84'));
  cap.position.set(x, y + 1.03, z);
  cap.rotation.y = Math.PI / 4;
  scene.add(cap);
  const snow = new THREE.Mesh(new THREE.ConeGeometry(.36, .14, 4), kit.paint('#f6f8fb'));
  snow.position.set(x, y + 1.15, z);
  snow.rotation.y = Math.PI / 4;
  scene.add(snow);
}

function snowmanActivity(group: THREE.Group, sound: (point: THREE.Vector3) => void): RestActivity {
  const parts = group.children.slice();
  parts.forEach(part => { part.visible = false; });
  const names = ['아래 눈덩이 굴리기', '몸통 올리기', '머리 올리기', '눈과 코 달기', '목도리 둘러 주기'];
  let built = 0;
  let work: number | undefined;
  return {
    hint: () => work !== undefined ? '눈을 다지는 중' : built >= names.length ? '일어나기' : names[built],
    progress: () => built,
    update(_input, time) {
      if (work === undefined || time - work < .7) return;
      work = undefined;
      // Body parts and the face come in groups: base, middle, head, face (eyes, nose), scarf.
      const groups = [[0], [1], [2], [3, 4, 5], [6, 7]];
      for (const index of groups[built]) if (parts[index]) parts[index].visible = true;
      built++;
      sound(group.getWorldPosition(new THREE.Vector3()));
    },
    act(time) { if (work === undefined && built < names.length) work = time; },
    pose(time) { return {amount: work === undefined ? 0 : Math.sin(Math.min(1, (time - work) / .7) * Math.PI), pour: false}; },
  };
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  // Blue hour after a snowfall: a dim cool sky with the last warm glow behind the western ridge,
  // so the inn's paper screens, the lanterns and the steam carry the warmth.
  gradientSky(scene, '#a7a9bd', '#34476b', new THREE.Vector3(-.8, .08, -.6), '#f0a77c');
  sunlight(scene, {sky: '#a9bbd8', ground: '#59637a', sun: '#ffc79a', hemisphere: 1.35, intensity: .75, from: [-30, 9, -20], reach: 34});
  const kit = colliders();
  const {solids} = kit;

  const field = terrain(scene, {width: 66, depth: 64, x: 0, z: 2, segments: 72, height: elevation,
    color: (x, z, y) => inSpring(x, z) ? '#7d958f' : y > 2.2 ? '#d7dfea' : Math.abs(ridges(x * 2, z * 2, 1)) > .55 ? '#c9d3e1' : '#dde4ee'});
  // Far mountains: snow-capped reliefs around the valley.
  [[-70, -90, 46, 30, 26], [-10, -120, 60, 42, 30], [60, -96, 48, 34, 24], [96, -30, 40, 26, 22], [-96, -20, 40, 24, 22], [20, 110, 70, 28, 30], [-70, 90, 50, 26, 24]]
    .forEach(([x, z, w, h, d], i) => {
      relief(scene, '#7d8f9e', x, -6, z, w, h, d, i * 3);
      relief(scene, '#f1f4f8', x, h * .55 - 6, z, w * .42, h * .42, d * .42, i * 3 + 1);
    });

  // Stepping-stone path: inn → spring → shrine → lookout → inn.
  const path: [number, number][] = [];
  const loop: [number, number][] = [[0, -11], [5, -7.5], [4, 2], [-6, 5], [-14, 6], [-12, 14], [0, 18], [8, 12], [5, 2]];
  for (let i = 0; i < loop.length - 1; i++) {
    const [ax, az] = loop[i], [bx, bz] = loop[i + 1];
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / .9);
    for (let s = 0; s < steps; s++) path.push([THREE.MathUtils.lerp(ax, bx, s / steps), THREE.MathUtils.lerp(az, bz, s / steps)]);
  }
  const stoneGeometry = new THREE.CylinderGeometry(.34, .38, .1, 7);
  const stoneMaterial = kit.paint('#8c8a85', .9);
  const stones = new THREE.InstancedMesh(stoneGeometry, stoneMaterial, path.length);
  const place = new THREE.Object3D();
  path.forEach(([x, z], i) => {
    place.position.set(x + Math.sin(i * 3.1) * .12, elevation(x, z) + .03, z + Math.cos(i * 2.3) * .12);
    place.rotation.y = i;
    place.scale.setScalar(.85 + (i % 3) * .1);
    place.updateMatrix();
    stones.setMatrixAt(i, place.matrix);
  });
  stones.receiveShadow = true;
  scene.add(stones);
  const nearPath = (x: number, z: number) => path.some(([px, pz]) => Math.hypot(px - x, pz - z) < .55);

  // Inn: raised porch, sliding screens glowing warm, dark roof under a thick snow layer.
  const inn = new THREE.Group();
  scene.add(inn);
  kit.box(inn, '여관 툇마루', '#8a6446', 18, .45, 1.8, 0, .225, -13.5, {top: true});
  for (const x of [-3, -1.8]) kit.box(inn, '툇마루 계단', '#7b5a40', 1.2, .22, .5, x + 2.4, .11, -12.35, {top: true});
  kit.box(inn, '여관 벽', '#6b4c38', 18, 3.4, 5.2, 0, 2.15, -17);
  const shoji = new THREE.MeshStandardMaterial({color: '#fff1cf', emissive: '#ffc06e', emissiveIntensity: 1.05, roughness: .9});
  for (let i = 0; i < 8; i++) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.1), shoji);
    screen.position.set(-7.6 + i * 2.17, 1.55, -14.39);
    inn.add(screen);
    const frame = kit.box(inn, undefined, '#3e2c22', .08, 2.2, .06, -6.7 + i * 2.17, 1.55, -14.37);
    frame.castShadow = false;
  }
  for (const x of [-8.9, -4.4, 0, 4.4, 8.9]) kit.cylinder(inn, '여관 기둥', '#4f3828', .14, .14, 3.2, x, 1.6, -12.75, {sides: 8});
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(.1, 7.2, 2.4, 4, 1), kit.paint('#3b3e45', .7));
  roof.scale.set(1.85, 1, .62);
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, 5, -16.4);
  roof.castShadow = true;
  inn.add(roof);
  const roofSnow = new THREE.Mesh(new THREE.CylinderGeometry(.1, 6.6, 1.9, 4, 1), kit.paint('#f5f8fc', .95));
  roofSnow.scale.set(1.85, 1, .62);
  roofSnow.rotation.y = Math.PI / 4;
  roofSnow.position.set(0, 5.5, -16.4);
  inn.add(roofSnow);
  const noren = sign(inn, ['ゆ', '雪見の湯'], 0, 2.55, -14.33, 1.6, .55, '#2e4f78', '#f3efe4');
  noren.position.z = -14.3;
  const glow = new THREE.MeshStandardMaterial({color: '#ffe3a6', emissive: '#ffb553', emissiveIntensity: 1.1});
  for (const x of [-6, 6]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, .5, 10), glow);
    lamp.position.set(x, 2.6, -12.9);
    inn.add(lamp);
  }
  const lights = [new THREE.PointLight('#ffb15c', 14, 12), new THREE.PointLight('#ffb866', 9, 9)];
  lights[0].position.set(0, 2.4, -12); lights[1].position.set(10, 1.6, -3);
  scene.add(...lights);

  // Open-air spring: rock ring, steaming water, bamboo spout, wooden fence on the far side.
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({color: '#a3d6d0', emissive: '#3e6f6a', emissiveIntensity: .45, transparent: true, opacity: .86, roughness: .12}));
  water.rotation.x = -Math.PI / 2;
  water.scale.set(spring.rx, spring.rz, 1);
  water.position.set(spring.x, waterLevel, spring.z);
  scene.add(water);
  for (let i = 0; i < 26; i++) {
    const angle = i / 26 * Math.PI * 2;
    const x = spring.x + Math.cos(angle) * (spring.rx + .35), z = spring.z + Math.sin(angle) * (spring.rz + .35);
    const size = .45 + (i % 4) * .1;
    const rock = relief(scene, i % 3 ? '#76736d' : '#85827a', x, ground(x, z) + size * .2, z, size, size * .55, size * .8, i);
    rock.castShadow = true;
    if (i % 2 === 0 && Math.sin(angle) < .2) solids.push(solidFromMesh('온천 바위', rock, true));
    const cap = relief(scene, '#f4f7fb', x, ground(x, z) + size * .5, z, size * .7, size * .18, size * .55, i + 50);
    cap.castShadow = false;
  }
  for (let i = 0; i < 14; i++) kit.cylinder(scene, '대나무 울타리', i % 2 ? '#8a9a5a' : '#9fae68', .06, .06, 2.1, 14.8 + Math.sin(i) * .1, 1.05 + ground(15, -6 + i * .6), -7 + i * .62, {sides: 6});
  const spout = new THREE.Group();
  spout.position.set(spring.x + 3.2, ground(13.2, -5.6), -5.6);
  scene.add(spout);
  kit.cylinder(spout, undefined, '#9fae68', .05, .05, .9, 0, .45, 0, {sides: 6});
  const knocker = kit.cylinder(spout, undefined, '#a8b86e', .055, .055, .9, 0, .82, 0, {sides: 6});
  knocker.rotation.z = Math.PI / 2 - .35;
  const steam = drifting(scene, {count: 90, color: '#ffffff', size: .55, opacity: .14,
    min: new THREE.Vector3(spring.x - spring.rx, waterLevel, spring.z - spring.rz), max: new THREE.Vector3(spring.x + spring.rx, 2.6, spring.z + spring.rz),
    drift: (i, time, out) => out.set(Math.sin(time * .4 + i) * .12, .32 + (i % 5) * .05, Math.cos(time * .3 + i) * .1)});
  const snow = drifting(scene, {count: 900, color: '#ffffff', size: .07, opacity: .9,
    min: new THREE.Vector3(-30, -1, -26), max: new THREE.Vector3(30, 16, 30),
    drift: (i, time, out) => out.set(Math.sin(time * .5 + i * .37) * .3 + .15, -.55 - (i % 7) * .06, Math.cos(time * .4 + i * .21) * .25)});

  // Shrine: red torii and a small offering box at the end of the west path.
  const shrine = new THREE.Group();
  shrine.position.set(-15, ground(-15, 6.5), 6.5);
  shrine.rotation.y = Math.PI / 2;
  scene.add(shrine);
  for (const side of [-1, 1]) kit.cylinder(shrine, '도리이 기둥', '#c4442f', .13, .15, 3.2, side * 1.3, 1.6, 0, {sides: 10});
  kit.box(shrine, undefined, '#b23b29', 3.6, .2, .3, 0, 3.05, 0);
  kit.box(shrine, undefined, '#2b2522', 4.1, .16, .4, 0, 3.32, 0);
  kit.box(shrine, undefined, '#f4f7fb', 4, .1, .4, 0, 3.45, 0);
  kit.box(shrine, '새전함', '#6b4a33', .9, .6, .6, 0, .3, -2.2);
  const shrineBell = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), kit.paint('#d2a54a', .3));
  shrineBell.position.set(0, 1.9, -2.2);
  shrine.add(shrineBell);

  // Lookout with a bench over the valley, stone lanterns along the path, pines all around.
  kit.box(scene, '전망 벤치', '#8b6b4e', 1.8, .12, .55, 0, ground(0, 19.2) + .46, 19.2, {top: true});
  for (const x of [-.7, .7]) kit.box(scene, undefined, '#5a4334', .1, .42, .5, x, ground(0, 19.2) + .21, 19.2);
  for (const [x, z] of [[2.6, -9], [5.5, 4], [-9, 5.2], [-13, 11], [4, 17], [7, 9]]) lantern(scene, kit, x, z, glow);
  const pineSpots: [number, number, number][] = [[-19, -10, 7], [-21, -2, 8], [-19, 9, 6.5], [-20, 17, 7.5], [-9, 21, 6], [9, 22, 7],
    [19, 17, 8], [21, 6, 6.5], [20, -12, 7], [-11, -9, 5], [-10.5, 14.5, 5.5], [13, 15, 5], [17, -16, 6], [-16, -16, 6.5]];
  for (const [x, z, h] of pineSpots) pine(scene, kit, x, z, h);

  // Snowman spot and the snowball target board on a slope.
  const snowman = new THREE.Group();
  snowman.position.set(-6, ground(-6, 9.5), 9.5);
  scene.add(snowman);
  const white = kit.paint('#f7f9fc', .95);
  [[.42, .4], [.3, 1.0], [.22, 1.46]].forEach(([r, y]) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), white);
    ball.position.y = y;
    ball.castShadow = true;
    snowman.add(ball);
  });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.03, 6, 4), kit.paint('#222222'));
    eye.position.set(side * .08, 1.52, .19);
    snowman.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(.035, .16, 6), kit.paint('#e8793a'));
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.46, .27);
  snowman.add(nose);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(.24, .05, 6, 14), kit.paint('#b8323a'));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 1.27;
  snowman.add(scarf);
  const tail = kit.box(snowman, undefined, '#b8323a', .08, .3, .03, .14, 1.12, .2);
  tail.castShadow = false;
  const snowmanWork = snowmanActivity(snowman, point => world.onSound?.('sand-work', point));

  const target = new THREE.Group();
  target.position.set(-2, ground(-2, -6) , -6);
  target.rotation.y = Math.PI * .25;
  scene.add(target);
  kit.box(target, '과녁 판', '#7a5a3f', 1.5, 1.5, .1, 0, 1.25, 0);
  ['#f1ece0', '#3a6aa8', '#f1ece0', '#c4442f', '#f1d36b'].forEach((color, i) => {
    const ring = new THREE.Mesh(new THREE.CircleGeometry(.62 - i * .12, 24), kit.paint(color));
    ring.position.set(0, 1.25, .06 + i * .002);
    target.add(ring);
  });
  for (const side of [-1, 1]) kit.cylinder(target, '과녁 다리', '#5a4334', .05, .05, 1.2, side * .55, .6, -.05, {sides: 6});
  const throwFrom = new THREE.Vector3(3.2, 0, -.2);
  const splats: THREE.Mesh[] = [];
  const snowballs = Array.from({length: 3}, () => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.09, 10, 8), white);
    mesh.visible = false;
    mesh.castShadow = true;
    scene.add(mesh);
    return {mesh, start: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), score: 0, flight: 0};
  });
  let nextBall = 0;

  const server = createServer(scene, {
    name: '여관 주인 유키', model: 'formal', at: [-5.5, -13.4, 0], counter: [-5.5, -11.6], elevation,
    outfit: {shirt: '#5b3f6e', silhouette: 'slim'}, createTraveler,
    lines: ['온천은 천천히, 어깨까지 담그세요.', '눈 오는 날의 노천탕이 제일이에요.', '대나무 소리가 들리면 한 번 숨을 내쉬어 보세요.'],
    menu: {title: '여관 다실', prompt: '따뜻한 것 한 잔 드릴까요?', items: [
      {name: '녹차', color: '#9fb35a'}, {name: '유자차', color: '#e8b440'}, {name: '아마자케', color: '#efe6d2'}]},
  });
  const visitors = createStrollers(scene, [
    {name: '등산객 하루토', model: 'beach', outfit: {shirt: '#9d3b32'}, stops: [[0, 17.5, 0], [-12, 13, -Math.PI / 2], [-6, 4.8, Math.PI], [4.5, 1.5, Math.PI / 2]],
      lines: ['저 봉우리 너머가 오늘 넘어온 고개예요.', '눈이 소리를 다 먹어서 조용하죠.']},
    {name: '여행자 아오이', model: 'casual', outfit: {shirt: '#e7e1d6', silhouette: 'slim'}, stops: [[-13, 7, -Math.PI / 2], [6, 11.5, 0], [1, -10, Math.PI]],
      lines: ['신사에서 방울을 울리면 한 해가 맑아진대요.', '온천에서 나오면 녹차 한 잔 꼭 드세요.']},
  ], elevation, createTraveler);

  let knock = 8;
  const world: World = {
    background: '#7f8aa3', fog: '#8d97ae', fogRange: [26, 150], camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [3, 3], bounds, blocks: [], createTraveler,
    exploration: {
      elevation, surfaces: [field], solids, waterLevel,
      allows: (x, z) => x >= bounds[0] && x <= bounds[1] && z >= bounds[2] && z <= bounds[3] && ground(x, z) < 2.6,
      surfaceAt: (x, z) => porch(x, z) ? 'wood' : nearPath(x, z) ? 'stone' : 'snow',
      waterDepth: (x, z) => inSpring(x, z) ? Math.max(0, waterLevel - elevation(x, z)) : 0,
    },
    spots: [
      ...visitors.spots, server.spot,
      {id: 'soak', label: '온천에 몸 담그기', x: spring.x - 2.4, z: spring.z + 1.2, radius: 2.4, pose: 'sit', action: 'rest',
        seatY: -.66, rotation: Math.PI * .75, exits: [[spring.x - 4.9, spring.z + 2.2], [spring.x - 5.2, spring.z]],
        feedback: '어깨까지 따뜻해져요. 눈이 수면에 닿자마자 사라져요.',
        vista: {heading: Math.PI * .75, tilt: .12, eye: [0, .55, .15]}},
      {id: 'snowman', label: '눈사람 만들기', x: -6, z: 10.4, radius: 2.2, pose: 'sit', action: 'rest', seatY: ground(-6, 10.6),
        rotation: Math.PI, activity: snowmanWork, exits: [[-6, 11.5], [-4.8, 10.6]], orbit: {yaw: .6, lift: -.5, minTilt: .38}},
      {id: 'snowball', label: '눈덩이 던지기', x: throwFrom.x, z: throwFrom.z, radius: 2, action: 'game', game: 'snowball',
        rotation: Math.atan2(-2 - throwFrom.x, -6 - throwFrom.z), gameView: {eye: [-1.7, 2.3, -3.2], look: [0, .8, 6]}},
      {id: 'shrine', label: '신사 방울 울리기', x: -15, z: 6.5, radius: 2, action: 'rest', feedback: '맑은 방울 소리가 눈 사이로 퍼져요.'},
      {id: 'lookout', label: '전망 벤치에 앉기', x: 0, z: 19.2, radius: 2, pose: 'sit', action: 'rest', seatY: ground(0, 19.2) + .52,
        rotation: Math.PI, exits: [[0, 18], [1.4, 18.6]], feedback: '여관 불빛과 김이 오르는 온천이 내려다보여요.',
        vista: {heading: Math.PI, tilt: -.06, eye: [0, .82, .2]}},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: 0},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
      else if (spot.id === 'shrine') {
        shrineBell.position.y = 1.85;
        world.onSound?.('bell', shrineBell.getWorldPosition(new THREE.Vector3()));
      }
    },
    throwStone(score, from) {
      const ball = snowballs[nextBall++ % snowballs.length];
      ball.from.copy(from ?? throwFrom.clone().setY(1.2));
      // Higher scores land nearer the centre of the board.
      const miss = (5 - score) * .14;
      const angle = Math.random() * Math.PI * 2;
      ball.to.set(Math.cos(angle) * miss, 1.25 + Math.sin(angle) * miss, .09);
      target.localToWorld(ball.to);
      ball.start = -1;
      ball.score = score;
      ball.flight = .55;
      ball.mesh.visible = true;
    },
    animate(time, reduced, _active, traveler) {
      visitors.update(time, traveler);
      server.update(time);
      steam.update(time, reduced);
      snow.update(time, reduced);
      shrineBell.position.y = THREE.MathUtils.damp(shrineBell.position.y, 1.9, 4, .016);
      if (time > knock) {
        knock = time + 11 + Math.random() * 6;
        world.onSound?.('knock', spout.position);
      }
      knocker.rotation.z = Math.PI / 2 - .35 + Math.max(0, 1 - (knock - time - 9.6)) * 0;
      for (const ball of snowballs) {
        if (!ball.mesh.visible) continue;
        if (ball.start < 0) ball.start = time;
        const k = (time - ball.start) / ball.flight;
        if (k >= 1) {
          ball.mesh.visible = false;
          const splat = new THREE.Mesh(new THREE.CircleGeometry(.11, 10), white);
          splat.position.copy(target.worldToLocal(ball.to.clone())).setZ(.075);
          target.add(splat);
          splats.push(splat);
          if (splats.length > 9) splats.shift()!.removeFromParent();
          world.onSound?.('footstep-snow', ball.to);
          continue;
        }
        ball.mesh.position.lerpVectors(ball.from, ball.to, k);
        ball.mesh.position.y += Math.sin(k * Math.PI) * .9;
      }
    },
  };
  return world;
}
