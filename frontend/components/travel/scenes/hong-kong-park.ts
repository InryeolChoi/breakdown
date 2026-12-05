import * as THREE from 'three';
import type {RestActivity, Spot, World} from './model';
import {sign} from './model';
import {relief} from './beach-landscape';
import {colliders, gradientSky, prepareTravelers, sunlight} from './world-kit';
import {createServer, createStrollers} from './strollers';
import type {CoastTravelerFactory} from './quaternius-traveler';

// Hong Kong — a seaside amusement park with the harbour, the skyline and green peaks behind.
// Three rides take the traveler for real: a roller coaster that follows its track with speed
// from the height it falls, a swinging pirate ship and a spinning, tilting wheel. The rider sits
// on a seat anchor, so the view moves with the ride; nobody gets off until it is back.

const bounds: World['bounds'] = [-30, 30, -24, 26];
type Kit = ReturnType<typeof colliders>;
type Sound = (kind: 'ride-start' | 'ride-clank' | 'cheer', point: THREE.Vector3) => void;

export async function prepare(avatar: string | null, shading?: string | null) {
  const createTraveler = await prepareTravelers(avatar, shading);
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

// Ride phases shared by the three rides: waiting at the platform, running, back at the platform.
function ridePhase() {
  let state: 'idle' | 'boarding' | 'running' | 'arrived' = 'idle';
  let since = 0;
  let mounted = false;
  return {
    get state() { return state; },
    since: (time: number) => time - since,
    set(next: typeof state, time: number) { state = next; since = time; },
    /** Called from the activity's update: the first call after boarding starts the ride. */
    mount(time: number) { if (!mounted) { mounted = true; state = 'boarding'; since = time; } },
    leave() { mounted = false; state = 'idle'; },
    get mounted() { return mounted; },
  };
}

function coaster(scene: THREE.Scene, kit: Kit, sound: Sound) {
  const station = new THREE.Vector3(14, 1.2, 6);
  const points = [
    [14, 1.2, 6], [14, 1.2, -2], [14, 6, -9], [14, 14, -15], [11, 15, -18.5], [6, 13.5, -19], [1, 4, -18],
    [-4, 2.4, -15], [-8, 7, -12], [-9, 9, -8], [-6, 6.5, -4.5], [-2, 3.2, -3.5], [3, 5.2, -7.5], [7, 7.8, -9],
    [10.5, 4, -6], [11, 2.2, -1], [12, 1.5, 3], [13.5, 1.2, 9], [14, 1.2, 12], [16, 1.2, 13], [17.2, 1.2, 9], [16.5, 1.2, 6.5],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const track = new THREE.CatmullRomCurve3(points, true, 'centripetal', .5);
  const length = track.getLength();
  // Rails: two thin tubes offset sideways, sleepers every metre, supports down to the ground.
  const steel = kit.paint('#d9473f', .45);
  const frames = track.computeFrenetFrames(600, true);
  const railPoints = [[], []] as THREE.Vector3[][];
  for (let i = 0; i <= 600; i++) {
    const u = i / 600;
    const point = track.getPointAt(u);
    const tangent = track.getTangentAt(u);
    const side = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
    railPoints[0].push(point.clone().addScaledVector(side, .45));
    railPoints[1].push(point.clone().addScaledVector(side, -.45));
  }
  void frames;
  for (const rail of railPoints) {
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail, true), 600, .07, 6, true), steel);
    tube.castShadow = true;
    scene.add(tube);
  }
  const sleeper = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, .08, .16), kit.paint('#3c3f46'), Math.floor(length));
  const support = new THREE.InstancedMesh(new THREE.CylinderGeometry(.09, .12, 1, 6), kit.paint('#e8e6e1', .5), Math.floor(length / 3));
  const place = new THREE.Object3D();
  let supports = 0;
  for (let i = 0; i < Math.floor(length); i++) {
    const u = i / Math.floor(length);
    place.position.copy(track.getPointAt(u));
    place.lookAt(place.position.clone().add(track.getTangentAt(u)));
    place.updateMatrix();
    sleeper.setMatrixAt(i, place.matrix);
    if (i % 3 === 0 && place.position.y > 1.6) {
      place.rotation.set(0, 0, 0);
      place.position.y /= 2;
      place.scale.set(1, track.getPointAt(u).y, 1);
      place.updateMatrix();
      support.setMatrixAt(supports++, place.matrix);
      place.scale.set(1, 1, 1);
    }
  }
  // Only the supports placed above are drawn; the rest of the buffer would sit at the origin.
  support.count = supports;
  scene.add(sleeper, support);
  // Station platform and roof.
  kit.box(scene, '롤러코스터 승강장', '#c9c2b6', 3, .9, 9, 16.6, .45, 7, {top: true});
  kit.box(scene, undefined, '#24467a', 4.6, .2, 10, 15.4, 4.2, 7);
  for (const z of [2.4, 11.6]) kit.cylinder(scene, '승강장 기둥', '#24467a', .1, .1, 3.8, 17.8, 2.1, z, {sides: 8});
  const stationSign = sign(scene, ['DRAGON COASTER', '飛龍過山車'], 17.9, 3.4, 7, 3.2, .8, '#24467a', '#ffe08a');
  stationSign.rotation.y = -Math.PI / 2;
  // The car: two seats, the front one is the rider's.
  const car = new THREE.Group();
  scene.add(car);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, .55, 2.2), kit.paint('#f2c14e', .5));
  body.position.y = .35;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(.6, .8, 4), kit.paint('#d9473f', .5));
  nose.rotation.x = Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, .35, 1.45);
  car.add(body, nose);
  const anchor = new THREE.Object3D();
  anchor.position.set(0, .45, .35);
  car.add(anchor);
  const phase = ridePhase();
  let u = 0, velocity = 0, laps = 0;
  const top = Math.max(...points.map(point => point.y));
  const tangent = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3(), prevTangent = new THREE.Vector3(0, 0, -1);
  const basis = new THREE.Matrix4();
  function placeCar(time: number, dt: number) {
    const point = track.getPointAt(u);
    tangent.copy(track.getTangentAt(u));
    // Bank into the turn by how fast the heading changes.
    const turn = prevTangent.x * tangent.z - prevTangent.z * tangent.x;
    prevTangent.copy(tangent);
    right.crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
    up.crossVectors(right, tangent).normalize();
    const bank = THREE.MathUtils.clamp(turn / Math.max(dt, .001) * velocity * .02, -.6, .6);
    up.applyAxisAngle(tangent, -bank);
    right.crossVectors(tangent, up).normalize();
    basis.makeBasis(right.negate(), up, tangent);
    car.position.copy(point).addScaledVector(up, .15);
    car.quaternion.setFromRotationMatrix(basis);
    void time;
  }
  placeCar(0, .016);
  const activity: RestActivity = {
    anchor,
    hint: () => phase.state === 'arrived' ? '내리기' : phase.state === 'running' ? '꽉 잡으세요!' : '곧 출발해요',
    canLeave: () => phase.state === 'arrived' || phase.state === 'idle',
    update(_input, time, dt) {
      phase.mount(time);
      if (phase.state === 'boarding') {
        u = 0; velocity = 0;
        if (phase.since(time) > 1.6) { phase.set('running', time); sound('ride-start', car.position); laps = 0; }
      } else if (phase.state === 'running') {
        const height = track.getPointAt(u).y;
        // Chain lift on the first climb, then gravity: v² = v₀² + 2g(top − y).
        const lifting = u > .02 && u < .17;
        velocity = lifting ? 3.2 : Math.max(3.2, Math.sqrt(3.2 ** 2 + 2 * 9.8 * (top - height) * .82));
        if (u < .02) velocity = 3.2;
        if (lifting && Math.floor(time * 3) !== Math.floor((time - dt) * 3)) sound('ride-clank', car.position);
        u += velocity * dt / length;
        if (u >= 1) { u = 0; laps++; }
        if (laps >= 1 && u > .97) { u = 0; phase.set('arrived', time); sound('cheer', car.position); }
      }
      placeCar(time, dt);
    },
    leave() { phase.leave(); u = 0; placeCar(0, .016); },
  };
  return {activity, station, car};
}

