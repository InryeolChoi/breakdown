import {
  AnimationMixer, Box3, Euler, Group, LoopOnce, MathUtils, Mesh, MeshStandardMaterial, Object3D, Quaternion, SkinnedMesh, Vector3,
  type AnimationAction,
} from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import type {CoastOutfit, CoastPose, createCoastTraveler} from './coast-traveler';
import {creaseFor, smoothNormals, surfaceFor} from './character-shading.ts';

export type CoastTraveler = ReturnType<typeof createCoastTraveler> & {
  asset?: string;
  animation?: () => string;
  updateRest?: (dt: number) => void;
  effector?: (out: Vector3) => Vector3 | undefined;
};
export const coastModelIds = ['beach', 'casual', 'formal'] as const;
export type CoastModelId = typeof coastModelIds[number];
export type CoastTravelerFactory = (parent: Object3D, outfit?: CoastOutfit & {
  model?: CoastModelId;
  height?: number;
}) => CoastTraveler;

const clipNames = ['Idle_Neutral', 'Walk', 'Run', 'Wave', 'jump', 'fall', 'land', 'sit', 'lie', 'swim', 'tread'];
// Ground speed of the planted foot in each in-place clip, in unscaled model metres per second.
// The men's and women's rigs have different strides; tests/coast-characters.test.mjs re-measures these.
export const nativeGait: Record<CoastModelId, {walk: number; run: number}> = {
  beach: {walk: 1.36, run: 3.16},
  casual: {walk: 1.06, run: 2.47},
  formal: {walk: 1.06, run: 2.47},
};

export function isCoastModel(value: string | null | undefined): value is CoastModelId {
  return coastModelIds.includes(value as CoastModelId);
}

// `player` picks the model used when the caller does not name one (the player's own traveler).
// `shading: 'original'` keeps the authored faceted normals and materials for side-by-side comparison.
export async function loadCoastCharacters(player: CoastModelId = 'beach',
  shading: 'smooth' | 'original' = 'smooth'): Promise<CoastTravelerFactory> {
  const loader = new GLTFLoader();
  const models = await Promise.all(coastModelIds.map(async id => {
    const gltf = await loader.loadAsync(`/travel/quy-nhon/characters/${id}.glb`);
    if (shading === 'smooth') soften(gltf.scene);
    const height = new Box3().setFromObject(gltf.scene, true).getSize(new Vector3()).y;
    return [id, {gltf, height}] as const;
  }));
  const templates = new Map(models);
  return (parent, outfit) => {
    const id = outfit?.model ?? player;
    const {gltf, height} = templates.get(id)!;
    return createTraveler(parent, gltf, id, (outfit?.height ?? 1.68) / height, outfit);
  };
}

// Runs once per template; instances share the geometry, and clone the material before recolouring.
export function soften(scene: Object3D) {
  const materials = new Set<MeshStandardMaterial>();
  scene.traverse(object => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return;
    const crease = creaseFor(object.material.name);
    if (crease !== undefined) smoothNormals(object.geometry, crease);
    materials.add(object.material);
  });
  materials.forEach(material => Object.assign(material, surfaceFor(material.name)));
}

