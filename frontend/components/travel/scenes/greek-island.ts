import * as THREE from 'three';
import type {Spot, World} from './model';
import {sign} from './model';
import {tropicalPalm} from './beach-village';
import {relief, terrainHeight} from './beach-landscape';
import {colliders, gradientSky, prepareTravelers, ridges, sunlight, terrain} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';
import {solidFromMesh} from './character-collision';

// Greek island — a cliffside hotel on the rim of a volcanic caldera, in the style of Santorini.
// Three whitewashed terraces step down the rim: a café and a blue-domed chapel on top, an
// infinity pool with white loungers in the middle, a lookout at the bottom. White houses cascade
// down the red-brown cliff on either side; the deep blue caldera lies 70 m below with islands
// and cruise ships. The sea is toward -z.

const L0 = 0, L1 = -2.4, L2 = -4.8;
const sea = -70;
const bounds: World['bounds'] = [-14, 14, -12, 14];
const pool = {x0: 2, x1: 12, z0: -5.2, z1: -1};
const poolSteps = {x0: 2, x1: 4};
const waterLevel = L1 - .08;
// Stairs between terraces: 0.2 m rises on 0.3 m treads, inside the character's step limit.
const stairA = {x0: -12.6, x1: -11, top: 2, bottom: -1.6};
const stairB = {x0: -4, x1: -2.4, top: -6, bottom: -9.6};

function inPool(x: number, z: number) {
  return x > pool.x0 && x < pool.x1 && z > pool.z0 && z < pool.z1;
}
function poolFloor(x: number, z: number) {
  const deep = L1 - 1.3;
  if (x >= poolSteps.x0 && x <= poolSteps.x1 && z > -4.2) return Math.max(deep, L1 - .2 - Math.floor((pool.z1 - z) / .5) * .2);
  return deep;
}
const inStair = (stair: typeof stairA, x: number, z: number) => x >= stair.x0 && x <= stair.x1 && z >= stair.bottom && z < stair.top;
const stairStep = (stair: typeof stairA, z: number) => Math.floor((stair.top - z) / .3) + 1;

export function elevation(x: number, z: number) {
  if (inPool(x, z)) return poolFloor(x, z);
  if (z >= 2) return L0;
  if (inStair(stairA, x, z)) return Math.max(L1, L0 - stairStep(stairA, z) * .2);
  if (z >= -6) return L1;
  if (inStair(stairB, x, z)) return Math.max(L2, L1 - stairStep(stairB, z) * .2);
  return L2;
}

// The caldera rim runs along z = -12 at the hotel and bends seaward to the west (the village
// continues along it, as in the reference photo) and only slightly to the east.
function rim(x: number) {
  return x < -14 ? -12 - (-14 - x) * .5 : x > 14 ? -12 - (x - 14) * .12 : -12;
}
function cliff(x: number, z: number) {
  const d = z - rim(x);
  if (d >= 0) return -6 + Math.min(d, 40) * .12 + ridges(x, z, 6) * .6;
  return Math.max(sea - 6, -6 + d * 1.5 + ridges(x * .7, z * .7, 2) * 2.5);
}

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