function pirateShip(scene: THREE.Scene, kit: Kit, sound: Sound) {
  const pivot = new THREE.Group();
  // At rest the hull's keel clears the ground by a hand's width, level with the platform.
  pivot.position.set(-14, 7.6, 2);
  scene.add(pivot);
  for (const side of [-1, 1]) for (const lean of [-1, 1]) {
    const leg = kit.cylinder(scene, '바이킹 기둥', '#2f5e8f', .18, .22, 8.4, -14 + side * 2.6, 3.8, 2 + lean * 2.2, {sides: 8});
    leg.rotation.x = lean * .24;
    leg.position.y = 3.8;
  }
  const ship = new THREE.Group();
  ship.position.y = -6.4;
  pivot.add(ship);
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 9, 12, 1, false, 0, Math.PI), kit.paint('#8b4b2c', .7));
  hull.rotation.z = Math.PI / 2;
  hull.rotation.x = Math.PI;
  hull.position.y = .3;
  ship.add(hull);
  for (const end of [-1, 1]) {
    const prow = new THREE.Mesh(new THREE.ConeGeometry(.9, 2.6, 6), kit.paint('#c99a2e', .4));
    prow.rotation.z = -end * Math.PI / 2 + end * .5;
    prow.position.set(end * 5, 1.2, 0);
    ship.add(prow);
  }
  for (let i = -3; i <= 3; i++) kit.box(ship, undefined, '#5a3420', .3, .5, 2.6, i * 1.15, .45, 0);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(.2, 6.4, .2), kit.paint('#c9c2b6', .4));
    arm.position.set(side * 1.6, 3.2, 0);
    arm.rotation.z = side * .25;
    ship.add(arm);
  }
  const anchor = new THREE.Object3D();
  anchor.position.set(3.4, .55, 0);
  anchor.rotation.y = -Math.PI / 2;
  ship.add(anchor);
  kit.box(scene, '바이킹 승강장', '#c9c2b6', 4, .5, 2, -14, .25, 5.3, {top: true});
  const phase = ridePhase();
  let amplitude = 0, angle = 0, velocity = 0;
  const omega = Math.sqrt(9.8 / 6.4);
  const activity: RestActivity = {
    anchor,
    hint: () => phase.state === 'arrived' ? '내리기' : phase.state === 'running' ? '배가 높이 올라가요!' : '곧 출발해요',
    canLeave: () => phase.state === 'arrived' || phase.state === 'idle',
    update(_input, time, dt) {
      phase.mount(time);
      const age = phase.since(time);
      if (phase.state === 'boarding' && age > 1.4) { phase.set('running', time); sound('ride-start', pivot.position); }
      if (phase.state === 'running') {
        // Pumped up to about 70°, held, then let down.
        amplitude = age < 16 ? THREE.MathUtils.smoothstep(age, 0, 16) * 1.2 : age < 26 ? 1.2 : 1.2 * (1 - THREE.MathUtils.smoothstep(age, 26, 38));
        if (age > 38) phase.set('arrived', time);
      } else amplitude = THREE.MathUtils.damp(amplitude, 0, 1.5, dt);
      // A driven pendulum toward the target amplitude.
      const target = amplitude * Math.sin(omega * (time - 0));
      velocity += ((target - angle) * 6 - velocity * 2) * dt;
      angle += velocity * dt;
      pivot.rotation.z = angle;
      if (Math.abs(angle) > .9 && Math.abs(velocity) < .1 && phase.state === 'running') sound('cheer', anchor.getWorldPosition(new THREE.Vector3()));
    },
    leave() { phase.leave(); },
  };
  return {activity, pivot, idle(time: number, dt: number) {
    if (phase.mounted) return;
    // Empty ship sways gently.
    pivot.rotation.z = THREE.MathUtils.damp(pivot.rotation.z, Math.sin(time * omega) * .18, 2, dt);
    angle = pivot.rotation.z;
  }};
}

