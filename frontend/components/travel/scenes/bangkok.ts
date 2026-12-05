import * as THREE from 'three';
import type {Spot, World} from './model';
import {sign} from './model';
import {tropicalPalm, beachLounger} from './beach-village';
import {colliders, drifting, gradientSky, prepareTravelers, sunlight} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';
import {solidFromMesh} from './character-collision';

// Bangkok — a rooftop resort above the city at golden hour. The deck sits on a tower roof;
// the city, the river and a temple spire lie far below. An infinity pool runs along the north
// edge so swimmers look straight out over the skyline.

const deck = 0;
const waterLevel = -.08;
const bounds: World['bounds'] = [-15, 15, -13, 17];
const pool = {x0: -10, x1: 6, z0: -12.2, z1: -4};
// Entry steps along the south side, between these x values, 0.2 m apart.
const steps = {x0: -3, x1: 1};
const city = -92;

function poolFloor(x: number, z: number) {
  if (x >= steps.x0 && x <= steps.x1 && z > -7.2) return Math.max(-1.32, -.2 - Math.floor((pool.z1 - z) / .5) * .2);
  return -1.32;
}
function inPool(x: number, z: number) {
  return x > pool.x0 && x < pool.x1 && z > pool.z0 && z < pool.z1;
}
export function elevation(x: number, z: number) {
  return inPool(x, z) ? poolFloor(x, z) : deck;
}

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

function windowTexture(seed: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2b3443';
  ctx.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const lit = Math.sin(x * 12.9 + y * 78.2 + seed * 3.7) * 43758.5 % 1;
    ctx.fillStyle = Math.abs(lit) > .62 ? '#ffd79a' : Math.abs(lit) > .35 ? '#5b7894' : '#3a4a5d';
    ctx.fillRect(x * 8 + 1, y * 8 + 2, 6, 5);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}

