import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

export type CoastPose = {
  speed?: number;
  verticalSpeed?: number;
  time: number;
  phase: number;
  cycle: number;
  stride: number;
  running: number;
  swim: number;
  stroke: number;
  jump: number;
  landing: number;
  /** Skinned travelers only: physics events that drive the jump clips. */
  crouch?: number;
  airborne?: boolean;
  flight?: number;
  landed?: boolean;
  impact?: number;
  splash: number;
  splashSide: number;
  throwMotion: number;
  /** Skinned travelers only: seconds since the splash or stone throw started, and the water depth. */
  splashAge?: number;
  throwAge?: number;
  waterDepth?: number;
  groundOffset(side: number, forward: number): number;
};

const defaultPalette = {
  skin: '#c8845b', shirt: '#ffefce', stripe: '#ea8868', shorts: '#387879',
  hat: '#dfb36c', band: '#22676a', hair: '#47312b', soles: '#634a39',
};

export type CoastOutfit = Partial<typeof defaultPalette> & {
  showHat?: boolean;
  showBag?: boolean;
  hairStyle?: 'crop' | 'bob' | 'pony' | 'bun';
  clothes?: 'daywear' | 'rashguard' | 'one-piece' | 'two-piece';
  silhouette?: 'slim' | 'standard';
};

