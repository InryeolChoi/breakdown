// Usage: node frontend/scripts/prepare-coast-characters.mjs <original-assets-directory>
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {AnimationMixer, Box3, LoopOnce, Quaternion, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const input = process.argv[2];
if (!input) throw new Error('Pass the directory containing the original CC0 GLBs.');
const output = new URL('../public/travel/quy-nhon/characters/', import.meta.url);
const loader = new GLTFLoader();
const up = new Vector3(0, 1, 0);
const recipes = [
  ['ual.glb', 'Jump_Start', 'jump'],
  ['ual.glb', 'Jump_Loop', 'fall'],
  ['ual.glb', 'Jump_Land', 'land'],
  ['ual.glb', 'Sitting_Idle_Loop', 'sit'],
  ['ual.glb', 'Swim_Idle_Loop', 'tread'],
  ['ual.glb', 'Swim_Fwd_Loop', 'swim'],
  ['ual2.glb', 'LayToIdle', 'lie'],
];

async function source(name) {
  const bytes = await readFile(join(input, name));
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, jsonEnd));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return {json, gltf, binary: bytes.subarray(jsonEnd + 8)};
}

function named(scene, name) {
  const object = scene.getObjectByName(name);
  if (!object) throw new Error(`Missing joint ${name}`);
  return object;
}

function restSnapshot(scene) {
  const poses = [];
  scene.traverse(node => poses.push([node, node.position.clone(), node.quaternion.clone(), node.scale.clone()]));
  return () => {
    for (const [node, position, rotation, scale] of poses) {
      node.position.copy(position);
      node.quaternion.copy(rotation);
      node.scale.copy(scale);
    }
    scene.updateMatrixWorld(true);
  };
}

const library = new Map();
for (const name of new Set(recipes.map(([file]) => file))) {
  const {gltf} = await source(name);
  gltf.scene.updateMatrixWorld(true);
  library.set(name, {gltf, restore: restSnapshot(gltf.scene)});
}

function bake(target, origin, label, name) {
  origin.restore();
  const src = origin.gltf.scene;
  const dst = target.gltf.scene;
  dst.updateMatrixWorld(true);
  const restore = restSnapshot(dst);
  const links = [
    ['Body', 'pelvis'], ['Abdomen', 'spine_01'], ['Torso', 'spine_02'], ['Chest', 'spine_03'],
    ['Neck', 'neck_01'], ['Head', 'Head'],
    ...['L', 'R'].flatMap(side => {
      const suffix = side.toLowerCase();
      return [
        ['Shoulder', 'clavicle'], ['UpperArm', 'upperarm', 'LowerArm', 'lowerarm'],
        ['LowerArm', 'lowerarm', 'Wrist', 'hand'], ['Wrist', 'hand'],
        ['UpperLeg', 'thigh', 'LowerLeg', 'calf'], ['LowerLeg', 'calf', 'Foot', 'foot'],
        ['Foot', 'foot'],
      ].map(([a, b, c, d]) => [a + side, b + '_' + suffix, c && c + side, d && d + '_' + suffix]);
    }),
  ];
  const position = new Vector3(), direction = new Vector3();
  const mapped = links.map(([to, from, toChild, fromChild]) => {
    const bone = named(dst, to), original = named(src, from);
    const inverseReference = original.getWorldQuaternion(new Quaternion()).invert();
    const reference = bone.getWorldQuaternion(new Quaternion());
    if (toChild && fromChild) {
      const sourceDirection = named(src, fromChild).getWorldPosition(new Vector3()).sub(original.getWorldPosition(position)).normalize();
      const targetDirection = named(dst, toChild).getWorldPosition(new Vector3()).sub(bone.getWorldPosition(position)).normalize();
      reference.premultiply(new Quaternion().setFromUnitVectors(targetDirection, sourceDirection));
    }
    return {bone, original, inverseReference, reference, frames: []};
  });
  const pelvis = mapped[0];
  const initial = pelvis.bone.getWorldPosition(new Vector3());
  const sourceInitial = pelvis.original.getWorldPosition(new Vector3());
  const feet = ['L', 'R'].map(side => {
    const foot = named(dst, `Foot${side}`), calf = named(dst, `LowerLeg${side}`);
    // This rig parents the feet to Root, independently of the knee chains.
    const restAnkle = calf.worldToLocal(foot.getWorldPosition(new Vector3()));
    return {foot, calf, restAnkle, frames: []};
  });
  const clip = origin.gltf.animations.find(action => action.name === label);
  if (!clip) throw new Error(`Missing animation: ${label}`);
  const mixer = new AnimationMixer(src);
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1).play();
  action.clampWhenFinished = true;
  const times = [];
  const count = name === 'lie' ? 1 : Math.ceil(clip.duration * 24) + 1;
  for (let frame = 0; frame < count; frame++) {
    const seconds = count === 1 ? 0 : frame * clip.duration / (count - 1);
    times.push(seconds);
    mixer.setTime(seconds);
    src.updateMatrixWorld(true);
    for (const {bone, original, inverseReference, reference, frames} of mapped) {
      const rotation = original.getWorldQuaternion(new Quaternion()).multiply(inverseReference).multiply(reference);
      bone.quaternion.copy(bone.parent.getWorldQuaternion(new Quaternion()).invert().multiply(rotation)).normalize();
      frames.push(...bone.quaternion.toArray());
    }
    direction.copy(pelvis.original.getWorldPosition(position)).sub(sourceInitial);
    position.copy(initial).add(direction);
    pelvis.bone.position.copy(pelvis.bone.parent.worldToLocal(position));
    for (const {foot, calf, restAnkle, frames} of feet) {
      foot.position.copy(foot.parent.worldToLocal(calf.localToWorld(position.copy(restAnkle))));
      frames.push(...foot.position.toArray());
    }
    (pelvis.positions ??= []).push(...pelvis.bone.position.toArray());
  }
  restore();
  mixer.stopAllAction();
  origin.restore();
  return {name, times, tracks: [
    ...mapped.map(({bone, frames}) => ({bone, frames, path: 'rotation', type: 'VEC4'})),
    {bone: pelvis.bone, frames: pelvis.positions, path: 'translation', type: 'VEC3'},
    ...feet.map(({foot, frames}) => ({bone: foot, frames, path: 'translation', type: 'VEC3'})),
  ]};
}