function skyline(scene: THREE.Scene, low: boolean) {
  // Instanced towers on a ring around the hotel: most well below the deck, a few above it.
  const textures = [0, 1, 2].map(windowTexture);
  const groups = textures.map(texture => ({texture, matrices: [] as THREE.Matrix4[]}));
  const dummy = new THREE.Object3D();
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const count = low ? 120 : 210;
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    // Nearest neighbours stand 60 m off so the deck stays open; only a few rise above it.
    const distance = 75 + random() ** .8 * 190;
    const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance;
    // Keep the river corridor (running north-east, below) open.
    if (Math.abs(x * .55 + z * .83 + 40) < 14) continue;
    // The deck is 92 m up: most roofs lie below it, so the city is seen from above; one in ten rises past it.
    const height = 20 + random() ** 3 * (distance < 130 ? 95 : 130);
    const w = 7 + random() * 12, d = 7 + random() * 12;
    dummy.position.set(x, city + height / 2, z);
    dummy.rotation.y = random() * .5;
    dummy.scale.set(w, height, d);
    dummy.updateMatrix();
    groups[i % 3].matrices.push(dummy.matrix.clone());
  }
  for (const {texture, matrices} of groups) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    // World-sized windows: repeat on each face from the instance scale in the shader.
    const material = new THREE.MeshStandardMaterial({color: '#d5dbe4', roughness: .6, metalness: .1,
      map: texture, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: .55});
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 instanceScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec2 faceSize = abs(normal.x) > .5 ? instanceScale.zy : abs(normal.z) > .5 ? instanceScale.xy : instanceScale.xz;
        vMapUv = uv * faceSize / vec2(8., 16.);
        vEmissiveMapUv = vMapUv;`);
    };
    const towers = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => towers.setMatrixAt(i, matrix));
    scene.add(towers);
  }
  // River and the city floor far below.
  const floor = new THREE.Mesh(new THREE.CircleGeometry(260, 40), new THREE.MeshStandardMaterial({color: '#596470', roughness: 1}));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = city;
  scene.add(floor);
  const river = new THREE.Shape();
  river.moveTo(-260, 120);
  for (let t = -260; t <= 260; t += 20) river.lineTo(t, -t * .66 - 48 + Math.sin(t * .02) * 18);
  for (let t = 260; t >= -260; t -= 20) river.lineTo(t + 6, -t * .66 - 30 + Math.sin(t * .02) * 18);
  const water = new THREE.Mesh(new THREE.ShapeGeometry(river), new THREE.MeshStandardMaterial({color: '#a6814f', roughness: .35, metalness: .2}));
  water.rotation.x = -Math.PI / 2;
  water.position.y = city + .4;
  scene.add(water);
  // A golden temple spire on the far bank.
  const temple = new THREE.Group();
  temple.position.set(-70, city, -120);
  scene.add(temple);
  const gold = new THREE.MeshStandardMaterial({color: '#e2b04f', roughness: .35, metalness: .55, emissive: '#5b3a10', emissiveIntensity: .35});
  const white = new THREE.MeshStandardMaterial({color: '#f1ebdf', roughness: .7});
  [[20, 6, white], [14, 8, white], [9, 10, gold], [6, 12, gold], [3.5, 14, gold]].forEach(([r, h, material], i, all) => {
    const y = all.slice(0, i).reduce((sum, item) => sum + (item[1] as number), 0);
    const part = new THREE.Mesh(new THREE.CylinderGeometry((r as number) * .8, r as number, h as number, 8), material as THREE.Material);
    part.position.y = y + (h as number) / 2;
    temple.add(part);
  });
  const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6, 34, 8), gold);
  spire.position.y = 40 + 17;
  temple.add(spire);
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  const sunDirection = new THREE.Vector3(-.82, .2, -.4);
  gradientSky(scene, '#ffd3a3', '#5e8fd0', sunDirection, '#ffb35a');
  sunlight(scene, {sky: '#ffe3c4', ground: '#8f7c6a', sun: '#ffcf96', hemisphere: 1.75, intensity: 2.4, from: [-34, 18, -16], reach: 26});
  skyline(scene, false);
  const kit = colliders();
  const {solids} = kit;
  const surfaces: THREE.Mesh[] = [];

  // Roof slab and deck boards. The slab edge drops away on every side.
  // The slab is laid in four pieces around the pool opening (x0..x1, z0..z1).
  const hole = {x0: pool.x0 - .3, x1: pool.x1 + .3, z0: pool.z0 - .14, z1: pool.z1 + .3};
  for (const [x0, x1, z0, z1] of [[-16, 16, hole.z1, 18], [-16, hole.x0, -14, hole.z1], [hole.x1, 16, -14, hole.z1], [hole.x0, hole.x1, -14, hole.z0]]) {
    const slab = kit.box(scene, undefined, '#d8d1c4', x1 - x0, 1.2, z1 - z0, (x0 + x1) / 2, -.6 - .001, (z0 + z1) / 2, {shadow: false});
    slab.receiveShadow = true;
    surfaces.push(slab);
  }
  // Deck boards run north–south; those crossing the pool stop at its coping.
  const boards = new THREE.Group();
  scene.add(boards);
  for (let x = -15; x < 15; x += .42) {
    const centre = x + .21;
    const over = centre + .2 > hole.x0 && centre - .2 < hole.x1;
    for (const [z0, z1] of over ? [[hole.z1, 17], [-13, hole.z0]] : [[-13, 17]]) {
      if (z1 - z0 < .1) continue;
      const board = new THREE.Mesh(new THREE.BoxGeometry(.4, .04, z1 - z0), kit.paint(Math.round(x * 2.4) % 3 ? '#b88a62' : '#a87b55', .9));
      board.position.set(centre, 0, (z0 + z1) / 2);
      board.receiveShadow = true;
      boards.add(board);
    }
  }
  // Pool shell: tiled floor and walls, translucent water, an overflow lip on the city side.
  const tiles = new THREE.MeshStandardMaterial({color: '#7fc7d2', roughness: .4});
  const shell = new THREE.Group();
  scene.add(shell);
  const poolWidth = pool.x1 - pool.x0, poolDepth = pool.z1 - pool.z0, cx = (pool.x0 + pool.x1) / 2, cz = (pool.z0 + pool.z1) / 2;
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(poolWidth, .1, poolDepth), tiles);
  bottom.position.set(cx, -1.37, cz);
  shell.add(bottom);
  for (let i = 0; i < 6; i++) {
    const z = pool.z1 - .25 - i * .5;
    const step = new THREE.Mesh(new THREE.BoxGeometry(steps.x1 - steps.x0, 1.32 - (.2 + i * .2) + .02, .5), tiles);
    step.position.set((steps.x0 + steps.x1) / 2, -1.32 + (1.32 - .2 - i * .2) / 2, z);
    shell.add(step);
  }
  const poolEdge = '#efe9dc';
  // Coping around the pool (walkable) and its inner walls.
  kit.box(scene, undefined, poolEdge, poolWidth + .6, .08, .3, cx, .02, pool.z1 + .15);
  kit.box(scene, undefined, poolEdge, .3, .08, poolDepth, pool.x0 - .15, .02, cz);
  kit.box(scene, undefined, poolEdge, .3, .08, poolDepth, pool.x1 + .15, .02, cz);
  for (const [w, d, x, z] of [[poolWidth, .06, cx, pool.z1], [.06, poolDepth, pool.x0, cz], [.06, poolDepth, pool.x1, cz]] as const) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.36, d), tiles);
    wall.position.set(x, -.68, z);
    shell.add(wall);
  }
  // Infinity edge: the water runs to a glass lip; a gutter and the city lie beyond.
  const lip = new THREE.Mesh(new THREE.BoxGeometry(poolWidth + .6, .9, .14),
    new THREE.MeshStandardMaterial({color: '#bfe6ea', transparent: true, opacity: .35, roughness: .1}));
  lip.position.set(cx, -.5, pool.z0 - .07);
  scene.add(lip);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(poolWidth, poolDepth + .14, 48, 24),
    new THREE.MeshStandardMaterial({color: '#41b9cc', transparent: true, opacity: .62, roughness: .08, metalness: .1}));
  water.rotation.x = -Math.PI / 2;
  water.position.set(cx, waterLevel, cz - .07);
  scene.add(water);
  surfaces.push(water);
  const ripple = water.geometry.attributes.position;
  const rippleBase = Float32Array.from(ripple.array as Float32Array);

  // Glass railings on the open edges, and a solid parapet behind them.
  const glass = new THREE.MeshStandardMaterial({color: '#cfeff2', transparent: true, opacity: .22, roughness: .05});
  for (const [w, d, x, z] of [[32, .1, 0, -13.05], [32, .1, 0, 17.05], [.1, 30, -15.05, 2], [.1, 30, 15.05, 2]] as const) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), glass);
    panel.position.set(x, .55, z);
    scene.add(panel);
    kit.add(panel, '유리 난간');
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w + .02, .05, d + .04), kit.paint('#c9ccd0', .4));
    rail.position.set(x, 1.12, z);
    scene.add(rail);
  }

  // Planters with palms and broad-leaf plants along the south and side edges.
  const planters: [number, number][] = [[-13.6, 15.4], [-13.6, 9], [-13.6, 3], [13.6, 15.4], [13.6, 11], [-6, 15.8], [2, 15.8], [8, 15.8]];
  for (const [x, z] of planters) {
    kit.box(scene, '화분', '#8d8b84', 1.6, .7, 1.6, x, .35, z);
    const {trunk, canopy} = tropicalPalm(scene, x, z, 4.4 + Math.abs(x + z) % 1.3, x + z);
    for (const part of [trunk, canopy]) part.position.y += .7;
    trunk.updateWorldMatrix(true, false);
    solids.push(solidFromMesh('야자수 줄기', trunk));
  }
  for (let i = 0; i < 18; i++) {
    const [x, z] = planters[i % planters.length];
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(.5, 6, 4), kit.paint(i % 2 ? '#3f8a55' : '#58a061'));
    leaf.scale.set(1.2, .5, .5);
    leaf.position.set(x + Math.cos(i * 2.1) * .55, .85, z + Math.sin(i * 2.1) * .55);
    leaf.rotation.set(Math.sin(i) * .6, i, Math.cos(i) * .5);
    scene.add(leaf);
  }

  // Sun loungers in a row facing the pool and the skyline, with umbrellas.
  const loungers: Spot[] = [-8.5, -5.4, 1.8, 4.9].map((x, index) => {
    const z = -1.6;
    const bed = beachLounger(scene, x, z, index % 2 ? '#e9e2d3' : '#2f6f78');
    solids.push(...bed.solids);
    const pole = kit.cylinder(scene, '파라솔 기둥', '#e8e2d6', .04, .04, 2.4, x + .9, 1.2, z + .4, {sides: 6});
    pole.castShadow = false;
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.35, .45, 8, 1, true), kit.paint(index % 2 ? '#f0e6d0' : '#d9774b'));
    canopy.position.set(x + .9, 2.45, z + .4);
    canopy.castShadow = true;
    scene.add(canopy);
    return {id: `lounger-${index}`, label: '선베드에 눕기', x, z, radius: 2, pose: 'lie' as const, action: 'rest' as const,
      seatY: bed.height - .06, rotation: Math.PI, exits: [[x + .9, z + .3], [x - .9, z + .3], [x, z + 1.6]],
      feedback: '선베드에 누워 노을 지는 도시를 바라봐요.', vista: {heading: Math.PI, tilt: .02, eye: [0, .62, -.55]}};
  });

  // Cabanas on the west side: daybeds under a white canopy.
  const cabanas: Spot[] = [3.5, 9.5].map((z, index) => {
    const x = -12;
    kit.box(scene, '카바나 침대', '#efe8dc', 2.4, .45, 2.2, x, .23, z, {top: true});
    kit.box(scene, undefined, '#d3b58a', 2.2, .12, 2, x, .51, z);
    for (const [dx, dz] of [[-1.15, -1.05], [1.15, -1.05], [-1.15, 1.05], [1.15, 1.05]]) kit.cylinder(scene, '카바나 기둥', '#e9e4da', .06, .06, 2.6, x + dx, 1.3, z + dz, {sides: 6});
    const roof = kit.box(scene, undefined, '#faf7f0', 2.6, .08, 2.4, x, 2.62, z);
    roof.castShadow = true;
    for (const side of [-1, 1]) {
      const curtain = new THREE.Mesh(new THREE.PlaneGeometry(.6, 2.3), new THREE.MeshStandardMaterial({color: '#fbf7ef', side: THREE.DoubleSide, transparent: true, opacity: .85}));
      curtain.position.set(x + side * 1.18, 1.45, z - 1.05);
      scene.add(curtain);
    }
    return {id: `cabana-${index}`, label: '카바나에서 쉬기', x: x + .2, z, radius: 2.2, pose: 'sit' as const, action: 'rest' as const,
      seatY: .57, rotation: Math.PI / 2, exits: [[x + 1.8, z], [x + 1.6, z + 1.4]],
      feedback: '커튼 사이로 바람이 들어와요.', vista: {heading: Math.PI / 2 + .5, tilt: .05, eye: [0, .82, .2]}};
  });

  // Rooftop bar on the east side.
  const bar = new THREE.Group();
  scene.add(bar);
  kit.box(bar, '바 카운터', '#3f3a37', 5.2, 1.08, .8, 11.6, .54, 4.2);
  kit.box(bar, undefined, '#d9c7a4', 5.4, .06, 1, 11.6, 1.11, 4.2);
  kit.box(bar, '바 뒤 선반', '#5b4a3d', 5.2, 2.2, .4, 11.6, 1.1, 6.6);
  for (let i = 0; i < 14; i++) {
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(.04, .05, .28, 6), kit.paint(['#9fd1c4', '#e5b45a', '#c35b4a', '#f2ece0'][i % 4], .2));
    bottle.position.set(9.4 + i * .32, 1.4 + (i % 2) * .5, 6.45);
    bar.add(bottle);
  }
  const awning = kit.box(bar, undefined, '#1f5f63', 6, .1, 3.6, 11.6, 2.85, 5.1);
  awning.castShadow = true;
  for (const x of [9, 14.2]) kit.cylinder(bar, '바 기둥', '#2c2a28', .06, .06, 2.8, x, 1.4, 3.3, {sides: 6});
  for (const x of [10, 11.2, 12.4, 13.6]) {
    kit.cylinder(bar, undefined, '#2c2a28', .03, .05, .74, x, .37, 3.35, {sides: 6});
    kit.cylinder(bar, '바 의자', '#c99a62', .2, .2, .07, x, .76, 3.35, {sides: 12, stand: true});
  }
  const barSign = sign(bar, ['SKY BAR', 'บาร์ลอยฟ้า'], 11.6, 2.4, 6.39, 2.4, .6, '#1f5f63', '#ffe2b0');
  barSign.rotation.y = Math.PI;
  const server = createServer(scene, {
    name: '바텐더 쁘라파', model: 'casual', at: [11.6, 5.2, Math.PI], counter: [11.6, 3.05], elevation,
    outfit: {shirt: '#1f5f63', silhouette: 'slim'}, createTraveler,
    lines: ['노을이 지면 강 위로 배 불빛이 하나씩 켜져요.', '땡모반은 수박을 바로 갈아서 만들어요.', '수영 후엔 타이 아이스티가 제일이죠.'],
    menu: {title: '스카이 바', prompt: '무엇을 마셔 볼까요?', items: [
      {name: '타이 아이스티', color: '#e39a4f'}, {name: '땡모반', color: '#ea5a5f'}, {name: '코코넛 워터', color: '#d9e7c6'}]},
  });
  bar.position.y = 0;

  // City view deck in the north-east corner with a coin telescope and a bench.
  kit.box(scene, '전망 데크', '#9c7754', 4.2, .18, 4, 12.6, .09, -10.6, {top: true});
  const scope = new THREE.Group();
  scope.position.set(12.6, .18, -12.2);
  scene.add(scope);
  kit.cylinder(scope, '망원경', '#4a5560', .07, .09, 1.1, 0, .55, 0, {sides: 8});
  const tube = kit.cylinder(scope, undefined, '#5d6b78', .11, .14, .55, 0, 1.2, -.1, {sides: 10});
  tube.rotation.x = Math.PI / 2 - .18;
  kit.box(scene, '전망 벤치', '#b98d63', 1.8, .12, .55, 12.6, .62, -9.4, {top: true});
  for (const x of [11.9, 13.3]) kit.box(scene, undefined, '#5b4a3d', .1, .44, .5, x, .4, -9.4);

  const plans = [
    {name: '수영객 나린', model: 'casual' as const, outfit: {shirt: '#f0c84b', silhouette: 'slim' as const},
      stops: [[-4, 2.5, Math.PI], [-12, 0, Math.PI], [-9, 12, -Math.PI / 2], [3, 12, Math.PI]] as [number, number, number][],
      lines: ['해 질 녘 물이 제일 따뜻해요.', '저 금빛 탑이 왓 아룬이래요.']},
    {name: '여행자 다니엘', model: 'beach' as const, outfit: {shirt: '#4d7fb3'},
      stops: [[10, -6, Math.PI], [8, 12, 0], [-2, 8, Math.PI]] as [number, number, number][],
      lines: ['아래 도로는 하루 종일 막혀요. 여기만 조용하죠.', '망원경으로 강의 배를 세어 봤어요.']},
    {name: '사진가 미오', model: 'formal' as const, outfit: {shirt: '#c45f6d', silhouette: 'slim' as const},
      stops: [[6.5, -2.5, Math.PI + .4], [12.6, -8.6, Math.PI], [-6, 14.2, Math.PI]] as [number, number, number][],
      lines: ['구름이 붉어지는 순간을 기다리는 중이에요.', '수영장 끝에 서면 하늘에 떠 있는 것 같아요.']},
  ];
  const visitors = createStrollers(scene, plans, elevation, createTraveler);

  // A beach ball floats in the pool; tossing it up is the bounce game.
  const ball = new THREE.Group();
  const ballMaterials = ['#f2f0ea', '#e0574d', '#f4c34c', '#3f8fd2'].map(color => new THREE.MeshStandardMaterial({color, roughness: .55}));
  for (let i = 0; i < 4; i++) {
    const wedge = new THREE.Mesh(new THREE.SphereGeometry(.22, 12, 8, i * Math.PI / 2, Math.PI / 2), ballMaterials[i]);
    wedge.castShadow = true;
    ball.add(wedge);
  }
  ball.position.set(-2, waterLevel + .17, -8);
  scene.add(ball);
  const ballHome = ball.position.clone();
  let toss: {start: number; from: THREE.Vector3; to: THREE.Vector3; height: number; time: number} | undefined;
  let pendingToss: {height: number; from: THREE.Vector3; heading: number} | undefined;

  const steam = drifting(scene, {count: 40, color: '#fff3dc', size: .07, opacity: .5, additive: true,
    min: new THREE.Vector3(-15, .4, -13), max: new THREE.Vector3(15, 4, 17),
    drift: (i, time, out) => out.set(Math.sin(time * .3 + i) * .15 + .12, Math.sin(time * .5 + i * 2.1) * .05, Math.cos(time * .25 + i) * .12)});

  const world: World = {
    background: '#f2c79c', fog: '#efcca9', fogRange: [60, 330], camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [-1, 12], bounds, blocks: [], createTraveler,
    exploration: {
      elevation, surfaces, solids, waterLevel,
      allows: (x, z) => x >= bounds[0] && x <= bounds[1] && z >= bounds[2] && z <= bounds[3],
      surfaceAt: (x, z) => inPool(x, z) ? 'sand' : 'wood',
      waterDepth: (x, z) => inPool(x, z) ? Math.max(0, waterLevel - poolFloor(x, z)) : 0,
    },
    spots: [
      ...loungers, ...cabanas, ...visitors.spots, server.spot,
      {id: 'ball', label: '공 튕기기', x: -2, z: -8, radius: 2.6, action: 'game', game: 'ball',
        gameView: {eye: [1.6, 1.9, -3.4], look: [0, 1.6, 5]}},
      {id: 'telescope', label: '망원경으로 도시 보기', x: 12.6, z: -11.4, radius: 1.6, pose: 'sit', action: 'rest',
        seatY: .18 + .45, rotation: Math.PI, exits: [[12.6, -10.2], [11.4, -11]],
        feedback: '강을 오가는 배와 금빛 탑이 가까이 보여요.',
        vista: {heading: Math.PI + .35, tilt: -.12, eye: [0, 1.05, -.35]}},
      {id: 'view-bench', label: '벤치에서 노을 보기', x: 12.6, z: -9.4, radius: 2, pose: 'sit', action: 'rest',
        seatY: .68, rotation: Math.PI, exits: [[12.6, -8.4], [11.3, -9.6]],
        feedback: '해가 천천히 강 너머로 내려가요.', vista: {heading: Math.PI + .2, tilt: .02, eye: [0, .82, .2]}},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: 0},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
    },
    throwStone(score, from, heading = Math.PI) {
      pendingToss = {height: .8 + score * .55, from: from?.clone() ?? ball.position.clone(), heading};
    },
    animate(time, reduced, _active, traveler) {
      visitors.update(time, traveler);
      server.update(time);
      steam.update(time, reduced);
      if (!reduced) {
        for (let i = 0; i < ripple.count; i++) {
          const x = rippleBase[i * 3], y = rippleBase[i * 3 + 1];
          ripple.setZ(i, Math.sin(x * 1.7 + time * 1.6) * .018 + Math.cos(y * 2.1 - time * 1.2) * .014);
        }
        ripple.needsUpdate = true;
        water.geometry.computeVertexNormals();
      }
      if (pendingToss) {
        const {height, from, heading} = pendingToss;
        pendingToss = undefined;
        const reach = 1.4 + height * .5;
        const to = new THREE.Vector3(from.x + Math.sin(heading) * reach, waterLevel + .17, from.z + Math.cos(heading) * reach);
        to.x = THREE.MathUtils.clamp(to.x, pool.x0 + .5, pool.x1 - .5);
        to.z = THREE.MathUtils.clamp(to.z, pool.z0 + .5, pool.z1 - .8);
        toss = {start: time, from: from.setY(Math.max(from.y, waterLevel + .3)), to, height, time: 2 * Math.sqrt(2 * height / 9.8)};
      }
      if (toss) {
        const age = time - toss.start;
        if (age >= toss.time) {
          ball.position.copy(toss.to);
          world.onSplash?.(toss.to.x, toss.to.z, 0, .35 + toss.height * .1);
          world.onSound?.('swim', toss.to);
          toss = undefined;
        } else {
          const k = age / toss.time;
          ball.position.lerpVectors(toss.from, toss.to, k);
          ball.position.y = THREE.MathUtils.lerp(toss.from.y, toss.to.y, k) + 4 * toss.height * k * (1 - k);
          ball.rotation.x += .12;
          ball.rotation.z += .07;
        }
      } else if (!reduced) {
        ball.position.y = waterLevel + .17 + Math.sin(time * 1.8) * .025;
        ball.rotation.y = Math.sin(time * .4) * .3;
      }
      // The ball's spot follows it so it can be reached anywhere in the pool.
      const ballSpot = world.spots.find(spot => spot.id === 'ball')!;
      ballSpot.x = ball.position.x;
      ballSpot.z = ball.position.z;
      if (ball.position.distanceTo(ballHome) > 60) ball.position.copy(ballHome);
    },
  };
  return world;
}
