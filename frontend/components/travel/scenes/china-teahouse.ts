import * as THREE from 'three';
import type {RestActivity, Spot, World} from './model';
import {sign} from './model';
import {relief} from './beach-landscape';
import {colliders, drifting, gradientSky, prepareTravelers, sunlight} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';

// China — a teahouse garden in the hills: a pavilion with upturned eaves over a koi pond, a
// zigzag bridge, a bamboo grove, a potter's shed and an archery range. Tea is poured by hand
// (stop when the cup is right), the wheel turns clay into a vase step by step, arrows fly.

const bounds: World['bounds'] = [-22, 22, -20, 22];
const pond = {x: 3, z: 3, rx: 6.5, rz: 4.2};
const waterLevel = -.25;
const bridge = [[-3.6, 3.2], [-1.2, 1.6], [1.4, 3.6], [3.8, 2], [6.2, 4], [9.6, 2.6]] as const;

function inPond(x: number, z: number) {
  return Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) < 1;
}
function onBridge(x: number, z: number) {
  for (let i = 0; i < bridge.length - 1; i++) {
    const [ax, az] = bridge[i], [bx, bz] = bridge[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < .62) return true;
  }
  return false;
}
function pavilion(x: number, z: number) {
  return x > -4.5 && x < 4.5 && z > -15 && z < -9;
}
export function elevation(x: number, z: number) {
  if (onBridge(x, z)) return .18;
  if (pavilion(x, z)) return .5;
  if (inPond(x, z)) return -.85;
  return 0;
}

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

type Kit = ReturnType<typeof colliders>;

function roof(parent: THREE.Object3D, kit: Kit, w: number, d: number, y: number, x = 0, z = 0) {
  // Upturned eaves: a hipped roof whose corners curl up.
  const geometry = new THREE.CylinderGeometry(.2, 1, 1, 4, 3, false);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const px = points.getX(i), py = points.getY(i), pz = points.getZ(i);
    const corner = Math.abs(px) * Math.abs(pz);
    points.setY(i, py + (py < 0 ? corner * .9 : 0));
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, kit.paint('#3d4a4c', .6));
  mesh.rotation.y = Math.PI / 4;
  mesh.scale.set(w * .76, 1.6, d * .76);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(w * .3, .16, .2), kit.paint('#b8462f'));
  ridge.position.set(x, y + .85, z);
  parent.add(ridge);
  return mesh;
}

function teaActivity(kettle: THREE.Group, tea: THREE.Mesh, sound: (point: THREE.Vector3) => void): RestActivity {
  let pouring: number | undefined;
  let fill = 0;
  let result = '';
  let resultUntil = 0;
  let now = 0;
  return {
    hint: () => pouring !== undefined ? '따르기 멈추기' : now < resultUntil ? `${result} · 한 잔 더 따르기` : '차 따르기',
    progress: () => fill,
    update(_input, time, dt) {
      now = time;
      const tilt = pouring !== undefined ? THREE.MathUtils.smoothstep(time - pouring, 0, .35) : 0;
      kettle.rotation.z = THREE.MathUtils.damp(kettle.rotation.z, tilt * .95, 8, dt);
      if (pouring !== undefined && time - pouring > .35) {
        fill = Math.min(1.08, fill + dt * .42);
        if (fill >= 1.08) this.act!(time);
      }
      tea.visible = fill > .02;
      tea.scale.set(1, Math.max(.02, Math.min(fill, 1)), 1);
      tea.position.y = .02 + Math.min(fill, 1) * .045;
    },
    act(time) {
      if (pouring === undefined) {
        if (now < resultUntil || fill > 0) fill = 0;
        pouring = time;
        sound(kettle.getWorldPosition(new THREE.Vector3()));
        return;
      }
      pouring = undefined;
      const percent = Math.round(fill * 100);
      result = fill < .6 ? `조금 모자라요 (${percent}%)` : fill > .92 ? `넘칠 뻔했어요 (${percent}%)` : `알맞게 찼어요 (${percent}%)`;
      resultUntil = time + 3.2;
    },
    pose(time) { return {amount: pouring !== undefined ? THREE.MathUtils.smoothstep(time - pouring, 0, .3) : 0, pour: true}; },
    leave() { pouring = undefined; fill = 0; kettle.rotation.z = 0; },
  };
}