function random(seed: number) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** White cubic houses stepping down the cliff, with blue doors and a few blue domes. */
function village(scene: THREE.Scene, low: boolean) {
  const next = random(11);
  const houses: THREE.Matrix4[] = [], tints: THREE.Color[] = [], doors: THREE.Matrix4[] = [], domes: THREE.Matrix4[] = [];
  const place = new THREE.Object3D();
  const white = new THREE.Color('#f7f5f0'), cream = new THREE.Color('#efe2c8'), pale = new THREE.Color('#e4ecf2'), ochre = new THREE.Color('#e6c79a');
  const count = low ? 320 : 620;
  for (let i = 0; i < count; i++) {
    const west = i % 3 !== 0;
    const x = west ? -17 - next() ** 1.25 * 175 : 17 + next() ** 1.1 * 90;
    // Down the cliff face and on along the rim land behind it.
    const d = -24 + next() * 40;
    const z = rim(x) + d;
    if (Math.hypot(x, z) > 235) continue;
    const w = 3 + next() * 4.5, depth = 3 + next() * 3.5, h = 2.6 + next() * 2.6;
    const front = cliff(x, z - depth / 2), back = cliff(x, z + depth / 2);
    const bottom = Math.min(front, back) - 1.5, top = Math.max(front, back) + h;
    const yaw = (next() - .5) * .3;
    place.position.set(x, (top + bottom) / 2, z);
    place.rotation.set(0, yaw, 0);
    place.scale.set(w, top - bottom, depth);
    place.updateMatrix();
    houses.push(place.matrix.clone());
    const tone = next();
    tints.push(tone > .93 ? ochre : tone > .86 ? cream : tone > .8 ? pale : white);
    // A door and a window on the sea side.
    for (const [dx, dy, dw, dh] of [[-w * .2, 1.0, .9, 1.9], [w * .22, 1.6, .8, .8]]) {
      place.position.set(x + Math.cos(yaw) * dx, Math.max(front, back) + dy, z - depth / 2 - .02);
      place.rotation.set(0, yaw, 0);
      place.scale.set(dw, dh, .1);
      place.updateMatrix();
      doors.push(place.matrix.clone());
    }
    if (i % 23 === 3) {
      const radius = Math.min(w, depth) * .42;
      place.position.set(x, top, z);
      place.rotation.set(0, 0, 0);
      place.scale.setScalar(radius);
      place.updateMatrix();
      domes.push(place.matrix.clone());
    }
  }
  const material = new THREE.MeshStandardMaterial({color: '#ffffff', roughness: .92});
  const houseMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, houses.length);
  houses.forEach((matrix, i) => { houseMesh.setMatrixAt(i, matrix); houseMesh.setColorAt(i, tints[i]); });
  houseMesh.receiveShadow = true;
  const doorMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: '#2b5f97', roughness: .7}), doors.length);
  doors.forEach((matrix, i) => doorMesh.setMatrixAt(i, matrix));
  const domeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({color: '#2766b8', roughness: .45}), domes.length);
  domes.forEach((matrix, i) => domeMesh.setMatrixAt(i, matrix));
  scene.add(houseMesh, doorMesh, domeMesh);
}