function createTraveler(parent: Object3D, gltf: GLTF, id: CoastModelId, scale: number, outfit?: CoastOutfit): CoastTraveler {
  const gait = nativeGait[id];
  const root = new Group();
  const model = clone(gltf.scene);
  model.scale.setScalar(scale);
  root.add(model);
  parent.add(root);

  // The three outfits share the same named joints. Swap only compatible skinned
  // parts; stature scales the instance, while per-instance colours own their materials.
  const owned = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  const colours: Record<string, string | undefined> = {
    Skin: outfit?.skin, Hair: outfit?.hair, Hair_Blond: outfit?.hair,
    Orange: outfit?.shorts, Red_Dark: outfit?.shorts,
    LimeGreen: outfit?.shirt, White: id === 'casual' ? outfit?.shirt : undefined,
  };
  model.traverse(object => {
    if (!(object instanceof Mesh)) return;
    object.castShadow = true;
    if (!(object.material instanceof MeshStandardMaterial)) return;
    const value = colours[object.material.name];
    if (!value) return;
    let material = owned.get(object.material);
    if (!material) {
      material = object.material.clone();
      material.color.set(value);
      owned.set(object.material, material);
    }
    object.material = material;
  });
  const head = model.getObjectByName('Head')!;
  const speechAnchor = new Object3D();
  head.add(speechAnchor);
  model.updateWorldMatrix(true, true);
  // The armature has a scaled local basis. Measure anchor height in world units.
  const headPoint = head.getWorldPosition(new Vector3());
  headPoint.y += .31 * scale;
  speechAnchor.position.copy(head.worldToLocal(headPoint));

  const mixer = new AnimationMixer(model);
  const actions = new Map<string, AnimationAction>();
  for (const name of clipNames) {
    const clip = gltf.animations.find(item => item.name === name);
    if (!clip) throw new Error(`Quaternius ${id}: ${name}`);
    actions.set(name, mixer.clipAction(clip));
  }
  let current = 'Idle_Neutral';
  let active = actions.get(current)!.play();
  let lastTime = 0;
  let ground = 0;
  let layered = false;
  const wrist = model.getObjectByName('WristR')!;
  const upperArm = model.getObjectByName('UpperArmR')!;
  const armBase = new Quaternion(), wristBase = new Quaternion();
  const adjustment = new Quaternion();
  const angle = new Euler();

  function clearGesture() {
    if (!layered) return;
    upperArm.quaternion.copy(armBase);
    wrist.quaternion.copy(wristBase);
    layered = false;
  }

  // Light hop. The library's Jump_* clips are action jumps (one knee pulled up, arms flung wide), and
  // their arms come out of retargeting bent at the wrist because the source rest pose is a T-pose.
  // The hop keeps the model's own Idle/Walk/Run and bends the legs with two-bone IK: the pelvis
  // drops by a distance in metres while each ankle stays on its foot. This rig parents the feet to
  // Root, so the clip's foot placement holds them planted (or lifts them for the tuck in the air).
  let hop: 'none' | 'crouch' | 'air' | 'land' = 'none';
  let hopAge = 0, drop = 0, lift = 0, landDrop = 0, landRelease = .45, swing = 0;

  const pelvis = model.getObjectByName('Body')!;
  const legs = (['L', 'R'] as const).map(side => {
    const thigh = model.getObjectByName(`UpperLeg${side}`)!;
    const shin = model.getObjectByName(`LowerLeg${side}`)!;
    const foot = model.getObjectByName(`Foot${side}`)!;
    // Where the ankle sits in the shin's frame at rest; the foot is not the shin's child.
    model.updateMatrixWorld(true);
    const ankle = shin.worldToLocal(foot.getWorldPosition(new Vector3()));
    return {thigh, shin, foot, ankle, thighClip: new Quaternion(), shinClip: new Quaternion(), footClip: new Vector3()};
  });
  const pelvisClip = {position: new Vector3(), quaternion: new Quaternion()};
  const upperArms = ['UpperArmL', 'UpperArmR'].map(name => model.getObjectByName(name)!);
  const lowerArms = ['LowerArmL', 'LowerArmR'].map(name => model.getObjectByName(name)!);
  const wrists = ['WristL', 'WristR'].map(name => model.getObjectByName(name)!);
  const spine = ['Abdomen', 'Chest'].map(name => model.getObjectByName(name)!);
  const armClip = upperArms.map(() => new Quaternion());
  const elbowClip = lowerArms.map(() => new Quaternion());
  const spineClip = spine.map(() => new Quaternion());
  // Which side of the body each arm and leg is on: +1 on the model's +X side, -1 on the other.
  model.updateMatrixWorld(true);
  const sideOf = (bone: Object3D) => Math.sign(model.worldToLocal(bone.getWorldPosition(new Vector3())).x) || 1;
  const armSides = upperArms.map(sideOf), legSides = legs.map(leg => sideOf(leg.foot));
  let posed = false;
  const side = new Vector3(), forward = new Vector3(), up = new Vector3(0, 1, 0);
  const turn = new Quaternion(), parentTurn = new Quaternion(), boneTurn = new Quaternion();
  const hip = new Vector3(), knee = new Vector3(), ankle = new Vector3(), goal = new Vector3();
  const u = new Vector3(), v = new Vector3(), axis = new Vector3(), point = new Vector3();

  // The mixer skips writing a bone whose mixed value has not changed since its last write, so the
  // clip pose is put back before every mixer update instead of compounding the adjustments.
  function restoreClipPose() {
    if (!posed) return;
    pelvis.position.copy(pelvisClip.position);
    pelvis.quaternion.copy(pelvisClip.quaternion);
    for (const leg of legs) {
      leg.thigh.quaternion.copy(leg.thighClip);
      leg.shin.quaternion.copy(leg.shinClip);
      leg.foot.position.copy(leg.footClip);
    }
    upperArms.forEach((arm, i) => arm.quaternion.copy(armClip[i]));
    lowerArms.forEach((arm, i) => arm.quaternion.copy(elbowClip[i]));
    spine.forEach((bone, i) => bone.quaternion.copy(spineClip[i]));
    posed = false;
  }

  // Applies a world-space rotation to a bone, expressed in its parent's frame.
  function rotateWorld(bone: Object3D, rotation: Quaternion) {
    bone.parent!.getWorldQuaternion(parentTurn);
    bone.getWorldQuaternion(boneTurn);
    bone.quaternion.copy(parentTurn.invert().multiply(rotation).multiply(boneTurn));
  }

  // Adjustments layered over the playing clip, all in the traveler's own frame. Angles in radians:
  // lean tips the spine forward, tilt drops it toward the +X side, twist turns the chest toward +X.
  // One arm can be posed: back swings it behind the vertical (negative = forward), measured in the
  // world so a forward lean does not carry the hand back with the chest; out raises it to the
  // side, around sweeps a raised arm backward (negative = across the front), elbow bends the forearm.
  // One foot can be moved forward and up in metres for a kick; the knees follow by IK.
  type Shape = {
    drop: number; lift: number; swing: number; lean: number; tilt: number; twist: number;
    arm?: {index: number; back: number; out: number; around: number; elbow: number};
    kick?: {index: number; forward: number; up: number};
  };
  const shape: Shape = {drop: 0, lift: 0, swing: 0, lean: 0, tilt: 0, twist: 0};
  const small = (value: number) => Math.abs(value) < .002;

  function shapeBody({drop: pelvisDrop, lift: footLift, swing: armSwing, lean, tilt, twist, arm, kick}: Shape) {
    if (small(pelvisDrop) && small(footLift) && small(armSwing) && small(lean) && small(tilt) && small(twist) && !arm && !kick) return;
    pelvisClip.position.copy(pelvis.position);
    pelvisClip.quaternion.copy(pelvis.quaternion);
    for (const leg of legs) {
      leg.thighClip.copy(leg.thigh.quaternion);
      leg.shinClip.copy(leg.shin.quaternion);
      leg.footClip.copy(leg.foot.position);
    }
    upperArms.forEach((bone, i) => armClip[i].copy(bone.quaternion));
    lowerArms.forEach((bone, i) => elbowClip[i].copy(bone.quaternion));
    spine.forEach((bone, i) => spineClip[i].copy(bone.quaternion));
    posed = true;
    model.updateMatrixWorld(true);
    side.setFromMatrixColumn(root.matrixWorld, 0).normalize();
    forward.setFromMatrixColumn(root.matrixWorld, 2).normalize();

    // Pelvis: down by the drop, with a slight forward lean as the knees bend.
    pelvis.getWorldPosition(point).y -= pelvisDrop;
    pelvis.position.copy(pelvis.parent!.worldToLocal(point));
    rotateWorld(pelvis, turn.setFromAxisAngle(side, pelvisDrop * .9));
    // Feet: lifted in the air so the knees fold, or one carried forward for a kick.
    legs.forEach((leg, i) => {
      leg.foot.getWorldPosition(point).y += footLift;
      if (kick?.index === i) point.addScaledVector(forward, kick.forward).y += kick.up;
      leg.foot.position.copy(leg.foot.parent!.worldToLocal(point));
    });
    model.updateMatrixWorld(true);

    for (const leg of legs) {
      leg.thigh.getWorldPosition(hip);
      leg.shin.getWorldPosition(knee);
      leg.shin.localToWorld(ankle.copy(leg.ankle));
      leg.foot.getWorldPosition(goal);
      const thighLength = hip.distanceTo(knee), shinLength = knee.distanceTo(ankle);
      const reach = MathUtils.clamp(hip.distanceTo(goal), Math.abs(thighLength - shinLength) + .01, thighLength + shinLength - .001);
      // Knee: law of cosines gives the inner angle the reach needs.
      u.subVectors(hip, knee);
      v.subVectors(ankle, knee);
      const current = u.angleTo(v);
      const wanted = Math.acos(MathUtils.clamp(
        (thighLength ** 2 + shinLength ** 2 - reach ** 2) / (2 * thighLength * shinLength), -1, 1));
      axis.crossVectors(u, v);
      if (axis.lengthSq() < 1e-8) axis.copy(side).negate();
      rotateWorld(leg.shin, turn.setFromAxisAngle(axis.normalize(), wanted - current));
      leg.thigh.updateMatrixWorld(true);
      // Hip: swing the whole leg so the ankle lands on the foot.
      leg.shin.localToWorld(ankle.copy(leg.ankle));
      rotateWorld(leg.thigh, turn.setFromUnitVectors(u.subVectors(ankle, hip).normalize(), v.subVectors(goal, hip).normalize()));
      leg.thigh.updateMatrixWorld(true);
    }

    // Spine: lean, tilt and twist shared between the abdomen and chest so the back curves.
    if (!small(lean) || !small(tilt) || !small(twist)) for (const bone of spine) {
      rotateWorld(bone, turn.setFromAxisAngle(side, lean / 2));
      rotateWorld(bone, turn.setFromAxisAngle(forward, -tilt / 2));
      rotateWorld(bone, turn.setFromAxisAngle(up, twist / 2));
      bone.updateMatrixWorld(true);
    }

    // Arms swing about the traveler's own left-right axis; the model faces +Z, so a negative turn
    // brings the hands forward.
    if (!small(armSwing)) upperArms.forEach((bone, i) => { if (arm?.index !== i) rotateWorld(bone, turn.setFromAxisAngle(side, -armSwing)); });
    if (arm) {
      const bone = upperArms[arm.index], sign = armSides[arm.index];
      rotateWorld(bone, turn.setFromAxisAngle(side, arm.back - lean - pelvisDrop * .9));
      rotateWorld(bone, turn.setFromAxisAngle(forward, sign * arm.out));
      rotateWorld(bone, turn.setFromAxisAngle(up, sign * arm.around));
      bone.updateMatrixWorld(true);
      // Elbow: the forearm folds toward the front of the upper arm.
      bone.getWorldPosition(u);
      lowerArms[arm.index].getWorldPosition(v);
      axis.crossVectors(v.sub(u), forward);
      if (axis.lengthSq() > 1e-8) rotateWorld(lowerArms[arm.index], turn.setFromAxisAngle(axis.normalize(), arm.elbow));
    }
  }

  // Splash in the shallows by kicking, deeper by scooping with a flat hand; a stone goes sidearm.
  // Each returns the limb that meets the water or lets go of the stone, for the engine's effects.
  let reaching: {kind: 'hand' | 'foot'; index: number} | undefined;
  const splashSeconds = .8, throwSeconds = 1;
  function gesture(p: CoastPose) {
    reaching = undefined;
    const splashAge = p.splashAge ?? Infinity, throwAge = p.throwAge ?? Infinity;
    const swimming = MathUtils.smoothstep(p.swim, .53, .94);
    if (splashAge < splashSeconds && swimming < .5 && (p.waterDepth ?? 1) < .34) {
      const index = legSides.indexOf(p.splashSide > 0 ? 1 : -1);
      const back = MathUtils.smoothstep(splashAge, 0, .16) * (1 - MathUtils.smoothstep(splashAge, .16, .3));
      const kick = MathUtils.smoothstep(splashAge, .16, .3) * (1 - MathUtils.smoothstep(splashAge, .38, .72));
      shape.kick = {index: Math.max(0, index), forward: -.16 * back + .42 * kick, up: .05 * back + .26 * kick};
      shape.lean -= .1 * kick;
      shape.swing += .3 * kick;
      reaching = {kind: 'foot', index: Math.max(0, index)};
    } else if (splashAge < splashSeconds) {
      const index = Math.max(0, armSides.indexOf(p.splashSide > 0 ? 1 : -1)), sign = armSides[index];
      const wind = MathUtils.smoothstep(splashAge, 0, .2), through = MathUtils.smoothstep(splashAge, .2, .36);
      const settle = 1 - MathUtils.smoothstep(splashAge, .36, splashSeconds), dry = 1 - swimming;
      shape.lean += (.6 * wind - .25 * through) * settle * dry;
      shape.drop += .14 * wind * settle * dry;
      shape.twist += sign * (.28 * wind - .5 * through) * settle;
      shape.arm = {index, back: (.45 * wind - 1.45 * through) * settle, out: .14 * wind * settle, around: 0,
        elbow: (.35 * wind - .25 * through) * settle};
      reaching = {kind: 'hand', index};
    } else if (throwAge < throwSeconds) {
      const index = 1, sign = armSides[index];
      const wind = MathUtils.smoothstep(throwAge, 0, .36), whip = MathUtils.smoothstep(throwAge, .36, .52);
      const settle = 1 - MathUtils.smoothstep(throwAge, .6, throwSeconds);
      shape.drop += .13 * wind * settle;
      shape.lean += .22 * wind * settle;
      shape.tilt += sign * .22 * wind * (1 - .5 * whip) * settle;
      shape.twist += sign * (.55 * wind - 1.0 * whip) * settle;
      shape.arm = {index, back: 0, out: 1.15 * wind * settle, around: (.9 * wind - 1.9 * whip) * settle,
        elbow: (.7 * wind - .6 * whip) * settle};
      reaching = {kind: 'hand', index};
    }
  }

  function hopUpdate(p: CoastPose, dt: number, moving: boolean) {
    hopAge += dt;
    if (p.swim > .55) {
      hop = 'none';
    } else if (p.crouch !== undefined) {
      if (hop !== 'crouch') hopAge = 0;
      hop = 'crouch';
    } else if (p.airborne) {
      if (hop !== 'air') hopAge = 0;
      hop = 'air';
    } else if (p.landed) {
      hop = 'land';
      hopAge = 0;
      // About 12 cm of knee bend after the full hop, less after a small drop or while walking on.
      landDrop = MathUtils.clamp((p.impact ?? 0) * .03, .04, .13) * (moving ? .6 : 1);
      landRelease = moving ? .3 : .45;
    } else if (hop !== 'land' || hopAge > landRelease + .05) {
      hop = 'none';
    }
    // Tuck follows the physics: knees fold most at the apex and reach down again while falling.
    const apex = 1 - Math.min(1, Math.abs(p.verticalSpeed ?? 0) / 3.94);
    let dropTarget = 0, liftTarget = 0, arms = 0;
    if (hop === 'crouch') {
      const c = MathUtils.smoothstep(p.crouch!, 0, 1);
      dropTarget = (moving ? .06 : .1) * c;
      arms = -.28 * c;
    } else if (hop === 'air') {
      liftTarget = .04 + .09 * apex;
      arms = .34 * (1 - MathUtils.smoothstep(hopAge, .05, .45)) + .1;
    } else if (hop === 'land') {
      dropTarget = landDrop * MathUtils.smoothstep(hopAge, 0, .06) * (1 - MathUtils.smoothstep(hopAge, .12, landRelease));
      arms = .16 * (1 - MathUtils.smoothstep(hopAge, .1, landRelease));
    }
    // The crouch and landing follow their own curves; leaving the ground and settling ease out.
    drop = hop === 'crouch' || hop === 'land' ? dropTarget : MathUtils.damp(drop, dropTarget, 14, dt);
    lift = MathUtils.damp(lift, liftTarget, 16, dt);
    swing = hop === 'crouch' ? arms : MathUtils.damp(swing, arms, 12, dt);
    Object.assign(shape, {drop, lift, swing: moving ? swing * .4 : swing, lean: 0, tilt: 0, twist: 0, arm: undefined, kick: undefined});
  }

  function play(name: string, delta: number, speed = 1, fade = .18) {
    clearGesture();
    restoreClipPose();
    if (name !== current) {
      const next = actions.get(name)!;
      next.reset().setEffectiveWeight(1);
      if (name === 'jump' || name === 'land' || name === 'Wave' || name === 'lie') {
        next.setLoop(LoopOnce, 1);
        next.clampWhenFinished = true;
      }
      if (delta > 0 && current !== 'lie') next.crossFadeFrom(active, fade, false);
      else active.stop();
      active = next.play();
      current = name;
    }
    active.setEffectiveTimeScale(speed);
    mixer.update(delta);
  }

  function locomotion(p: CoastPose, speed: number): [string, number] {
    if (p.running > .45 && speed > 2.15) return ['Run', MathUtils.clamp(speed / (gait.run * scale), .7, 1.65)];
    if (speed > .16) return ['Walk', MathUtils.clamp(speed / (gait.walk * scale), .55, 1.95)];
    return ['Idle_Neutral', 1];
  }

  function pose(p: CoastPose) {
    const dt = MathUtils.clamp(p.time - lastTime, 0, .05);
    lastTime = p.time;
    const speed = p.speed ?? p.stride;
    const [move, moveRate] = locomotion(p, speed);
    let name = move;
    if (p.swim > .55) play(name = p.stroke > .27 ? 'swim' : 'tread', dt);
    // In the air a moving traveler keeps its stride but slows the cycle, so the legs hold a step
    // instead of running on nothing; a standing hop keeps the idle body.
    else play(move, dt, p.airborne && move !== 'Idle_Neutral' ? moveRate * .35 : moveRate);
    hopUpdate(p, dt, speed > .16);
    gesture(p);
    shapeBody(shape);

    const footLift = !p.airborne && (name === 'Walk' || name === 'Run') ? (
      p.groundOffset(-.12, .12) + p.groundOffset(.12, -.12)) / 2 : 0;
    ground = MathUtils.damp(ground, footLift, 12, dt);
    const immersion = MathUtils.smoothstep(p.swim, .53, .94);
    model.position.set(0, ground + immersion * MathUtils.lerp(.82, .89, p.stroke), 0);
    model.rotation.set(0, 0, 0);
  }

  function positionRest(kind: 'lie' | 'sit') {
    const sitY = id === 'beach' ? -.375 : -.48;
    model.position.set(0, kind === 'sit' ? sitY * scale : (id === 'beach' ? .18 : .13) * scale,
      kind === 'sit' ? .235 * scale : .13 * scale);
    model.rotation.set(0, 0, 0);
  }

  function rest(kind: 'lie' | 'sit') {
    hop = 'none';
    drop = lift = swing = 0;
    positionRest(kind);
    play(kind, 0);
  }

  return {
    root, speechAnchor, pose, rest, asset: id,
    /** World position of the hand or foot doing the current splash or throw, if any. */
    effector(out: Vector3) {
      if (!reaching) return undefined;
      root.updateWorldMatrix(true, true);
      if (reaching.kind === 'foot') return legs[reaching.index].foot.getWorldPosition(out);
      // A little past the wrist, at the middle of the hand.
      wrists[reaching.index].getWorldPosition(out);
      return out.add(lowerArms[reaching.index].getWorldPosition(point).sub(out).normalize().multiplyScalar(-.08));
    },
    animation: () => hop === 'crouch' || hop === 'air' ? 'jump' : hop === 'land' ? 'land' : current,
    idle(time, greeting = 0, phase = 0, stride = 0) {
      if (greeting > .2 && stride === 0) {
        const dt = MathUtils.clamp(time - lastTime, 0, .05);
        lastTime = time;
        play('Wave', dt);
        return;
      }
      pose({time, phase, cycle: .79, stride, speed: stride, running: 0, swim: 0, stroke: 0, jump: 0,
        landing: 0, splash: 0, splashSide: 1, throwMotion: 0, groundOffset: () => 0});
    },
    updateRest(dt) {
      if (current === 'sit' || current === 'lie') {
        play(current, dt);
      }
    },
    work(amount, pour) {
      clearGesture();
      armBase.copy(upperArm.quaternion);
      wristBase.copy(wrist.quaternion);
      upperArm.quaternion.multiply(adjustment.setFromEuler(angle.set((pour ? .72 : .46) * amount, 0, -.32 * amount)));
      wrist.quaternion.multiply(adjustment.setFromEuler(angle.set(.7 * amount, 0, 0)));
      layered = true;
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      const skeletons = new Set<SkinnedMesh['skeleton']>();
      model.traverse(object => { if (object instanceof SkinnedMesh) skeletons.add(object.skeleton); });
      skeletons.forEach(skeleton => skeleton.dispose());
      owned.forEach(material => material.dispose());
      root.removeFromParent();
    },
  };
}
