import * as THREE from 'three';
import {beam, box, cylinder, ellipse, type Spot, type World} from './model';
import {land, pier, pierHeight, relief, sea, shore, sky, swimLimit, terrainHeight, trail, waterLevel, waveHeight} from './beach-landscape';
import {beachLounger, beachSign, boardwalk, fishingBoat, fishingCafe, tropicalPalm} from './beach-village';
import {solidFromMesh, type Solid} from './character-collision';
import {boatActivity, hammockActivity, sandActivity} from './coast-activities';
import {createCoastGuests} from './coast-guests';

import {isCoastModel, loadCoastCharacters, type CoastTravelerFactory} from './quaternius-traveler';

// `avatar` comes from `?avatar=`: beach (default) | casual | formal | legacy.
// `shading` comes from `?shading=`: smooth (default) | original, to compare the authored facets.
// If the character files fail to load, the beach still opens with the original built-in travelers.
export async function prepare(avatar: string | null, shading?: string | null) {
  let createTraveler: CoastTravelerFactory | undefined;
  if (avatar !== 'legacy') {
    try {
      createTraveler = await loadCoastCharacters(isCoastModel(avatar) ? avatar : 'beach', shading === 'original' ? 'original' : 'smooth');
    } catch (error) {
      console.warn('Quy Nhon characters unavailable; using the built-in travelers.', error);
    }
  }
  return (scene: THREE.Scene) => build(scene, createTraveler);
}