function pack(target, bakes) {
  const {json: doc, binary} = target;
  const keep = new Set(['Idle_Neutral', 'Walk', 'Run', 'Wave']);
  doc.animations = doc.animations.filter(clip => keep.has(clip.name.split('|').at(-1)));
  for (const clip of doc.animations) clip.name = clip.name.split('|').at(-1);
  const used = new Set();
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    if (p.indices !== undefined) used.add(p.indices);
    Object.values(p.attributes).forEach(a => used.add(a));
  }
  for (const skin of doc.skins) used.add(skin.inverseBindMatrices);
  for (const clip of doc.animations) for (const s of clip.samplers) { used.add(s.input); used.add(s.output); }
  const chunks = [];
  const views = [];
  const accessors = [];
  const indexed = new Map();
  let size = 0;
  function view(bytes, fields = {}) {
    const padding = (4 - bytes.length % 4) % 4;
    views.push({...fields, buffer: 0, byteOffset: size, byteLength: bytes.length});
    chunks.push(bytes, Buffer.alloc(padding));
    size += bytes.length + padding;
    return views.length - 1;
  }
  const dataViews = new Map();
  for (const a of used) {
    const accessor = {...doc.accessors[a]};
    const index = accessor.bufferView;
    if (!dataViews.has(index)) {
      const {byteOffset = 0, byteLength, ...fields} = doc.bufferViews[index];
      dataViews.set(index, view(binary.subarray(byteOffset, byteOffset + byteLength), fields));
    }
    accessor.bufferView = dataViews.get(index);
    indexed.set(a, accessors.length);
    accessors.push(accessor);
  }
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    if (p.indices !== undefined) p.indices = indexed.get(p.indices);
    for (const key of Object.keys(p.attributes)) p.attributes[key] = indexed.get(p.attributes[key]);
  }
  for (const skin of doc.skins) skin.inverseBindMatrices = indexed.get(skin.inverseBindMatrices);
  for (const clip of doc.animations) for (const s of clip.samplers) {
    s.input = indexed.get(s.input); s.output = indexed.get(s.output);
  }
  function floats(values, type, count, limits = {}) {
    const data = new Float32Array(values);
    accessors.push({bufferView: view(Buffer.from(data.buffer)), componentType: 5126, count, type, ...limits});
    return accessors.length - 1;
  }
  for (const {name, times, tracks} of bakes) {
    const input = floats(times, 'SCALAR', times.length, {min: [0], max: [times.at(-1)]});
    const clip = {name, channels: [], samplers: []};
    for (const {bone, frames, path, type} of tracks) {
      const node = target.gltf.parser.associations.get(bone)?.nodes;
      if (node === undefined) throw new Error(`No glTF node for ${bone.name}`);
      const sampler = clip.samplers.length;
      clip.samplers.push({input, output: floats(frames, type, times.length), interpolation: 'LINEAR'});
      clip.channels.push({sampler, target: {node, path}});
    }
    doc.animations.push(clip);
  }
  doc.accessors = accessors;
  doc.bufferViews = views;
  doc.buffers = [{byteLength: size}];
  const serialized = Buffer.from(JSON.stringify(doc));
  const padded = Buffer.concat([serialized, Buffer.alloc((4 - serialized.length % 4) % 4, 32)]);
  const head = Buffer.alloc(20), body = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + padded.length + size, 8);
  head.writeUInt32LE(padded.length, 12); head.write('JSON', 16);
  body.writeUInt32LE(size); body.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, padded, body, ...chunks]);
}

for (const [file, name] of [['pizzaBeach.glb', 'beach'], ['qJ2gsTUBHL.glb', 'casual'], ['nIItLV9nxS.glb', 'formal']]) {
  const target = await source(file);
  // The two independent skeletons use the same world up and forward directions.
  if (new Box3().setFromObject(target.gltf.scene, true).getSize(new Vector3()).dot(up) < 1) throw new Error(file);
  const bakes = recipes.map(([key, label, name]) => bake(target, library.get(key), label, name));
  const result = pack(target, bakes);
  await writeFile(new URL(`${name}.glb`, output), result);
  console.log(name, result.length);
}
