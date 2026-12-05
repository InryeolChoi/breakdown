import * as THREE from 'three';
import type {World} from './model';
import {colliders, drifting, gradientSky, prepareTravelers, ridges, sunlight, terrain} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';

// Morocco — a Berber camp in the Sahara just after sunset. The last orange glow sits low in the
// north (-z) under a deep blue sky full of stars. A fire burns in the middle of the camp, ringed
// by rugs and cushions; dark woven tents and brass lanterns stand around it, two camels rest at
// the edge, and a dune rises to the north-west for watching the last of the light.

const bounds: World['bounds'] = [-24, 18, -24, 18];
const sunDirection = new THREE.Vector3(-.35, .05, -.94).normalize();

function bump(x: number, z: number, cx: number, cz: number, height: number, reach: number, stretch = 1) {
  const u = Math.hypot((x - cx) / stretch, z - cz) / reach;
  return u < 1 ? height * (1 - u * u) ** 2 : 0;
}
// The camp sits in a flat hollow. One dune near the camp is gentle enough to climb (slope ≤ 0.55);
// farther out the dunes grow into long rolling ridges.
const crest = {x: -14, z: -11};
export function elevation(x: number, z: number) {
  const near = bump(x, z, crest.x, crest.z, 5, 14, 1.3) + bump(x, z, 13, -18, 3, 10) + bump(x, z, -16, 14, 2.6, 10);
  const far = Math.max(0, Math.hypot(x, z) - 26);
  const rolling = (Math.sin(x * .045 + Math.sin(z * .03) * 2.2) * .5 + .5) ** 2 * 16 + ridges(x * .5, z * .5, 4) * 3;
  return near + Math.min(1, far / 30) * rolling + ridges(x * 3, z * 3, 7) * .05;
}

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

/** Stars on the upper sky, dimmer toward the glowing horizon, and a thin crescent moon. */
function nightSky(scene: THREE.Scene) {
  // Scattered stars, plus a denser faint band of the Milky Way arching overhead.
  const scattered = 1100, band = 1600, count = scattered + band;
  const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bandAxis = new THREE.Vector3(.94, .12, .35).normalize();
  const bandStart = new THREE.Vector3(1, 0, 0).cross(bandAxis).normalize();
  for (let i = 0; i < count; i++) {
    let direction: THREE.Vector3;
    if (i < scattered) {
      const y = .06 + random() ** .7 * .94, angle = random() * Math.PI * 2, flat = Math.sqrt(1 - y * y);
      direction = new THREE.Vector3(Math.cos(angle) * flat, y, Math.sin(angle) * flat);
    } else {
      direction = bandStart.clone().applyAxisAngle(bandAxis, random() * Math.PI * 2)
        .addScaledVector(bandAxis, (random() + random() + random() - 1.5) * .14).normalize();
      if (direction.y < .06) direction.y = .06 + random() * .5;
      direction.normalize();
    }
    positions.set(direction.clone().multiplyScalar(205).toArray(), i * 3);
    // The sky near the sunset is too bright for faint stars.
    const glow = Math.max(0, direction.dot(sunDirection));
    const level = (i < scattered ? .35 + random() * .65 : .3 + random() * .45) * THREE.MathUtils.smoothstep(direction.y, .05, .35) * (1 - glow * .9);
    colors.set([level, level * (.92 + random() * .08), level * (.85 + random() * .15)], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Added light, so faint stars fade into the glow instead of showing as dark dots.
  const stars = new THREE.Points(geometry, new THREE.PointsMaterial({size: 2.2, sizeAttenuation: false, vertexColors: true, fog: false,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending}));
  stars.renderOrder = -8;
  scene.add(stars);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(3.4, 32), new THREE.MeshBasicMaterial({color: '#fff1d2', fog: false}));
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(3.4, 32), new THREE.MeshBasicMaterial({color: '#1d2748', fog: false}));
  const moonAt = new THREE.Vector3(.55, .42, .5).normalize().multiplyScalar(200);
  moon.position.copy(moonAt);
  shadow.position.copy(moonAt).add(new THREE.Vector3(.9, .5, 0)).multiplyScalar(.995);
  for (const disc of [moon, shadow]) { disc.lookAt(0, 0, 0); disc.renderOrder = -7; scene.add(disc); }
}

