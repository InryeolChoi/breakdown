import {MathUtils} from 'three';

const gravity = 15.5;

// `windup` delays takeoff so a skinned character can bend its knees on the ground first.
// `takeoffSpeed` sets the jump: 6.1 m/s reaches 1.2 m (the built-in traveler's action jump);
// 3.94 m/s is a light hop of about 0.5 m with 0.51 s in the air.
// The built-in traveler keeps windup 0 and leaves the ground on the same frame as before.
export function createVerticalMotion(windup = 0, takeoffSpeed = 6.1) {
  let velocity = 0;
  let height = 0;
  let landing = 0;
  let crouching = 0;
  let flight = 0;
  let impact = 0;
  let swimming = false;
  let swimBlend = 0;
  let stroke = 0;

  return {
    get airborne() { return height > .003 || velocity !== 0; },
    get swimming() { return swimming; },
    /** 0→1 while the knees bend before takeoff, otherwise undefined. */
    get crouch() { return crouching > 0 ? 1 - crouching / windup : undefined; },
    /** Ballistic airtime predicted at takeoff on level ground; 0 when falling without a jump. */
    get flight() { return flight; },
    /** Downward speed at the last touchdown, m/s. */
    get impact() { return impact; },
    reset() { velocity = height = landing = swimBlend = stroke = crouching = flight = 0; swimming = false; },
    jump() {
      if (height > .003 || velocity !== 0 || swimming || crouching > 0) return;
      if (windup > 0) crouching = windup;
      else takeoff();
    },
    update({dt, time, y, ground, support, depth, waterLevel, speed, verticalLimit, allowFall}: {
      dt: number;
      time: number;
      y: number;
      ground: number;
      support: number;
      depth: number;
      waterLevel: number;
      speed: number;
      verticalLimit: (from: number, to: number) => number;
      allowFall: boolean;
    }) {
      const wasSwimming = swimming;
      if (crouching > 0) {
        crouching -= dt;
        if (swimming) crouching = 0;
        else if (crouching <= 0) { crouching = 0; takeoff(); }
      }
      const aboveBed = support > ground + .02;
      swimming = !aboveBed && depth >= (wasSwimming ? .83 : .95);
      const immersion = aboveBed ? 0 : MathUtils.smoothstep(depth, .66, 1.12);
      swimBlend = MathUtils.damp(swimBlend, immersion, 8, dt);
      stroke = MathUtils.damp(stroke, swimming ? Math.min(1, speed / 1.32) : 0, 6, dt);
      const floatY = waterLevel - MathUtils.lerp(1.00, .68, stroke) + Math.sin(time * 3.2) * .035;
      const supportedY = MathUtils.lerp(support, floatY, swimBlend);
      const falling = allowFall && depth < .065 && y - supportedY > .24;
      let positionY = supportedY;
      let landed = false;
      landing = Math.max(0, landing - dt * 6);
      if (height > .003 || velocity !== 0 || falling) {
        if (falling && velocity === 0 && height <= .003) flight = 0;
        const predicted = y + velocity * dt - .5 * gravity * dt * dt;
        const allowed = verticalLimit(y, predicted);
        positionY = Math.max(supportedY, allowed);
        height = positionY - supportedY;
        velocity = allowed < predicted ? 0 : velocity - gravity * dt;
        if (height <= .001 && velocity <= 0) {
          impact = -velocity;
          height = velocity = 0;
          landing = 1;
          landed = true;
        }
      }
      return {positionY, height, velocity, swimming, swimBlend, stroke, landing, landed, enteredSwim: swimming && !wasSwimming};
    },
  };

  function takeoff() {
    velocity = takeoffSpeed;
    flight = 2 * takeoffSpeed / gravity;
  }
}
