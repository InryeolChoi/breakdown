import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {beam, box, cylinder, ellipse, sign} from './model';
import {pier, pierHeight, relief, terrainHeight} from './beach-landscape';
import {solidFromMesh} from './character-collision';

// Consolidate repeated boards and posts while keeping the building's individual finishes.
function combineWoodwork(group: THREE.Group) {
  const batches = new Map<string, Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>>();
  for (const item of group.children) {
    if (!(item instanceof THREE.Mesh) || !(item.material instanceof THREE.MeshStandardMaterial) ||
      !(item.geometry instanceof THREE.BoxGeometry)) continue;
    const key = [item.material.color.getHex(), item.castShadow, item.receiveShadow].join('/');
    const batch = batches.get(key) ?? [];
    batch.push(item);
    batches.set(key, batch);
  }
  for (const items of batches.values()) {
    if (items.length < 2) continue;
    const parts = items.map(item => {
      item.updateMatrix();
      return item.geometry.clone().applyMatrix4(item.matrix);
    });
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    if (!geometry) continue;
    const first = items[0];
    const mesh = new THREE.Mesh(geometry, first.material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    group.remove(...items);
    group.add(mesh);
    items.forEach((item, index) => {
      item.geometry.dispose();
      if (index) item.material.dispose();
    });
  }
}

export function fishingCafe(scene: THREE.Scene) {
  const hut = new THREE.Group();
  hut.position.set(6.8, terrainHeight(6.8, 11.8), 11.8);
  scene.add(hut);
  const beams = '#805536', wall = '#b98457', roof = '#506b61', trim = '#e3ba7c';
  const porch = box(hut, '#a67550', 13.2, .28, 7.05, 0, .06, .48);
  const solids = [solidFromMesh('카페 발판', porch, true)];
  function panel(w: number, h: number, d: number, x: number, y: number, z: number) {
    solids.push(solidFromMesh('카페 벽', box(hut, wall, w, h, d, x, y, z)));
  }
  panel(11.7, 3.23, .20, 0, 1.62, -2.85);
  for (const side of [-1, 1]) panel(.20, 3.23, 5.38, side * 5.78, 1.62, -.15);
  panel(11.7, 1.01, .16, 0, .54, 2.55);
  panel(11.7, .52, .16, 0, 2.96, 2.55);
  panel(4.04, 1.65, .16, 0, 1.87, 2.55);
  for (const side of [-1, 1]) panel(1.12, 1.65, .16, side * 5.28, 1.87, 2.55);
  for (let i = 0; i < 14; i++) {
    const y = .24 + i * .215;
    if (y < 1.04 || y > 2.70) box(hut, '#a27452', 11.65, .024, .023, 0, y, 2.64);
    for (const side of [-1, 1]) box(hut, '#8d5e3e', .029, .028, 5.45, side * 5.89, y, -.15);
  }
  box(hut, '#ae875b', 11.5, .12, 5.22, 0, .20, -.1);
  for (const level of [1.07, 1.7, 2.34]) {
    box(hut, '#946342', 8, .085, .46, 0, level, -2.59);
    for (const x of [-3.36, -1.28, 1.12, 2.48]) {
      cylinder(hut, level > 1.4 ? '#6c8d81' : '#dfb483', .092, .105, .23, x, level + .15, -2.54, 8);
    }
  }
  for (const x of [-5.6, -.99, 1.0, 5.6]) {
    solids.push(solidFromMesh('카페 기둥', box(hut, beams, .20, 3.8, .23, x, 1.8, 2.67)));
  }
  for (const x of [-3.38, 3.38]) {
    for (const side of [-1, 1]) {
      box(hut, trim, .12, 1.71, .16, x + side * 1.34, 1.875, 2.63);
      const shutter = box(hut, '#6e8e75', .61, 1.51, .075, x + side * 1.55, 1.88, 2.82);
      shutter.rotation.y = side * .54;
      solids.push(solidFromMesh('열린 카페 덧문', shutter));
    }
    box(hut, trim, 2.79, .11, .18, x, 2.72, 2.63);
    const sill = box(hut, '#926441', 2.82, .13, .56, x, 1.05, 2.62);
    solids.push(solidFromMesh('카페 창 카운터', sill));
    for (let i = 0; i < 3; i++) cylinder(hut, ['#7ab7aa', '#e9ae61', '#f4dcad'][i],
      .071, .055, .16, x + .8 + i * .15, 1.19, 2.65, 8);
  }
  box(hut, '#4f5c4a', 1.64, 2.69, .12, 0, 1.43, 2.64);
  box(hut, '#deb573', .072, .26, .08, .62, 1.25, 2.74);
  for (const side of [-1, 1]) {
    const panel = box(hut, roof, 13.1, .19, 3.8, 0, 3.91, -.18 + side * 1.67);
    panel.rotation.x = side * .40;
    solids.push(solidFromMesh('카페 지붕', panel));
    for (let i = -13; i <= 13; i++) {
      const rib = box(hut, i % 3 ? '#5c786b' : '#698274', .042, .057, 3.8,
        i * .48, 4.02, -.18 + side * 1.67);
      rib.rotation.x = side * .40;
    }
  }
  for (const side of [-1, 1]) {
    const gable = new THREE.BufferGeometry();
    gable.setAttribute('position', new THREE.Float32BufferAttribute(
      [side * 5.82, 3.05, -3.10, side * 5.82, 4.64, -.18, side * 5.82, 3.05, 2.73], 3));
    gable.computeVertexNormals();
    hut.add(new THREE.Mesh(gable, new THREE.MeshStandardMaterial({color: wall, side: THREE.DoubleSide})));
  }
  box(hut, '#73867a', 13.1, .17, .23, 0, 4.71, -.18);
  const awning = box(hut, '#bd654b', 9.8, .13, 1.76, 0, 2.95, 3.42);
  awning.rotation.x = .12;
  solids.push(solidFromMesh('카페 차양', awning));
  for (let i = -5; i <= 5; i++) {
    if (i % 2) continue;
    box(hut, '#e6be7d', .60, .13, 1.78, i * .79, 2.96, 3.42).rotation.x = .12;
  }
  for (const x of [-4.66, 4.66]) {
    solids.push(solidFromMesh('카페 기둥', box(hut, beams, .12, 2.88, .13, x, 1.48, 4.19)));
    const pot = cylinder(hut, '#9d5d40', .23, .17, .35, x * .91, .25, 3.61, 8);
    const plant = ellipse(hut, '#839263', .33, x * .91, .56, 3.61, 1, 1.2, 1, 8);
    solids.push(solidFromMesh('카페 화분', pot), solidFromMesh('카페 화분', plant));
  }
  sign(hut, ['Cà phê Bến Gió', 'QUY NHƠN'], 0, 3.37, 2.81, 4.6, .74, '#6a4e38', '#f9dec0');
  hut.traverse(object => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  combineWoodwork(hut);
  return {solids, hut};
}

export function beachLounger(scene: THREE.Scene, x: number, z: number, fabric: string) {
  const height = terrainHeight(x, z);
  const frame = new THREE.Group();
  frame.position.set(x, height, z);
  scene.add(frame);
  const parts = [];
  for (const side of [-1, 1]) {
    parts.push(box(frame, '#a27047', .10, .15, 2.38, side * .45, .27, 0));
    for (const end of [-1, 1]) parts.push(box(frame, '#915c38', .115, .27, .14, side * .40,
      Math.max(.10, terrainHeight(x + side * .40, z + end * .94) - height + .135), end * .94));
  }
  parts.push(box(frame, fabric, .90, .125, 2.22, 0, .385, 0));
  parts.push(box(frame, '#fff3d4', .76, .115, .43, 0, .48, .76));
  for (const part of parts) { part.castShadow = true; part.receiveShadow = true; }
  return {height: height + .437, solids: parts.map(part => solidFromMesh('비치베드', part))};
}

export function boardwalk(scene: THREE.Scene) {
  const solids = [];
  const depth = pier.land - pier.end;
  const group = new THREE.Group();
  scene.add(group);
  for (let n = 0; n < 52; n++) {
    const z = pier.land - (n + .5) * depth / 52;
    const plank = box(group, ['#b7895e', '#a97952', '#c29465', '#aa815b'][n % 4], pier.width, .16, depth / 52 - .019,
      pier.x, pierHeight(z) - .08, z);
    plank.receiveShadow = true;
  }
  for (const side of [-1, 1]) for (let n = 0; n < 8; n++) {
    const z = pier.land - 1.55 - n * 2.29;
    const x = pier.x + side * 1.51;
    const pile = cylinder(group, '#79593f', .15, .19, 1.9, x, pierHeight(z) - .57, z, 7);
    const cap = cylinder(group, '#dbc4a0', .16, .16, .07, x, pierHeight(z) + .28, z, 7);
    solids.push(solidFromMesh('선착장 말뚝', pile), solidFromMesh('선착장 말뚝', cap));
  }
  combineWoodwork(group);
  const vertices: number[] = [];
  for (let n = 0; n < 8; n++) {
    const a = pier.land - n * depth / 8;
    const b = a - depth / 8;
    const x = pier.x - pier.width / 2;
    const other = x + pier.width;
    vertices.push(x, pierHeight(a), a, other, pierHeight(a), a, x, pierHeight(b), b,
      other, pierHeight(a), a, other, pierHeight(b), b, x, pierHeight(b), b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const surface = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({visible: false, side: THREE.DoubleSide}));
  scene.add(surface);
  return {surface, solids};
}

export function fishingBoat(scene: THREE.Scene, x: number, z: number, primary: string, rotation: number) {
  const boat = new THREE.Group();
  boat.position.set(x, .03, z);
  boat.rotation.y = rotation;
  scene.add(boat);
  const sections = [[-2.8, .09, .58], [-1.8, .82, .36], [0, 1.02, .35], [1.7, .81, .48], [2.82, .06, .79]];
  const vertices: number[] = [];
  for (let i = 1; i < sections.length; i++) for (const side of [-1, 1]) {
    const [a, wa, ha] = sections[i - 1], [b, wb, hb] = sections[i];
    vertices.push(a, ha, wa * side, b, hb, wb * side, b, -.19, wb * side * .68,
      a, ha, wa * side, b, -.19, wb * side * .68, a, -.19, wa * side * .68);
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  hull.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hull, new THREE.MeshStandardMaterial({color: primary, side: THREE.DoubleSide}));
  boat.add(hullMesh);
  for (const side of [-1, 1]) for (let i = 1; i < sections.length; i++) {
    const [a, wa, ha] = sections[i - 1], [b, wb, hb] = sections[i];
    beam(boat, '#d99654', .046, new THREE.Vector3(a, ha, wa * side), new THREE.Vector3(b, hb, wb * side));
  }
  const deck = box(boat, '#916b46', 3.37, .1, 1.35, -.15, .24, 0);
  const seat = box(boat, '#e1b176', .34, .10, 1.12, .85, .35, 0);
  const cabin = box(boat, '#dfca8f', 1.42, .79, 1.30, -.76, .72, 0);
  for (const s of [-1, 1]) box(boat, '#496a69', .92, .32, .026, -.77, .89, s * .66);
  const roof = box(boat, primary, 1.65, .13, 1.52, -.76, 1.18, 0);
  const mast = cylinder(boat, '#876a4b', .045, .045, 2.12, .47, 1.2, 0, 6);
  const flag = box(boat, '#c56a49', .46, .26, .03, .70, 2.10, 0);
  cylinder(boat, '#778176', .22, .22, .35, 1.39, .43, .25, 8);
  return {boat, flag, hull: [hullMesh, deck, seat, cabin, roof, mast]};
}

export function tropicalPalm(scene: THREE.Scene, x: number, z: number, height: number, heading: number) {
  const stem = new THREE.Group();
  stem.position.set(x, terrainHeight(x, z), z);
  stem.rotation.y = heading;
  scene.add(stem);
  const stemGeometry = new THREE.CylinderGeometry(.134, .238, height, 9, 8, true);
  stemGeometry.translate(0, height / 2 - .11, 0);
  const stemVertices = stemGeometry.attributes.position;
  const stemColors: number[] = [];
  const brown = new THREE.Color('#a18354');
  for (let i = 0; i < stemVertices.count; i++) {
    const y = stemVertices.getY(i);
    const t = (y + .11) / height;
    stemVertices.setX(i, stemVertices.getX(i) + .94 * t * t);
    stemVertices.setZ(i, stemVertices.getZ(i) + .13 * t);
    const tone = 1 + Math.cos(t * Math.PI * 8) * .12;
    stemColors.push(brown.r * tone, brown.g * tone, brown.b * tone);
  }
  stemGeometry.setAttribute('color', new THREE.Float32BufferAttribute(stemColors, 3));
  stemGeometry.computeVertexNormals();
  const trunk = new THREE.Mesh(stemGeometry, new THREE.MeshStandardMaterial({vertexColors: true, flatShading: true}));
  trunk.castShadow = true;
  stem.add(trunk);
  const crown = new THREE.Group();
  crown.position.set(.94, height - .11, .13);
  stem.add(crown);
  const geometry = new THREE.BufferGeometry();
  const leaves: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i / 8, b = (i + 1) / 8;
    const point = (t: number, side: number) => {
      const spread = Math.sin(t * Math.PI) * .36;
      return [t * 2.85, Math.sin(t * Math.PI) * .59 - t * t * .78 - (side ? .16 : 0), side * spread];
    };
    for (const side of [-1, 1]) leaves.push(...point(a, 0), ...point(b, 0), ...point(b, side),
      ...point(a, 0), ...point(b, side), ...point(a, side));
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(leaves, 3));
  geometry.computeVertexNormals();
  const palette = ['#416941', '#658448', '#496f4b', '#779551'].map(color => new THREE.Color(color));
  const pieces: THREE.BufferGeometry[] = [];
  const orientation = new THREE.Object3D();
  for (let i = 0; i < 9; i++) {
    orientation.rotation.set(0, i * 2.4, .13 + i % 3 * .20);
    orientation.scale.setScalar(.83 + i % 4 * .084);
    orientation.updateMatrix();
    const piece = geometry.clone().applyMatrix4(orientation.matrix);
    const {r, g, b} = palette[i % palette.length];
    const colors = Array.from({length: piece.attributes.position.count}, () => [r,g,b]).flat();
    piece.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    pieces.push(piece);
  }
  const canopy = new THREE.Mesh(mergeGeometries(pieces)!,
    new THREE.MeshStandardMaterial({vertexColors: true, flatShading: true, side: THREE.DoubleSide}));
  geometry.dispose();
  pieces.forEach(piece => piece.dispose());
  canopy.castShadow = true;
  crown.add(canopy);
  relief(crown, '#58613e', -.03, -.19, .04, .27, .31, .26, heading);
  return {crown, trunk, canopy};
}

export function beachSign(scene: THREE.Scene, x: number, z: number, words: string[], rotation: number) {
  const post = new THREE.Group();
  post.position.set(x, terrainHeight(x, z), z);
  post.rotation.y = rotation;
  scene.add(post);
  const stake = box(post, '#8a6649', .15, 2.1, .15, 0, 1, 0);
  const panel = box(post, '#735338', 2.3, .53, .13, 0, 1.68, .065);
  sign(post, words, 0, 1.68, .133, 2.22, .48, '#684d37', '#f8ddb0');
  return [solidFromMesh('안내 표지 기둥', stake), solidFromMesh('안내 표지판', panel)];
}