export function createCoastTraveler(parent: THREE.Object3D, outfit?: CoastOutfit) {
  const palette = {...defaultPalette, ...outfit};
  const root = new THREE.Group();
  parent.add(root);
  const rig = new THREE.Group();
  root.add(rig);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  function mesh(group: THREE.Object3D, geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number) {
    let material = materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({color, roughness: .88});
      materials.set(color, material);
    }
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    part.castShadow = true;
    group.add(part);
    return part;
  }
  function soft(group: THREE.Object3D, color: string, w: number, h: number, d: number, x = 0, y = 0, z = 0) {
    return mesh(group, new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * .34), color, x, y, z);
  }
  function oval(group: THREE.Object3D, color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    const part = mesh(group, new THREE.SphereGeometry(1, 12, 8), color, x, y, z);
    part.scale.set(w, h, d);
    return part;
  }
  const hips = new THREE.Group();
  rig.add(hips);
  const slim = outfit?.silhouette === 'slim';
  const clothes = outfit?.clothes ?? 'daywear';
  const swimsuit = clothes === 'one-piece' || clothes === 'two-piece';
  const bareFeet = clothes !== 'daywear';
  const twoPiece = clothes === 'two-piece';
  soft(hips, swimsuit ? palette.shirt : palette.shorts, .43, swimsuit ? .15 : .21, .29, 0, .02);
  soft(hips, twoPiece ? palette.skin : palette.shirt, slim ? .42 : .47, .42, .30, 0, .245);
  if (twoPiece) {
    soft(hips, palette.shirt, .419, .153, .319, 0, .335, .015);
    soft(hips, palette.shirt, .425, .062, .311, 0, .077, 0);
  }
  for (const side of [-1, 1]) {
    if (swimsuit) {
      soft(hips, palette.shirt, .031, .12, .055, side * .121, .43, .105);
    } else {
      const trimWidth = clothes === 'rashguard' ? .054 : .024;
      soft(hips, palette.stripe, trimWidth, .29, .017, side * .128, .235, .15);
      soft(hips, palette.stripe, trimWidth, .29, .017, side * .128, .235, -.15);
    }
  }
  soft(hips, palette.skin, .17, .16, .16, 0, .46);

  const head = new THREE.Group();
  const speechAnchor = new THREE.Object3D();
  speechAnchor.position.y = .37;
  head.add(speechAnchor);
  head.position.y = .64;
  hips.add(head);
  oval(head, palette.hair, 0, .022, -.047, .218, .23, .197);
  oval(head, palette.skin, 0, -.022, .038, .196, .209, .175);
  if (outfit?.hairStyle === 'bob') {
    for (const side of [-1, 1]) oval(head, palette.hair, side * .171, -.105, -.044, .071, .17, .155);
  } else if (outfit?.hairStyle === 'pony') {
    const pony = oval(head, palette.hair, .035, -.08, -.196, .09, .21, .095);
    pony.rotation.x = .32;
    oval(head, palette.band, .035, .067, -.208, .071, .026, .066);
  } else if (outfit?.hairStyle === 'bun') {
    oval(head, palette.hair, .045, .218, -.091, .10, .09, .102);
  }
  for (const side of [-1, 1]) {
    oval(head, palette.skin, side * .187, -.03, .025, .039, .057, .042);
    oval(head, '#3a2d31', side * .073, .009, .199, .017, .024, .009);
    oval(head, palette.hair, side * .072, .051, .194, .026, .009, .008).rotation.z = side * -.12;
    oval(head, '#d98a70', side * .132, -.056, .176, .038, .022, .012);
  }
  oval(head, '#a95b4e', 0, -.088, .199, .029, .012, .012);
  const hat = new THREE.Group();
  hat.visible = outfit?.showHat !== false;
  hat.rotation.z = -.12;
  hat.position.set(0, .16, 0);
  head.add(hat);
  mesh(hat, new THREE.CylinderGeometry(.29, .325, .043, 20), palette.hat, 0, 0, 0);
  mesh(hat, new THREE.CylinderGeometry(.17, .208, .128, 14), palette.hat, 0, .073, 0);
  mesh(hat, new THREE.CylinderGeometry(.197, .209, .032, 14), palette.band, 0, .031, 0);
  if (outfit?.showBag !== false) {
    soft(hips, '#d98755', .25, .24, .12, 0, .21, -.18);
    soft(hips, '#f3bb75', .19, .085, .04, 0, .235, -.245);
  }

  const arms = [-1, 1].map(side => {
    const sleeve = new THREE.Group();
    sleeve.name = side < 0 ? 'upperarm_R' : 'upperarm_L';
    hips.add(sleeve);
    sleeve.position.set(side * (slim ? .207 : .222), .345, .005);
    soft(sleeve, swimsuit ? palette.skin : palette.shirt, .154, .148, .161, 0, -.045);
    soft(sleeve, palette.skin, .108, .155, .112, 0, -.126);
    const elbow = new THREE.Group();
    elbow.name = side < 0 ? 'forearm_R' : 'forearm_L';
    elbow.position.y = -.193;
    sleeve.add(elbow);
    soft(elbow, palette.skin, .103, .173, .106, 0, -.067);
    const hand = new THREE.Group();
    hand.name = side < 0 ? 'hand_R' : 'hand_L';
    hand.position.y = -.158;
    elbow.add(hand);
    oval(hand, palette.skin, 0, -.018, .009, .052, .066, .044);
    return {sleeve, elbow};
  });

  const thighLength = .32, shinLength = .34;
  const legs = [-1, 1].map(side => {
    const thigh = new THREE.Group();
    thigh.position.x = side * .123;
    hips.add(thigh);
    soft(thigh, swimsuit ? palette.skin : palette.shorts, .208, .295, .225, 0, -.105);
    soft(thigh, palette.skin, .105, .13, .106, 0, -.272);
    const knee = new THREE.Group();
    thigh.add(knee);
    knee.position.y = -thighLength;
    soft(knee, palette.skin, .105, .324, .111, 0, -.143);
    const foot = new THREE.Group();
    knee.add(foot);
    foot.position.y = -shinLength;
    soft(foot, bareFeet ? palette.skin : palette.soles, .154, .052, .25, 0, -.052, .043);
    soft(foot, palette.skin, .127, .082, .21, 0, -.009, .052);
    if (!bareFeet) soft(foot, palette.band, .135, .028, .065, 0, .032, .079);
    return {side, thigh, knee, foot};
  });

  function pose(p: CoastPose) {
    const breathing = Math.sin(p.time * 2.3);
    const gait = p.phase * Math.PI * 2;
    hips.position.y = .67 + breathing * .009 * (1 - p.stride) +
      Math.abs(Math.sin(gait)) * .024 * p.stride - p.landing * .13;
    rig.rotation.x = THREE.MathUtils.lerp(p.running * .13 - p.jump * .13, .78 + p.stroke * .56, p.swim);
    rig.position.y = p.swim * .50;
    rig.position.z = -p.swim * .25;
    hips.rotation.y = Math.sin(gait) * .073 * p.stride * (1 - p.swim);
    head.rotation.x = -rig.rotation.x * .84 + p.splash * .11;
    legs.forEach(({side, thigh, knee, foot}, i) => {
      const phase = (p.phase + i * .5) % 1;
      const stance = THREE.MathUtils.lerp(.60, .46, p.running);
      const travel = p.cycle * stance;
      const swing = THREE.MathUtils.clamp((phase - stance) / (1 - stance), 0, 1);
      const fore = (phase < stance ? travel / 2 - p.cycle * phase :
        THREE.MathUtils.lerp(-travel / 2, travel / 2, THREE.MathUtils.smoothstep(swing, 0, 1))) * p.stride;
      const rise = Math.sin(swing * Math.PI) * (.15 + .10 * p.running) * p.stride;
      const floor = p.groundOffset(side * .123, fore);
      const ankle = .079 + rise + floor + p.jump * (.075 + .07 * i);
      const down = Math.max(.20, hips.position.y - ankle);
      const length = Math.min(Math.hypot(down, fore), thighLength + shinLength - .003);
      const upper = Math.atan2(fore, down) + Math.acos(THREE.MathUtils.clamp(
        (thighLength ** 2 + length ** 2 - shinLength ** 2) / (2 * thighLength * length), -1, 1));
      const bend = Math.PI - Math.acos(THREE.MathUtils.clamp(
        (thighLength ** 2 + shinLength ** 2 - length ** 2) / (2 * thighLength * shinLength), -1, 1));
      const kick = Math.sin(p.time * (3.5 + p.stroke * 4.1) + i * Math.PI);
      thigh.rotation.x = THREE.MathUtils.lerp(-upper, -.34 + kick * .32, p.swim);
      knee.rotation.x = THREE.MathUtils.lerp(bend, .50 + kick * .25, p.swim);
      foot.rotation.x = THREE.MathUtils.lerp(-(thigh.rotation.x + knee.rotation.x), .35, p.swim);
    });
    arms.forEach(({sleeve, elbow}, i) => {
      const side = i ? 1 : -1;
      const splash = p.splash * (p.splashSide === side ? 1 : .64);
      const sweep = Math.sin(p.time * (3.2 + p.stroke * 2.3) + i * Math.PI);
      sleeve.rotation.set(
        THREE.MathUtils.lerp(Math.cos(gait + i * Math.PI) * (.52 + .18 * p.running) * p.stride - p.jump * .56,
          -.44 + sweep * (.29 + .9 * p.stroke), p.swim) - splash * 1.28 - (i ? 0 : p.throwMotion * 1.65),
        0, side * (.10 + p.swim * (.38 + sweep * .21) + splash * .46));
      elbow.rotation.x = -(.08 + p.running * .74 * p.stride + p.swim * (.36 + sweep * .19) + splash * .39);
    });
  }

  function rest(position: 'lie' | 'sit') {
    pose({time: 0, phase: 0, cycle: 1, stride: 0, running: 0, swim: 0, stroke: 0, jump: 0, landing: 0,
      splash: 0, splashSide: 1, throwMotion: 0, groundOffset: () => 0});
    if (position === 'sit') {
      hips.position.y = .105;
      legs.forEach(({thigh, knee, foot}) => {
        thigh.rotation.x = -Math.PI / 2;
        knee.rotation.x = Math.PI / 2;
        foot.rotation.x = 0;
      });
    }
  }

  function work(amount: number, pour: boolean) {
    hips.rotation.x = .16 + amount * .38;
    for (const {sleeve, elbow} of arms) {
      sleeve.rotation.x = -.18 - amount * (pour ? 1.2 : .69);
      elbow.rotation.x = -.25 - amount * .66;
    }
  }

  function idle(time: number, greeting = 0, phase = 0, stride = 0) {
    pose({time, phase, cycle: .79, stride, running: 0, swim: 0, stroke: 0, jump: 0, landing: 0,
      splash: 0, splashSide: 1, throwMotion: 0, groundOffset: () => 0});
    head.rotation.y = Math.sin(time * .6) * .10 * (1 - greeting);
    if (greeting > 0) {
      const {sleeve, elbow} = arms[0];
      sleeve.rotation.x = -.85 * greeting;
      sleeve.rotation.z = -.12 - .39 * greeting;
      elbow.rotation.x = -.08 + (-.70 + Math.sin(time * 9) * .24) * greeting;
    }
  }

  function dispose() {
    root.removeFromParent();
    root.traverse(object => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
    materials.forEach(material => material.dispose());
  }

  return {root, pose, rest, work, idle, dispose, speechAnchor};
}
