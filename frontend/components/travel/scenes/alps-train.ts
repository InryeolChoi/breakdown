import * as THREE from 'three';
import type {Spot, World} from './model';
import {sign} from './model';
import {relief} from './beach-landscape';
import {colliders, gradientSky, prepareTravelers, sunlight} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';

// Alps — a panorama train crossing the mountains. The carriages stay put in world space and the
// landscape streams past them: meadows, chalets, a lake, pine slopes, a bridge over a gorge and
// tunnels, at about 60 km/h. Far peaks move slowly, poles and trees rush by, the track curves so
// the light swings across the seats, and the cars sway gently.

const halfWidth = 1.32;
const cars = [{z0: -13.2, z1: -.4}, {z0: .4, z1: 13.2}];
const gangway = {half: .55};
const platform = {z0: 13.2, z1: 15.4};
const bounds: World['bounds'] = [-halfWidth, halfWidth, -13.2, 15.4];
const speed = 16.5;
const chunk = 96;
const chunks = 7;
const span = chunk * chunks;

function inside(x: number, z: number) {
  if (z >= cars[0].z0 && z <= platform.z1 && Math.abs(x) <= halfWidth) {
    if (z > cars[0].z1 && z < cars[1].z0) return Math.abs(x) <= gangway.half;
    return true;
  }
  return false;
}

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

type Kit = ReturnType<typeof colliders>;
const tunnelLamp = new THREE.MeshBasicMaterial({color: '#ffd28a'});
const lakeWater = new THREE.MeshStandardMaterial({color: '#4fa7b8', roughness: .12, metalness: .2});