function spinner(scene: THREE.Scene, kit: Kit, sound: Sound) {
  const base = new THREE.Group();
  // West of the main path, so the gondolas never sweep over a walkway.
  base.position.set(-19, 0, 14);
  scene.add(base);
  kit.cylinder(base, '회전 놀이기구 기둥', '#6a3f8f', .7, 1, 3.2, 0, 1.6, 0, {sides: 12});
  const tilt = new THREE.Group();
  tilt.position.y = 3.2;
  base.add(tilt);
  const wheel = new THREE.Group();
  tilt.add(wheel);
  const anchors: THREE.Object3D[] = [];
  for (let i = 0; i < 8; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = i / 8 * Math.PI * 2;
    wheel.add(arm);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(.18, .18, 5), kit.paint('#f2c14e', .4));
    beam.position.z = 2.5;
    arm.add(beam);
    const gondola = new THREE.Mesh(new THREE.SphereGeometry(.8, 12, 8, 0, Math.PI * 2, 0, Math.PI * .62), kit.paint(i % 2 ? '#e05a7a' : '#3fa7d6', .5));
    gondola.position.set(0, -.2, 5.2);
    gondola.rotation.x = Math.PI;
    arm.add(gondola);
    const seat = new THREE.Object3D();
    seat.position.set(0, -.5, 5.2);
    seat.rotation.y = Math.PI / 2;
    arm.add(seat);
    anchors.push(seat);
  }
  const lights = new THREE.Mesh(new THREE.TorusGeometry(1.3, .1, 6, 24), new THREE.MeshStandardMaterial({color: '#ffe6a0', emissive: '#ffbf40', emissiveIntensity: .9}));
  lights.rotation.x = Math.PI / 2;
  wheel.add(lights);
  kit.box(scene, '회전 놀이기구 승강장', '#c9c2b6', 3, .4, 2, -19, .2, 20.4, {top: true});
  const phase = ridePhase();
  let spin = 0, spinSpeed = 0, lean = 0;
  // The rider's gondola is the one passing the platform when the ride stops.
  const anchor = new THREE.Object3D();
  scene.add(anchor);
  const follow = anchors[0];
  const activity: RestActivity = {
    anchor,
    hint: () => phase.state === 'arrived' ? '내리기' : phase.state === 'running' ? '하늘이 빙글빙글 돌아요!' : '곧 출발해요',
    canLeave: () => phase.state === 'arrived' || phase.state === 'idle',
    update(_input, time, dt) {
      phase.mount(time);
      const age = phase.since(time);
      if (phase.state === 'boarding') {
        // Bring gondola 0 to the platform (+z side) before starting.
        spin = THREE.MathUtils.damp(spin, Math.round(spin / (Math.PI * 2)) * Math.PI * 2, 3, dt);
        if (age > 1.6) { phase.set('running', time); sound('ride-start', base.position); }
      } else if (phase.state === 'running') {
        spinSpeed = age < 6 ? THREE.MathUtils.smoothstep(age, 0, 6) * 1.8 : age < 24 ? 1.8 : 1.8 * (1 - THREE.MathUtils.smoothstep(age, 24, 30));
        lean = age < 8 ? 0 : age < 22 ? THREE.MathUtils.smoothstep(age, 8, 14) * .95 : .95 * (1 - THREE.MathUtils.smoothstep(age, 22, 27));
        spin += spinSpeed * dt;
        if (age > 30) {
          // Coast to the next platform stop.
          const stop = Math.ceil(spin / (Math.PI * 2)) * Math.PI * 2;
          spin = THREE.MathUtils.damp(spin, stop, 2.2, dt);
          if (Math.abs(stop - spin) < .01) { spin = stop; phase.set('arrived', time); sound('cheer', base.position); }
        }
      }
      wheel.rotation.y = spin;
      tilt.rotation.x = -lean;
      scene.updateMatrixWorld();
      follow.getWorldPosition(anchor.position);
      follow.getWorldQuaternion(anchor.quaternion);
    },
    leave() { phase.leave(); lean = 0; spinSpeed = 0; tilt.rotation.x = 0; },
  };
  return {activity, idle(time: number, dt: number) {
    if (phase.mounted) return;
    spin += dt * .5;
    wheel.rotation.y = spin;
    scene.updateMatrixWorld();
    follow.getWorldPosition(anchor.position);
    follow.getWorldQuaternion(anchor.quaternion);
    void time;
  }};
}