function camel(scene: THREE.Scene, kit: ReturnType<typeof colliders>, x: number, z: number, yaw: number) {
  // Resting with folded legs: body low on the sand, neck curved up, head turning now and then.
  const group = new THREE.Group();
  group.position.set(x, elevation(x, z), z);
  group.rotation.y = yaw;
  scene.add(group);
  const hide = kit.paint('#b98a5a', .95), dark = kit.paint('#8a6440', .95);
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), hide);
  body.scale.set(1.25, .55, .6);
  body.position.y = .55;
  const hump = new THREE.Mesh(new THREE.SphereGeometry(.5, 12, 8), hide);
  hump.scale.set(1.1, .9, .9);
  hump.position.set(-.05, 1.05, 0);
  const blanket = new THREE.Mesh(new THREE.BoxGeometry(.9, .05, 1.25), kit.paint('#a3302b', .9));
  blanket.position.set(.45, 1.0, 0);
  blanket.rotation.z = -.35;
  group.add(body, hump, blanket);
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.12, .7, 4, 8), dark);
    leg.rotation.z = Math.PI / 2;
    leg.position.set(end * .55, .14, side * .42);
    group.add(leg);
  }
  const neck = new THREE.Group();
  neck.position.set(1.05, .65, 0);
  group.add(neck);
  const neckBone = new THREE.Mesh(new THREE.CylinderGeometry(.14, .2, 1.2, 8), hide);
  neckBone.position.set(.25, .5, 0);
  neckBone.rotation.z = -.45;
  neck.add(neckBone);
  const head = new THREE.Group();
  head.position.set(.55, 1.08, 0);
  neck.add(head);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(.55, .24, .24), hide);
  skull.position.x = .18;
  head.add(skull);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(.05, .14, 5), dark);
    ear.position.set(-.02, .16, side * .1);
    head.add(ear);
  }
  kit.add(body, '낙타');
  return {group, neck, head};
}

const tentBands = ['#5e402e', '#6b4934', '#5e402e', '#76523a'].map((c) => new THREE.Color(c));
const tentTrim = new THREE.Color('#d8b77e');
const tentWall = '#5a3d2c';
const tentCloth = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .95, side: THREE.DoubleSide});
const tentPole = new THREE.MeshStandardMaterial({color: '#6b4a2e', roughness: .9});
const tentRope = new THREE.LineBasicMaterial({color: '#d8c49a'});