function potteryActivity(wheel: THREE.Group, clay: THREE.Mesh, sound: (point: THREE.Vector3) => void): RestActivity {
  // Profiles (radius by height) the clay passes through: lump → cylinder → bowl → vase.
  const shapes = [
    [[.0, 0], [.16, 0], [.17, .05], [.15, .11], [.08, .15], [0, .16]],
    [[.0, 0], [.11, 0], [.11, .1], [.105, .2], [.095, .24], [0, .24]],
    [[.0, 0], [.07, 0], [.13, .06], [.17, .13], [.165, .16], [.15, .155]],
    [[.0, 0], [.07, 0], [.12, .07], [.13, .15], [.08, .24], [.06, .3]],
  ];
  const names = ['물레 돌려 흙 가운데 잡기', '흙을 위로 끌어올리기', '사발 모양으로 벌리기', '목을 좁혀 병 만들기'];
  let stage = 0, from = 0, start = -Infinity, now = 0;
  const profile = (index: number, k: number) => shapes[from].map(([r, y], i) => new THREE.Vector2(
    THREE.MathUtils.lerp(r, shapes[index][i][0], k), THREE.MathUtils.lerp(y, shapes[index][i][1], k)));
  function reshape(k: number) {
    clay.geometry.dispose();
    clay.geometry = new THREE.LatheGeometry(profile(stage, k), 20);
  }
  return {
    hint: () => now - start < 1.4 ? '흙을 빚는 중' : stage >= names.length - 1 && now - start >= 1.4 && from === stage ? '일어나기' : names[Math.min(stage + (from === stage ? 1 : 0), names.length - 1)],
    progress: () => stage,
    update(_input, time, dt) {
      now = time;
      wheel.rotation.y += dt * (time - start < 1.4 ? 9 : 2.5);
      if (time - start < 1.4) reshape(THREE.MathUtils.smoothstep(time - start, 0, 1.4));
      else if (from !== stage) { reshape(1); from = stage; }
    },
    act(time) {
      if (time - start < 1.4 || stage >= shapes.length - 1) return;
      from = stage;
      stage++;
      start = time;
      sound(wheel.getWorldPosition(new THREE.Vector3()));
    },
    pose(time) { return {amount: time - start < 1.4 ? .6 + Math.sin(time * 6) * .15 : 0, pour: false}; },
  };
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  gradientSky(scene, '#f1e9d6', '#86a9c4', new THREE.Vector3(.6, .5, -.5), '#f5d9a0');
  sunlight(scene, {sky: '#f3efe2', ground: '#8b8a6c', sun: '#fff0d2', hemisphere: 1.85, intensity: 2.1, from: [22, 30, -18], reach: 30});
  const kit = colliders();
  const {solids} = kit;

  // Ground: grass with gravel courts; a pond with a stone rim; misty hills beyond the walls.
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(50, 48), new THREE.MeshStandardMaterial({color: '#8fa56b', roughness: 1}));
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.set(0, 0, 1);
  lawn.receiveShadow = true;
  scene.add(lawn);
  for (const [w, d, x, z] of [[11, 8, 0, -12], [8, 7, 14, 10], [8, 18, -14, 4], [3, 18, 0, 13]] as const) {
    const gravel = new THREE.Mesh(new THREE.PlaneGeometry(w, d), kit.paint('#d8cfbb', 1));
    gravel.rotation.x = -Math.PI / 2;
    gravel.position.set(x, .01, z);
    gravel.receiveShadow = true;
    scene.add(gravel);
  }
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({color: '#5f8f7a', transparent: true, opacity: .78, roughness: .15}));
  water.rotation.x = -Math.PI / 2;
  water.scale.set(pond.rx, pond.rz, 1);
  water.position.set(pond.x, waterLevel, pond.z);
  scene.add(water);
  const pondBed = new THREE.Mesh(new THREE.CircleGeometry(1, 40), kit.paint('#3f5a4c'));
  pondBed.rotation.x = -Math.PI / 2;
  pondBed.scale.set(pond.rx, pond.rz, 1);
  pondBed.position.set(pond.x, -.84, pond.z);
  scene.add(pondBed);
  for (let i = 0; i < 30; i++) {
    const angle = i / 30 * Math.PI * 2;
    const rock = relief(scene, i % 3 ? '#9b9686' : '#ada895', pond.x + Math.cos(angle) * (pond.rx + .2), .05, pond.z + Math.sin(angle) * (pond.rz + .2), .5, .26, .42, i);
    rock.castShadow = true;
  }
  const lilies = new THREE.InstancedMesh(new THREE.CircleGeometry(.28, 8), kit.paint('#5f8f4a'), 14);
  const place = new THREE.Object3D();
  for (let i = 0; i < 14; i++) {
    place.position.set(pond.x + Math.cos(i * 2.3) * pond.rx * .7, waterLevel + .01, pond.z + Math.sin(i * 2.3) * pond.rz * .7);
    place.rotation.set(-Math.PI / 2, 0, i);
    place.updateMatrix();
    lilies.setMatrixAt(i, place.matrix);
  }
  scene.add(lilies);
  const koi = Array.from({length: 5}, (_, i) => {
    const fish = new THREE.Mesh(new THREE.CapsuleGeometry(.07, .3, 4, 8), kit.paint(i % 2 ? '#f08a3a' : '#f4f1ea', .5));
    fish.rotation.z = Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(fish);
    scene.add(holder);
    return holder;
  });
  // Zigzag bridge.
  for (let i = 0; i < bridge.length - 1; i++) {
    const [ax, az] = bridge[i], [bx, bz] = bridge[i + 1];
    const length = Math.hypot(bx - ax, bz - az);
    const deck = kit.box(scene, undefined, '#b9a585', length + .5, .12, 1.1, (ax + bx) / 2, .12, (az + bz) / 2, {yaw: -Math.atan2(bz - az, bx - ax)});
    deck.castShadow = true;
    for (const side of [-1, 1]) {
      const rail = kit.box(scene, undefined, '#a2362a', length + .3, .07, .07, 0, 0, 0);
      rail.position.set((ax + bx) / 2 + Math.sin(Math.atan2(bz - az, bx - ax)) * side * .5, .62, (az + bz) / 2 - Math.cos(Math.atan2(bz - az, bx - ax)) * side * .5);
      rail.rotation.y = -Math.atan2(bz - az, bx - ax);
    }
  }
  [[-60, -70, 70, 26, 30], [10, -90, 90, 36, 30], [80, -60, 60, 24, 30], [-90, 10, 40, 20, 30], [90, 30, 50, 22, 30]].forEach(([x, z, w, h, d], i) =>
    relief(scene, i % 2 ? '#8fa59a' : '#a4b8ad', x, -4, z, w, h, d, i));
  // Garden walls with a moon gate.
  const wallColor = '#e9e2d2';
  for (const [w, d, x, z] of [[44, .5, 0, -20], [.5, 42, -22, 1], [.5, 42, 22, 1], [19.8, .5, -12.1, 22], [19.8, .5, 12.1, 22]] as const) {
    kit.box(scene, '담장', wallColor, w, 2.4, d, x, 1.2, z);
    kit.box(scene, undefined, '#4a5556', w + .3, .18, d + .5, x, 2.48, z);
  }
  // Moon gate: the wall's middle panel with a round opening (a flat threshold at its foot).
  const panel = new THREE.Shape();
  panel.moveTo(-2.2, 0); panel.lineTo(2.2, 0); panel.lineTo(2.2, 2.4); panel.lineTo(-2.2, 2.4); panel.lineTo(-2.2, 0);
  const opening = new THREE.Path();
  opening.absarc(0, 1.2, 1.08, 0, Math.PI * 2, true);
  panel.holes.push(opening);
  const gate = new THREE.Mesh(new THREE.ExtrudeGeometry(panel, {depth: .5, bevelEnabled: false, curveSegments: 28}), kit.paint(wallColor));
  gate.position.set(0, 0, 21.75);
  gate.castShadow = true;
  scene.add(gate);
  kit.box(scene, undefined, '#4a5556', 4.7, .18, 1, 0, 2.48, 22);
  for (const x of [-1.65, 1.65]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.4, .5));
    post.position.set(x, 1.2, 22);
    post.updateMatrixWorld();
    kit.add(post, '담장');
  }

  // Pavilion: raised platform, red columns, curved roof, a low tea table with cushions.
  const hall = new THREE.Group();
  scene.add(hall);
  kit.box(hall, '찻집 마루', '#8a5a3a', 9, .5, 6, 0, .25, -12, {top: true});
  kit.box(hall, '찻집 계단', '#7b5036', 2.2, .25, .7, 0, .125, -8.65, {top: true});
  for (const [x, z] of [[-4.2, -14.7], [4.2, -14.7], [-4.2, -9.3], [4.2, -9.3], [-1.4, -14.7], [1.4, -14.7]]) kit.cylinder(hall, '기둥', '#b23a2a', .16, .18, 3.2, x, 2.1, z, {sides: 10});
  roof(hall, kit, 11, 8, 4.4, 0, -12);
  kit.box(hall, '찻집 뒷벽', '#6d4a33', 8.4, 3, .2, 0, 2, -14.9);
  const plaque = sign(hall, ['茶 館', 'TEA HOUSE'], 0, 3.25, -9.2, 2.2, .55, '#2b2b2b', '#e8c56a');
  plaque.rotation.y = 0;
  kit.box(hall, '찻상', '#5a3a26', 1.4, .35, .9, 0, .67, -12);
  kit.box(hall, undefined, '#c8a26b', 1.2, .05, .7, 0, .85, -12);
  for (const z of [-12.85, -11.15]) kit.cylinder(hall, undefined, '#a2362a', .32, .32, .12, 0, .56, z, {sides: 10});
  const kettle = new THREE.Group();
  kettle.position.set(.32, .88, -12);
  hall.add(kettle);
  const pot = new THREE.Mesh(new THREE.SphereGeometry(.12, 12, 8), kit.paint('#7a4a2e', .4));
  pot.scale.y = .8;
  pot.position.y = .09;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(.015, .025, .14, 6), kit.paint('#7a4a2e', .4));
  spout.rotation.z = Math.PI / 2.6;
  spout.position.set(-.14, .12, 0);
  kettle.add(pot, spout);
  const cup = new THREE.Group();
  cup.position.set(-.12, .875, -11.85);
  hall.add(cup);
  const cupShell = new THREE.Mesh(new THREE.CylinderGeometry(.06, .045, .07, 12, 1, true), new THREE.MeshStandardMaterial({color: '#f3f0e6', side: THREE.DoubleSide, roughness: .3}));
  cupShell.position.y = .035;
  cup.add(cupShell);
  const tea = new THREE.Mesh(new THREE.CylinderGeometry(.056, .045, .07, 12), kit.paint('#b98a3a', .2));
  tea.visible = false;
  cup.add(tea);
  const lanterns = [[-3, -9.2], [3, -9.2]].map(([x, z]) => {
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(.3, 10, 8), new THREE.MeshStandardMaterial({color: '#e2402e', emissive: '#c22a1a', emissiveIntensity: .5}));
    lantern.scale.y = 1.2;
    lantern.position.set(x, 3.2, z);
    hall.add(lantern);
    return lantern;
  });

  // Bamboo grove along the west wall.
  const bamboo = new THREE.InstancedMesh(new THREE.CylinderGeometry(.06, .07, 1, 6), kit.paint('#7ea04f', .7), 90);
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(.5, 1.4, 5), kit.paint('#5f8f3a', .9), 90);
  for (let i = 0; i < 90; i++) {
    const x = -20.5 + (i % 6) * .7 + Math.sin(i * 7.1) * .3, z = -18 + Math.floor(i / 6) * 2.6 + Math.cos(i * 3.3) * .5;
    const h = 5 + (i * 13 % 30) / 10;
    place.position.set(x, h / 2, z);
    place.rotation.set(Math.sin(i) * .05, 0, Math.cos(i) * .05);
    place.scale.set(1, h, 1);
    place.updateMatrix();
    bamboo.setMatrixAt(i, place.matrix);
    place.position.set(x, h + .2, z);
    place.scale.set(1, 1, 1);
    place.updateMatrix();
    leaves.setMatrixAt(i, place.matrix);
  }
  bamboo.castShadow = leaves.castShadow = true;
  scene.add(bamboo, leaves);
  for (let i = 0; i < 18; i++) {
    const x = -20.5 + (i % 3) * 1.6, z = -17 + Math.floor(i / 3) * 6.5;
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, 4, 6));
    stalk.position.set(x, 2, z);
    stalk.updateMatrixWorld();
    kit.add(stalk, '대나무 숲');
  }

  // Potter's shed in the east court.
  const shed = new THREE.Group();
  scene.add(shed);
  kit.box(shed, '공방 뒷벽', '#7b5a42', 6, 2.8, .2, 14, 1.4, 13.6);
  for (const x of [11.2, 16.8]) kit.cylinder(shed, '공방 기둥', '#5a3a26', .12, .12, 2.8, x, 1.4, 7, {sides: 8});
  roof(shed, kit, 7, 8, 3.3, 14, 10.3);
  const wheel = new THREE.Group();
  wheel.position.set(14, .62, 10.8);
  shed.add(wheel);
  kit.cylinder(shed, '물레', '#6a4a33', .32, .4, .6, 14, .3, 10.8, {sides: 14});
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(.26, .26, .04, 18), kit.paint('#8f8a80', .5));
  wheel.add(plate);
  const clay = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(.16, 0), new THREE.Vector2(.17, .05), new THREE.Vector2(.15, .11), new THREE.Vector2(.08, .15), new THREE.Vector2(0, .16)], 20),
    new THREE.MeshStandardMaterial({color: '#b5764f', roughness: .55, side: THREE.DoubleSide}));
  clay.position.y = .02;
  wheel.add(clay);
  kit.box(shed, '선반', '#6a4a33', 3, 1.6, .4, 14, .8, 13.2);
  ['#c9a27a', '#6f8fa8', '#e6dfcf', '#9a5a3a'].forEach((color, i) => {
    const vase = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(.09, 0), new THREE.Vector2(.13, .12), new THREE.Vector2(.08, .26), new THREE.Vector2(.06, .32)], 12), kit.paint(color, .4));
    vase.position.set(12.9 + i * .7, 1.62, 13.1);
    shed.add(vase);
  });
  kit.box(shed, '물레 의자', '#5a3a26', .5, .42, .45, 14, .21, 11.55, {top: true});

  // Archery range along the south-west: shooting line, two straw targets.
  const targets = [[-14, -15.8], [-10.8, -15.8]].map(([x, z]) => {
    const butt = new THREE.Group();
    butt.position.set(x, 0, z);
    scene.add(butt);
    kit.cylinder(butt, '과녁 짚단', '#c9a45a', .75, .75, .5, 0, 1.25, 0, {sides: 16}).rotation.x = Math.PI / 2;
    ['#f2ede0', '#2b2b2b', '#3f7fb5', '#c83b2c', '#e8c34a'].forEach((color, i) => {
      const ring = new THREE.Mesh(new THREE.CircleGeometry(.62 - i * .12, 24), kit.paint(color));
      ring.position.set(0, 1.25, .26 + i * .002);
      butt.add(ring);
    });
    kit.box(butt, undefined, '#5a3a26', .1, 1, .1, -.5, .5, -.3);
    kit.box(butt, undefined, '#5a3a26', .1, 1, .1, .5, .5, -.3);
    return butt;
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(6, .08), kit.paint('#f4f1ea'));
  line.rotation.x = -Math.PI / 2;
  line.position.set(-12.4, .02, -3);
  scene.add(line);
  kit.box(scene, '활 거치대', '#5a3a26', 1.4, 1, .3, -16, .5, -2.6);
  const arrows = Array.from({length: 3}, () => {
    const arrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .8, 5), kit.paint('#c9a26b'));
    shaft.rotation.x = Math.PI / 2;
    const fletch = new THREE.Mesh(new THREE.BoxGeometry(.06, .002, .12), kit.paint('#c83b2c'));
    fletch.position.z = -.36;
    arrow.add(shaft, fletch);
    arrow.visible = false;
    scene.add(arrow);
    return {arrow, start: -1, from: new THREE.Vector3(), to: new THREE.Vector3(), flight: .5};
  });
  let nextArrow = 0;

  const petals = drifting(scene, {count: 60, color: '#f2c4cc', size: .08, opacity: .85,
    min: new THREE.Vector3(-22, 0, -20), max: new THREE.Vector3(22, 7, 22),
    drift: (i, time, out) => out.set(Math.sin(time * .6 + i) * .35 + .25, -.25 - (i % 4) * .05, Math.cos(time * .5 + i) * .3)});
  const server = createServer(scene, {
    name: '찻집 주인 메이', model: 'formal', at: [2.6, -13.6, 0], counter: [2.6, -11.9], elevation,
    outfit: {shirt: '#a2362a', silhouette: 'slim'}, createTraveler,
    lines: ['찻물은 끓기 직전이 가장 좋아요.', '물레는 천천히, 손은 젖은 채로요.', '대나무 사이로 바람이 지나가는 소리를 들어 보세요.'],
    menu: {title: '찻집', prompt: '어떤 차를 우려 드릴까요?', items: [
      {name: '용정차', color: '#b4b35a'}, {name: '보이차', color: '#6a3a22'}, {name: '국화차', color: '#e3c85a'}]},
  });
  const visitors = createStrollers(scene, [
    {name: '서예가 쑤', model: 'beach', outfit: {shirt: '#2f4f5a'}, stops: [[-6, 6, Math.PI / 2], [-1.2, 1.6, 0], [9.6, 2.6, -Math.PI / 2], [0, 16, Math.PI]],
      lines: ['다리를 지그재그로 놓은 건 나쁜 기운이 못 건너게 하려고래요.', '연못의 잉어는 손뼉 소리를 알아들어요.']},
    {name: '궁수 란', model: 'casual', outfit: {shirt: '#c83b2c', silhouette: 'slim'}, stops: [[-12.4, -2.4, Math.PI], [-17, 8, Math.PI / 2], [-8, 12, 0]],
      lines: ['시위를 놓는 순간엔 숨을 멈춰요.', '과녁 가운데 노란 원이 10점이에요.']},
  ], elevation, createTraveler);

  const teaWork = teaActivity(kettle, tea, point => world.onSound?.('pour', point));
  const potWork = potteryActivity(wheel, clay, point => world.onSound?.('sand-work', point));
  const world: World = {
    background: '#dfe4dc', fog: '#e4e6dc', fogRange: [40, 220], camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [0, 18.5], bounds, blocks: [], createTraveler,
    exploration: {
      elevation, surfaces: [lawn], solids, waterLevel,
      allows: (x, z) => x >= bounds[0] && x <= bounds[1] && z >= bounds[2] && z <= bounds[3] && (!inPond(x, z) || onBridge(x, z)),
      surfaceAt: (x, z) => onBridge(x, z) || pavilion(x, z) ? 'wood' : 'stone',
      waterDepth: () => 0,
    },
    spots: [
      ...visitors.spots, server.spot,
      {id: 'tea', label: '찻상에 앉아 차 따르기', x: 0, z: -11.15, radius: 1.6, pose: 'sit', action: 'rest', seatY: .62,
        rotation: Math.PI, activity: teaWork, exits: [[1.2, -10.4], [-1.2, -10.4]], orbit: {yaw: .5, lift: -.4, minTilt: .3},
        vista: {heading: Math.PI, tilt: .35, eye: [0, .7, .1], firstPerson: false}},
      {id: 'pottery', label: '물레로 도자기 빚기', x: 14, z: 11.55, radius: 1.6, pose: 'sit', action: 'rest', seatY: .42,
        rotation: Math.PI, activity: potWork, exits: [[14, 9.6], [12.6, 11]], orbit: {yaw: .6, lift: -.45, minTilt: .35}},
      {id: 'archery', label: '활쏘기', x: -12.4, z: -2.6, radius: 1.8, action: 'game', game: 'archery', gesture: 'aim',
        rotation: Math.PI, gameView: {eye: [1.3, 2, -3.2], look: [0, 1.1, 14]}},
      {id: 'bridge', label: '다리에서 잉어 보기', x: 1.4, z: 3.6, radius: 1.2, action: 'rest', feedback: '주황색 잉어가 그림자 밑으로 천천히 지나가요.'},
      {id: 'gate', label: '달문 너머 바라보기', x: 0, z: 20.6, radius: 1.6, action: 'rest', feedback: '둥근 문 너머로 안개 낀 산이 겹겹이 보여요.'},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: 0},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
    },
    throwStone(score, from) {
      const shot = arrows[nextArrow++ % arrows.length];
      const butt = targets[score >= 6 ? 0 : 1];
      shot.from.copy(from ?? new THREE.Vector3(-12.4, 1.4, -3));
      const miss = (10 - score) * .055;
      const angle = Math.random() * Math.PI * 2;
      shot.to.set(Math.cos(angle) * miss, 1.25 + Math.sin(angle) * miss, .3);
      butt.localToWorld(shot.to);
      shot.start = -1;
      shot.arrow.visible = true;
      world.onSound?.('bow', shot.from);
    },
    animate(time, reduced, _active, traveler) {
      visitors.update(time, traveler);
      server.update(time);
      petals.update(time, reduced);
      lanterns.forEach((lantern, i) => { lantern.rotation.z = Math.sin(time * 1.3 + i) * .06; });
      koi.forEach((fish, i) => {
        const t = time * (.12 + i * .02) + i * 1.3;
        fish.position.set(pond.x + Math.cos(t) * pond.rx * (.35 + i * .1), waterLevel - .12, pond.z + Math.sin(t) * pond.rz * (.35 + i * .1));
        fish.rotation.y = -t;
      });
      for (const shot of arrows) {
        if (!shot.arrow.visible || shot.start === -2) continue;
        if (shot.start < 0) shot.start = time;
        const k = Math.min(1, (time - shot.start) / shot.flight);
        shot.arrow.position.lerpVectors(shot.from, shot.to, k);
        shot.arrow.position.y += Math.sin(k * Math.PI) * .25;
        shot.arrow.lookAt(shot.to.x, shot.to.y + (1 - k) * .3, shot.to.z);
        if (k >= 1) {
          shot.start = -2;
          world.onSound?.('thud', shot.to);
          setTimeout(() => { shot.arrow.visible = false; shot.start = -1; }, 4000);
        }
      }
    },
  };
  return world;
}