function skyline(scene: THREE.Scene, kit: Kit) {
  // Harbour to the north, towers across it, peaks behind.
  const harbour = new THREE.Mesh(new THREE.PlaneGeometry(420, 150), new THREE.MeshStandardMaterial({color: '#3d7f9a', roughness: .25, metalness: .2}));
  harbour.rotation.x = -Math.PI / 2;
  harbour.position.set(0, -1.2, -100);
  scene.add(harbour);
  const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: '#c8d1da', roughness: .4, metalness: .3}), 70);
  const place = new THREE.Object3D();
  for (let i = 0; i < 70; i++) {
    const h = 18 + (i * 37 % 60) + (i % 9 === 0 ? 45 : 0);
    place.position.set(-150 + i * 4.4 + Math.sin(i) * 2, h / 2 - 1, -180 - (i % 4) * 8);
    place.scale.set(5 + i % 3 * 2, h, 6);
    place.updateMatrix();
    towers.setMatrixAt(i, place.matrix);
  }
  scene.add(towers);
  [[-120, -230, 90, 50, 40], [-30, -250, 110, 70, 40], [80, -240, 100, 55, 40], [170, -210, 80, 40, 40]].forEach(([x, z, w, h, d], i) =>
    relief(scene, '#5f8a62', x, -6, z, w, h, d, i));
  // Land around the park: lawns out to green hills on the west, south and east, so every ride
  // looks out over something.
  // From the waterfront wall (z = −24.4) southward; the harbour stays open to the north.
  const land = new THREE.Mesh(new THREE.PlaneGeometry(840, 445), new THREE.MeshStandardMaterial({color: '#7fa86a', roughness: 1}));
  land.rotation.x = -Math.PI / 2;
  land.position.set(0, -.04, -24.4 + 222.5);
  scene.add(land);
  [[-150, 40, 120, 45], [-110, 170, 110, 38], [0, 210, 150, 52], [120, 160, 110, 40], [170, 30, 120, 48], [-200, -90, 90, 34], [210, -100, 80, 30]].forEach(([x, z, w, h], i) =>
    relief(scene, i % 2 ? '#6f9a62' : '#5f8a5a', x, -4, z, w, h, w * .5, i + 9));
  const groves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), kit.paint('#4f8a4a', .9), 60);
  const spot = new THREE.Object3D();
  for (let i = 0; i < 60; i++) {
    // West through south to east (angle 0 is +z); the harbour side stays clear.
    const angle = -Math.PI * .55 + (i / 60) * Math.PI * 1.1 + Math.sin(i * 7.3) * .05;
    const distance = 45 + (i * 37 % 50);
    spot.position.set(Math.sin(angle) * distance, 2.2, Math.cos(angle) * distance);
    spot.scale.setScalar(2.2 + (i % 4) * .6);
    spot.updateMatrix();
    groves.setMatrixAt(i, spot.matrix);
  }
  scene.add(groves);
  // Low wall and railings along the waterfront.
  kit.box(scene, '해안 난간', '#e3ddd2', 60, .9, .4, 0, .45, -24.2);
  // Hedges on the land sides and an entrance arch to the south.
  for (const [w, d, x, z] of [[.9, 50, -30.4, 1], [.9, 50, 30.4, 1], [25, .9, -17.5, 26.4], [25, .9, 17.5, 26.4]] as const)
    kit.box(scene, '산울타리', '#4f8a47', w, 1.1, d, x, .55, z, {roughness: .95});
  for (const x of [-4.4, 4.4]) {
    kit.cylinder(scene, '입구 기둥', '#d9473f', .35, .4, 5.2, x, 2.6, 26.4, {sides: 10});
    const cap = new THREE.Mesh(new THREE.SphereGeometry(.5, 10, 8), kit.paint('#f2c14e', .4));
    cap.position.set(x, 5.4, 26.4);
    scene.add(cap);
  }
  kit.box(scene, undefined, '#24467a', 9.8, .7, .4, 0, 4.7, 26.4);
  const gateSign = sign(scene, ['歡樂港灣', 'HARBOUR PARK'], 0, 4.7, 26.15, 5.2, .6, '#24467a', '#ffe08a');
  gateSign.rotation.y = Math.PI;
  // Flower beds along the main path.
  for (const [x, z, color] of [[-3.6, 16, '#e05a7a'], [3.6, 12, '#f2c14e'], [-3.6, -14, '#9a6fd6'], [3.6, -18, '#e05a7a'], [7, 6, '#f2a03d']] as const) {
    const bed = kit.cylinder(scene, '화단', '#d8d0c0', 1.2, 1.25, .35, x, .175, z, {sides: 16});
    bed.castShadow = false;
    const flowers = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), kit.paint(color, .9));
    flowers.scale.y = .35;
    flowers.position.set(x, .35, z);
    scene.add(flowers);
  }
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  gradientSky(scene, '#cde6f5', '#4f97d6', new THREE.Vector3(.5, .45, -.6), '#ffe3a8');
  sunlight(scene, {sky: '#e8f4ff', ground: '#a89c86', sun: '#fff1d8', hemisphere: 1.9, intensity: 2.3, from: [26, 36, -14], reach: 34});
  const kit = colliders();
  const {solids} = kit;
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(64, 54), new THREE.MeshStandardMaterial({color: '#d9cfbd', roughness: .95}));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0, 1);
  plaza.receiveShadow = true;
  scene.add(plaza);
  // Coloured paths between the rides.
  for (const [w, d, x, z, color] of [[3.4, 46, 0, 1, '#c99b74'], [50, 3.4, 0, 2, '#c99b74'], [3, 3.2, -14, 3.7, '#b8876a'], [16, 3, -11, 23, '#b8876a']] as const) {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(w, d), kit.paint(color, .95));
    path.rotation.x = -Math.PI / 2;
    path.position.set(x, .01, z);
    path.receiveShadow = true;
    scene.add(path);
  }
  skyline(scene, kit);
  const sound: Sound = (kind, point) => world.onSound?.(kind, point.clone());
  const ride = coaster(scene, kit, sound);
  const ship = pirateShip(scene, kit, sound);
  const wheel = spinner(scene, kit, sound);

  // Stalls, trees, lamp posts with festoon lights, benches, balloons.
  const stall = new THREE.Group();
  scene.add(stall);
  kit.box(stall, '음료 가판대', '#f6efe2', 3, 1.1, 1.2, 5.5, .55, 15.5);
  const stripes = ['#d9473f', '#f6efe2'];
  for (let i = 0; i < 6; i++) kit.box(stall, undefined, stripes[i % 2], .5, .08, 1.8, 3.25 + i * .5, 2.7, 15.8);
  for (const x of [4.1, 6.9]) kit.cylinder(stall, '가판대 기둥', '#d9473f', .06, .06, 2.7, x, 1.35, 15, {sides: 6});
  const stallSign = sign(stall, ['奶茶 · 珍珠', 'BUBBLE TEA'], 5.5, 2.25, 16.42, 2.2, .5, '#d9473f', '#fff3d8');
  stallSign.rotation.y = Math.PI;
  const server = createServer(scene, {
    name: '점원 카요', model: 'casual', at: [5.5, 16.4, Math.PI], counter: [5.5, 14.2], elevation: () => 0,
    outfit: {shirt: '#d9473f', silhouette: 'slim'}, createTraveler,
    lines: ['바이킹은 맨 끝자리가 제일 짜릿해요.', '밤에는 저 건물들에 불이 들어와요.', '레몬티는 얼음을 꽉 채워 드려요.'],
    menu: {title: '버블티 가판대', prompt: '시원한 걸로 골라 보세요.', items: [
      {name: '밀크티', color: '#c99a6e'}, {name: '레몬티', color: '#e9c34b'}, {name: '망고 사고', color: '#f2a03d'}]},
  });
  for (const [x, z] of [[-24, -8], [-27, 25], [22, 18], [24, -10], [-8, -20], [8, 22], [-26, 6], [26, 2]]) {
    kit.cylinder(scene, '나무', '#6b4a33', .16, .22, 2.4, x, 1.2, z, {sides: 6});
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 0), kit.paint(x > 0 ? '#4f8f4a' : '#5f9e52', .9));
    crown.position.set(x, 3.2, z);
    crown.castShadow = true;
    scene.add(crown);
  }
  const bulbs = new THREE.MeshStandardMaterial({color: '#fff0c0', emissive: '#ffcf60', emissiveIntensity: .9});
  for (const [x, z] of [[2.2, -14], [2.2, -4], [2.2, 8], [2.2, 20], [-2.2, -9], [-2.2, 14]]) {
    kit.cylinder(scene, '가로등', '#2d3a4a', .06, .08, 3.6, x, 1.8, z, {sides: 6});
    for (let i = 0; i < 6; i++) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(.07, 6, 4), bulbs);
      bulb.position.set(x + (x > 0 ? -1 : 1) * i * .7, 3.5 - Math.sin(i / 5 * Math.PI) * .4, z);
      scene.add(bulb);
    }
  }
  for (const z of [-6, 10]) {
    kit.box(scene, '벤치', '#7a5638', 1.8, .1, .5, -2.9, .46, z, {top: true});
    for (const dx of [-.7, .7]) kit.box(scene, undefined, '#3a3a3a', .08, .44, .45, -2.9 + dx, .22, z);
  }
  const balloons = new THREE.Group();
  balloons.position.set(8, 0, -2);
  scene.add(balloons);
  ['#e05a7a', '#3fa7d6', '#f2c14e', '#6fbf73', '#9a6fd6'].forEach((color, i) => {
    const balloon = new THREE.Mesh(new THREE.SphereGeometry(.28, 10, 8), kit.paint(color, .35));
    balloon.scale.y = 1.2;
    balloon.position.set(Math.cos(i) * .4, 2.5 + i * .12, Math.sin(i) * .4);
    balloons.add(balloon);
  });
  kit.cylinder(balloons, '풍선 수레', '#f6efe2', .4, .4, .9, 0, .45, 0, {sides: 10});

  const visitors = createStrollers(scene, [
    {name: '가족 여행객 웨이', model: 'beach', outfit: {shirt: '#3f8fd2'}, stops: [[0, -10, Math.PI], [12, 3.5, -Math.PI / 2], [-10, 3.5, Math.PI / 2], [0, 18, 0]],
      lines: ['아이들이 회전 놀이기구만 다섯 번 탔어요.', '바다 건너 빌딩 숲이 홍콩섬이에요.']},
    {name: '대학생 린', model: 'casual', outfit: {shirt: '#f2c14e', silhouette: 'slim'}, stops: [[-12, 7.5, Math.PI], [-3, -14, Math.PI], [9, 10, 0]],
      lines: ['롤러코스터 첫 낙하에서 다들 소리 질러요.', '버블티는 망고 사고가 제일이에요.']},
    {name: '사진가 호', model: 'beach', outfit: {shirt: '#5a5f6b'}, stops: [[1.5, -20, Math.PI], [-20, -6, -Math.PI / 2], [20, -4, Math.PI / 2]],
      lines: ['바이킹이 꼭대기에서 멈추는 순간을 찍고 있어요.', '해 질 무렵 항구가 정말 예뻐요.']},
  ], () => 0, createTraveler);

  const world: World = {
    background: '#b9daf0', fog: '#cfe2ee', fogRange: [60, 320], camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [0, 21], bounds, blocks: [], createTraveler,
    exploration: {
      elevation: (x, z) => x > 15.1 && x < 18.1 && z > 2.5 && z < 11.5 ? .9 : 0, surfaces: [plaza], solids, waterLevel: -1.2,
      allows: (x, z) => x >= bounds[0] && x <= bounds[1] && z >= bounds[2] && z <= bounds[3],
      surfaceAt: () => 'stone', waterDepth: () => 0,
    },
    spots: [
      ...visitors.spots, server.spot,
      {id: 'coaster', label: '롤러코스터 타기', x: 15.8, z: 6.6, radius: 2.2, pose: 'sit', action: 'ride', seatY: .9, feedback: '안전바가 내려왔어요. 체인 소리와 함께 천천히 올라가요.',
        rotation: Math.PI, activity: ride.activity, exits: [[16.6, 9.5], [16.6, 4]],
        vista: {heading: 0, tilt: -.05, eye: [0, .82, .15], relativeToSeat: true}},
      {id: 'viking', label: '바이킹 타기', x: -14, z: 5.4, radius: 2.2, pose: 'sit', action: 'ride', seatY: .5, feedback: '배 끝자리에 앉았어요. 점점 높이 흔들려요.',
        rotation: 0, activity: ship.activity, exits: [[-14, 6.8], [-12.4, 5.6]],
        vista: {heading: 0, tilt: -.1, eye: [0, .82, .15]}},
      {id: 'spinner', label: '회전 놀이기구 타기', x: -19, z: 20.2, radius: 2, pose: 'sit', action: 'ride', seatY: .4, feedback: '곤돌라가 돌기 시작하면 하늘이 기울어요.',
        rotation: 0, activity: wheel.activity, exits: [[-19, 21.8], [-17.4, 20.4]],
        vista: {heading: 0, tilt: -.05, eye: [0, .82, .15]}},
      ...[-6, 10].map((z, i): Spot => ({id: `bench-${i}`, label: '벤치에 앉아 구경하기', x: -2.9, z, radius: 1.8, pose: 'sit', action: 'rest',
        seatY: .51, rotation: Math.PI / 2, exits: [[-1.6, z]], feedback: '비명과 웃음소리가 바람에 섞여 들려요.',
        vista: {heading: Math.PI / 2 + .6, tilt: .12, eye: [0, .82, .2]}})),
      {id: 'harbour', label: '항구 바라보기', x: 0, z: -22.8, radius: 2, action: 'rest', feedback: '페리가 빅토리아 항을 천천히 건너가요.'},
    ],
    speech: visitors.speech,
    cafeService: {...server.service, facing: 0},
    onVisit(spot) {
      if (spot.action === 'npc') visitors.talk(spot);
      else if (spot.action === 'cafe') server.talk();
    },
    animate(time, _reduced, active, traveler) {
      const dt = Math.min(.05, time - lastTime);
      lastTime = time;
      visitors.update(time, traveler);
      server.update(time);
      if (active !== 'viking') ship.idle(time, dt);
      if (active !== 'spinner') wheel.idle(time, dt);
      balloons.rotation.y = Math.sin(time * .5) * .2;
    },
  };
  let lastTime = 0;
  return world;
}
