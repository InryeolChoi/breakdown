import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {AnimationMixer, Box3, LoopOnce, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {nativeGait, soften} from '../components/travel/scenes/quaternius-traveler.ts';

const loader = new GLTFLoader();
const expected = ['Idle_Neutral', 'Walk', 'Run', 'Wave', 'jump', 'fall', 'land', 'sit', 'tread', 'swim', 'lie'];

for (const model of ['beach', 'casual', 'formal']) {
  test(`Quaternius ${model}: wardrobe and retargeted poses remain valid`, async () => {
    const file = await readFile(new URL(`../public/travel/quy-nhon/characters/${model}.glb`, import.meta.url));
    const {scene, animations} = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
    const skinned = [];
    scene.traverse(object => { if (object.isSkinnedMesh) skinned.push(object); });
    assert.ok(skinned.length >= 4);
    assert.ok(skinned.every(object => object.geometry.hasAttribute('skinWeight') && object.skeleton.bones.length === 62));
    assert.deepEqual(new Set(animations.map(clip => clip.name)), new Set(expected));

    const mixer = new AnimationMixer(scene);
    const position = name => scene.getObjectByName(name).getWorldPosition(new Vector3());
    const sample = (name, fraction) => {
      const clip = animations.find(clip => clip.name === name);
      mixer.stopAllAction();
      mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play();
      mixer.setTime(clip.duration * fraction);
      const bounds = new Box3().setFromObject(scene, true);
      assert.ok(Number.isFinite(bounds.min.y) && Number.isFinite(bounds.max.y));
      return bounds.getSize(new Vector3());
    };
    const upright = sample('Idle_Neutral', .35);
    const sit = sample('sit', .35);
    assert.ok(sit.y < upright.y * .82);
    assert.ok(position('LowerLegL').z > position('UpperLegL').z);
    const lie = sample('lie', 0);
    assert.ok(lie.y < .65 && lie.z > 1.5);
    sample('swim', .35);
    assert.ok(position('Head').z - position('Body').z > .45);
    sample('tread', .35);
    assert.ok(position('Head').y - position('Body').y > .5);
    sample('jump', .25);
    assert.ok(position('FootL').y > .15 || position('FootR').y > .15);
  });
}

// Playback rate = travel speed / native gait. A wrong table entry makes the feet skate.
function plantedFootSpeed(scene, clip) {
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  const steps = 120, dt = clip.duration / steps, speeds = [];
  const feet = ['FootL', 'FootR'].map(name => scene.getObjectByName(name));
  let previous;
  for (let i = 0; i <= steps; i++) {
    mixer.setTime(i * dt);
    scene.updateMatrixWorld(true);
    const points = feet.map(foot => foot.getWorldPosition(new Vector3()));
    const low = points[0].y < points[1].y ? 0 : 1;
    if (previous && points[low].y < .06) speeds.push((previous[low].z - points[low].z) / dt);
    previous = points;
  }
  speeds.sort((a, b) => a - b);
  return speeds[speeds.length >> 1];
}

for (const model of ['beach', 'casual', 'formal']) {
  test(`Quaternius ${model}: native gait table matches the walk and run clips`, async () => {
    const file = await readFile(new URL(`../public/travel/quy-nhon/characters/${model}.glb`, import.meta.url));
    const {scene, animations} = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
    for (const [key, name] of [['walk', 'Walk'], ['run', 'Run']]) {
      const measured = plantedFootSpeed(scene, animations.find(clip => clip.name === name));
      assert.ok(Math.abs(measured / nativeGait[model][key] - 1) < .05, `${model} ${name}: ${measured}`);
    }
  });
}

// Softening rewrites normals only. Facet share = triangles whose corner normal equals the face normal.
function facetShare(geometry) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, index = geometry.index;
  const count = index.count / 3, a = new Vector3(), b = new Vector3(), c = new Vector3(), v = new Vector3();
  let flat = 0;
  for (let t = 0; t < count; t++) {
    const [i, j, k] = [0, 1, 2].map(o => index.getX(t * 3 + o));
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j); c.fromBufferAttribute(p, k);
    c.sub(b).cross(a.sub(b)).normalize();
    if (Math.abs(v.fromBufferAttribute(n, i).dot(c)) > .999) flat++;
  }
  return flat / count;
}

for (const model of ['beach', 'casual', 'formal']) {
  test(`Quaternius ${model}: smooth shading keeps the mesh and removes skin facets`, async () => {
    const file = await readFile(new URL(`../public/travel/quy-nhon/characters/${model}.glb`, import.meta.url));
    const {scene} = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
    const before = [];
    scene.traverse(object => { if (object.isMesh) before.push([object, object.geometry.attributes.position.count,
      object.geometry.index.count, facetShare(object.geometry)]); });
    soften(scene);
    for (const [mesh, vertices, indices, share] of before) {
      assert.equal(mesh.geometry.attributes.position.count, vertices);
      assert.equal(mesh.geometry.index.count, indices);
      assert.equal(mesh.material.metalness === 0 || mesh.material.name.match(/Gold|Earrings/) !== null, true);
      if (mesh.material.name === 'Skin') assert.ok(facetShare(mesh.geometry) < share * .35, `${mesh.name} ${share}`);
    }
  });
}
