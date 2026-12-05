import * as THREE from 'three';
import {createCoastTraveler, type CoastOutfit} from './coast-traveler';
import type {CoastModelId, CoastTraveler, CoastTravelerFactory} from './quaternius-traveler';
import {ellipse, type Spot} from './model';
import {createBubbleArm} from './bubble-gesture';

// Visitors who walk a loop of stops, pause at each one facing a view, and answer when spoken to.
// Shared by every destination after Quy Nhon (whose guests are tied to the café shifts).
export type StrollerPlan = {
  name: string;
  model: CoastModelId;
  outfit?: CoastOutfit;
  height?: number;
  /** Stops as [x, z, facing]; the visitor walks between them in order and waits at each. */
  stops: [number, number, number][];
  lines: string[];
  /** Seconds to wait at a stop (default 4–7). */
  wait?: number;
  /** Walking speed in m/s (default 0.95). */
  pace?: number;
};

type Speech = {name: string; text: string; anchor: THREE.Object3D; endsAt: number};

export function createStrollers(scene: THREE.Scene, plans: StrollerPlan[], elevation: (x: number, z: number) => number,
  createTraveler?: CoastTravelerFactory) {
  let now = 0;
  let speech: Speech | undefined;
  const visitors = plans.map((plan, index) => {
    const holder = new THREE.Group();
    const [x, z, yaw] = plan.stops[0];
    holder.position.set(x, elevation(x, z), z);
    holder.rotation.y = yaw;
    scene.add(holder);
    (ellipse(holder, '#000000', .25, 0, .012, 0, 1, .05, .8, 10) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material = new THREE.MeshBasicMaterial({color: '#000000', transparent: true, opacity: .16, depthWrite: false});
    const outfit = plan.outfit ?? {};
    const traveler: CoastTraveler = createTraveler?.(holder, {...outfit, model: plan.model, height: plan.height ?? 1.66})
      ?? createCoastTraveler(holder, outfit);
    traveler.root.traverse(object => { if (object instanceof THREE.Mesh) object.castShadow = false; });
    traveler.idle(0);
    const spot: Spot = {id: `visitor-${index}`, label: `${plan.name}에게 말 걸기`, x, z, radius: 1.8, action: 'npc'};
    let stop = 0, waiting = 1 + index * .9, heading = yaw, gait = 0, spoken = -Infinity, line = 0, last = 0;
    return {
      spot,
      talk() {
        spoken = now;
        speech = {name: `NPC · ${plan.name}`, text: plan.lines[line % plan.lines.length], anchor: traveler.speechAnchor, endsAt: now + 6};
        line++;
      },
      update(time: number, player: THREE.Vector3) {
        const dt = Math.min(.05, time - last);
        last = time;
        const here = holder.position;
        const distance = Math.hypot(player.x - here.x, player.z - here.z);
        let stride = 0;
        let target = heading;
        if (time - spoken < 3.5 && distance < 3.4) {
          target = Math.atan2(player.x - here.x, player.z - here.z);
        } else if (waiting > 0) {
          waiting -= dt;
          target = plan.stops[stop][2];
        } else {
          const [nx, nz] = plan.stops[(stop + 1) % plan.stops.length];
          const dx = nx - here.x, dz = nz - here.z;
          const length = Math.hypot(dx, dz);
          if (length < .08) {
            stop = (stop + 1) % plan.stops.length;
            waiting = plan.wait ?? 4 + (index * 1.7 + stop * 1.3) % 3;
          } else if (distance > .85) {
            // Step aside for the player by simply waiting; the loop resumes once they pass.
            const step = Math.min(length, dt * (plan.pace ?? .95));
            here.x += dx / length * step;
            here.z += dz / length * step;
            here.y = elevation(here.x, here.z);
            target = Math.atan2(dx, dz);
            stride = dt > 0 ? step / dt : 0;
            gait += step / .79;
          }
        }
        heading += Math.atan2(Math.sin(target - heading), Math.cos(target - heading)) * Math.min(1, dt * 6);
        holder.rotation.y = heading;
        spot.x = here.x;
        spot.z = here.z;
        traveler.idle(time, time - spoken < 1.2 ? 1 : 0, gait % 1, stride);
      },
    };
  });
  return {
    spots: visitors.map(visitor => visitor.spot),
    talk(spot: Spot) { visitors.find(visitor => visitor.spot === spot)?.talk(); },
    speech() {
      if (speech && speech.endsAt < now) speech = undefined;
      return speech && {name: speech.name, text: speech.text, anchor: speech.anchor};
    },
    update(time: number, player: THREE.Vector3) {
      now = time;
      for (const visitor of visitors) visitor.update(time, player);
    },
  };
}

/**
 * A member of staff who stays behind a counter, greets, and hands over drinks through the engine's
 * shared serving sequence (`World.cafeService`).
 */
export function createServer(scene: THREE.Scene, {name, model, outfit, at, counter, lines, elevation, createTraveler, menu}: {
  name: string; model: CoastModelId; outfit?: CoastOutfit; at: [number, number, number]; counter: [number, number];
  lines: string[]; elevation: (x: number, z: number) => number; createTraveler?: CoastTravelerFactory;
  menu: Spot['menu'];
}) {
  const holder = new THREE.Group();
  holder.position.set(at[0], elevation(at[0], at[1]), at[1]);
  holder.rotation.y = at[2];
  scene.add(holder);
  const traveler: CoastTraveler = createTraveler?.(holder, {...outfit, model, height: 1.64}) ?? createCoastTraveler(holder, outfit ?? {});
  traveler.idle(0);
  const arm = createBubbleArm(traveler.root, traveler.root, 'L');
  const grip = new THREE.Vector3(.13, 1.02, .38), hand = new THREE.Vector3();
  let holding = false, now = 0, line = 0;
  const spot: Spot = {id: 'bar', label: `${name}에게 음료 주문하기`, x: counter[0], z: counter[1], radius: 2.1, action: 'cafe', menu};
  return {
    spot,
    service: {
      counter,
      hold(active: boolean) { holding = active; },
      offer(amount: number, result: THREE.Vector3) {
        traveler.idle(now);
        arm?.reach(grip, amount, hand);
        traveler.root.localToWorld(result.copy(hand));
      },
    },
    talk() { spot.feedback = `${name} · ${lines[line++ % lines.length]}`; },
    update(time: number) {
      now = time;
      if (!holding) traveler.idle(time);
    },
  };
}
