import * as THREE from 'three';
import type {RestActivity, WorldSound} from './model';
import {pier, terrainHeight, waterLevel} from './beach-landscape';

type Sound = (kind: WorldSound, position: THREE.Vector3) => void;

export function hammockActivity(cloth: THREE.Group, sound: Sound) {
  const anchor = new THREE.Object3D();
  anchor.position.y = .06;
  anchor.rotation.y = Math.PI / 2;
  cloth.add(anchor);
  let swing = 0;
  let velocity = 0;
  let nextRustle = 0;
  const soundPoint = new THREE.Vector3();
  const activity: RestActivity = {
    anchor,
    hint: () => '좌우로 해먹을 흔들어 보세요',
    update(input, time, dt, reduced) {
      const drive = input.x * 3.5 + (reduced ? 0 : Math.sin(time * 1.2) * .34);
      velocity += (drive - 10 * swing - 3.8 * velocity) * dt;
      if (Math.abs(input.x) > .25 && Math.abs(velocity) > .29 && time >= nextRustle) {
        nextRustle = time + .64;
        sound('hammock', cloth.getWorldPosition(soundPoint));
      }
      swing = THREE.MathUtils.clamp(swing + velocity * dt, -.28, .28);
      cloth.rotation.x = swing;
    },
  };
  // The anchor and fabric share the same local rotation about the suspension axis.
  return {activity, swayOutside(time: number, reduced: boolean) {
    if (reduced) return;
    cloth.rotation.x = THREE.MathUtils.lerp(cloth.rotation.x, Math.sin(time * 1.2) * .044, .08);
    swing = cloth.rotation.x;
    velocity *= .90;
  }};
}

export function sandActivity(parts: THREE.Object3D[], bucket: THREE.Group, load: THREE.Mesh, sound: Sound,
  onBuild: (part: THREE.Object3D, complete: number) => void): RestActivity {
  let complete = 0;
  let fill = false;
  let turn: {start: number; pour: boolean} | undefined;
  parts.forEach(part => { part.visible = false; });
  function hint() {
    if (turn) return turn.pour ? '모래를 쏟고 있어요' : '모래를 담고 있어요';
    if (complete === parts.length) return '일어나기';
    return fill ? '양동이 뒤집기' : '양동이에 모래 담기';
  }
  return {
    hint,
    progress: () => complete,
    update(_input, time) {
      if (!turn) return;
      const progress = Math.min(1, (time - turn.start) / .72);
      const rise = Math.sin(progress * Math.PI);
      bucket.position.set(-.36 + rise * .19, .11 + rise * .26, .48 - rise * .2);
      load.visible = turn.pour ? progress < .47 : progress > .44;
      bucket.rotation.z = rise * (turn.pour ? Math.PI : -.27);
      if (progress >= 1) {
        if (turn.pour) {
          const part = parts[complete++];
          part.visible = true;
          onBuild(part, complete);
          sound('sand-work', part.getWorldPosition(new THREE.Vector3()));
        }
        fill = !turn.pour;
        turn = undefined;
      }
    },
    act(time) {
      if (turn || complete >= parts.length) return;
      turn = {start: time, pour: fill};
      if (!fill) sound('sand-work', bucket.getWorldPosition(new THREE.Vector3()));
    },
    pose(time) {
      return {amount: turn ? Math.sin(Math.min(1, (time - turn.start) / .72) * Math.PI) : 0, pour: !!turn?.pour};
    },
    leave() {
      bucket.position.set(-.36, .11, .48);
      load.visible = false;
      bucket.rotation.z = 0;
      turn = undefined;
      fill = false;
    },
  };
}

export function boatActivity(boat: THREE.Group, sound: Sound) {
  const home = new THREE.Vector3(24.85, waterLevel + .08, -13.8);
  const homeYaw = Math.PI / 2;
  const anchor = new THREE.Object3D();
  anchor.position.set(.85, .33, 0);
  anchor.rotation.y = Math.PI / 2;
  boat.add(anchor);
  boat.position.copy(home);
  boat.rotation.y = homeYaw;
  let speed = 0;
  let steering = 0;
  let nextWake = 0;
  let wake: ((x: number, z: number, heading: number) => void) | undefined;
  const closeToPier = () => Math.hypot(boat.position.x - home.x, boat.position.z - home.z) < 1.35;
  const hullPoints = [[-2.68, 0], [-1.73, -.82], [-1.73, .82], [0, -1.02], [0, 1.02],
    [1.67, -.81], [1.67, .81], [2.70, 0]];
  function allowed(x: number, z: number, yaw: number) {
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    return hullPoints.every(([length, width]) => {
      const px = x + cos * length + sin * width;
      const pz = z - sin * length + cos * width;
      const atPier = Math.abs(px - pier.x) <= pier.width / 2 + .14 &&
        pz >= pier.end - .16 && pz <= pier.land + .16;
      return !atPier && px >= -33 && px <= 46 && pz >= -45 && waterLevel - terrainHeight(px, pz) > .63;
    });
  }
  function bob(time: number, reduced: boolean, swell: (x: number, z: number, time: number) => number) {
    boat.position.y = home.y + (reduced ? 0 : swell(boat.position.x, boat.position.z, time));
    boat.rotation.x = reduced ? 0 : Math.sin(time * 1.12 + boat.position.x) * .029;
    boat.rotation.z = reduced ? 0 : steering * speed * .037 + Math.sin(time * 1.55) * .025;
  }
  const activity: RestActivity = {
    anchor,
    hint: () => closeToPier() ? '하선하기' : '선착장으로 돌아가기',
    canLeave: closeToPier,
    update(input, time, dt) {
      speed = THREE.MathUtils.damp(speed, -input.z * (input.z > 0 ? 1.35 : 2.85), 2.9, dt);
      steering = THREE.MathUtils.damp(steering, input.x, 5, dt);
      const angle = boat.rotation.y - steering * dt * (speed < -.1 ? -.9 : .9);
      const x = boat.position.x + Math.cos(angle) * speed * dt;
      const z = boat.position.z - Math.sin(angle) * speed * dt;
      if (allowed(x, z, angle)) {
        boat.position.x = x;
        boat.position.z = z;
        boat.rotation.y = angle;
      } else if (allowed(boat.position.x, boat.position.z, angle)) {
        boat.rotation.y = angle;
        speed *= .85;
      } else speed *= .80;
      if (Math.abs(speed) > .48 && time > nextWake) {
        nextWake = time + .26;
        const sternX = boat.position.x - Math.cos(boat.rotation.y) * 2.22;
        const sternZ = boat.position.z + Math.sin(boat.rotation.y) * 2.22;
        wake?.(sternX, sternZ, Math.PI / 2 - boat.rotation.y);
        if (Math.floor(time * 5) % 2 === 0) sound('swim', boat.position);
      }
    },
    leave() {
      speed = steering = 0;
      boat.position.copy(home);
      boat.rotation.y = homeYaw;
    },
  };
  return {activity, bob, onWake(callback: typeof wake) { wake = callback; }};
}