function tent(scene: THREE.Scene, kit: ReturnType<typeof colliders>, x: number, z: number, yaw: number, width: number, depth: number, glow: THREE.Material) {
  const group = new THREE.Group();
  group.position.set(x, elevation(x, z), z);
  group.rotation.y = yaw;
  scene.add(group);
  // A woven Berber roof: a ridge along the depth that sags between its three poles, eaves resting on
  // the side walls, and a front awning lifted on two poles over the rug. The front (+z) stays open.
  const half = width / 2, ridge = 2.45, eave = 1.7, awning = .75;
  const roofY = (u: number, v: number) => {
    const s = Math.min(1.1, Math.abs(u) / half);
    const span = Math.min(v, depth / 2) + depth / 2;
    const sag = .1 * Math.abs(Math.sin(Math.PI * span / (depth / 2))) * (1 - s * .6);
    const body = eave + (ridge - eave) * (1 - s) - sag - Math.max(0, s - 1) * .5;
    if (v <= depth / 2) return body;
    const t = (v - depth / 2) / awning;
    return body + (1.95 - .3 * s - body) * t - .08 * Math.sin(Math.PI * t);
  };
  const columns = 18, columnWidth = (width + .3) / columns;
  const plane = new THREE.PlaneGeometry(width + .3, depth + .1 + awning, columns, 14);
  plane.rotateX(-Math.PI / 2);
  plane.translate(0, 0, (awning - .1) / 2);
  // Shape the shared grid first so the cloth shades smoothly, then split it so each stripe keeps its colour.
  const grid = plane.getAttribute('position');
  for (let i = 0; i < grid.count; i++) grid.setY(i, roofY(grid.getX(i), grid.getZ(i)));
  plane.computeVertexNormals();
  const roofGeometry = plane.toNonIndexed();
  const position = roofGeometry.getAttribute('position');
  // Stripes run front to back along whole grid columns, so band edges stay straight: woven bands
  // two columns wide, with a single cream column now and then.
  const colors: number[] = [];
  for (let i = 0; i < position.count; i += 3) {
    const u = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3 + half + .15;
    const column = Math.floor(u / columnWidth);
    const color = column % 6 === 3 ? tentTrim : tentBands[Math.floor(column / 2) % tentBands.length];
    for (let k = 0; k < 3; k++) colors.push(color.r, color.g, color.b);
  }
  roofGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const roof = new THREE.Mesh(roofGeometry, tentCloth);
  roof.castShadow = true;
  group.add(roof);
  const pole = (px: number, pz: number, height: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(.045, .055, height, 6), tentPole);
    mesh.position.set(px, height / 2, pz);
    group.add(mesh);
  };
  for (const pz of [-depth / 2 + .05, 0, depth / 2]) pole(0, pz, roofY(0, pz) - .02);
  for (const side of [-1, 1]) pole(side * half * .7, depth / 2 + awning - .05, roofY(side * half * .7, depth / 2 + awning - .05) - .02);
  // Guy ropes from the eaves out to stakes in the sand.
  const ropes: THREE.Vector3[] = [];
  for (const side of [-1, 1]) for (const pz of [-depth / 2, 0, depth / 2]) {
    const stake = new THREE.Vector3(side * (half + 1.1), .12, pz);
    ropes.push(new THREE.Vector3(side * (half + .15), roofY(side * (half + .15), pz), pz), stake);
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(.03, .02, .3, 5), tentPole);
    peg.position.copy(stake).setY(.05);
    group.add(peg);
  }
  for (const side of [-1, 1]) {
    const corner = new THREE.Vector3(side * half * .7, roofY(side * half * .7, depth / 2 + awning - .05), depth / 2 + awning - .05);
    ropes.push(corner, new THREE.Vector3(side * (half * .7 + .4), .12, depth / 2 + awning + 1));
  }
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropes), tentRope));
  kit.box(group, '천막 벽', tentWall, width, 1.7, .08, 0, .85, -depth / 2);
  for (const side of [-1, 1]) {
    kit.box(group, undefined, '#d8b77e', .1, .07, depth + .02, side * width / 2, 1.2, 0, {shadow: false});
  }
  for (const side of [-1, 1]) kit.box(group, '천막 벽', tentWall, .08, 1.7, depth, side * width / 2, .85, 0);
  for (const y of [.5, 1.2]) kit.box(group, undefined, '#c9a46a', width + .02, .08, .1, 0, y, -depth / 2, {shadow: false});
  kit.box(group, undefined, '#8e2f2a', width - .4, .03, depth - .2, 0, .02, .1, {shadow: false});
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), glow);
  lamp.position.set(0, 1.55, 0);
  group.add(lamp);
  return group;
}

