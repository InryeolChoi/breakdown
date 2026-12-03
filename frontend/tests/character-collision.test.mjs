import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, Vector3} from 'three';
import {createCharacterCollision, solidFromMesh} from '../components/travel/scenes/character-collision.ts';

function solid(name, size, position, walkOn = false) {
  const object = new Mesh(new BoxGeometry(...size));
  object.position.set(...position);
  return solidFromMesh(name, object, walkOn);
}

function controller(solids, elevation = () => 0) {
  return createCharacterCollision({solids, elevation, surfaces: [], allows: () => true, waterDepth: () => 0},
    [-8, 8, -8, 8]);
}

test('a large motion is subdivided and slides along the solid footprint', () => {
  const collision = controller([solid('cafe', [1, 3, 8], [0, 1.5, 0])]);
  const player = new Vector3(-2, 0, -2);
  collision.move(player, new Vector3(4, 0, 2), 0, false, false);
  assert.equal(collision.contact(), 'cafe');
  assert.ok(player.x <= -.5 - collision.radius);
  assert.ok(player.z > -.1);
});

test('a grounded traveler can climb a gentle slope but slides along a steep bank', () => {
  const gentle = controller([], (x) => Math.max(0, x * .28));
  const player = new Vector3(-.05, 0, 0);
  gentle.move(player, new Vector3(.4, 0, 0), 0, false, false);
  assert.ok(player.x > .3);
  assert.ok(gentle.floor(player.x, 0) > .08);
  const steep = controller([], x => Math.max(0, x) * 1.15);
  player.set(-.3, 0, 0);
  steep.move(player, new Vector3(1, 0, .5), 0, false, false);
  assert.equal(steep.contact(), '급경사');
  assert.ok(player.x < .05 && player.z > .4);
});

test('a low step supports feet, a raised traveler can clear a rock, and the camera cannot pass through it', () => {
  const step = solid('step', [1, .18, 1], [0, .09, 0], true);
  const rock = solid('rock', [1, .65, 1], [0, .325, 2], true);
  const collision = controller([step, rock]);
  const player = new Vector3(-1, 0, 0);
  collision.move(player, new Vector3(1, 0, 0), 0, false, false);
  assert.ok(Math.abs(player.x) < .02);
  assert.ok(Math.abs(collision.floor(0, 0, 0) - .18) < .001);
  player.set(-1, .84, 2);
  collision.move(player, new Vector3(1, 0, 0), .84, true, false);
  assert.ok(Math.abs(player.x) < .02);
  assert.ok(Math.abs(collision.floor(0, 2, .84) - .65) < .001);
  const distance = collision.cameraDistance(new Vector3(-2, .48, 2), new Vector3(1, 0, 0), 4);
  assert.ok(distance < 1.5);
  assert.equal(collision.cameraContact(), 'rock');
});

test('the capsule keeps the traveler inside the scene and stops an upward jump at an overhang', () => {
  const collision = controller([solid('awning', [3, .2, 2], [0, 2.2, 0])]);
  assert.ok(collision.ceiling(0, 0, .3, .7) < .5);
  const player = new Vector3(7.4, 0, 0);
  collision.move(player, new Vector3(6, 0, 0), 0, false, false);
  assert.ok(player.x <= 8 - collision.radius);
  assert.equal(collision.contact(), '경계');
});

test('the same wall approach at 30 and 120 updates per second ends at equivalent positions', () => {
  const collision = controller([solid('wall', [1, 3, 8], [0, 1.5, 0])]);
  function approach(frames) {
    const player = new Vector3(-2, 0, -2);
    const movement = new Vector3(4 / frames, 0, 2 / frames);
    for (let i = 0; i < frames; i++) collision.move(player, movement, 0, false, false);
    return player;
  }
  assert.ok(approach(30).distanceTo(approach(120)) < .12);
});

test('movement permission is independent of the measured depth across the swim boundary', () => {
  const water = createCharacterCollision({
    solids: [], surfaces: [], elevation: () => -2, waterDepth: () => 2, allows: (_x, z) => z >= -2,
  }, [-8, 8, -8, 8]);
  const player = new Vector3(0, -.65, -1.3);
  water.move(player, new Vector3(0, 0, -1.5), -.65, false, true);
  assert.ok(player.z >= -2 + water.radius - .001);
  assert.equal(water.contact(), '경계');
});

test('a swimmer cannot step through the side of a deck', () => {
  const collision = controller([], (_x, z) => z >= .5 ? .5 : -1.2);
  const player = new Vector3(0, -.75, 0);
  collision.move(player, new Vector3(0, 0, 1), -.75, false, true);
  assert.ok(player.z < .5);
  assert.equal(collision.contact(), '단차');
});
