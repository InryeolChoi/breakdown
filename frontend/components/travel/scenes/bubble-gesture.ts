import {Object3D, Quaternion, Vector3} from 'three';

export function createBubbleArm(avatar: Object3D, body: Object3D, side: 'L' | 'R' = 'R') {
  const hand = avatar.getObjectByName(`hand_${side}`) ?? avatar.getObjectByName(`Wrist${side}`);
  const elbow = avatar.getObjectByName(`forearm_${side}`) ?? avatar.getObjectByName(`LowerArm${side}`);
  const shoulder = avatar.getObjectByName(`upperarm_${side}`) ?? avatar.getObjectByName(`UpperArm${side}`);
  if (!hand || !elbow || !shoulder) return;

  const joints = [elbow, shoulder];
  const basePose = joints.map(joint => joint.quaternion.clone());
  const target = new Vector3();
  const pivot = new Vector3();
  const from = new Vector3();
  const to = new Vector3();
  const parentRotation = new Quaternion();
  const rotation = new Quaternion();
  let posed = false;

  return {
    reset() {
      if (!posed) return;
      joints.forEach((joint, i) => joint.quaternion.copy(basePose[i]));
      posed = false;
    },
    reach(grip: Vector3, amount: number, result: Vector3) {
      hand.getWorldPosition(target);
      target.lerp(body.localToWorld(to.copy(grip)), amount);
      joints.forEach((joint, i) => basePose[i].copy(joint.quaternion));
      // Aim the forearm and upper arm in turn, keeping their original lengths.
      for (let pass = 0; pass < 5; pass++) {
        for (const joint of joints) {
          joint.getWorldPosition(pivot);
          hand.getWorldPosition(from).sub(pivot);
          to.copy(target).sub(pivot);
          if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) continue;
          joint.parent!.getWorldQuaternion(parentRotation).invert();
          from.applyQuaternion(parentRotation).normalize();
          to.applyQuaternion(parentRotation).normalize();
          joint.quaternion.premultiply(rotation.setFromUnitVectors(from, to));
        }
      }
      posed = true;
      body.worldToLocal(hand.getWorldPosition(result));
    },
  };
}