// A soft glowing dot for the head of a shooting star.
function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.25, 'rgba(255,246,220,.75)');
  gradient.addColorStop(1, 'rgba(255,230,190,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  gradientSky(scene, '#ee9358', '#121a39', sunDirection, '#ff8a3d');
  nightSky(scene);
  sunlight(scene, {sky: '#6170ad', ground: '#a8693f', sun: '#ffad6a', hemisphere: 1.65, intensity: 1.2,
    from: [sunDirection.x * 80, 9, sunDirection.z * 80], reach: 28});
  const kit = colliders();
  const {solids} = kit;

  const field = terrain(scene, {width: 440, depth: 440, x: 0, z: 0, segments: 150, height: elevation,
    color: (x, z, y) => {
      const shade = ridges(x * .9, z * .9, 2);
      return y > 9 ? '#e3ad72' : shade > .3 ? '#d99a5f' : shade < -.35 ? '#b8774a' : '#cc8a54';
    }});

  // Fire: a stone ring, crossed logs, flickering flame cones, a warm light and rising sparks.
  const fire = new THREE.Group();
  scene.add(fire);
  for (let i = 0; i < 11; i++) {
    const angle = i / 11 * Math.PI * 2;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(.2, 0), kit.paint('#6d625a', .95));
    stone.position.set(Math.cos(angle) * .75, .1, Math.sin(angle) * .75);
    stone.rotation.set(i, i * 2, 0);
    fire.add(stone);
  }
  for (let i = 0; i < 4; i++) {
    const log = kit.cylinder(fire, undefined, '#4a3326', .07, .08, 1.1, 0, .14, 0, {sides: 6});
    log.rotation.set(Math.PI / 2 - .25, i * Math.PI / 4, 0);
  }
  const flameMaterial = new THREE.MeshBasicMaterial({color: '#ffb347', transparent: true, opacity: .9, fog: false});
  const coreMaterial = new THREE.MeshBasicMaterial({color: '#fff0a8', transparent: true, opacity: .95, fog: false});
  const flames = [0, 1, 2, 3, 4].map(i => {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(.17 - (i % 2) * .05, .62, 7), i % 2 ? coreMaterial : flameMaterial);
    flame.position.set(Math.cos(i * 2.4) * .12, .38, Math.sin(i * 2.4) * .12);
    fire.add(flame);
    return flame;
  });
  const fireBlock = new THREE.Mesh(new THREE.CylinderGeometry(.95, .95, .6, 10), new THREE.MeshBasicMaterial());
  fireBlock.visible = false;
  fireBlock.position.y = .3;
  fire.add(fireBlock);
  kit.add(fireBlock, '모닥불');
  const fireLight = new THREE.PointLight('#ff9a4a', 26, 18, 1.6);
  fireLight.position.set(0, 1.1, 0);
  scene.add(fireLight);
  const sparks = drifting(scene, {count: 60, color: '#ffb35c', size: .07, opacity: .9, additive: true,
    min: new THREE.Vector3(-.6, .4, -.6), max: new THREE.Vector3(.6, 4.5, .6),
    drift: (i, time, out) => out.set(Math.sin(time * 2 + i) * .25, .9 + (i % 5) * .25, Math.cos(time * 1.7 + i) * .25)});

  // Rugs and cushions around the fire.
  const rugColors = ['#8e2f2a', '#2f4f7a', '#a4562a', '#6b2f4f'];
  const seats = [0, 1, 2, 3].map(i => {
    const angle = Math.PI / 2 + i * Math.PI / 2 + .3;
    const x = Math.cos(angle) * 3.2, z = Math.sin(angle) * 3.2;
    const rug = kit.box(scene, undefined, rugColors[i], 2.2, .03, 1.4, x, .015, z, {shadow: false, yaw: -angle + Math.PI / 2});
    rug.receiveShadow = true;
    kit.box(scene, undefined, '#e0b04f', 2.3, .02, .12, x + Math.cos(angle) * .7, .03, z + Math.sin(angle) * .7, {shadow: false, yaw: -angle + Math.PI / 2});
    for (const side of [-1, 1]) {
      const along = angle + Math.PI / 2;
      kit.box(scene, '방석', ['#d8a03a', '#b8442f', '#3f6a8a', '#e7d8b8'][(i + side + 2) % 4], .65, .22, .65,
        x + Math.cos(along) * side * .55, .11, z + Math.sin(along) * side * .55, {top: true, yaw: -angle});
    }
    return {x, z, angle};
  });

  // Tents and lanterns.
  const glow = new THREE.MeshStandardMaterial({color: '#ffd28a', emissive: '#ffa548', emissiveIntensity: 1.4});
  tent(scene, kit, -7.5, -5.5, .5, 4.2, 3.4, glow);
  tent(scene, kit, 6.5, -7.5, -.4, 4, 3.2, glow);
  tent(scene, kit, -8, 6.5, Math.PI - .6, 5.4, 3.8, glow);
  const lanterns: [number, number][] = [[-3.6, -3], [3.8, -3.4], [-4.4, 3.8], [4.6, 3.4], [0, 7.2]];
  for (const [x, z] of lanterns) {
    const y = elevation(x, z);
    kit.cylinder(scene, '등불 기둥', '#3a2c22', .04, .05, 1.6, x, y + .8, z, {sides: 6});
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(.14, .17, .34, 8), glow);
    lamp.position.set(x, y + 1.78, z);
    scene.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(.2, .22, 8), kit.paint('#a8823c', .35));
    cap.position.set(x, y + 2.05, z);
    scene.add(cap);
  }
  const lanternLight = new THREE.PointLight('#ffb15c', 7, 10, 1.6);
  lanternLight.position.set(-7.4, 1.6, 5.4);
  scene.add(lanternLight);

  // Tea table in front of the host's tent.
  kit.cylinder(scene, '찻상', '#b3893f', .55, .55, .06, -5.6, .42, 4.4, {sides: 12});
  kit.cylinder(scene, undefined, '#7d5a2c', .3, .38, .4, -5.6, .2, 4.4, {sides: 12});
  const teapot = kit.cylinder(scene, undefined, '#d9d2c4', .1, .13, .2, -5.6, .55, 4.4, {sides: 10});
  teapot.castShadow = true;

  const camels = [camel(scene, kit, 10.5, -1.5, Math.PI + .3), camel(scene, kit, 11.5, 2.2, Math.PI - .2)];

  // Footprints leading up the climbable dune; a cushion on the crest for the sunset.
  const crestY = elevation(crest.x, crest.z);
  const prints = new THREE.InstancedMesh(new THREE.CircleGeometry(.09, 6), new THREE.MeshStandardMaterial({color: '#a9693f', roughness: 1}), 28);
  const mark = new THREE.Object3D();
  for (let i = 0; i < 28; i++) {
    const t = i / 27, x = THREE.MathUtils.lerp(-3, crest.x + 1, t) + (i % 2 ? .18 : -.18), z = THREE.MathUtils.lerp(-2, crest.z + 1.2, t);
    mark.position.set(x, elevation(x, z) + .02, z);
    mark.rotation.set(-Math.PI / 2, 0, 0);
    mark.scale.set(1, 1.6, 1);
    mark.updateMatrix();
    prints.setMatrixAt(i, mark.matrix);
  }
  scene.add(prints);
  kit.box(scene, undefined, '#8e2f2a', 1.6, .04, 1, crest.x, crestY + .02, crest.z, {shadow: false});
  // The stargazing rug, away from the fire's glare.
  const gaze = {x: 5, z: 9.5};
  kit.box(scene, undefined, '#2f4f7a', 2.4, .03, 1.5, gaze.x, elevation(gaze.x, gaze.z) + .015, gaze.z, {shadow: false});
  kit.box(scene, '베개', '#e7d8b8', .7, .18, .45, gaze.x, elevation(gaze.x, gaze.z) + .1, gaze.z + .55, {top: true});

  // Shooting stars for the wish game: a short bright streak across the sky ahead of the player.
  // Each streak is a ribbon turned toward the viewer: wide and bright at the head, fading to a thin
  // tail, with soft edges across its width and a glowing dot at the head.
  const ribbonSteps = 12;
  const headGlow = glowTexture();
  const streaks = [0, 1].map(() => {
    const geometry = new THREE.BufferGeometry();
    const along: number[] = [], across: number[] = [], index: number[] = [];
    for (let i = 0; i <= ribbonSteps; i++) {
      along.push(i / ribbonSteps, i / ribbonSteps);
      across.push(-1, 1);
      if (i < ribbonSteps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array((ribbonSteps + 1) * 6).fill(0), 3));
    geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    geometry.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      uniforms: {opacity: {value: 0}, color: {value: new THREE.Color('#fff6dc')}},
      vertexShader: `attribute float along; attribute float across; varying float vAlong; varying float vAcross;
        void main() { vAlong = along; vAcross = across; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float opacity; uniform vec3 color; varying float vAlong; varying float vAcross;
        void main() { float core = exp(-vAcross * vAcross * 5.0); float fade = pow(vAlong, 1.6);
          gl_FragColor = vec4(color * (0.8 + core * 0.6), core * fade * opacity); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const ribbon = new THREE.Mesh(geometry, material);
    ribbon.frustumCulled = false;
    ribbon.renderOrder = 2;
    scene.add(ribbon);
    const head = new THREE.Sprite(new THREE.SpriteMaterial({map: headGlow, color: '#fff6dc', transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false}));
    head.renderOrder = 3;
    scene.add(head);
    return {ribbon, head, start: -1, from: new THREE.Vector3(), to: new THREE.Vector3(), eye: new THREE.Vector3(), length: 1, width: .4};
  });
  let nextStreak = 0, pendingStreak: {score: number; from: THREE.Vector3; heading: number} | undefined;

  const server = createServer(scene, {
    name: '캠프 주인 유세프', model: 'beach', at: [-6.2, 5.8, Math.PI * .85], counter: [-5.1, 3.6], elevation,
    outfit: {shirt: '#2f4f7a'}, createTraveler,
    lines: ['민트차는 높이서 따라야 거품이 생겨요.', '바람이 자면 모래 우는 소리가 들려요.', '불이 잦아들면 은하수가 더 잘 보여요.'],
    menu: {title: '캠프 찻자리', prompt: '따뜻한 것 한 잔 하실래요?', items: [
      {name: '민트차', color: '#9fbf6a'}, {name: '대추야자 우유', color: '#d9c3a0'}, {name: '오렌지 주스', color: '#f2a03d'}]},
  });
  const visitors = createStrollers(scene, [
    {name: '여행자 마리', model: 'casual', outfit: {shirt: '#d9a548', silhouette: 'slim'}, stops: [[3.4, -1.6, -Math.PI / 2], [8.6, -.2, Math.PI / 2], [2.4, 6.4, 0]],
      lines: ['낮에는 낙타를 타고 저 언덕을 넘어왔어요.', '여기선 휴대폰 불빛도 끄고 싶어져요.']},
    {name: '가이드 하산', model: 'beach', outfit: {shirt: '#e9e2d3'}, stops: [[-2.2, -5.4, Math.PI], [-9.6, -8, Math.PI], [1.4, -8.6, Math.PI]],
      lines: ['저 언덕 꼭대기에 앉으면 해가 남긴 빛이 오래 남아요.', '모래는 밤이 되면 금세 차가워져요.']},
  ], elevation, createTraveler);

  let camelNod = -10;
  const fireSeat = seats[0];
  const world: World = {
    background: '#2b2a4a', fog: '#5d4a5c', fogRange: [55, 255], camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [1.5, 9], bounds, blocks: [], createTraveler,
    exploration: {
      elevation, surfaces: [field], solids, waterLevel: -10,
      allows: (x, z) => x >= bounds[0] && x <= bounds[1] && z >= bounds[2] && z <= bounds[3],
      surfaceAt: () => 'sand',
      waterDepth: () => 0,
    },
    spots: [
      ...visitors.spots, server.spot,
      {id: 'fire', label: '모닥불 앞에 앉기', x: fireSeat.x, z: fireSeat.z, radius: 1.8, pose: 'sit', action: 'rest', seatY: .12,
        rotation: Math.atan2(-fireSeat.x, -fireSeat.z), exits: [[fireSeat.x * 1.45, fireSeat.z * 1.45]],
        feedback: '장작이 탁탁 튀어요. 불꽃이 별 사이로 올라가요.',
        vista: {heading: Math.atan2(-fireSeat.x, -fireSeat.z), tilt: -.02, eye: [0, .95, -.15]}},
      {id: 'camel', label: '낙타 쓰다듬기', x: 9.2, z: -.6, radius: 1.6, action: 'rest', feedback: '낙타가 눈을 가늘게 뜨고 코로 숨을 내쉬어요.'},
      {id: 'dune', label: '모래언덕에서 노을 보기', x: crest.x, z: crest.z, radius: 2, pose: 'sit', action: 'rest', seatY: crestY + .06,
        rotation: Math.PI, exits: [[crest.x + 1.2, crest.z + 1.2], [crest.x - 1, crest.z + 1.2]],
        feedback: '해가 진 자리에 주황빛이 길게 남아요. 모래언덕이 겹겹이 어두워져요.',
        vista: {heading: Math.PI - .25, tilt: .1, eye: [0, .9, .2]}},
      {id: 'stargaze', label: '양탄자에 누워 별 보기', x: gaze.x, z: gaze.z, radius: 1.8, pose: 'lie', action: 'rest', seatY: elevation(gaze.x, gaze.z) + .06,
        rotation: Math.PI, exits: [[gaze.x + 1.4, gaze.z], [gaze.x - 1.4, gaze.z]],
        feedback: '하늘 가득 별이 박혀 있어요. 은하수가 천막 위로 흘러요.',
        vista: {heading: Math.PI, tilt: 1.15, eye: [0, .35, -.4]}},
      {id: 'wish', label: '별똥별에 소원 빌기', x: 1.2, z: 13, radius: 1.8, action: 'game', game: 'stars', gesture: 'aim', rotation: Math.PI,
        gameView: {eye: [0, 1.55, .25], look: [0, 12, 10]}},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: Math.PI * .85},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
      else if (spot.id === 'camel') {
        camelNod = performance.now() / 1000;
        world.onSound?.('camel', camels[0].group.position.clone().setY(1.4));
      }
    },
    throwStone(score, from, heading = Math.PI) {
      pendingStreak = {score, from: from?.clone() ?? new THREE.Vector3(1.2, 1.5, 13), heading};
    },
    animate(time, reduced, _active, traveler) {
      visitors.update(time, traveler);
      server.update(time);
      sparks.update(time, reduced);
      const flicker = reduced ? 1 : 1 + Math.sin(time * 13) * .08 + Math.sin(time * 7.3) * .06 + Math.sin(time * 23) * .04;
      fireLight.intensity = 26 * flicker;
      flames.forEach((flame, i) => {
        flame.scale.set(1, (reduced ? 1 : .8 + Math.abs(Math.sin(time * (5 + i) + i)) * .45), 1);
        flame.rotation.y = time * (i % 2 ? 1 : -1);
      });
      // Camels turn their heads now and then; the petted one nods.
      const sinceNod = performance.now() / 1000 - camelNod;
      camels.forEach(({neck, head}, i) => {
        neck.rotation.y = Math.sin(time * .23 + i * 2) * .35;
        head.rotation.z = i === 0 && sinceNod < 2 ? Math.sin(sinceNod * 6) * .25 : Math.sin(time * .5 + i) * .06;
      });
      if (pendingStreak) {
        const {score, from, heading} = pendingStreak;
        pendingStreak = undefined;
        const streak = streaks[nextStreak++ % streaks.length];
        // Better timing: a longer, brighter streak nearer the middle of the view.
        const ahead = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
        const side = new THREE.Vector3(ahead.z, 0, -ahead.x);
        streak.from.copy(from).addScaledVector(ahead, 60).addScaledVector(side, -14 - score * 2).setY(from.y + 38 + (5 - score) * 3);
        streak.to.copy(streak.from).addScaledVector(side, 10 + score * 7).add(new THREE.Vector3(0, -6 - score, 0));
        streak.length = .6 + score * .12;
        streak.width = .32 + score * .05;
        streak.eye.copy(from);
        streak.start = time;
        world.onSound?.('twinkle', from);
      }
      for (const streak of streaks) {
        if (streak.start < 0) continue;
        const k = (time - streak.start) / streak.length;
        const material = streak.ribbon.material as THREE.ShaderMaterial;
        const headMaterial = streak.head.material as THREE.SpriteMaterial;
        if (k >= 1) { streak.start = -1; material.uniforms.opacity.value = 0; headMaterial.opacity = 0; continue; }
        const head = new THREE.Vector3().lerpVectors(streak.from, streak.to, k);
        const tail = new THREE.Vector3().lerpVectors(streak.from, streak.to, Math.max(0, k - .4));
        // Spread the ribbon sideways, square to both its direction and the line of sight.
        const direction = head.clone().sub(tail);
        const across = direction.clone().cross(head.clone().sub(streak.eye)).normalize();
        const position = streak.ribbon.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i <= ribbonSteps; i++) {
          const t = i / ribbonSteps;
          const point = tail.clone().addScaledVector(direction, t);
          const halfWidth = streak.width * (.15 + .85 * t);
          position.setXYZ(i * 2, point.x - across.x * halfWidth, point.y - across.y * halfWidth, point.z - across.z * halfWidth);
          position.setXYZ(i * 2 + 1, point.x + across.x * halfWidth, point.y + across.y * halfWidth, point.z + across.z * halfWidth);
        }
        position.needsUpdate = true;
        const fade = Math.sin(k * Math.PI);
        material.uniforms.opacity.value = fade;
        streak.head.position.copy(head);
        streak.head.scale.setScalar(streak.width * 7);
        headMaterial.opacity = fade;
      }
    },
  };
  return world;
}