export function build(scene: THREE.Scene, createTraveler?: CoastTravelerFactory): World {
  scene.add(new THREE.HemisphereLight('#e2f5ff', '#baa788', 1.94));
  const sun = new THREE.DirectionalLight('#fff1d5', 2.29);
  sun.target.position.set(0, 0, 9);
  sun.position.set(-27, 38, -23);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -43, right: 43, top: 40, bottom: -34, near: .5, far: 112});
  sun.shadow.normalBias = .055;
  sun.shadow.bias = -.00015;
  scene.add(sun, sun.target);
  sky(scene);
  const clouds = [-1, 1, 2].map((side, index) => {
    const group = new THREE.Group();
    group.position.set(side * (23 + index * 12), 12 + (index % 2) * 3, -23 - index * 11);
    scene.add(group);
    for (const [x, y, z, sx, sy, sz] of [[0,0,0,2.6,.42,.82],[-1.4,-.04,0,1.45,.35,.72],[1.1,.06,.08,1.7,.44,.78],[.1,.28,0,1.42,.55,.7]] as const) {
      const puff = ellipse(group, index === 1 ? '#f1faff' : '#fffdf8', 1, x, y, z, sx, sy, sz, 12);
      const material = puff.material as THREE.MeshStandardMaterial;
      material.transparent = true;
      material.opacity = .91;
      material.emissive.set('#eef8ff');
      material.emissiveIntensity = .14;
    }
    return group;
  });
  const ground = land(scene);
  const animateSea = sea(scene);
  const dock = boardwalk(scene);
  const cafe = fishingCafe(scene);
  const solids: Solid[] = [...cafe.solids, ...dock.solids];
  const movingSolids: {solid: Solid; mesh: THREE.Mesh}[] = [];
  function solid(name: string, mesh: THREE.Mesh, policy: 'obstacle' | 'support' | 'moving' = 'obstacle') {
    const collider = solidFromMesh(name, mesh, policy === 'support');
    solids.push(collider);
    if (policy === 'moving') movingSolids.push({solid: collider, mesh});
  }
  let colliderTime = -Infinity;
  const bounds: World['bounds'] = [-36, 36, -29, 38];
  const swimWidth = 34;
  const swimEdge = (x: number) => Math.max(bounds[2], shore(x) - swimLimit);
  const buoyLine: [number, number][] = [[-swimWidth, shore(-swimWidth)], [-swimWidth, (shore(-swimWidth) + swimEdge(-swimWidth)) / 2]];
  for (let x = -swimWidth; x <= swimWidth; x += 2) buoyLine.push([x, swimEdge(x)]);
  buoyLine.push([swimWidth, (shore(swimWidth) + swimEdge(swimWidth)) / 2], [swimWidth, shore(swimWidth)]);
  const floatLine = new THREE.BufferGeometry().setFromPoints(
    buoyLine.map(([x, z]) => new THREE.Vector3(x, waterLevel + .035, z)),
  );
  scene.add(new THREE.Line(floatLine, new THREE.LineBasicMaterial({color: '#efd293'})));
  const buoys = buoyLine.filter((_, i) => i % 3 === 0 || i === buoyLine.length - 1).map(([x, z], i) =>
    ellipse(scene, i % 2 ? '#edd987' : '#de8055', .20, x, waterLevel + .09, z, 1, .73, 1, 8));

  trail(scene, [[3,37],[0,28],[-4,22],[-7,13],[-6,7],[-1,3],[9,1],[15,-1],[22,pier.land]], 3.6);
  trail(scene, [[-7,13],[-13,12],[-19,9],[-25,4],[-27,1]], 2.8);
  trail(scene, [[9,1],[17,5],[24,7],[28,12],[31,23],[26,30],[12,31],[0,28]], 2.6);
  for (let x = -6; x < 8; x += 2) {
    const z = 37.35;
    const y = terrainHeight(x, z);
    const nextY = terrainHeight(x + 2, z);
    solid('산책길 난간 기둥', cylinder(scene, '#917253', .095, .123, 1.05, x, y + .51, z, 7));
    const rail = beam(scene, '#a98a5c', .056, new THREE.Vector3(x, y + .66, z),
      new THREE.Vector3(x + 2, nextY + .66, z));
    solids.push(solidFromMesh('산책길 난간', rail));
  }
  solid('산책길 난간 기둥', cylinder(scene, '#917253', .095, .123, 1.05, 8, terrainHeight(8, 37.35) + .51, 37.35, 7));

  const loungers: Spot[] = [-5.95, -3.8].map((x, index) => {
    const z = -.5 + index * .18;
    const bed = beachLounger(scene, x, z, index ? '#d47e5a' : '#4a9b95');
    solids.push(...bed.solids);
    return {id: `lounger-${index}`, label: '비치베드에 눕기', x, z, radius: 2.0, pose: 'lie',
      action: 'rest', seatY: bed.height - .06, rotation: Math.PI,
      exits: [[x + .87, z + .24], [x - .87, z + .24], [x, z + 1.56]], feedback: '모래사장에 누워 바다를 바라봐요.',
      vista: {heading: Math.PI, tilt: .19, eye: [0, .32, -.79]}};
  });

  const guests = createCoastGuests(scene, cafe.hut, solids, createTraveler);

  const rest = {x: -20, z: 8.8};
  const shellSpot = {x: -25, z: shore(-25) + 2.30};
  const skipSpot = {x: 13.5, z: shore(13.5) + 2.15};
  const palms = [
    [-5.0,28.0,5.6],[6.1,24.7,6.4],[-9,23,5.8],[-1.3,19.7,6.0],[-10.9,16,6.6],[-3.1,12,5.4],
    [-10.3,7.1,5.6],[-3.5,4.4,4.9],[-14.9,9,5.6],[-17.8,9.8,6.2],[-22.1,10.4,5.5],
    [-24.2,2.2,4.9],[-29.3,5.5,5.1],[-33.3,14.2,5.9],[-24,17.5,6.1],[-19,22.5,6.8],
    [14.6,17,6.4],[11,22,5.8],[17.7,10.2,6],[21,7.8,5.8],[26,1.7,6.7],
    [28,10,5.8],[32,16,5.7],[34,22,6.8],[29,31,5.1],[9,35,6],
  ].map(([x,z,h], index) => {
    const {crown, trunk, canopy} = tropicalPalm(scene, x, z, h, index * 1.9);
    solids.push(solidFromMesh('야자수 줄기', trunk), solidFromMesh('야자수 잎', canopy));
    return crown;
  });

  solids.push(...beachSign(scene, -8.2, 26.1, ['QUY NHƠN', 'BẾN GIÓ'], -.11),
    ...beachSign(scene, -8.5, 10.5, ['Bãi biển', '← Lối xuống biển'], .28),
    ...beachSign(scene, 19.9, -2.7, ['Cầu gỗ', 'BẾN THUYỀN'], -.24));

  const {boat, flag, hull} = fishingBoat(scene, 24.85, -13.8, '#286978', Math.PI / 2);
  const vessel = boatActivity(boat, (kind, point) => world.onSound?.(kind, point));
  hull.forEach(mesh => solid('어선', mesh, 'moving'));
  const offshore = fishingBoat(scene, -25, -50, '#975e4a', .24).boat;
  const islands = [
    [-112,-94,50,13,23,'#708e85'], [-68,-100,31,14,19,'#809b92'],
    [31,-126,34,12,20,'#829e91'], [81,-107,33,13,18,'#74968c'],
    [-95,-68,33,11,20,'#5c7f73'], [64,-83,25,7,15,'#668c81'],
  ] as const;
  islands.forEach(([x,z,w,h,d,color], i) => {
    relief(scene, color, x, -2.5, z, w, h, d, i);
    relief(scene, color, x + w * .33, -.9, z + 1, w * .72, h * .68, d * .82, i + 12);
  });
  for (const [x,z] of [[-36,3],[-32,-2],[-30,1],[-26,11],[-23,17],[-19,15],[-15,6],[-12,10],
    [-12,18],[-6,27],[4,30],[6,24],[10.4,5.7],[19,7.2],[23,9],[29,4],[30,9],[34,10],[35,16],
    [38,22],[31,28],[22,27],[11,37],[-5,38],[-22,30],[-31,23]]) {
    const y = terrainHeight(x, z);
    for (let i = 0; i < 3; i++) {
      const bush = relief(scene, ['#6c8053','#839254','#929b61'][i], x + i * .53, y + .12, z + Math.sin(i * 4) * .63,
        1.1 - i * .15, .65 + i * .04, .86, x + i);
      solid('밀집한 수풀', bush);
    }
  }
  for (const [x,z,size] of [[-33,-1,2.6],[-31,1,1.1],[-29,-1,1.4],[-25,2,.6],[-17,6,.68],
    [12,-2,.6],[15,-1,1.15],[18,shore(18)+1,1.2],[27,-.6,1.45],[29,1.4,.78],[31,3,2.1],
    [-10,20,.52],[-6,18,.49],[2,22,.58]]) {
    const rock = relief(scene, '#a18c72', x, terrainHeight(x,z) + size * .14, z, size, size * .49, size * .79, x);
    solid('바위', rock, 'support');
  }

  const sling = new THREE.Group();
  sling.position.set(rest.x, terrainHeight(rest.x, rest.z) + .79, rest.z);
  sling.rotation.y = -.38;
  scene.add(sling);
  const fabric = new THREE.BufferGeometry();
  const hammock = new THREE.Group();
  sling.add(hammock);
  const swing = hammockActivity(hammock, (kind, point) => world.onSound?.(kind, point));
  const cloth: number[] = [];
  const colors: number[] = [];
  const stripes = ['#ce785f', '#da8a67', '#f6d493', '#d98a66'];
  function edge(x: number, side: number) {
    return [x, .23 * x * x, side * (.18 + .51 * Math.cos(x * Math.PI / 3.4))];
  }
  for (let i = 0; i < 16; i++) {
    const left = -1.7 + i * 3.4 / 16;
    const right = left + 3.4 / 16;
    cloth.push(...edge(left, -1), ...edge(right, -1), ...edge(right, 1),
      ...edge(left, -1), ...edge(right, 1), ...edge(left, 1));
    const color = new THREE.Color(stripes[i % stripes.length]);
    for (let vertex = 0; vertex < 6; vertex++) colors.push(color.r, color.g, color.b);
  }
  fabric.setAttribute('position', new THREE.Float32BufferAttribute(cloth, 3));
  fabric.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  fabric.computeVertexNormals();
  const clothMesh = new THREE.Mesh(fabric, new THREE.MeshStandardMaterial({vertexColors: true, side: THREE.DoubleSide}));
  hammock.add(clothMesh);
  solid('해먹 천', clothMesh, 'moving');
  for (const side of [-1, 1]) {
    const post = new THREE.Vector3(side * 2.19, 1.08, 0);
    solid('해먹 기둥', beam(sling, '#a97854', .079, new THREE.Vector3(post.x, -.77, 0), post));
    for (const corner of [-1, 1]) {
      const rope = beam(hammock, '#deb88a', .027, new THREE.Vector3(...edge(side * 1.7, corner)), post);
      solid('해먹 줄', rope, 'moving');
    }
  }
  const shells = new THREE.Group();
  shells.position.set(shellSpot.x, terrainHeight(shellSpot.x, shellSpot.z), shellSpot.z);
  scene.add(shells);
  for (let i = 0; i < 5; i++) {
    const foot = cylinder(shells, i % 2 ? '#f9ece7' : '#e39180', .035, .16, .1,
      Math.cos(i * 2.32) * .46, .08, Math.sin(i * 2.32) * .33, 9);
    foot.rotation.z = -.34 + i * .16;
  }

  const seatBase = terrainHeight(16.4, 8.9);
  for (const x of [15.85, 16.95]) {
    solid('벤치 다리', box(scene, '#765841', .12, .26, .12, x, seatBase + .13, 8.9));
    solid('벤치 기둥', box(scene, '#765841', .12, .69, .12, x, seatBase + .345, 9.52));
  }
  const bench = box(scene, '#b4875e', 1.25, .13, .76, 16.4, seatBase + .25, 9.17);
  solids.push(solidFromMesh('전망 벤치', bench));
  const backrest = box(scene, '#b4875e', 1.25, .20, .12, 16.4, seatBase + .63, 9.53, -.12);
  solids.push(solidFromMesh('벤치 등받이', backrest));

  const castle = new THREE.Group();
  const castleAt = terrainHeight(-15.5, shore(-15.5) + 2.3);
  castle.position.set(-15.5, castleAt, shore(-15.5) + 2.3);
  scene.add(castle);
  cylinder(castle, '#e0b981', .37, .58, .28, 0, .14, 0, 7);
  for (const [x, z] of [[-.36, -.3], [.36, -.3], [0, .4]]) {
    cylinder(castle, '#f0cc91', .08, .14, .56, x, .42, z, 6);
  }
  for (const x of [-.55, .55]) {
    const tower = cylinder(castle, '#e4bd83', .16, .2, .58, x, .29, -.15, 7);
    tower.position.y = .29;
  }

  const bucket = new THREE.Group();
  bucket.position.set(-.36, .11, .48);
  cylinder(bucket, '#478f91', .155, .117, .24, 0, .085, 0, 10);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.15, .012, 5, 14),
    new THREE.MeshStandardMaterial({color: '#6bc4b5'}));
  rim.position.y = .207;
  rim.rotation.x = -Math.PI / 2;
  bucket.add(rim);
  const load = cylinder(bucket, '#d9b382', .133, .13, .032, 0, .187, 0, 10);
  load.visible = false;
  castle.add(bucket);
  const parts = castle.children.filter(part => part !== bucket);
  const sand = sandActivity(parts, bucket, load, (kind, point) => world.onSound?.(kind, point), (part) => {
    if (part instanceof THREE.Mesh) solid('모래성', part);
  });

  // Skipping stones: flat pebbles that leave the hand low and fast. Each touch-down kicks up a
  // small splash; the hops get shorter and lower until the stone digs in and sinks.
  const gravity = 9.8;
  const stones = Array.from({length: 3}, () => {
    const mesh = ellipse(scene, '#8b7766', .036, skipSpot.x, 1, skipSpot.z, 1, .36, .82, 10);
    mesh.visible = false;
    return {mesh, start: -Infinity, pending: false, from: new THREE.Vector3(), dx: 0, dz: -1, hops: [] as {at: number; to: number; time: number; apex: number}[], touched: 0};
  });
  let nextStone = 0;
  function launch(stone: typeof stones[number], time: number) {
    // First flight from the hand to about three metres past the waterline along the throw, at
    // about 14 m/s; then each hop is three quarters as long and a little quicker as it slows.
    let first = 8;
    for (let d = 2; d < 16; d += .25) {
      if (stone.from.z + stone.dz * d < shore(stone.from.x + stone.dx * d) - 3) { first = d; break; }
    }
    const hops = [];
    let distance = 0, length = first, duration = THREE.MathUtils.clamp(first / 14, .3, .75);
    for (let i = 0; i <= stone.touched; i++) {
      hops.push({at: distance, to: distance + length, time: duration, apex: gravity * duration ** 2 / 8});
      distance += length;
      length = i === 0 ? 3.4 : length * .75;
      duration = i === 0 ? .36 : duration * .84;
    }
    stone.hops = hops;
    stone.start = time;
    stone.touched = 0;
    stone.mesh.visible = true;
  }

  function onPier(x: number, z: number) {
    return Math.abs(x - pier.x) <= pier.width / 2 && z >= pier.end && z <= pier.land;
  }
  function elevation(x: number, z: number) {
    return onPier(x, z) ? pierHeight(z) : terrainHeight(x, z);
  }
  const world: World = {
    background: '#5cc2f0', fog: '#acdced', camera: [0, 3.34, 8.5], target: [0, 1.58, 0],
    spawn: [0, 29], bounds, blocks: [], createTraveler,
    exploration: { elevation, surfaces: [ground, dock.surface], solids, waterLevel,
      allows: (x, z) => onPier(x, z) || terrainHeight(x, z) >= waterLevel - .001 ||
        (Math.abs(x) <= swimWidth && z >= swimEdge(x)),
      surfaceAt: (x, z) => onPier(x, z) ? 'wood' : 'sand',
      waterDepth: (x, z) => {
        if (onPier(x, z)) return 0;
        return Math.max(0, waterLevel - terrainHeight(x, z));
      } },
    spots: [
      ...loungers, ...guests.spots,
      {id: 'hammock', label: '해먹에 눕기', ...rest, radius: 3.3, pose: 'lie', action: 'rest',
        seatY: sling.position.y + .06, rotation: Math.PI / 2 + sling.rotation.y,
        exits: [[-20.5, 10.1], [-19.5, 7.55]], activity: swing.activity,
        vista: {heading: Math.PI + .24, tilt: .25, eye: [0, .34, -.74]} },
      {id: 'shell', label: '조개 줍기', ...shellSpot, radius: 3, action: 'shell'},
      {id: 'skip', label: '물수제비', ...skipSpot, radius: 3.5, rotation: Math.PI, action: 'skip',
        // Behind the left shoulder, looking out along the throw at the water.
        gameView: {eye: [1.7, 2.45, -3.9], look: [1.3, waterLevel + .2 - terrainHeight(skipSpot.x, skipSpot.z), 7.5]}},
      {id: 'sandcastle', label: '모래성 쌓기', x: -15.5, z: castle.position.z + .8, radius: 2.6,
        seatY: castleAt + .25, rotation: Math.PI, pose: 'sit', action: 'sandcastle', activity: sand,
        orbit: {yaw: .64, lift: -.61, minTilt: .42},
        exits: [[-15.5, castle.position.z + 1.7], [-14.4, castle.position.z + .9]]},
      {id: 'boat', label: '어선 타기', x: pier.x + .48, z: -13.8, radius: 1.9, pose: 'sit', action: 'boat',
        seatY: pierHeight(-13.8), rotation: Math.PI, activity: vessel.activity,
        exits: [[pier.x, -12.75]], orbit: {yaw: .34, lift: .49, minTilt: .31},
        vista: {heading: Math.PI, tilt: .02, eye: [0, .82, .18], firstPerson: false}},

      {id: 'sit', label: '풍경 바라보며 앉기', x: 16.4, z: 9.12, radius: 2.5, pose: 'sit', action: 'rest',
        seatY: bench.position.y + bench.geometry.parameters.height / 2,
        rotation: Math.PI, exits: [[15.4, 9.26], [17.42, 9.26], [16.4, 8.34]],
        vista: {heading: Math.PI + .35, tilt: -.025, eye: [0, .80, .20]} },
    ],
    speech: guests.speech,
    guestStates: guests.guestStates,
    cafeService: {counter: [3.42, 15.04], hold: guests.hold, offer: guests.offer},
    setLowQuality(low) { animateSea.setLow(low); },
    throwStone(count, from, heading = Math.PI) {
      const stone = stones[nextStone++ % stones.length];
      stone.from.copy(from ?? new THREE.Vector3(skipSpot.x, 1.05, skipSpot.z));
      stone.dx = Math.sin(heading);
      stone.dz = Math.cos(heading);
      // The bounce count sets how many hops the launch lays out.
      stone.touched = count;
      stone.pending = true;
    },
    onVisit(spot) {
      if (spot.action === 'npc' || spot.action === 'cafe') guests.talk(spot);
      else if (spot.id === 'shell') {
        const shell = shells.children.find(item => item.visible);
        spot.feedback = shell ? '작은 분홍 조개를 주웠어요.' : '주변의 조개를 모두 주웠어요.';
        if (shell) shell.visible = false;
      } else if (spot.action === 'sandcastle') spot.feedback = '모래를 담고 양동이를 뒤집어 보세요.';
      else if (spot.action === 'boat') spot.feedback = matchMedia('(pointer: coarse)').matches ?
        '조이스틱의 위아래로 이동하고 좌우로 방향을 바꿔요.' : 'W·S로 전진과 후진, A·D로 방향을 바꿔요.';
      else if (spot.id === 'sit') spot.feedback = '바다를 바라보며 잠시 쉬어요.';
    },
    animate(time, reduced, activeSpot, traveler) {
      guests.update(time, reduced, traveler);
      if (activeSpot !== 'hammock') swing.swayOutside(time, reduced);
      if (!reduced) {
        animateSea.update(time);
        clouds.forEach((cloud, i) => { cloud.position.x = [-23, 35, 94][i] + Math.sin(time * .025 + i) * 4.2; });
        palms.forEach((crown, i) => {
          crown.rotation.x = Math.sin(time * .91 + i * .45) * .034 + Math.sin(time * 1.9 + i) * .014;
          crown.rotation.z = Math.sin(time * .77 + i) * .052;
        });

        buoys.forEach(buoy => {
          buoy.position.y = waterLevel + .09 + waveHeight(buoy.position.x, buoy.position.z, time);
        });
        offshore.position.x = -25 + Math.sin(time * .15) * 4.8;
        offshore.position.y = Math.sin(time * 1.1) * .12;
        flag.rotation.y = Math.sin(time * 4.1) * .37;
      }
      vessel.bob(time, reduced, waveHeight);
      if (time - colliderTime >= .06) {
        colliderTime = time;
        for (const {solid, mesh} of movingSolids) Object.assign(solid, solidFromMesh(solid.name, mesh));
      }
      for (const stone of stones) {
        if (stone.pending) { stone.pending = false; launch(stone, time); }
        if (!stone.mesh.visible) continue;
        let elapsed = time - stone.start, hop = 0;
        while (hop < stone.hops.length && elapsed > stone.hops[hop].time) elapsed -= stone.hops[hop++].time;
        // Splash and sound for every touch-down passed since the last frame.
        for (; stone.touched < hop; stone.touched++) {
          const at = stone.hops[stone.touched].to;
          const x = stone.from.x + stone.dx * at, z = stone.from.z + stone.dz * at;
          const last = stone.touched === stone.hops.length - 1;
          world.onSplash?.(x, z, Math.atan2(stone.dx, stone.dz), last ? .55 : .3 * .85 ** stone.touched);
          world.onSound?.(last ? 'splash' : 'swim', new THREE.Vector3(x, waterLevel, z));
        }
        if (hop >= stone.hops.length) { stone.mesh.visible = false; continue; }
        const {at, to, time: duration, apex} = stone.hops[hop];
        const k = elapsed / duration;
        const along = THREE.MathUtils.lerp(at, to, k);
        // The first flight falls from the hand; later hops are arcs off the water.
        const height = hop === 0 ?
          THREE.MathUtils.lerp(stone.from.y, waterLevel, k) + gravity / 2 * elapsed * (duration - elapsed) :
          waterLevel + .02 + apex * 4 * k * (1 - k);
        stone.mesh.position.set(stone.from.x + stone.dx * along, height, stone.from.z + stone.dz * along);
        stone.mesh.rotation.y = time * 38;
      }
    },
  };
  vessel.onWake((x, z, heading) => world.onWake?.(x, z, heading));
  return world;
}