/** A white cruise ship; `animate` moves one of them slowly across the caldera. */
function cruiseShip(scene: THREE.Scene, x: number, z: number, length: number, heading: number) {
  const ship = new THREE.Group();
  ship.position.set(x, sea, z);
  ship.rotation.y = heading;
  scene.add(ship);
  const white = new THREE.MeshStandardMaterial({color: '#f6f6f3', roughness: .5});
  const dark = new THREE.MeshStandardMaterial({color: '#2e3a48', roughness: .5});
  const hull = new THREE.Mesh(new THREE.BoxGeometry(length, length * .14, length * .16), white);
  hull.position.y = length * .05;
  ship.add(hull);
  const bow = new THREE.Mesh(new THREE.CylinderGeometry(0, length * .08, length * .14, 3), white);
  bow.rotation.z = Math.PI / 2;
  bow.position.set(length * .55, length * .05, 0);
  ship.add(bow);
  for (let deck = 0; deck < 3; deck++) {
    const level = new THREE.Mesh(new THREE.BoxGeometry(length * (.78 - deck * .14), length * .05, length * .14), white);
    level.position.set(-length * .04, length * (.14 + deck * .05), 0);
    ship.add(level);
    const windows = new THREE.Mesh(new THREE.BoxGeometry(length * (.76 - deck * .14), length * .012, length * .142), dark);
    windows.position.set(-length * .04, length * (.14 + deck * .05), 0);
    ship.add(windows);
  }
  const funnel = new THREE.Mesh(new THREE.BoxGeometry(length * .07, length * .08, length * .06), new THREE.MeshStandardMaterial({color: '#c8473c'}));
  funnel.position.set(-length * .25, length * .31, 0);
  ship.add(funnel);
  return ship;
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  gradientSky(scene, '#d7e9f6', '#2f76c9', new THREE.Vector3(.5, .55, .3), '#fff2cf');
  sunlight(scene, {sky: '#e2f0ff', ground: '#d6c7ae', sun: '#fff1da', hemisphere: 1.6, intensity: 2.7, from: [26, 40, 18], reach: 24});
  const kit = colliders();
  const {solids} = kit;
  const surfaces: THREE.Mesh[] = [];

  // The caldera: cliff and rim land, sea, islands, ships.
  const field = terrain(scene, {width: 520, depth: 360, x: 0, z: -120, segments: 130, height: cliff,
    color: (x, z, y) => {
      if (z - rim(x) >= .5) return ridges(x * .8, z * .8, 6) > .15 ? '#a49465' : '#c5b089';
      const band = ((Math.floor((y + ridges(x * .4, z * .4, 2) * 5) / 6) % 4) + 4) % 4;
      return ['#7b4934', '#a5714f', '#5c4339', '#c49a74'][band];
    }});
  field.receiveShadow = false;
  // The sea stays deep blue to the edge of the view; beyond the camera's reach a lower dome carries
  // it on to a hazy horizon, so the caldera reads as open water from the terraces.
  const water = new THREE.Mesh(new THREE.CircleGeometry(270, 48), new THREE.MeshStandardMaterial({color: '#1d5ea6', roughness: .28, metalness: .08, fog: false}));
  const horizon = new THREE.Mesh(new THREE.SphereGeometry(226, 48, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {deep: {value: new THREE.Color('#1b5aa1')}, haze: {value: new THREE.Color('#a9c9e4')}},
    vertexShader: 'varying vec3 vDirection; void main(){vDirection=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 vDirection; uniform vec3 deep; uniform vec3 haze;
      void main(){ float t=smoothstep(-.12,0.,normalize(vDirection).y); gl_FragColor=vec4(mix(deep,haze,t*t),1.);
      #include <colorspace_fragment>
      }`,
  }));
  horizon.renderOrder = -9;
  scene.add(horizon);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, sea, -40);
  scene.add(water);
  // Thirassia across the caldera: a long ridge with a layered cliff toward us and a white village
  // strung along the top. It is nearer and taller than the real island so it sits just under the
  // horizon above the terrace walls. A small dark lava islet lies in between.
  const isle = {x: 45, z: -236, half: 120, deep: 24};
  const isleHeight = (x: number, z: number) => {
    const u = (x - isle.x) / isle.half, v = (z - isle.z) / isle.deep;
    const along = Math.max(0, 1 - u * u) ** .45, cross = v > 0 ? Math.max(0, 1 - v ** 3) : Math.max(0, 1 - v * v);
    return sea - 3 + 34 * along * cross + ridges(x * .6, z * .6, 9) * 2.5 * along;
  };
  terrain(scene, {width: isle.half * 2, depth: isle.deep * 2, x: isle.x, z: isle.z, segments: 90, height: isleHeight,
    color: (_x, _z, y) => y > sea + 28 ? '#b9a07a' : y > sea + 14 ? '#a0694d' : '#6f4738'});
  const isleVillage = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: '#f5f3ee', fog: false}), 40);
  const dot = new THREE.Object3D();
  for (let i = 0; i < 40; i++) {
    const x = isle.x - 62 + i * 3 + Math.sin(i * 7.1) * 1.5, z = isle.z + 2 + Math.cos(i * 3.3) * 4;
    dot.position.set(x, isleHeight(x, z) + .8, z);
    dot.scale.set(2.4, 2.2, 2.4);
    dot.updateMatrix();
    isleVillage.setMatrixAt(i, dot.matrix);
  }
  scene.add(isleVillage);
  relief(scene, '#3d3431', 60, sea - 2, -175, 28, 7, 18, 8);
  village(scene, false);
  cruiseShip(scene, 28, -118, 30, .3);
  const photoShip = cruiseShip(scene, 96, -150, 26, Math.PI);
  const shipInFrame = new THREE.Vector3();
  const sail = new THREE.Group();
  sail.position.set(-28, sea, -82);
  scene.add(sail);
  const boatHull = new THREE.Mesh(new THREE.BoxGeometry(5, .8, 1.4), new THREE.MeshStandardMaterial({color: '#f4f2ec'}));
  boatHull.position.y = .3;
  const canvas = new THREE.Mesh(new THREE.ConeGeometry(1.6, 6, 3), new THREE.MeshStandardMaterial({color: '#fbfaf6'}));
  canvas.position.set(.3, 3.6, 0);
  canvas.scale.z = .08;
  sail.add(boatHull, canvas);

  // Terraces: a grey plaster floor on a whitewashed base. The middle slab leaves room for the pool.
  const plaster = '#a9abae', whitewash = '#f6f4ef';
  function slab(x0: number, x1: number, z0: number, z1: number, top: number) {
    const base = kit.box(scene, undefined, whitewash, x1 - x0, top + 16 - .25, z1 - z0, (x0 + x1) / 2, (top - .25 - 16) / 2, (z0 + z1) / 2, {shadow: false});
    base.receiveShadow = true;
    const floor = kit.box(scene, undefined, plaster, x1 - x0, .25, z1 - z0, (x0 + x1) / 2, top - .125, (z0 + z1) / 2, {shadow: false, roughness: .95});
    floor.receiveShadow = true;
    surfaces.push(floor);
  }
  slab(-14.3, 14.3, 2, 14.3, L0);
  const hole = {x0: pool.x0 - .3, x1: pool.x1 + .3, z0: pool.z0 - .3, z1: pool.z1 + .3};
  for (const [x0, x1, z0, z1] of [[-14.3, hole.x0, -6, 2], [hole.x1, 14.3, -6, 2], [hole.x0, hole.x1, hole.z1, 2], [hole.x0, hole.x1, -6, hole.z0]]) slab(x0, x1, z0, z1, L1);
  slab(-14.3, 1.3, -12.3, -6, L2);

  // Stairs with stepped white side walls; bowl planters sit on every other step of the wall.
  const bowls: [number, number, number][] = [];
  function stairs(stair: typeof stairA, from: number) {
    const count = Math.round((stair.top - stair.bottom) / .3);
    for (let i = 0; i < count; i++) {
      const y = from - (i + 1) * .2, z = stair.top - (i + .5) * .3;
      const tread = kit.box(scene, undefined, plaster, stair.x1 - stair.x0, y - (from - 2.4) + .01, .3, (stair.x0 + stair.x1) / 2, (y + from - 2.4) / 2, z, {shadow: false});
      surfaces.push(tread);
      for (const x of [stair.x0 - .15, stair.x1 + .15]) {
        kit.box(scene, '계단 난간', whitewash, .3, y + .75 - (from - 2.4), .3, x, (y + .75 + from - 2.4) / 2, z, {shadow: true});
        if (i % 2 === 1 && x > stair.x1) bowls.push([x, y + .75, z]);
      }
    }
  }
  stairs(stairA, L0);
  stairs(stairB, L1);

  // Parapets: rounded-looking whitewashed walls along every edge.
  const glass = new THREE.MeshStandardMaterial({color: '#d9f1f4', transparent: true, opacity: .2, roughness: .05});
  function parapet(x0: number, x1: number, z0: number, z1: number, floor: number, height = .9, clear = false) {
    const wall = kit.box(scene, '흰 난간', whitewash, Math.max(.3, x1 - x0), height, Math.max(.3, z1 - z0), (x0 + x1) / 2, floor + height / 2, (z0 + z1) / 2, {roughness: .95});
    if (clear) {
      // A glass panel under a slim white rail, so loungers see through to the caldera.
      wall.material = glass;
      wall.castShadow = false;
    }
    const radius = clear ? .07 : .17;
    const cap = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(x1 - x0, z1 - z0), 4, 8), kit.paint(whitewash, .95));
    cap.rotation.set(x1 - x0 > z1 - z0 ? 0 : Math.PI / 2, 0, x1 - x0 > z1 - z0 ? Math.PI / 2 : 0);
    cap.position.set((x0 + x1) / 2, floor + height, (z0 + z1) / 2);
    cap.castShadow = true;
    scene.add(cap);
    return wall;
  }
  parapet(-14.3, -12.75, 2, 2.3, L0, .75); parapet(-10.85, 14.3, 2, 2.3, L0, .75);
  parapet(-14.3, -14, 2, 14.3, L0); parapet(14, 14.3, 2, 9, L0);
  parapet(-14.3, -14, -6, 2, L1); parapet(14, 14.3, -6, 2, L1);
  parapet(-14.3, -4.15, -6, -5.7, L1, .85, true); parapet(-2.25, 1.3, -6, -5.7, L1, .55); parapet(1.3, 14.3, -6, -5.7, L1, .35);
  parapet(-14.3, 1.3, -12.3, -12, L2, .62); parapet(1, 1.3, -12.3, -6, L2, .62); parapet(-14.3, -14, -12.3, -6, L2);
  for (const [x, z] of [[-12, -12.15], [-4.6, -12.15], [-6, 2.15], [6, 2.15]]) {
    bowls.push([x, (z < -9 ? L2 + .62 : z < 0 ? L1 + .55 : L0 + .75) + .08, z]);
  }
  // White bowl planters with flowers, as along the steps of the photo.
  const bowl = new THREE.InstancedMesh(new THREE.SphereGeometry(.32, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), kit.paint('#fbfaf7', .9), bowls.length);
  // Each bowl holds a low green mound with a few small blossoms.
  const leaves = new THREE.InstancedMesh(new THREE.SphereGeometry(.26, 10, 6), kit.paint('#5f8f45', .9), bowls.length);
  const blossom = new THREE.InstancedMesh(new THREE.SphereGeometry(.055, 6, 4), new THREE.MeshStandardMaterial({color: '#ffffff', roughness: .8}), bowls.length * 5);
  const placeBowl = new THREE.Object3D();
  bowls.forEach(([x, y, z], i) => {
    placeBowl.position.set(x, y + .3, z);
    placeBowl.scale.set(1, .9, 1);
    placeBowl.updateMatrix();
    bowl.setMatrixAt(i, placeBowl.matrix);
    placeBowl.position.y = y + .33;
    placeBowl.scale.set(1, .42, 1);
    placeBowl.updateMatrix();
    leaves.setMatrixAt(i, placeBowl.matrix);
    const color = new THREE.Color(['#e3507a', '#f29b38', '#c7376b', '#f4f1ea'][i % 4]);
    for (let k = 0; k < 5; k++) {
      placeBowl.position.set(x + Math.cos(k * 1.3 + i) * .16, y + .4 + (k % 2) * .03, z + Math.sin(k * 1.3 + i) * .16);
      placeBowl.scale.setScalar(1);
      placeBowl.updateMatrix();
      blossom.setMatrixAt(i * 5 + k, placeBowl.matrix);
      blossom.setColorAt(i * 5 + k, color);
    }
  });
  bowl.castShadow = true;
  scene.add(bowl, leaves, blossom);

  // Infinity pool on the middle terrace: turquoise tiles, entry steps, a low lip on the sea side.
  const tiles = new THREE.MeshStandardMaterial({color: '#6fd0dc', roughness: .35});
  const poolWidth = pool.x1 - pool.x0, poolDepth = pool.z1 - pool.z0, cx = (pool.x0 + pool.x1) / 2, cz = (pool.z0 + pool.z1) / 2;
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(poolWidth, .1, poolDepth), tiles);
  bottom.position.set(cx, L1 - 1.35, cz);
  scene.add(bottom);
  for (let i = 0; i < 6; i++) {
    const height = 1.3 - (.2 + i * .2);
    const step = new THREE.Mesh(new THREE.BoxGeometry(poolSteps.x1 - poolSteps.x0, height + .02, .5), tiles);
    step.position.set((poolSteps.x0 + poolSteps.x1) / 2, L1 - 1.3 + height / 2, pool.z1 - .25 - i * .5);
    scene.add(step);
  }
  for (const [w, d, x, z] of [[poolWidth, .06, cx, pool.z1], [poolWidth, .06, cx, pool.z0], [.06, poolDepth, pool.x0, cz], [.06, poolDepth, pool.x1, cz]] as const) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.32, d), tiles);
    wall.position.set(x, L1 - .66, z);
    scene.add(wall);
  }
  for (const [w, d, x, z] of [[poolWidth + .6, .3, cx, pool.z1 + .15], [.3, poolDepth, pool.x0 - .15, cz], [.3, poolDepth, pool.x1 + .15, cz], [poolWidth + .6, .3, cx, pool.z0 - .15]] as const) {
    kit.box(scene, undefined, '#f3f1ea', w, .06, d, x, L1 + .01, z, {shadow: false});
  }
  const poolWater = new THREE.Mesh(new THREE.PlaneGeometry(poolWidth, poolDepth, 40, 16),
    new THREE.MeshStandardMaterial({color: '#4fd2e0', transparent: true, opacity: .7, roughness: .06, metalness: .1}));
  poolWater.rotation.x = -Math.PI / 2;
  poolWater.position.set(cx, waterLevel, cz);
  scene.add(poolWater);
  surfaces.push(poolWater);
  const ripple = poolWater.geometry.attributes.position;
  const rippleBase = Float32Array.from(ripple.array as Float32Array);

  // A palm in a whitewashed planter by the pool.
  const palmAt = {x: 13, z: .4};
  kit.box(scene, '야자수 화분', whitewash, 1.4, .6, 1.4, palmAt.x, L1 + .3, palmAt.z);
  const palm = tropicalPalm(scene, palmAt.x, palmAt.z, 5.2, 2.2);
  const lift = L1 + .6 - terrainHeight(palmAt.x, palmAt.z);
  palm.trunk.position.y += lift;
  palm.crown.position.y += lift;
  palm.trunk.updateWorldMatrix(true, false);
  solids.push(solidFromMesh('야자수 줄기', palm.trunk));

  // White loungers facing the sea, backrests toward the terrace.
  function lounger(x: number, z: number) {
    kit.box(scene, '선베드', '#f4f2ec', .85, .34, 2, x, L1 + .17, z, {top: true});
    kit.box(scene, undefined, '#fbfaf6', .8, .1, 1.95, x, L1 + .39, z);
    const back = kit.box(scene, undefined, '#fbfaf6', .8, .1, .8, x, L1 + .62, z + .72);
    back.rotation.x = -.7;
    return L1 + .44;
  }
  const loungers: Spot[] = [-9.6, -7.3, -5].map((x, index) => {
    const z = -3.2;
    const top = lounger(x, z);
    return {id: `lounger-${index}`, label: '선베드에 눕기', x, z, radius: 1.9, pose: 'lie' as const, action: 'rest' as const,
      seatY: top - .06, rotation: Math.PI, exits: [[x + .95, z + .3], [x - .95, z + .3], [x, z + 1.6]],
      feedback: '햇볕이 따뜻해요. 발끝 너머로 칼데라 바다가 펼쳐져요.', vista: {heading: Math.PI, tilt: -.2, eye: [0, 1.25, -.2]}};
  });

  // Upper terrace: the hotel's white house with blue doors and shutters, a café, a chapel.
  const house = new THREE.Group();
  scene.add(house);
  kit.box(house, '호텔 본관', whitewash, 20, 3.4, 4, -4, 1.7, 16.3);
  kit.box(house, '호텔 본관', whitewash, 9, 2.6, 3.4, -8, 4.7, 16.6);
  for (const x of [-12, -8.5, -1.5, 2.5]) {
    const door = kit.box(house, undefined, '#2b5f97', 1, 2.1, .08, x, 1.05, 14.27, {shadow: false});
    door.receiveShadow = false;
  }
  for (const x of [-10.3, -6.7, 0.5, 4.5]) kit.box(house, undefined, '#2b5f97', .8, .8, .08, x, 2, 14.27, {shadow: false});
  for (const x of [-10, -6]) kit.box(house, undefined, '#2b5f97', .8, .9, .08, x, 4.6, 14.87, {shadow: false});
  // Bougainvillea climbing the house front.
  const bloom = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.42, 0), kit.paint('#c8307a', .85), 26);
  const placeBloom = new THREE.Object3D();
  for (let i = 0; i < 26; i++) {
    const x = i < 14 ? -13.6 + (i % 7) * .55 : 5 + (i % 6) * .5, y = .6 + Math.floor((i % 14) / 7) * 1.4 + Math.sin(i) * .3 + (i % 3) * .5;
    placeBloom.position.set(x, y, 14.1 + Math.cos(i * 2.3) * .12);
    placeBloom.scale.set(1 + (i % 3) * .2, .8, .6);
    placeBloom.rotation.set(i, i * .7, 0);
    placeBloom.updateMatrix();
    bloom.setMatrixAt(i, placeBloom.matrix);
  }
  scene.add(bloom);

  // Café: a counter under a pergola with two tables.
  kit.box(scene, '카페 카운터', whitewash, 4, 1.05, .8, -7, .525, 11);
  kit.box(scene, undefined, '#2b5f97', 4.1, .06, .9, -7, 1.08, 11);
  for (const [x, z] of [[-9.5, 9.5], [-9.5, 12.6], [-4.5, 9.5], [-4.5, 12.6]]) kit.cylinder(scene, '퍼걸러 기둥', whitewash, .1, .1, 2.6, x, 1.3, z, {sides: 8});
  for (let i = 0; i < 6; i++) {
    const beam = kit.box(scene, undefined, '#e9e3d6', .1, .1, 3.4, -9.5 + i, 2.62, 11.05, {shadow: true});
    beam.castShadow = true;
  }
  const menuSign = sign(scene, ['ΚΑΦΕ', '절벽 카페'], -7, 2.2, 9.4, 1.6, .5, '#2b5f97', '#fbfaf6');
  menuSign.rotation.y = Math.PI;
  for (const [x, z] of [[-3, 6.6], [-8.6, 6.4]]) {
    kit.cylinder(scene, '카페 탁자', '#f2efe8', .45, .45, .05, x, .74, z, {sides: 16});
    kit.cylinder(scene, undefined, '#3b4a5a', .04, .06, .72, x, .36, z, {sides: 6});
    for (const side of [-1, 1]) kit.box(scene, '카페 의자', '#2b5f97', .42, .45, .42, x + side * .75, .225, z, {top: true});
  }
  const server = createServer(scene, {
    name: '카페 주인 엘레니', model: 'casual', at: [-7, 12.2, Math.PI], counter: [-7, 10.3], elevation,
    outfit: {shirt: '#2b5f97', silhouette: 'slim'}, createTraveler,
    lines: ['해 질 녘엔 마을 끝 이아 쪽으로 사람들이 몰려가요.', '프라페는 얼음을 듬뿍 넣어야 제맛이죠.', '저 건너 섬이 티라시아예요. 배로 금방이에요.'],
    menu: {title: '절벽 카페', prompt: '시원한 걸로 드릴까요?', items: [
      {name: '프라페', color: '#b48a5e'}, {name: '레모네이드', color: '#f2e27a'}, {name: '꿀 요거트', color: '#f4efe1'}]},
  });

  // Chapel: a whitewashed cube with a blue dome and a bell gable facing the terrace.
  const chapel = new THREE.Group();
  chapel.position.set(11.4, 0, 11.6);
  scene.add(chapel);
  kit.box(chapel, '예배당', whitewash, 4.2, 3.4, 4.6, 0, 1.7, 0);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({color: '#2766b8', roughness: .4}));
  dome.position.y = 3.4;
  dome.castShadow = true;
  chapel.add(dome);
  const drum = kit.cylinder(chapel, undefined, whitewash, 1.75, 1.75, .3, 0, 3.4, 0, {sides: 24});
  drum.castShadow = false;
  const cross = kit.box(chapel, undefined, '#f3f1ea', .08, .7, .08, 0, 5.4, 0);
  cross.castShadow = false;
  kit.box(chapel, undefined, '#f3f1ea', .4, .08, .08, 0, 5.5, 0);
  kit.box(chapel, '종탑', whitewash, 2.2, 1.7, .4, 0, 4.25, -2.1);
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(.12, .26, .36, 12), new THREE.MeshStandardMaterial({color: '#b88b3e', roughness: .35, metalness: .6}));
  bell.position.set(0, 4.2, -2.35);
  chapel.add(bell);
  kit.box(chapel, undefined, '#2b5f97', 1.1, 2.1, .08, 0, 1.05, -2.33, {shadow: false});

  // Lower lookout: a cushioned bench at the rim.
  kit.box(scene, '전망 벤치', whitewash, 2.4, .45, .7, -8, L2 + .225, -10.9, {top: true});
  kit.box(scene, undefined, '#e7d6b8', 2.3, .1, .6, -8, L2 + .5, -10.9);

  const visitors = createStrollers(scene, [
    {name: '신혼여행객 소피아', model: 'casual', outfit: {shirt: '#f4f2ec', silhouette: 'slim'}, stops: [[-2, 7, Math.PI], [4.5, 4, Math.PI], [-10.5, 4.2, Math.PI]],
      lines: ['파란 지붕 예배당 앞에서 사진 찍어 주실래요?', '여기 노을은 박수를 치면서 본대요.']},
    {name: '여행자 니코스', model: 'beach', outfit: {shirt: '#2f6fa8'}, stops: [[-1, -.4, Math.PI], [-12.6, -3.8, Math.PI], [.4, -4.6, Math.PI]],
      lines: ['저 배들이 저녁이면 하나둘 불을 켜요.', '절벽 아래까지 계단이 600개가 넘는대요.']},
  ], elevation, createTraveler);

  const world: World = {
    background: '#d7e9f6', fog: '#cfe2f1', fogRange: [140, 340], camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [2, 4], bounds, blocks: [], createTraveler,
    exploration: {
      elevation, surfaces, solids, waterLevel,
      allows: (x, z) => x >= bounds[0] && x <= bounds[1] && z >= bounds[2] && z <= bounds[3] && !(z < -6 && x > 1),
      surfaceAt: () => 'stone',
      waterDepth: (x, z) => inPool(x, z) ? Math.max(0, waterLevel - poolFloor(x, z)) : 0,
    },
    spots: [
      ...loungers, ...visitors.spots, server.spot,
      {id: 'bell', label: '예배당 종 울리기', x: 11.4, z: 8.4, radius: 1.8, action: 'rest', feedback: '맑은 종소리가 절벽을 따라 바다로 퍼져요.'},
      {id: 'photo', label: '칼데라 사진 찍기', x: -1.2, z: -11, radius: 1.6, action: 'game', game: 'photo', gesture: 'aim', rotation: Math.PI,
        gameView: {eye: [0, 2.25, .3], look: [0, -3, 12]}},
      {id: 'sunset', label: '벤치에서 노을 보기', x: -8, z: -10.9, radius: 2, pose: 'sit', action: 'rest', seatY: L2 + .55,
        rotation: Math.PI, exits: [[-8, -9.6], [-6.4, -10.2]],
        feedback: '하얀 마을이 바다 쪽으로 쏟아져 내려요. 멀리 유람선이 천천히 돌아요.', vista: {heading: Math.PI + .35, tilt: -.2, eye: [0, .9, .2]}},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: 0},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
      else if (spot.id === 'bell') {
        bellSwing = 1;
        world.onSound?.('bell', bell.getWorldPosition(new THREE.Vector3()));
      }
    },
    gameTiming(camera) {
      shipInFrame.copy(photoShip.position);
      shipInFrame.y += 6;
      shipInFrame.project(camera);
      if (Math.abs(shipInFrame.y) > 1 || Math.abs(shipInFrame.z) > 1) return 0;
      return THREE.MathUtils.clamp((shipInFrame.x + 1) / 2, 0, 1);
    },
    throwStone(_score, from) {
      world.onSound?.('shutter', from ?? new THREE.Vector3(-1.2, L2 + 1.5, -11));
    },
    animate(time, reduced, _active, traveler) {
      visitors.update(time, traveler);
      server.update(time);
      bellSwing = THREE.MathUtils.damp(bellSwing, 0, 1.6, .016);
      bell.rotation.x = Math.sin(time * 9) * .5 * bellSwing;
      // The photo game uses the moving ship with either motion preference.
      photoShip.position.x = 96 - (time * 14) % 192;
      if (!reduced) {
        for (let i = 0; i < ripple.count; i++) {
          const x = rippleBase[i * 3], y = rippleBase[i * 3 + 1];
          ripple.setZ(i, Math.sin(x * 1.6 + time * 1.4) * .016 + Math.cos(y * 2 - time * 1.1) * .012);
        }
        ripple.needsUpdate = true;
        poolWater.geometry.computeVertexNormals();
        sail.position.x = -28 + Math.sin(time * .02) * 14;
        sail.rotation.z = Math.sin(time * .7) * .03;
      }
    },
  };
  let bellSwing = 0;
  return world;
}
