import * as THREE from 'three';
import type {CoastTravelerFactory} from './quaternius-traveler';
import type {Solid} from './character-collision';

export type Surface = 'sand' | 'wood' | 'stone' | 'snow';
export type WorldSound = `footstep-${Surface}` | 'footstep-water' | 'splash' | 'swim' | 'bubble' | 'hammock' | 'sand-work' |
  'bell' | 'knock' | 'shutter' | 'ride-start' | 'ride-clank' | 'cheer' | 'camel' | 'twinkle';

export type RestActivity = {
  progress?: () => number;
  hint: () => string;
  anchor?: THREE.Object3D;
  update?: (input: THREE.Vector3, elapsed: number, dt: number, reduced: boolean) => void;
  pose?: (elapsed: number) => {amount: number; pour: boolean};
  act?: (elapsed: number) => void;
  canLeave?: () => boolean;
  leave?: () => void;
};

export type Spot = {
  id: string;
  label: string;
  x: number;
  z: number;
  height?: number;
  pose?: 'sit' | 'lie' | 'blanket';
  action?: 'rest' | 'shell' | 'skip' | 'splash' | 'sandcastle' | 'fish' | 'cafe' | 'boat' | 'npc' | 'game' | 'ride';
  /** For `action: 'game'`: the timing game id in `games.ts`. */
  game?: string;
  /** While a game is open the camera sits at `eye` and looks at `look`, both in the traveler's frame. */
  gameView?: {eye: [number, number, number]; look: [number, number, number]};
  /** How the traveler acts in a game: a sidearm throw (default) or aiming forward, as with a bow. */
  gesture?: 'throw' | 'aim';
  /** For `action: 'cafe'`: the order dialog. */
  menu?: {title: string; prompt: string; items: {name: string; color: string}[]};
  seatY?: number;
  exits?: [number, number][];
  rotation?: number;
  feedback?: string;
  radius?: number;
  orbit?: {yaw: number; lift: number; minTilt: number};
  vista?: {heading: number; tilt: number; eye: [number, number, number]; firstPerson?: boolean; relativeToSeat?: boolean};
  activity?: RestActivity;
};
export type World = {
  background: string;
  fog?: string;
  /** Fog near and far distances; defaults suit Quy Nhon. */
  fogRange?: [number, number];
  camera: [number, number, number];
  target: [number, number, number];
  spawn: [number, number];
  bounds: [number, number, number, number];
  blocks: [number, number, number, number][];
  spots: Spot[];
  createTraveler?: CoastTravelerFactory;
  guestStates?: () => string[];
  exploration?: {
    elevation(x: number, z: number): number;
    allows(x: number, z: number): boolean;
    surfaces: THREE.Mesh[];
    solids: Solid[];
    waterDepth(x: number, z: number): number;
    waterLevel: number;
    surfaceAt?(x: number, z: number): Surface;
  };
  cafeService?: {
    counter: [number, number];
    hold(active: boolean): void;
    offer(amount: number, hand: THREE.Vector3): void;
    /** Heading the traveler turns to while being served (default π, facing −z). */
    facing?: number;
  };
  showDice?: (value: 'rolling' | number | null) => void;
  /**
   * A game action leaves the hand at `from` (world) toward `heading`. `score` comes from the game:
   * skips for Quy Nhon's stones, height for a ball, a ring for a snowball or arrow.
   */
  throwStone?: (score: number, from?: THREE.Vector3, heading?: number) => void;
  /** Projects a scene-based timing cue into the active game camera, returning a value from 0 to 1. */
  gameTiming?: (camera: THREE.PerspectiveCamera) => number;
  speech?: () => {name: string; text: string; anchor: THREE.Object3D} | undefined;
  onVisit?: (spot: Spot) => void;
  onBubble?: (position: THREE.Vector3, text: string) => void;
  onSound?: (kind: WorldSound, position: THREE.Vector3) => void;
  onWake?: (x: number, z: number, heading: number) => void;
  /** A small splash on the sea surface, such as a skipping stone touching down. */
  onSplash?: (x: number, z: number, heading: number, strength: number) => void;
  onAudioFrame?: (position: THREE.Vector3, forward: THREE.Vector3, waterDepth: number) => void;
  animate?: (time: number, reduced: boolean, activeSpot: string | undefined, traveler: THREE.Vector3) => void;
  setLowQuality?(low: boolean): void;
};

export function box(parent: THREE.Object3D, color: string, w: number, h: number, d: number,
  x: number, y: number, z: number, rotation = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({color, roughness: .82}));
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotation;
  parent.add(mesh);
  return mesh;
}

export function ellipse(parent: THREE.Object3D, color: string, radius: number, x: number, y: number, z: number,
  sx = 1, sy = 1, sz = 1, detail = 16) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, detail, 10), new THREE.MeshStandardMaterial({color, roughness: .85}));
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function cylinder(parent: THREE.Object3D, color: string, top: number, bottom: number, height: number,
  x: number, y: number, z: number, detail = 12) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, detail), new THREE.MeshStandardMaterial({color}));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function beam(parent: THREE.Object3D, color: string, radius: number, from: THREE.Vector3, to: THREE.Vector3) {
  const offset = to.clone().sub(from);
  const mid = from.clone().lerp(to, .5);
  const mesh = cylinder(parent, color, radius, radius, offset.length(), mid.x, mid.y, mid.z, 8);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), offset.normalize());
  return mesh;
}

export function sign(parent: THREE.Object3D, lines: string[], x: number, y: number, z: number, w: number, h: number,
  bg: string, fg: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = fg;
  lines.forEach((line, i) => {
    ctx.font = i === 0 ? 'bold 86px sans-serif' : '500 44px sans-serif';
    ctx.fillText(line, 512, lines.length === 1 ? 128 : 80 + 105 * i, 940);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({map: texture}));
  plane.position.set(x, y, z);
  parent.add(plane);
  return plane;
}

export function light(scene: THREE.Scene, sky: string, ground: string, sun: string, intensity = 2) {
  scene.add(new THREE.HemisphereLight(sky, ground, 2.2));
  const directional = new THREE.DirectionalLight(sun, intensity);
  directional.position.set(-8, 15, 7);
  scene.add(directional);
}

export function palm(parent: THREE.Object3D, x: number, z: number, height: number) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  parent.add(group);
  beam(group, '#a46c42', .17, new THREE.Vector3(0, 0, 0), new THREE.Vector3(.45, height, 0));
  for (let i = 0; i < 8; i++) {
    const leaf = new THREE.Group();
    leaf.position.set(.45, height, 0);
    leaf.rotation.y = i * Math.PI / 4;
    group.add(leaf);
    ellipse(leaf, i % 2 ? '#358f71' : '#529e73', 1, 1, .05, 0, 1.27, .12, .31, 8).rotation.z = -.19;
  }
  return group;
}
