import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.')) throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});

const greek = await import('../components/travel/scenes/greek-island.ts');
const onsen = await import('../components/travel/scenes/japan-onsen.ts');

function withCanvas(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => ({
        getContext: () => ({
          createRadialGradient: () => ({addColorStop() {}}),
          fillRect() {},
          fillText() {},
        }),
      }),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
}

test('the Santorini photo meter follows the cruise ship in the game camera', t => {
  withCanvas(t);
  const scene = new THREE.Scene();
  const world = greek.build(scene);
  const spot = world.spots.find(spot => spot.id === 'photo');
  const player = new THREE.Vector3(spot.x, world.exploration.elevation(spot.x, spot.z), spot.z);
  const up = new THREE.Vector3(0, 1, 0);
  const camera = new THREE.PerspectiveCamera(41, 16 / 9, .1, 260);
  camera.position.copy(new THREE.Vector3(...spot.gameView.eye).applyAxisAngle(up, spot.rotation).add(player));
  camera.lookAt(new THREE.Vector3(...spot.gameView.look).applyAxisAngle(up, spot.rotation).add(player));
  camera.updateMatrixWorld();

  world.animate(0, true, undefined, player);
  assert.ok(world.gameTiming(camera) > .9);
  world.animate(7, true, undefined, player);
  assert.ok(Math.abs(world.gameTiming(camera) - .5) < .03);
  world.animate(13, true, undefined, player);
  assert.ok(world.gameTiming(camera) < .1);
});

test('onsen snowball marks keep one geometry attached as older marks are replaced', t => {
  withCanvas(t);
  const scene = new THREE.Scene();
  const world = onsen.build(scene);
  const player = new THREE.Vector3(...world.camera);
  const marks = () => {
    const active = [];
    scene.traverse(object => {
      if (object.isMesh && object.geometry.type === 'CircleGeometry' && object.geometry.parameters.radius === .11) {
        active.push(object);
      }
    });
    return active;
  };
  for (let hit = 0; hit < 12; hit++) {
    const time = hit * 2 + 1;
    world.throwStone(5);
    world.animate(time, true, undefined, player);
    world.animate(time + .6, true, undefined, player);
    assert.equal(marks().length, Math.min(hit + 1, 9));
  }
  const [first] = marks();
  assert.ok(marks().every(mark => mark.geometry === first.geometry));
});