// One stretch of landscape beside the line. Variants: meadow with chalets, lake, forest, gorge
// bridge, tunnel. Rebuilt each time the stretch moves back to the front.
function stretch(kit: Kit, group: THREE.Group, kind: number) {
  // Free the previous stretch's geometry (materials are shared through `kit.paint`).
  group.traverse(object => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
  group.clear();
  const grass = kit.paint(kind === 3 ? '#77805e' : '#7fa15a', .95);
  const side = (sign: number, width: number, height: (t: number) => number, color: THREE.Material) => {
    const shape = new THREE.PlaneGeometry(width, chunk, 6, 8);
    shape.rotateX(-Math.PI / 2);
    const points = shape.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), z = points.getZ(i);
      const offset = (x + width / 2) / width;
      points.setY(i, height(offset) + Math.sin(z * .09 + x * .2 + kind) * .6 * offset);
    }
    shape.computeVertexNormals();
    const mesh = new THREE.Mesh(shape, color);
    mesh.position.x = sign * (3.4 + width / 2);
    mesh.scale.x = sign;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  if (kind === 4) {
    // Tunnel: rock walls and roof close around the train.
    const rock = kit.paint('#4a4642', 1);
    for (const sideSign of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 9, chunk), rock);
      wall.position.set(sideSign * 3.2, 2.5, 0);
      group.add(wall);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(7.4, 1, chunk), rock);
    roof.position.set(0, 6.6, 0);
    group.add(roof);
    for (let z = -chunk / 2; z < chunk / 2; z += 12) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(.2, .1, .5), tunnelLamp);
      lamp.position.set(-2.6, 4.2, z);
      group.add(lamp);
    }
    return;
  }
  if (kind === 3) {
    // Gorge: the ground falls away under a stone viaduct; a river far below.
    const rock = kit.paint('#8b8378', .95);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.2, chunk), rock);
    deck.position.set(0, -1.6, 0);
    group.add(deck);
    for (let z = -chunk / 2 + 8; z < chunk / 2; z += 16) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(4.6, 46, 3), rock);
      pier.position.set(0, -25, z);
      group.add(pier);
    }
    const river = new THREE.Mesh(new THREE.PlaneGeometry(26, chunk), kit.paint('#5d9fb2', .3));
    river.rotation.x = -Math.PI / 2;
    river.position.y = -47;
    group.add(river);
    for (const s of [-1, 1]) side(s, 90, t => -46 + t * t * 70, kit.paint('#6f7d5a', .95));
    return;
  }
  // The line runs along a mountainside: on the left (west) the ground falls into a valley and
  // rises again far off, so the left windows look across depth; on the right the slope climbs.
  // The lake stretch keeps a flat shore on the left.
  const valley = (t: number) => t < .45 ? -1.1 - Math.sin(t / .45 * Math.PI / 2) * 22 : -23.1 + ((t - .45) / .55) ** 2 * 64;
  const slope = (t: number) => -1.1 + t * t * (kind === 2 ? 46 : 22);
  const shore = (t: number) => (t < .35 ? -2.4 : -2.4 + (t - .35) * 30);
  const left = kind === 1 ? shore : valley;
  const right = kind === 1 ? (t: number) => -1.1 + t * t * 26 : slope;
  const flat = (t: number, s = 1) => (s < 0 ? left : right)(t);
  side(-1, 80, left, grass);
  side(1, 80, right, grass);
  // Ballast bed.
  const ballast = new THREE.Mesh(new THREE.BoxGeometry(6.8, .8, chunk), kit.paint('#8f8577', 1));
  ballast.position.y = -1.45;
  group.add(ballast);
  if (kind === 1) {
    const lake = new THREE.Mesh(new THREE.PlaneGeometry(40, chunk), lakeWater);
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(-24, -2.05, 0);
    group.add(lake);
  }
  let seed = kind * 97 + 13;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const trees = kind === 2 ? 70 : 26;
  const cone = new THREE.ConeGeometry(1, 1, 7);
  const needles = [kit.paint('#2f5640', .9), kit.paint('#3b6648', .9)];
  for (let i = 0; i < trees; i++) {
    const s = random() < .5 ? -1 : 1;
    const t = .1 + random() * .9;
    if (kind === 1 && s < 0 && t < .4) continue;
    const width = 80;
    const x = s * (3.6 + t * width);
    const y = flat(t, s);
    const h = 5 + random() * 7;
    const tree = new THREE.Mesh(cone, needles[i % 2]);
    tree.scale.set(h * .28, h, h * .28);
    tree.position.set(x, y + h / 2, -chunk / 2 + random() * chunk);
    tree.castShadow = t < .3;
    group.add(tree);
  }
  if (kind === 0) {
    for (let i = 0; i < 5; i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (12 + random() * 30), z = -chunk / 2 + random() * chunk;
      const y = flat((Math.abs(x) - 3.4) / 80, s);
      const chalet = new THREE.Group();
      chalet.position.set(x, y, z);
      chalet.rotation.y = random() * Math.PI;
      group.add(chalet);
      const body = new THREE.Mesh(new THREE.BoxGeometry(5, 3.2, 4), kit.paint('#8a5a3a'));
      body.position.y = 1.6;
      const base = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.2, 4.2), kit.paint('#e9e3d6'));
      base.position.y = .6;
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(.1, 3.9, 2, 4), kit.paint('#5a4a44'));
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1, 1, .8);
      roof.position.y = 4.1;
      chalet.add(body, base, roof);
      for (const wx of [-1.4, 1.4]) {
        const window = new THREE.Mesh(new THREE.PlaneGeometry(.8, .7), kit.paint('#f0d9a8'));
        window.position.set(wx, 2, 2.01);
        chalet.add(window);
      }
    }
    // Cows on the meadow.
    for (let i = 0; i < 6; i++) {
      const x = (i % 2 ? 1 : -1) * (9 + random() * 20), z = -chunk / 2 + random() * chunk;
      const cow = new THREE.Group();
      cow.position.set(x, flat((Math.abs(x) - 3.4) / 80, x) + .7, z);
      cow.rotation.y = random() * 6;
      const hide = new THREE.Mesh(new THREE.BoxGeometry(1.5, .7, .6), kit.paint(i % 2 ? '#7a4b33' : '#f2ede4'));
      const head = new THREE.Mesh(new THREE.BoxGeometry(.4, .4, .38), kit.paint('#f2ede4'));
      head.position.set(.85, .15, 0);
      cow.add(hide, head);
      group.add(cow);
    }
  }
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  gradientSky(scene, '#d9ecfa', '#3f86cf', new THREE.Vector3(-.4, .5, -.7), '#ffe8b0');
  const sun = sunlight(scene, {sky: '#e5f1ff', ground: '#8c9a74', sun: '#fff4dc', hemisphere: 1.8, intensity: 2.3, from: [-20, 30, -12], reach: 18});
  const kit = colliders();
  const {solids} = kit;

  // Landscape moves in a group that also carries the curve and sway.
  const world3d = new THREE.Group();
  scene.add(world3d);
  const strip = new THREE.Group();
  world3d.add(strip);
  const order = [0, 2, 1, 0, 3, 2, 4];
  const stretches = Array.from({length: chunks}, (_, i) => {
    const group = new THREE.Group();
    group.position.z = -i * chunk + chunk * 2;
    strip.add(group);
    let kind = order[i % order.length];
    stretch(kit, group, kind);
    return {group, get kind() { return kind; }, set kind(value: number) { kind = value; stretch(kit, group, value); }};
  });
  let cycle = chunks;
  // Rails and sleepers scroll underneath.
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, .14, .26), kit.paint('#5b4838'), 140);
  const place = new THREE.Object3D();
  for (let i = 0; i < 140; i++) {
    place.position.set(0, -1.02, -i * .7 + 30);
    place.updateMatrix();
    sleepers.setMatrixAt(i, place.matrix);
  }
  world3d.add(sleepers);
  for (const x of [-.72, .72]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(.08, .12, 200), kit.paint('#9aa0a6', .3));
    rail.position.set(x, -.92, -40);
    world3d.add(rail);
  }
  // Catenary poles every 50 m.
  const poles = Array.from({length: 8}, (_, i) => {
    const pole = new THREE.Group();
    pole.position.set(0, 0, -i * 50 + 100);
    world3d.add(pole);
    const mast = new THREE.Mesh(new THREE.BoxGeometry(.2, 6.8, .2), kit.paint('#6e737a', .5));
    mast.position.set(3, 2.4, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, .12, .12), kit.paint('#6e737a', .5));
    arm.position.set(1.4, 5.4, 0);
    pole.add(mast, arm);
    return pole;
  });
  const wire = new THREE.Mesh(new THREE.BoxGeometry(.03, .03, 400), kit.paint('#3d4045'));
  wire.position.set(0, 5.2, -100);
  world3d.add(wire);
  // Peaks far away barely move; they sit on a ring that slowly turns with the curve.
  const peaks = new THREE.Group();
  scene.add(peaks);
  for (let i = 0; i < 14; i++) {
    const angle = i / 14 * Math.PI * 2;
    const distance = 160 + (i % 3) * 40;
    const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance;
    const h = 60 + (i * 37 % 50);
    relief(peaks, '#7b8794', x, -10, z, 40 + i % 4 * 10, h, 36, i);
    relief(peaks, '#f4f7fb', x, h * .52 - 10, z, 17 + i % 4 * 4, h * .45, 15, i + 30);
  }

  // Carriages: floor, walls with panorama glass, roof, seats with tables, the café counter.
  const interior = new THREE.Group();
  scene.add(interior);
  const wallPaint = '#7b1f24';
  for (const car of cars) {
    const length = car.z1 - car.z0, mid = (car.z0 + car.z1) / 2;
    kit.box(interior, undefined, '#4c3b33', halfWidth * 2 + .3, .14, length, 0, -.07, mid, {shadow: false});
    for (const s of [-1, 1]) {
      kit.box(interior, '객차 벽', wallPaint, .12, .78, length, s * (halfWidth + .1), .39, mid);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(.04, 1.5, length - .4),
        new THREE.MeshStandardMaterial({color: '#d6eef8', transparent: true, opacity: .14, roughness: .05}));
      glass.position.set(s * (halfWidth + .08), 1.55, mid);
      interior.add(glass);
      kit.add(glass, '창');
      kit.box(interior, undefined, '#5a1a1e', .14, .1, length, s * (halfWidth + .1), 2.34, mid);
    }
    // Roof: curved glass panels between dark ribs.
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(halfWidth + .2, halfWidth + .2, length, 14, 1, true, -Math.PI / 2.4, Math.PI / 1.2),
      new THREE.MeshStandardMaterial({color: '#cfe8f4', transparent: true, opacity: .2, side: THREE.DoubleSide, roughness: .05}));
    roof.rotation.x = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.position.set(0, 2.3, mid);
    interior.add(roof);
    // An invisible lid keeps the follow camera inside the car; the glass roof stays clear.
    const lid = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 2.3, .05, length));
    lid.position.set(0, 3.55, mid);
    lid.updateMatrixWorld();
    kit.add(lid, '지붕');
    // Car body: window pillars on both sides, a cornice where the glass roof starts, an underframe
    // with bogies so the carriage reads as a train from the platform and the windows.
    for (let z = car.z0 + .6; z < car.z1; z += 2.2) for (const s of [-1, 1])
      kit.box(interior, undefined, '#5a1a1e', .1, 1.55, .14, s * (halfWidth + .1), 1.55, z, {shadow: false});
    kit.box(interior, undefined, '#3d1013', .7, 1.05, length - .6, 0, -.6, mid, {shadow: false});
    for (const s of [-1, 1]) kit.box(interior, undefined, '#7b1f24', .1, .5, length, s * (halfWidth + .12), -.33, mid, {shadow: false});
    for (const z of [car.z0 + 2.2, car.z1 - 2.2]) for (const s of [-1, 1]) {
      const wheel = kit.cylinder(interior, undefined, '#2a2a2c', .38, .38, .18, s * .72, -.62, z, {sides: 12, shadow: false});
      wheel.rotation.z = Math.PI / 2;
    }
    for (let z = car.z0 + .6; z < car.z1; z += 2.2) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(halfWidth + .2, .05, 4, 12, Math.PI), kit.paint('#3c1316'));
      rib.position.set(0, 2.3, z);
      interior.add(rib);
    }
    for (const end of [car.z0, car.z1]) for (const s of [-1, 1]) kit.box(interior, '객차 끝 벽', wallPaint, halfWidth - gangway.half, 2.4, .12, s * (gangway.half + (halfWidth - gangway.half) / 2), 1.2, end);
  }
  // Rear platform with a railing, open to the wind.
  kit.box(interior, undefined, '#3a3532', halfWidth * 2 + .3, .14, platform.z1 - platform.z0, 0, -.07, (platform.z0 + platform.z1) / 2);
  for (const s of [-1, 1]) kit.box(interior, '난간', '#2d2b2a', .06, 1, platform.z1 - platform.z0, s * (halfWidth + .05), .5, (platform.z0 + platform.z1) / 2);
  kit.box(interior, '난간', '#2d2b2a', halfWidth * 2 + .1, 1, .06, 0, .5, platform.z1);

  // Seats: pairs facing each other across tables, by the windows; sitting looks out sideways.
  const seats: Spot[] = [];
  const fabric = '#2f4f7a';
  const bays = [-11.6, -8.4, -5.2, 2, 5.2];
  bays.forEach((z, bay) => {
    for (const s of [-1, 1]) {
      const x = s * .82;
      kit.box(interior, '식탁', '#d9c7a8', .62, .05, .72, s * 1.02, .74, z);
      kit.cylinder(interior, undefined, '#6e6a66', .04, .04, .72, s * 1.02, .36, z, {sides: 6});
      for (const facing of [-1, 1]) {
        const seatZ = z + facing * .95;
        kit.box(interior, '좌석', fabric, .86, .44, .62, x, .22, seatZ, {top: true});
        kit.box(interior, '좌석 등받이', fabric, .86, .86, .14, x, .7, seatZ + facing * .36);
        seats.push({id: `seat-${bay}-${s}-${facing}`, label: '창가 자리에 앉기', x, z: seatZ, radius: 1.1, pose: 'sit', action: 'rest',
          seatY: .46, rotation: facing > 0 ? Math.PI : 0, exits: [[0, seatZ]],
          feedback: '창밖으로 산과 호수가 천천히 지나가요.',
          vista: {heading: (facing > 0 ? Math.PI : 0) + s * (facing > 0 ? 1 : -1) * 1.15, tilt: .08, eye: [0, .82, .2]}});
      }
    }
  });
  // Café counter at the front of the second car.
  kit.box(interior, '카페 카운터', '#6a4a35', 1.5, 1, .6, -.6, .5, 9.6);
  kit.box(interior, undefined, '#e3d6bd', 1.6, .05, .7, -.6, 1.02, 9.6);
  const cafeSign = sign(interior, ['Panorama Café'], -.6, 2.05, 10.9, 1.4, .35, '#5a1a1e', '#f5e6c8');
  cafeSign.rotation.y = Math.PI;
  const server = createServer(scene, {
    name: '승무원 레아', model: 'casual', at: [-.6, 10.3, Math.PI], counter: [-.4, 8.7], elevation: () => 0,
    outfit: {shirt: '#7b1f24', silhouette: 'slim'}, createTraveler,
    lines: ['다음 터널을 지나면 호수가 나와요.', '이 구간은 시속 60킬로미터로 천천히 달려요.', '뒤쪽 전망대에 서면 바람이 시원해요.'],
    menu: {title: '파노라마 카페', prompt: '창밖을 보며 한 잔 하세요.', items: [
      {name: '핫초코', color: '#6b4630'}, {name: '카푸치노', color: '#c79a6e'}, {name: '사과 주스', color: '#e7c45a'}]},
  });
  const visitors = createStrollers(scene, [
    {name: '차장 마티아스', model: 'beach', outfit: {shirt: '#22344f'}, pace: .75,
      stops: [[0, -12.4, 0], [0, -1, 0], [0, 7.5, 0], [0, 12.4, Math.PI], [0, -6.8, Math.PI]],
      lines: ['표 검사는 끝났어요. 편히 쉬세요.', '왼쪽 창으로 빙하가 곧 보일 거예요.']},
  ], () => 0, createTraveler);

  // Overhead lamps: on in tunnels.
  const lamps: THREE.PointLight[] = [];
  for (const z of [-9, -3, 4, 10]) {
    const lamp = new THREE.PointLight('#ffd9a0', 0, 7);
    lamp.position.set(0, 2.6, z);
    scene.add(lamp);
    lamps.push(lamp);
  }

  let travelled = 0, last = 0;
  let inTunnel = false;
  const world: World = {
    background: '#a9cfee', fog: '#c5dcef', fogRange: [50, 260], camera: [0, 2.6, 5], target: [0, 1.5, 0],
    spawn: [0, -4.5], bounds, blocks: [], createTraveler,
    exploration: {
      elevation: () => 0, surfaces: [], solids, waterLevel: -40,
      allows: inside, surfaceAt: () => 'wood', waterDepth: () => 0,
    },
    spots: [
      ...seats, ...visitors.spots, server.spot,
      {id: 'photo', label: '창밖 풍경 찍기', x: -.5, z: 6.6, radius: 1.3, action: 'game', game: 'photo', gesture: 'aim', rotation: -Math.PI / 2,
        gameView: {eye: [0, 1.62, .3], look: [0, 1.45, 7]}},
      {id: 'balcony', label: '전망대 난간에서 바람 맞기', x: 0, z: 14.6, radius: 1.4, action: 'rest', feedback: '선로가 뒤로 길게 멀어져요. 바람이 머리카락을 흔들어요.'},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: 0},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
    },
    throwStone() {
      // The camera shutter: a short flash on the window.
      flash = 1;
      world.onSound?.('shutter', new THREE.Vector3(-1, 1.5, 6.6));
    },
    animate(time, reduced) {
      const dt = Math.min(.05, time - last);
      last = time;
      const move = (reduced ? speed * .5 : speed) * dt;
      travelled += move;
      // Stretches flow toward the back (+z); one passing the end moves to the front.
      for (const item of stretches) {
        item.group.position.z += move;
        if (item.group.position.z > chunk * 2.5) {
          item.group.position.z -= span;
          item.kind = order[cycle++ % order.length];
        }
      }
      sleepers.position.z = (travelled % .7);
      for (const pole of poles) {
        pole.position.z += move;
        if (pole.position.z > 120) pole.position.z -= 400;
      }
      // Gentle curve: the whole landscape swings slowly; peaks turn with it.
      const curve = Math.sin(time * .05) * .18 + Math.sin(time * .021) * .1;
      world3d.rotation.y = reduced ? 0 : curve * .15;
      peaks.rotation.y = curve + time * .004;
      sun.position.set(Math.sin(curve * 3) * 26 - 8, 30, -12 + Math.cos(curve * 3) * 6);
      // Sway: a slight roll and bounce of everything outside reads as the carriage moving.
      if (!reduced) {
        world3d.rotation.z = Math.sin(time * 1.7) * .004 + Math.sin(time * 4.3) * .0015;
        world3d.position.y = Math.sin(time * 9.1) * .006;
      }
      const tunnel = stretches.some(item => item.kind === 4 && Math.abs(item.group.position.z) < chunk / 2 + 10);
      if (tunnel !== inTunnel) {
        inTunnel = tunnel;
        world.onSound?.(tunnel ? 'tunnel-in' : 'tunnel-out', new THREE.Vector3());
      }
      sun.intensity = THREE.MathUtils.damp(sun.intensity, tunnel ? .05 : 2.3, 3, dt);
      for (const lamp of lamps) lamp.intensity = THREE.MathUtils.damp(lamp.intensity, tunnel ? 5 : .3, 3, dt);
      flash = Math.max(0, flash - dt * 4);
      shutter.material.opacity = flash * .7;
      if (Math.floor(travelled / 12.5) !== Math.floor((travelled - move) / 12.5)) world.onSound?.('rail', new THREE.Vector3(0, -1, 0));
      visitors.update(time, new THREE.Vector3(0, 0, -100));
      server.update(time);
    },
  };
  let flash = 0;
  const shutter = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({color: '#ffffff', transparent: true, opacity: 0}));
  shutter.position.set(-halfWidth + .05, 1.6, 6.6);
  shutter.rotation.y = Math.PI / 2;
  scene.add(shutter);
  return world;
}
