import * as THREE from 'three';
import { box, ellipse, type Spot, type World, type WorldSound } from './model';
import { routeBetween } from './navigation';
import {createBubbleArm} from './bubble-gesture';
import {createCoastTraveler} from './coast-traveler';
import {createShoreEffects} from './shore-effects';
import {addCollisionDebug, createCharacterCollision} from './character-collision';
import {createCharacterState, motionState} from './character-state';
import {createVerticalMotion} from './character-locomotion';

function controlKey(event: KeyboardEvent) {
  if (/^Key[WASDEQV]$/.test(event.code)) return event.code.slice(3).toLowerCase();
  if (event.code === 'Space') return ' ';
  return event.key.toLowerCase();
}

export type SceneControl = {
  serveDrink(color: string, done: () => void): boolean;
  visit(id: string): void;
  throwStone(count: number): void;
  readGameTiming(): number | undefined;
  showDice(value: 'rolling' | number | null): void;
  blowBubble(text: string): void;
  showBubble(text: string): void;
  /** Opens or closes a game; the spot's `gameView` frames it and its `gesture` sets the motion. */
  setGame(open: boolean, spot?: Spot): void;
};
type Build = (scene: THREE.Scene) => World;

export function mountWorld(
  host: HTMLDivElement, build: Build, low: boolean, onAction: (spot: Spot) => void, onFailure: (message: string) => void,
  onSound?: (kind: WorldSound, position: THREE.Vector3) => void,
  onAudioFrame?: (position: THREE.Vector3, forward: THREE.Vector3, waterDepth: number) => void,
) {
  const scene = new THREE.Scene();
  const world = build(scene);
  world.onSound = onSound;
  world.setLowQuality?.(low);
  world.onAudioFrame = onAudioFrame;
  const exploration = world.exploration;
  const elevation = exploration?.elevation ?? (() => 0);
  const speed = 1.83;
  const background = new THREE.Color(world.background);
  scene.background ??= background;
  if (world.fog) scene.fog = new THREE.Fog(world.fog, ...(world.fogRange ?? (exploration ? [34, 145] : [29, 95])));
  const camera = new THREE.PerspectiveCamera(41, 1, .1, exploration ? 260 : 150);
  const center = new THREE.Vector3(...world.target);
  const offset = new THREE.Vector3(...world.camera).sub(center);
  let yaw = 0;
  let zoom = 1;
  let pitch = Math.atan2(offset.y, Math.hypot(offset.x, offset.z));
  let orbitYaw = Math.atan2(offset.x, offset.z);
  let orbitPitch = pitch;
  let orbitDistance = exploration ? 6.3 : offset.length();
  const follow = new THREE.Vector3();
  const cameraDirection = new THREE.Vector3();
  let cameraClearance = orbitDistance;
  let previousTouchDistance = 0;
  const touches = new Map<number, THREE.Vector2>();
  const view = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const audioForward = new THREE.Vector3();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const body = new THREE.Group();
  const [x, z] = world.spawn;
  body.position.set(x, elevation(x, z), z);
  body.rotation.y = exploration ? orbitYaw + Math.PI : .24;
  follow.copy(body.position).add(center);
  scene.add(body);
  const person = new THREE.Group();
  body.add(person);
  const traveler = exploration ? (world.createTraveler ?? createCoastTraveler)(body) : undefined;
  person.visible = !traveler;
  // Skinned travelers report the hand or foot doing a splash or throw; the legacy one does not.
  const effector = traveler && 'effector' in traveler && typeof traveler.effector === 'function' ?
    traveler.effector as (out: THREE.Vector3) => THREE.Vector3 | undefined : undefined;
  const shoreEffects = exploration ? createShoreEffects(scene, exploration.waterLevel, low) : undefined;
  world.onWake = (x, z, heading) => shoreEffects?.burst(worldTime, x, z, heading, .37);
  world.onSplash = (x, z, heading, strength) => {
    // A stone touching down: a crisp ring and a narrow plume thrown forward along its path.
    shoreEffects?.ring(worldTime, x, z, .45 + strength);
    shoreEffects?.spray(worldTime, x, z, heading, .45 + strength * .6, Math.round(12 + strength * 30), 1.7);
    host.dataset.stoneTouches = String(Number(host.dataset.stoneTouches ?? 0) + 1);
  };
  let firstPerson = false;
  let vistaYaw = 0, vistaPitch = 0, vistaBlend = 0;
  // Games: the follow camera sits straight behind the traveler, so whatever is thrown flies off
  // behind the head. While a game is open the camera moves to the spot's `gameView` (for the stone
  // skip: behind the left shoulder, so the traveler stands at the right of the frame, clear of the
  // game panel, and the hops cross the middle).
  let gameSpot: Spot | undefined, stoneBlend = 0;
  const stoneEye = new THREE.Vector3(), stoneLook = new THREE.Vector3(), lookTarget = new THREE.Vector3();
  let lastGameView: Spot['gameView'];
  let restTime = 0;
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), eyeDirection = new THREE.Vector3();
  const activityRotation = new THREE.Quaternion();
  const vistaUp = new THREE.Vector3(0, 1, 0);
  const seatForward = new THREE.Vector3();
  const viewToggle = exploration ? document.createElement('button') : undefined;
  if (viewToggle) {
    viewToggle.className = 'travel-control coast-view-toggle';
    viewToggle.hidden = true;
    viewToggle.type = 'button';
    viewToggle.onclick = toggleView;
    host.append(viewToggle);
  }
  const activityHelp = exploration ? document.createElement('p') : undefined;
  if (activityHelp) {
    activityHelp.className = 'coast-activity-help';
    activityHelp.hidden = true;
    host.append(activityHelp);
  }
  const speechBubble = world.speech ? document.createElement('div') : undefined;
  if (speechBubble) {
    speechBubble.className = 'npc-speech';
    speechBubble.setAttribute('role', 'status');
    speechBubble.hidden = true;
    host.append(speechBubble);
  }
  const bubbleTool = new THREE.Group(); bubbleTool.visible = false; body.add(bubbleTool);
  const toolStem = new THREE.Mesh(new THREE.CylinderGeometry(.012, .016, .17, 8), new THREE.MeshStandardMaterial({color: '#edb677'}));
  toolStem.position.y = .075;
  bubbleTool.add(toolStem);
  const toolLoop = new THREE.Mesh(new THREE.TorusGeometry(.047, .008, 6, 18), new THREE.MeshStandardMaterial({color: '#efcf92'}));
  toolLoop.position.y = .196;
  bubbleTool.add(toolLoop);
  const bubbleGrip = new THREE.Vector3(-.12, 1.12, .20);
  const bubbleOrigin = new THREE.Vector3();
  const bubbleArm = traveler && createBubbleArm(traveler.root, body);
  const cafe = world.cafeService;
  const cup = cafe && new THREE.Group();
  const cupMaterial = cup && new THREE.MeshStandardMaterial({color: '#e7a63f', roughness: .62});
  if (cup && cupMaterial) {
    const cupBody = new THREE.Mesh(new THREE.CylinderGeometry(.074, .055, .16, 12), cupMaterial);
    cupBody.position.y = .06;
    cup.add(cupBody);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(.078, .078, .013, 12),
      new THREE.MeshStandardMaterial({color: '#ffedd6'}));
    lid.position.y = .142;
    cup.add(lid);
    box(cup, '#f4e2c7', .018, .075, .018, .022, .17, .005);
    cup.visible = false;
    scene.add(cup);
  }
  let drink: {started: number; enter: THREE.Vector3; at: THREE.Vector3; done: () => void} | undefined;
  const staffHand = new THREE.Vector3(), guestHand = new THREE.Vector3(), drinkGrip = new THREE.Vector3();

  function serveDrink(color: string, done: () => void) {
    if (!cafe || !cupMaterial || !character.canInteract || !bubbleArm || drink) return false;
    const [x, z] = cafe.counter;
    if (Math.hypot(x - body.position.x, z - body.position.z) > 3.45 ||
      collision && !collision.reachable(body.position.x, body.position.z, x, z)) return false;
    const height = collision?.floor(x, z, body.position.y) ?? elevation(x, z);
    cupMaterial.color.set(color);
    drink = {started: worldTime, enter: body.position.clone(), at: new THREE.Vector3(x, height, z), done};
    clearMotion();
    vertical.reset();
    keys.clear();
    character.setGame(true);
    cafe.hold(true);
    return true;
  }

  function updateDrink(time: number) {
    if (!drink || !cafe || !cup || !bubbleArm) return;
    const age = time - drink.started;
    if (age >= 3.25) {
      const done = drink.done;
      drink = undefined;
      cup.visible = false;
      cafe.hold(false);
      character.setGame(false);
      clearMotion();
      delete host.dataset.cafePhase;
      done();
      return;
    }
    const approach = THREE.MathUtils.smoothstep(age, 0, .64);
    body.position.lerpVectors(drink.enter, drink.at, approach);
    const facing = cafe.facing ?? Math.PI;
    const turn = Math.atan2(Math.sin(facing - body.rotation.y), Math.cos(facing - body.rotation.y));
    body.rotation.y += turn * .24;
    const sip = THREE.MathUtils.smoothstep(age, 1.65, 2.05) * (1 - THREE.MathUtils.smoothstep(age, 2.43, 2.86));
    const staffReach = THREE.MathUtils.smoothstep(age, .48, 1.07) * (1 - THREE.MathUtils.smoothstep(age, 1.32, 1.78));
    const guestReach = THREE.MathUtils.smoothstep(age, .93, 1.35) * (1 - THREE.MathUtils.smoothstep(age, 2.92, 3.20));
    const transfer = THREE.MathUtils.smoothstep(age, 1.22, 1.50);
    cafe.offer(staffReach, staffHand);
    drinkGrip.set(-.13 + sip * .09, .99 + sip * .23, .42 - sip * .17);
    bubbleArm.reach(drinkGrip, guestReach, guestHand);
    body.localToWorld(guestHand);
    cup.position.copy(staffHand).lerp(guestHand, transfer);
    cup.position.y += .027;
    cup.rotation.x = sip * .54;
    cup.visible = age > .49 && age < 3.12;
    host.dataset.cafePhase = age < .49 ? 'ordered' : age < 1.10 ? 'serving' : age < 1.47 ? 'handoff' : sip > .60 ? 'drinking' : 'received';
  }

  const torso = ellipse(person, '#e29a53', .44, 0, .88, 0, .83, .88, .6);
  ellipse(person, '#f0c2a1', .31, 0, 1.34, .025, .93, 1, .94);
  ellipse(person, '#473e51', .323, 0, 1.47, 0, 1, .55, 1);
  for (const eye of [-.102, .102]) ellipse(person, '#453851', .031, eye, 1.35, .295, .95, 1, .6);
  box(person, '#457d87', .51, .55, .19, 0, .89, -.26);
  const arms = [-.37, .37].map(side => ellipse(person, '#eab481', .12, side, .86, 0, .84, 2.1, .85));
  const legs = [-.155, .155].map(side => {
    const pivot = new THREE.Group();
    pivot.position.set(side, .53, 0);
    person.add(pivot);
    box(pivot, '#3e5d71', .19, .42, .23, 0, -.195, 0);
    box(pivot, '#f3debb', .22, .14, .32, 0, -.45, .058);
    return pivot;
  });
  let throwStart = -Infinity;
  let gestureStart = -Infinity;
  let bubbleFacing = 0;
  let pendingBubble: {text: string; releaseAt: number} | undefined;
  let gaitPhase = 0;
  let stride = 0;
  let runBlend = 0;
  let strokePhase = 0;
  let splashStart = -Infinity;
  let splashPending = false;
  let splashSide = 1;
  // Stones wait their turn: each throw takes about a second from wind-up to follow-through.
  const stoneQueue: number[] = [];
  let stoneInHand = 0;
  const heldStone = new THREE.Mesh(new THREE.SphereGeometry(.034, 10, 6), new THREE.MeshStandardMaterial({color: '#8b7766', roughness: .7}));
  heldStone.scale.set(1, .38, .8);
  heldStone.visible = false;
  scene.add(heldStone);
  const reachPoint = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const stepPoint = new THREE.Vector3();
  const blanket = box(body, '#b99ab4', .97, .30, 1.01, 0, .04, -.60);
  blanket.visible = false;
  const shadow = ellipse(scene, '#304356', .52, x, .029, z, 1, .027, .68);
  shadow.material.transparent = true;
  shadow.material.opacity = .22;
  const waypoint = new THREE.Mesh(new THREE.RingGeometry(.17, .235, 28),
    new THREE.MeshBasicMaterial({color: '#fff0af', transparent: true, opacity: .8, side: THREE.DoubleSide}));
  waypoint.rotation.x = -Math.PI / 2;
  waypoint.visible = false;
  scene.add(waypoint);
  const markers = (exploration ? [] : world.spots).map(spot => {
    const button = document.createElement('button');
    button.className = 'world-marker';
    button.textContent = spot.label;
    button.onclick = () => visit(spot.id);
    return {spot, button};
  });

  const prompt = exploration && document.createElement('button');
  if (prompt) {
    prompt.className = 'exploration-action travel-control';
    prompt.hidden = true;
    prompt.onclick = () => interact();
  }
  let nearby: Spot | undefined;
  const bubbles: Array<{root: THREE.Group; born: number; origin: THREE.Vector3; direction?: THREE.Vector3}> = [];
  let worldTime = 0;

  function disposeObjectTree(root: THREE.Object3D) {
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Sprite)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
        material.dispose();
      });
    });
  }

  function disposeScene() {
    const geometries = new Set<THREE.BufferGeometry>();
    const materialsToDispose = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    if (scene.background instanceof THREE.Texture) textures.add(scene.background);
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.Sprite)) return;
      geometries.add(object.geometry);
      if (object instanceof THREE.SkinnedMesh) object.skeleton.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if ('map' in material && material.map instanceof THREE.Texture) textures.add(material.map);
        materialsToDispose.add(material);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materialsToDispose) material.dispose();
    for (const texture of textures) texture.dispose();
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({antialias: !low, powerPreference: 'low-power'});
  } catch {
    disposeScene();
    throw new Error('3D를 시작할 수 없어요. WebGL 2를 지원하는 브라우저에서 다시 시도해 주세요.');
  }
  renderer.shadowMap.enabled = !!exploration && !low;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 1.65));
  const canvas = renderer.domElement;
  canvas.tabIndex = -1;
  canvas.setAttribute('aria-label', '3D 여행 공간');
  host.append(canvas, ...markers.map(item => item.button));
  if (prompt) host.append(prompt);
  if (traveler) {
    host.dataset.avatar = 'stylized';
    host.dataset.characterModel = 'asset' in traveler && traveler.asset ? 'quaternius' : 'legacy';
    if ('asset' in traveler && traveler.asset) host.dataset.characterAsset = String(traveler.asset);
  }
  let width = 1;
  let height = 1;
  const resize = new ResizeObserver(() => {
    width = Math.max(host.clientWidth, 1);
    height = Math.max(host.clientHeight, 1);
    camera.aspect = width / height;
    camera.fov = exploration ? (width < 700 ? 58 : 48) : width < 700 ? 54 : 41;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  });
  resize.observe(host);

  const keys = new Set<string>();
  const directions = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);
  const movement = new THREE.Vector3();
  const keyboard = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const ground = new THREE.Plane(yAxis, 0);
  const hit = new THREE.Vector3();
  const target = new THREE.Vector3();
  const [minX, maxX, minZ, maxZ] = world.bounds;
  const collision = exploration && createCharacterCollision(exploration, world.bounds);
  const debugCapsule = collision && exploration && process.env.NODE_ENV === 'development' &&
    new URLSearchParams(window.location.search).get('physics') === '1' ?
    addCollisionDebug(scene, exploration, world.bounds, collision) : undefined;
  let hasTarget = false;
  let remaining: THREE.Vector3[] = [];
  let pending: Spot | undefined;
  const character = createCharacterState();
  // Skinned travelers make a light hop: knees bend for 0.16 s, then about 0.5 m of lift.
  const vertical = createVerticalMotion(world.createTraveler ? .16 : 0, world.createTraveler ? 3.94 : 6.1);
  let drag: {id: number; x: number; y: number; previous: number; previousY: number; moved: boolean} | undefined;
  let mobileX = 0, mobileY = 0, jumping = false;
  const isBlocked = (x: number, z: number) => collision ? collision.blocked(x, z) :
    x < minX || x > maxX || z < minZ || z > maxZ ||
    world.blocks.some(([left, right, back, front]) => x > left - .23 && x < right + .23 && z > back - .23 && z < front + .23);

  function clearMotion() {
    velocity.set(0, 0, 0);
    hasTarget = false;
    remaining = [];
    pending = undefined;
    jumping = false;
  }

  function toggleView() {
    if (!character.rest?.spot.vista) return;
    firstPerson = !firstPerson;
  }

  function stand() {
    const spot = character.rest?.spot;
    if (spot?.activity?.canLeave && !spot.activity.canLeave()) return;
    spot?.activity?.leave?.();
    const exit = character.endRest();
    if (!exit) return;
    clearMotion();
    vertical.reset();
    firstPerson = false;
    const heading = body.rotation.y;
    body.rotation.set(0, heading, 0);
    body.position.copy(exit);
    person.rotation.x = 0;
    person.position.set(0, 0, 0);
    traveler?.root.position.set(0, 0, 0);
    traveler?.root.rotation.set(0, 0, 0);
    blanket.visible = false;
    for (const leg of legs) leg.rotation.x = 0;
  }

  function restExit(spot: Spot) {
    if (!collision) return body.position.clone();
    const exits = (spot.exits ?? []).map(([x, z]) => new THREE.Vector3(x, elevation(x, z), z));
    exits.sort((a, b) => a.distanceToSquared(body.position) - b.distanceToSquared(body.position));
    exits.push(new THREE.Vector3(body.position.x, elevation(body.position.x, body.position.z), body.position.z));
    return exits.find(point => !collision.blocked(point.x, point.z) && !exploration?.waterDepth(point.x, point.z) &&
      point.distanceToSquared(new THREE.Vector3(spot.x, point.y, spot.z)) > .75 ** 2);
  }

  function arrive(spot: Spot) {
    if (spot.pose) {
      const exit = restExit(spot);
      if (!exit) return;
      clearMotion();
      vertical.reset();
      character.restAt(spot, exit);
      restTime = worldTime;
      firstPerson = !!spot.vista && spot.vista.firstPerson !== false;
      vistaYaw = spot.vista?.heading ?? 0;
      vistaPitch = spot.vista?.tilt ?? 0;
      traveler?.rest(spot.pose === 'sit' ? 'sit' : 'lie');
      if (!spot.activity?.anchor) body.position.set(spot.x, spot.seatY ?? 0, spot.z);
      if (spot.pose === 'sit') {
        person.position.y = -.42;
        for (const leg of legs) leg.rotation.x = -Math.PI / 2;
      } else {
        person.rotation.x = -Math.PI / 2;
        person.position.set(0, .30, .67);
        blanket.visible = spot.pose === 'blanket';
        if (traveler) {
          if (!world.createTraveler && !spot.activity?.anchor) {
            traveler.root.rotation.x = -Math.PI / 2;
            traveler.root.position.set(0, .14, .58);
          }
        }
      }
    }
    if (spot.rotation !== undefined) body.rotation.y = spot.rotation;
    world.onVisit?.(spot);
    onAction(spot);
  }

  function travelTo(point: THREE.Vector3, spot?: Spot) {
    const route = routeBetween(new THREE.Vector3(body.position.x, 0, body.position.z), point, isBlocked);
    const first = route.shift();
    if (!first) return;
    pending = spot;
    target.copy(first);
    remaining = route;
    hasTarget = true;
  }

  function splash() {
    if (!exploration || !character.canInteract || worldTime - splashStart < (effector ? .62 : .34) ||
      exploration.waterDepth(body.position.x, body.position.z) < .16) return;
    splashStart = worldTime;
    splashPending = true;
    splashSide *= -1;
  }

  function interact() {
    if (character.rest) {
      const activity = character.rest.spot.activity;
      if (activity?.act && activity.hint() !== '일어나기') activity.act(worldTime);
      else stand();
      return;
    }
    if (!nearby || !character.canInteract || vertical.airborne) return;
    if (nearby.action === 'splash') { splash(); return; }
    hasTarget = false;
    pending = undefined;
    arrive(nearby);
  }
  function makeBubble(text: string, blown: boolean) {
    if (!exploration) return;
    const root = new THREE.Group();
    const globe = new THREE.Mesh(new THREE.SphereGeometry(.35, 24, 18), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {fade: {value: 1}},
      vertexShader: `
        varying vec3 viewNormal;
        varying vec3 viewPoint;
        void main() {
          vec4 point = modelViewMatrix * vec4(position, 1.0);
          viewPoint = point.xyz;
          viewNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * point;
        }`,
      fragmentShader: `
        uniform float fade;
        varying vec3 viewNormal;
        varying vec3 viewPoint;
        void main() {
          vec3 normal = normalize(viewNormal);
          float rim = pow(1.0 - clamp(dot(normal, normalize(-viewPoint)), 0.0, 1.0), 1.7);
          float glint = pow(max(dot(normal, normalize(vec3(-.55, .65, .55))), 0.0), 34.0);
          vec3 tint = mix(vec3(.42, .93, .91), vec3(1.0, .58, .82), .5 + .5 * sin(normal.y * 8.0 + normal.x * 3.0));
          gl_FragColor = vec4(mix(tint, vec3(1.0), glint), fade * min(.94, .065 + rim * .88 + glint * .85));
        }`,
    }));
    const canvasText = document.createElement('canvas');
    canvasText.width = canvasText.height = 512;
    const ctx = canvasText.getContext('2d')!;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fffaf0';
    ctx.strokeStyle = '#21525f';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    const fontSize = text.length > 65 ? 29 : text.length > 30 ? 34 : 42;
    ctx.font = `650 ${fontSize}px system-ui, sans-serif`;
    const lines: string[] = [];
    let line = '';
    for (const part of text.slice(0, 100).match(/\S+\s*|\s+/gu) ?? []) {
      if (line && ctx.measureText(line + part.trimEnd()).width > 358) {
        lines.push(line);
        line = '';
      }
      for (const char of part) {
        if (ctx.measureText(line + char).width > 358) {
          lines.push(line.trimEnd());
          line = '';
        }
        if (line || char.trim()) line += char;
      }
    }
    if (line) lines.push(line.trimEnd());
    lines.forEach((value, i) => {
      const y = 256 + (i - (lines.length - 1) / 2) * fontSize * 1.08;
      ctx.strokeText(value, 256, y);
      ctx.fillText(value, 256, y);
    });
    const texture = new THREE.CanvasTexture(canvasText); texture.colorSpace = THREE.SRGBColorSpace;
    const card = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, transparent: true, depthWrite: false}));
    card.scale.set(.68, .68, 1);
    card.renderOrder = 1;
    root.add(globe, card);
    scene.add(root);
    if (blown) toolLoop.getWorldPosition(root.position);
    else {
      const anchors = world.spots.filter(spot => spot.id !== 'shell' && spot.id !== 'skip');
      const anchor = anchors[Math.floor(Math.random() * Math.max(anchors.length, 1))];
      root.position.set(anchor?.x ?? body.position.x, elevation(anchor?.x ?? body.position.x, anchor?.z ?? body.position.z) + 1.65, anchor?.z ?? body.position.z);
    }
    const direction = blown ? new THREE.Vector3(0, 0, 1).applyQuaternion(body.quaternion) : undefined;
    bubbles.push({root, born: worldTime, origin: root.position.clone(), direction});
    if (bubbles.length > 4) {
      const oldest = bubbles.shift()!;
      oldest.root.removeFromParent();
      disposeObjectTree(oldest.root);
    }
    world.onSound?.('bubble', body.position.clone());
  }
  function blowBubble(text: string) {
    if (!exploration) return;
    stand();
    if (!character.canInteract) return;
    clearMotion();
    character.gesture(worldTime + 1.45);
    bubbleFacing = orbitYaw + Math.PI * .54;
    gestureStart = worldTime;
    pendingBubble = {text, releaseAt: worldTime + .58};
    host.dataset.bubblePhase = 'raising-wand';
  }
  function showBubble(text: string) { makeBubble(text, false); }
  function visit(id: string) {
    const spot = world.spots.find(item => item.id === id);
    if (!spot) return;
    if (exploration) {
      if (spot === nearby) interact();
      return;
    }
    stand();
    person.position.set(0, 0, 0);
    if (id === 'roll') return onAction(spot);
    const spotPoint = new THREE.Vector3(spot.x, 0, spot.z);
    const reach = [0, .58, 1.05, 1.65, 2.25, 2.85].flatMap(distance =>
      Array.from({length: 12}, (_, index) => {
        const angle = index * Math.PI / 6;
        return new THREE.Vector3(spot.x + Math.cos(angle) * distance, 0, spot.z + Math.sin(angle) * distance);
      }));
    const point = reach.filter(candidate => !isBlocked(candidate.x, candidate.z))
      .sort((a, b) => (a.distanceTo(spotPoint) + a.distanceTo(body.position) * .20) -
        (b.distanceTo(spotPoint) + b.distanceTo(body.position) * .20))[0];
    if (point) travelTo(point, spot);
  }
  const touchUi = exploration && document.createElement('div');
  if (touchUi) {
    touchUi.className = 'world-touch-controls';
    touchUi.innerHTML = '<div class="world-stick" aria-label="이동 조이스틱"><i></i></div><div class="world-actions"><button type="button" data-action="jump" aria-label="점프">↑<small>점프</small></button><button type="button" data-action="interact" aria-label="주변 행동">E<small>행동</small></button><button type="button" data-action="aux" aria-label="보조 행동">Q<small>일어나기</small></button></div><p class="world-touch-help">왼쪽으로 걷고 오른쪽을 드래그해 둘러보세요</p>';
    host.append(touchUi);
    window.setTimeout(() => touchUi.classList.add('is-muted'), reduced.matches ? 1800 : 5200);
    const stick = touchUi.querySelector('.world-stick') as HTMLElement;
    const knob = stick.querySelector('i') as HTMLElement;
    let stickPointer: number | undefined;
    stick.addEventListener('pointerdown', event => { stickPointer = event.pointerId; stick.setPointerCapture(event.pointerId); event.preventDefault(); });
    stick.addEventListener('pointermove', event => {
      if (stickPointer !== event.pointerId) return;
      const rect = stick.getBoundingClientRect();
      const dx = (event.clientX - rect.left - rect.width / 2) / (rect.width * .35);
      const dy = (event.clientY - rect.top - rect.height / 2) / (rect.height * .35);
      const length = Math.max(1, Math.hypot(dx, dy));
      mobileX = THREE.MathUtils.clamp(dx / length, -1, 1); mobileY = THREE.MathUtils.clamp(dy / length, -1, 1);
      knob.style.transform = `translate(${mobileX * 31}px, ${mobileY * 31}px)`;
    });
    const release = (event: PointerEvent) => { if (stickPointer !== event.pointerId) return; stickPointer = undefined; mobileX = mobileY = 0; knob.style.transform = ''; };
    stick.addEventListener('pointerup', release); stick.addEventListener('pointercancel', release);
    const jumpButton = touchUi.querySelector('[data-action="jump"]')!;
    jumpButton.addEventListener('pointerdown', event => { event.preventDefault(); jumping = true; });
    jumpButton.addEventListener('pointercancel', () => { jumping = false; });
    touchUi.querySelector('[data-action="interact"]')?.addEventListener('click', interact);
    touchUi.querySelector('[data-action="aux"]')?.addEventListener('click', () => { if (character.rest) stand(); else splash(); });
  }
  function keydown(event: KeyboardEvent) {
    const key = controlKey(event);
    if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLElement) ||
      event.target.closest('input, textarea, select, [contenteditable], dialog') || document.querySelector('dialog[open]')) return;
    if (key === 'v' && character.rest?.spot.vista && !event.repeat) { event.preventDefault(); toggleView(); return; }
    if (key === 'escape' && character.rest) { event.preventDefault(); stand(); return; }
    if (key === ' ' && exploration) {
      event.preventDefault();
      if (!event.repeat && character.canInteract) jumping = true;
    }
    if (key === 'e' && (nearby || character.rest) && !event.repeat) {
      event.preventDefault();
      interact();
    }
    if (key === 'q' && !event.repeat) { event.preventDefault(); if (character.rest) stand(); else splash(); }
    if (directions.has(key) || (exploration && key === 'shift')) {
      event.preventDefault();
      keys.add(key);
    }
  }
  function keyup(event: KeyboardEvent) { keys.delete(controlKey(event)); }
  function blur() { keys.clear(); }
  function touchDistance() {
    const [first, second] = touches.values();
    return first && second ? first.distanceTo(second) : 0;
  }
  function down(event: PointerEvent) {
    if (event.isPrimary && event.button === 0) canvas.focus({preventScroll: true});
    if (exploration && event.pointerType === 'touch') {
      touches.set(event.pointerId, new THREE.Vector2(event.clientX, event.clientY));
      canvas.setPointerCapture(event.pointerId);
      if (touches.size > 1) {
        if (drag) drag.moved = true;
        previousTouchDistance = touchDistance();
      }
    }
    if (!event.isPrimary || event.button !== 0) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, previous: event.clientX, previousY: event.clientY, moved: false};
    canvas.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    touches.get(event.pointerId)?.set(event.clientX, event.clientY);
    if (touches.size > 1) {
      const distance = touchDistance();
      zoom = THREE.MathUtils.clamp(zoom + (previousTouchDistance - distance) * .007, .62, 1.6);
      previousTouchDistance = distance;
      return;
    }
    if (drag?.id !== event.pointerId) return;
    drag.moved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 7;
    if (drag.moved) {
      if (firstPerson) {
        vistaYaw -= (event.clientX - drag.previous) * .006;
        vistaPitch = THREE.MathUtils.clamp(vistaPitch + (event.clientY - drag.previousY) * .005, -.72, 1.49);
      } else yaw -= (event.clientX - drag.previous) * .006;
      if (exploration && !firstPerson) pitch = THREE.MathUtils.clamp(pitch + (event.clientY - drag.previousY) * .0045, .07, .79);
      else if (!exploration) yaw = THREE.MathUtils.clamp(yaw, -.67, .83);
    }
    drag.previous = event.clientX;
    drag.previousY = event.clientY;
  }
  function up(event: PointerEvent) {
    touches.delete(event.pointerId);
    if (drag?.id !== event.pointerId) return;
    const moved = drag.moved;
    drag = undefined;
    if (moved || character.inGame || character.inGesture) return;
    if (character.rest) { if (!character.rest.spot.activity && !firstPerson) stand(); return; }
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(pointer, camera);
    if (exploration) {
      const point = ray.intersectObjects(exploration.surfaces, false)[0]?.point;
      if (!point || isBlocked(point.x, point.z)) return;
      hit.set(point.x, 0, point.z);
    } else if (!ray.ray.intersectPlane(ground, hit) || isBlocked(hit.x, hit.z)) return;
    stand();
    person.position.set(0, 0, 0);
    travelTo(hit);
  }
  function cancel(event: PointerEvent) {
    touches.delete(event.pointerId);
    if (drag?.id === event.pointerId) drag = undefined;
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom + event.deltaY * .001, .62, exploration ? 1.6 : 1.48);
  }
  function lost(event: Event) {
    event.preventDefault();
    renderer.setAnimationLoop(null);
    onFailure('3D 연결이 끊겼어요. 공간을 다시 열어 주세요.');
  }
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('wheel', wheel, {passive: false});
  canvas.addEventListener('webglcontextlost', lost);
  let last = 0;
  let time = 0;
  let stalled = 0;
  renderer.setAnimationLoop(now => {
    const dt = last ? Math.min((now - last) / 1000, .045) : 0;
    last = now;
    time += dt;
    worldTime = time;
    movement.set(0, 0, 0);
    character.advance(time);
    const typing = !!document.activeElement?.closest('input, textarea, select, [contenteditable], dialog');
    const inputLocked = character.inGame || character.inGesture || typing || !!document.querySelector('dialog[open]');
    if (inputLocked) {
      keys.clear();
      jumping = false;
      hasTarget = false;
      pending = undefined;
      velocity.set(0, 0, 0);
    }
    keyboard.set(inputLocked ? 0 : Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft')) + mobileX, 0,
      inputLocked ? 0 : Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup')) + mobileY);
    if (keyboard.lengthSq() > 1) keyboard.normalize();
    if (jumping) {
      if (character.canMove) vertical.jump();
      jumping = false;
    }
    const depth = exploration?.waterDepth(body.position.x, body.position.z) ?? 0;
    const wantsRun = keys.has('shift') || Math.hypot(mobileX, mobileY) > .94;
    const running = !!exploration && wantsRun && depth < .16;
    const drySpeed = world.createTraveler ? (running ? 3.75 : 1.85) : (running ? 5.25 : 3.5);
    const strideSpeed = exploration ? THREE.MathUtils.lerp(drySpeed, 1.68,
      THREE.MathUtils.smoothstep(depth, .04, 1.08)) : speed;
    const activity = character.rest?.spot.activity;
    if (character.rest && traveler && 'updateRest' in traveler && typeof traveler.updateRest === 'function') traveler.updateRest(dt);
    if (activity) {
      activity.update?.(keyboard, time, dt, reduced.matches);
      if (activity.anchor && character.rest) {
        activity.anchor.getWorldPosition(stepPoint);
        const mount = reduced.matches ? 1 : THREE.MathUtils.smoothstep(time - restTime, 0, .62);
        body.position.lerp(stepPoint, mount === 1 ? 1 : 1 - Math.exp(-dt * 12));
        activity.anchor.getWorldQuaternion(activityRotation);
        body.quaternion.slerp(activityRotation, mount === 1 ? 1 : 1 - Math.exp(-dt * 9));
        if (traveler && !world.createTraveler && character.rest.kind === 'lie') {
          traveler.root.rotation.x = -Math.PI / 2 * mount;
          traveler.root.position.set(0, .14 * mount, .58 * mount);
        }
      }
      const work = activity.pose?.(time);
      if (work) traveler?.work(work.amount, work.pour);
    } else if (keyboard.lengthSq()) {
      stand();
      person.position.set(0, 0, 0);
      hasTarget = false;
      pending = undefined;
      movement.copy(keyboard).applyAxisAngle(yAxis, exploration ? orbitYaw : yaw + Math.atan2(offset.x, offset.z));
      movement.multiplyScalar(strideSpeed);
      if (exploration) {
        velocity.lerp(movement, 1 - Math.exp(-dt * (depth > .15 ? 11 : 19)));
        movement.copy(velocity);
      }
      movement.multiplyScalar(dt);
    } else if (hasTarget) {
      velocity.set(0, 0, 0);
      movement.set(target.x - body.position.x, 0, target.z - body.position.z);
      const distance = movement.length();
      if (distance < .045) {
        const next = remaining.shift();
        if (next) target.copy(next);
        else {
          hasTarget = false;
          if (pending) arrive(pending);
          pending = undefined;
        }
        movement.set(0, 0, 0);
      } else movement.setLength(Math.min(distance, strideSpeed * dt));
    } else if (exploration) {
      velocity.multiplyScalar(Math.exp(-dt * (depth > .15 ? 12 : 25)));
      if (velocity.lengthSq() < .085 ** 2) velocity.set(0, 0, 0);
      movement.copy(velocity).multiplyScalar(dt);
    }
    waypoint.visible = hasTarget;
    waypoint.position.set(target.x, elevation(target.x, target.z) + .038, target.z);
    shadow.position.set(body.position.x, elevation(body.position.x, body.position.z) + .029, body.position.z);
    shadow.visible = !character.rest && depth < .12;
    let motion = motionState({depth, swimming: vertical.swimming, verticalSpeed: 0, airborne: false, landing: 0, speed: 0});
    if (!character.rest) {
      const {x, y, z} = body.position;
      const airborne = vertical.airborne;
      if (collision) {
        collision.move(body.position, movement, y, airborne, vertical.swimming);
      } else {
        if (!isBlocked(x + movement.x, z)) body.position.x += movement.x;
        if (!isBlocked(body.position.x, z + movement.z)) body.position.z += movement.z;
      }
      const nextDepth = exploration?.waterDepth(body.position.x, body.position.z) ?? 0;
      const distanceMoved = Math.hypot(body.position.x - x, body.position.z - z);
      const actualSpeed = dt > 0 ? distanceMoved / dt : 0;
      const walking = actualSpeed > .09;
      const ground = elevation(body.position.x, body.position.z);
      const groundedY = collision?.floor(body.position.x, body.position.z, y) ?? ground;
      const {positionY, height: jumpHeight, velocity: verticalSpeed, swimming, swimBlend, stroke: strokeBlend,
        landing, landed, enteredSwim} = vertical.update({
        dt, time, y, ground, support: groundedY, depth: nextDepth, waterLevel: exploration?.waterLevel ?? 0,
        speed: actualSpeed, allowFall: !!collision,
        verticalLimit: (from, to) => collision?.ceiling(body.position.x, body.position.z, from, to) ?? to,
      });
      body.position.y = positionY;
      motion = motionState({depth: nextDepth, swimming, verticalSpeed, airborne: vertical.airborne, landing, speed: actualSpeed, runThreshold: world.createTraveler ? 2.65 : undefined});
      if (landed) {
        if (nextDepth > .09) shoreEffects?.burst(time, body.position.x, body.position.z, body.rotation.y, .47);
        world.onSound?.(nextDepth > .09 ? 'footstep-water' : `footstep-${exploration?.surfaceAt?.(x, z) ?? 'sand'}`, body.position);
      }
      if (enteredSwim) {
        shoreEffects?.burst(time, body.position.x, body.position.z, body.rotation.y, .37);
        world.onSound?.('swim', body.position);
      }
      stalled = hasTarget && !walking ? stalled + dt : 0;
      if (stalled > .4) { hasTarget = false; pending = undefined; }
      if (walking) {
        const heading = Math.atan2(body.position.x - x, body.position.z - z);
        if (exploration) body.rotation.y += Math.atan2(Math.sin(heading - body.rotation.y), Math.cos(heading - body.rotation.y)) *
          (reduced.matches ? 1 : 1 - Math.exp(-16 * dt));
        else body.rotation.y = heading;
      }
      if (character.inGesture && pendingBubble) {
        const turn = bubbleFacing - body.rotation.y;
        body.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * dt));
      }
      const step = reduced.matches ? 0 : walking ? Math.sin(time * 13) : 0;
      torso.position.y = .88 + (walking && !reduced.matches ? Math.abs(step) * .06 : 0);
      arms.forEach((arm, i) => { arm.rotation.x = step * .55 * (i ? 1 : -1); });
      legs.forEach((leg, i) => { leg.rotation.x = step * .54 * (i ? -1 : 1); });
      if (traveler) {
        bubbleArm?.reset();
        const onFoot = walking && jumpHeight < .04 && !swimming;
        stride = THREE.MathUtils.damp(stride, onFoot ? Math.min(1, actualSpeed / 1.65) : 0, 13, dt);
        runBlend = THREE.MathUtils.damp(runBlend, THREE.MathUtils.smoothstep(actualSpeed, world.createTraveler ? 2.05 : 3.4, world.createTraveler ? 3.45 : 5), 9, dt);
        const cycle = THREE.MathUtils.lerp(1.16, 1.76, runBlend);
        const lastPhase = gaitPhase;
        if (onFoot) gaitPhase += distanceMoved / cycle;
        else if (!walking && stride < .04) gaitPhase = 0;
        if (onFoot && Math.floor(gaitPhase * 2) > Math.floor(lastPhase * 2)) {
          const side = Math.floor(gaitPhase * 2) % 2 ? -1 : 1;
          stepPoint.set(side * .123, 0, cycle * .27).applyQuaternion(body.quaternion).add(body.position);
          const wet = nextDepth > .065;
          const kind = wet ? 'footstep-water' as const : `footstep-${exploration?.surfaceAt?.(x, z) ?? 'sand'}` as const;
          world.onSound?.(kind, stepPoint);
          if (wet) shoreEffects?.burst(time, stepPoint.x, stepPoint.z, body.rotation.y, .2 + nextDepth * .25);
        }
        const lastStroke = strokePhase;
        if (swimming) strokePhase += dt * (.38 + .49 * strokeBlend);
        if (swimming && Math.floor(strokePhase * 2) > Math.floor(lastStroke * 2)) {
          const side = Math.floor(strokePhase * 2) % 2 ? -1 : 1;
          stepPoint.set(side * .31, 0, .32 + .18 * strokeBlend).applyQuaternion(body.quaternion).add(body.position);
          shoreEffects?.burst(time, stepPoint.x, stepPoint.z, body.rotation.y + side * .55, .16 + .22 * strokeBlend, strokeBlend > .4);
          if (strokeBlend > .2) world.onSound?.('swim', stepPoint);
        }
        const splashAge = time - splashStart;
        const splashPose = THREE.MathUtils.smoothstep(splashAge, 0, .14) *
          (1 - THREE.MathUtils.smoothstep(splashAge, .14, .38));
        // A skinned traveler sweeps a hand (or kicks a foot) through the surface; the splash comes
        // from that limb, for as long as it is moving through the water.
        const sweeping = effector && splashAge >= .24 && splashAge < .35;
        if (sweeping && effector!(reachPoint)) {
          const strength = .62 + Math.min(.3, nextDepth * .12 + actualSpeed * .06);
          if (splashPending) {
            splashPending = false;
            shoreEffects?.ring(time, reachPoint.x, reachPoint.z, strength);
            world.onSound?.('splash', reachPoint);
            host.dataset.splashes = String(Number(host.dataset.splashes ?? 0) + 1);
          }
          shoreEffects?.spray(time, reachPoint.x, reachPoint.z, body.rotation.y, strength, Math.round(dt * 900));
        } else if (!effector && splashPending && splashAge >= .14) {
          splashPending = false;
          stepPoint.set(splashSide * .26, 0, .56).applyQuaternion(body.quaternion).add(body.position);
          const strength = .66 + Math.min(.32, nextDepth * .15 + actualSpeed * .07);
          shoreEffects?.burst(time, stepPoint.x, stepPoint.z, body.rotation.y + splashSide * .65, strength);
          world.onSound?.('splash', stepPoint);
          host.dataset.splashes = String(Number(host.dataset.splashes ?? 0) + 1);
        }
        if (!stoneInHand && stoneQueue.length && time - throwStart > 1) {
          throwStart = time;
          stoneInHand = stoneQueue.shift()!;
        }
        const throwAge = time - throwStart;
        const groundOffset = (side: number, forward: number) => {
          stepPoint.set(side, 0, forward).applyQuaternion(body.quaternion).add(body.position);
          const footGround = collision?.floor(stepPoint.x, stepPoint.z, groundedY) ?? elevation(stepPoint.x, stepPoint.z);
          return THREE.MathUtils.clamp(footGround - groundedY, -.16, .16);
        };
        traveler.pose({
          time, speed: actualSpeed, verticalSpeed, phase: gaitPhase % 1, cycle, stride, running: runBlend, swim: swimBlend,
          stroke: strokeBlend, jump: Math.min(1, jumpHeight * 2.7), landing: Math.sin(landing * Math.PI) * .85,
          crouch: vertical.crouch, airborne: vertical.airborne, flight: vertical.flight, landed, impact: vertical.impact,
          splash: splashPose, splashSide, throwMotion: THREE.MathUtils.smoothstep(throwAge, 0, .20) *
            (1 - THREE.MathUtils.smoothstep(throwAge, .24, .55)), groundOffset,
          splashAge, throwAge, waterDepth: nextDepth,
        });
        // The stone sits in the throwing hand until the arm whips through, then leaves from there.
        const holding = stoneInHand > 0 && effector?.(reachPoint);
        if (!holding) reachPoint.set(-.3, .95, .25).applyQuaternion(body.quaternion).add(body.position);
        heldStone.visible = Boolean(holding);
        heldStone.position.copy(reachPoint);
        if (stoneInHand && throwAge >= .48) {
          world.throwStone?.(stoneInHand, reachPoint.clone(), body.rotation.y);
          stoneInHand = 0;
          heldStone.visible = false;
        }
      }
    }
    updateDrink(time);
    if (exploration) {
      host.dataset.playerState = character.label(motion);
      if (traveler && 'animation' in traveler && typeof traveler.animation === 'function') host.dataset.characterClip = String(traveler.animation());
      host.dataset.playerX = body.position.x.toFixed(2);
      host.dataset.playerZ = body.position.z.toFixed(2);
      host.dataset.playerY = body.position.y.toFixed(2);
      host.dataset.contact = collision?.contact() ?? '';
      host.dataset.waterDepth = exploration.waterDepth(body.position.x, body.position.z).toFixed(2);
    }
    shoreEffects?.update(time);
    bubbleTool.visible = character.inGesture;
    if (bubbleTool.visible) {
      const elapsed = time - gestureStart;
      const reach = THREE.MathUtils.smoothstep(elapsed, .03, .48) *
        (1 - THREE.MathUtils.smoothstep(elapsed, .82, 1.4));
      bubbleTool.position.set(.35, .9, .1).lerp(bubbleGrip, reach);
      if (bubbleArm) {
        bubbleArm.reach(bubbleGrip, reach, bubbleOrigin);
        bubbleTool.position.copy(bubbleOrigin);
      }
      bubbleTool.rotation.x = .42 * reach;
      bubbleTool.rotation.z = -.18 * (1 - reach);
    }
    if (pendingBubble && time >= pendingBubble.releaseAt) {
      makeBubble(pendingBubble.text, true);
      pendingBubble = undefined;
      host.dataset.bubblePhase = 'released';
    }
    if (!bubbleTool.visible && host.dataset.bubblePhase) delete host.dataset.bubblePhase;

    if (exploration) {
      const smooth = reduced.matches ? 1 : 1 - Math.exp(-11 * dt);
      const framing = drink ? {yaw: .82, lift: -.29, minTilt: .25} : character.rest?.spot.orbit;
      view.copy(body.position).add(center);
      view.y += framing?.lift ?? 0;
      follow.lerp(view, smooth);
      orbitYaw = THREE.MathUtils.lerp(orbitYaw, yaw + Math.atan2(offset.x, offset.z), smooth);
      orbitPitch = THREE.MathUtils.lerp(orbitPitch, pitch, smooth);
      orbitDistance = THREE.MathUtils.lerp(orbitDistance, (drink ? 3.65 : 6.3) * zoom, smooth);
      const framedYaw = orbitYaw + (framing?.yaw ?? 0);
      const framedPitch = Math.max(orbitPitch, framing?.minTilt ?? 0);
      cameraDirection.set(Math.sin(framedYaw) * Math.cos(framedPitch),
        Math.sin(framedPitch), Math.cos(framedYaw) * Math.cos(framedPitch));
      const clearance = collision?.cameraDistance(follow, cameraDirection, orbitDistance) ?? orbitDistance;
      host.dataset.cameraContact = collision?.cameraContact() ?? '';
      cameraClearance = Math.min(clearance, THREE.MathUtils.lerp(cameraClearance, clearance, smooth));
      camera.position.copy(follow).addScaledVector(cameraDirection, cameraClearance);
      camera.position.y = Math.max(camera.position.y, Math.max(exploration.waterLevel, elevation(camera.position.x, camera.position.z)) + .65);
      const vista = character.rest?.spot.vista;
      vistaBlend = reduced.matches ? Number(firstPerson) : THREE.MathUtils.damp(vistaBlend, Number(firstPerson), 9, dt);
      if (vista && firstPerson) {
        eye.set(...vista.eye).applyQuaternion(body.quaternion).add(body.position);
        let heading = vistaYaw;
        if (vista.relativeToSeat && reduced.matches) {
          seatForward.set(0, 0, 1).applyQuaternion(body.quaternion);
          heading += Math.atan2(seatForward.x, seatForward.z);
        }
        eyeDirection.set(Math.sin(heading) * Math.cos(vistaPitch), Math.sin(vistaPitch),
          Math.cos(heading) * Math.cos(vistaPitch));
        if (vista.relativeToSeat && !reduced.matches) eyeDirection.applyQuaternion(body.quaternion);
        look.copy(eye).addScaledVector(eyeDirection, 10);
      }
      camera.up.set(0, 1, 0);
      if (vistaBlend > .001) {
        if (vista && !reduced.matches) camera.up.lerp(vistaUp.set(0, 1, 0).applyQuaternion(body.quaternion), vistaBlend * .75);
        camera.position.lerp(eye, vistaBlend);
        camera.lookAt(projected.copy(follow).lerp(look, vistaBlend));
      } else {
        const framing = character.inGame ? gameSpot?.gameView : undefined;
        stoneBlend = reduced.matches ? Number(!!framing) : THREE.MathUtils.damp(stoneBlend, Number(!!framing), 4, dt);
        if (framing) lastGameView = framing;
        lookTarget.copy(follow);
        if (stoneBlend > .001 && lastGameView) {
          // The traveler faces local +Z; +X is its left side.
          stoneEye.set(...lastGameView.eye).applyQuaternion(body.quaternion).add(body.position);
          stoneLook.set(...lastGameView.look).applyQuaternion(body.quaternion).add(body.position);
          camera.position.lerp(stoneEye, stoneBlend);
          lookTarget.lerp(stoneLook, stoneBlend);
        }
        camera.lookAt(lookTarget);
      }
      if (traveler) traveler.root.visible = vistaBlend < .55 && cameraClearance >= .78;
      host.dataset.activity = character.rest?.spot.id ?? '';
      host.dataset.activityProgress = String(character.rest?.spot.activity?.progress?.() ?? 0);
      host.dataset.restTilt = character.rest ? Math.hypot(body.rotation.x, body.rotation.z).toFixed(3) : '0';
      host.dataset.vista = vista ? (firstPerson ? 'first' : 'third') : '';
      if (viewToggle) {
        viewToggle.hidden = !vista;
        const label = firstPerson ? '3인칭 시점' : '1인칭 시점';
        if (viewToggle.textContent !== label) viewToggle.textContent = label;
      }
      if (activityHelp) {
        const hint = character.rest?.spot.id === 'hammock' ? activity?.hint() : '';
        activityHelp.hidden = !hint;
        if (activityHelp.textContent !== (hint ?? '')) activityHelp.textContent = hint ?? '';
      }
      let candidate: Spot | undefined;
      let closest = Infinity;
      if (character.canInteract && !vertical.airborne && !inputLocked) for (const spot of world.spots) {
        const distance = Math.hypot(spot.x - body.position.x, spot.z - body.position.z);
        if (distance < closest && distance <= (spot.radius ?? 2.3)) {
          if (collision && ![...(spot.exits ?? []), [spot.x, spot.z]].some(([x, z]) =>
            Math.hypot(x - body.position.x, z - body.position.z) <= (spot.radius ?? 2.3) &&
            collision.reachable(body.position.x, body.position.z, x, z))) continue;
          candidate = spot;
          closest = distance;
        }
      }
      if (!candidate && character.canInteract && !inputLocked && depth >= .16) candidate = {id: 'splash', label: '물장구', x: body.position.x, z: body.position.z, action: 'splash'};
      const actionLabel = character.rest ? (activity?.act || character.rest.spot.action === 'boat' || character.rest.spot.action === 'ride' ? activity?.hint() ?? '일어나기' : '일어나기') : candidate?.label ?? '';
      nearby = candidate;
      if (prompt && prompt.textContent !== actionLabel) {
        prompt.hidden = !actionLabel;
        prompt.textContent = actionLabel;
        prompt.setAttribute('aria-label', actionLabel);
      }
      const auxLabel = touchUi?.querySelector('[data-action="aux"] small');
      if (auxLabel) auxLabel.textContent = character.rest?.spot.id === 'boat' ? '하선' : character.rest ? '일어나기' : depth >= .16 ? '물장구' : '보조';
      const eButton = touchUi?.querySelector('[data-action="interact"]') as HTMLButtonElement | null;
      if (eButton) { eButton.disabled = !nearby && !character.rest; eButton.title = nearby?.label ?? '주변 행동'; }
      const qButton = touchUi?.querySelector('[data-action="aux"]') as HTMLButtonElement | null;
      if (qButton) qButton.disabled = character.rest ? activity?.canLeave?.() === false : depth < .16;
    } else {
      const aspectScale = camera.aspect < 1 ? Math.min(1.47, 1 + (1 - camera.aspect) * .65) : 1;
      view.copy(offset).applyAxisAngle(yAxis, yaw).multiplyScalar(zoom * aspectScale).add(center);
      camera.position.copy(view);
      const focus = projected.copy(center);
      if (camera.aspect < .95) {
        focus.x += body.position.x * .52;
        focus.z += (body.position.z - world.spawn[1]) * .48;
        camera.position.x += body.position.x * .52;
        camera.position.z += (body.position.z - world.spawn[1]) * .48;
      } else {
        focus.x += body.position.x * .21;
        focus.z += (body.position.z - world.spawn[1]) * .16;
      }
      camera.lookAt(focus);
    }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const bubble = bubbles[i];
      const age = time - bubble.born;
      const drift = bubble.direction ? Math.max(0, age - .18) : age;
      const inflate = bubble.direction ? THREE.MathUtils.smoothstep(age, 0, .38) : 1;
      bubble.root.position.copy(bubble.origin);
      if (bubble.direction) bubble.root.position.addScaledVector(bubble.direction, .31 * inflate + .07 * drift);
      bubble.root.position.x += drift * .065 + Math.sin(drift * 2.4) * .09;
      bubble.root.position.y += drift * .26;
      bubble.root.position.z += Math.sin(drift * 1.8) * .12;
      bubble.root.scale.setScalar(THREE.MathUtils.lerp(.09, 1, inflate));
      const fade = 1 - THREE.MathUtils.smoothstep(age, 8.5, 11);
      const [globe, label] = bubble.root.children as [THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>, THREE.Sprite];
      globe.material.uniforms.fade.value = fade;
      label.material.opacity = fade * THREE.MathUtils.smoothstep(inflate, .55, 1);
      if (age > 11) { scene.remove(bubble.root); disposeObjectTree(bubble.root); bubbles.splice(i, 1); }
    }
    if (debugCapsule) {
      debugCapsule.position.copy(body.position);
      debugCapsule.position.y += (collision?.height ?? 1.62) / 2;
      debugCapsule.visible = !character.rest && cameraClearance >= .78;
    }
    camera.updateMatrixWorld();
    audioForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    if (process.env.NODE_ENV === 'development' && firstPerson && character.rest?.spot.vista?.relativeToSeat) {
      seatForward.set(0, 0, 1).applyQuaternion(body.quaternion);
      const difference = Math.atan2(audioForward.x, audioForward.z) - Math.atan2(seatForward.x, seatForward.z);
      host.dataset.seatViewYawError = Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))).toFixed(3);
    } else if (host.dataset.seatViewYawError !== undefined) {
      delete host.dataset.seatViewYawError;
    }
    world.onAudioFrame?.(body.position, audioForward, exploration?.waterDepth(body.position.x, body.position.z) ?? 0);
    const screenScale = Math.min(1, width / 680);
    for (const {spot, button} of markers) {
      projected.set(spot.x, spot.height ?? .9, spot.z).project(camera);
      const screenX = (projected.x + 1) * width / 2;
      const screenY = (1 - projected.y) * height / 2;
      button.hidden = projected.z > 1 || screenX < 28 || screenX > width - 28 || screenY < 56 || screenY > height - 52;
      button.style.transform = `translate(${screenX}px,${screenY}px) translate(-50%, -50%) scale(${.85 + screenScale * .15})`;
    }
    world.animate?.(time, reduced.matches, character.rest?.spot.id, body.position);
    const guestStates = world.guestStates?.().join(',');
    if (guestStates && host.dataset.guestStates !== guestStates) host.dataset.guestStates = guestStates;
    if (speechBubble) {
      const speech = world.speech?.();
      if (speech) {
        speech.anchor.getWorldPosition(projected).project(camera);
        speechBubble.hidden = Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1;
        if (!speechBubble.hidden) {
          const text = `${speech.name} · ${speech.text}`;
          if (speechBubble.textContent !== text) speechBubble.textContent = text;
          speechBubble.style.left = `${(projected.x + 1) * width / 2}px`;
          speechBubble.style.top = `${(1 - projected.y) * height / 2}px`;
        }
      } else speechBubble.hidden = true;
    }
    renderer.render(scene, camera);
    if (!host.hasAttribute('data-rendered')) host.setAttribute('data-rendered', '');
  });
  // Development only: browser checks place the traveler next to an activity instead of steering
  // there by keys. Not present in production builds.
  if (process.env.NODE_ENV === 'development' && exploration) {
    (host as HTMLElement & {travelTest?: unknown}).travelTest = {
      teleport(x: number, z: number, heading?: number) {
        stand();
        clearMotion();
        body.position.set(x, exploration.elevation(x, z), z);
        if (heading !== undefined) body.rotation.y = heading;
      },
      spots: () => world.spots.map(({id, x, z, label}) => ({id, x, z, label})),
    };
  }
  return {
    visit,
    serveDrink,
    readGameTiming() { return gameSpot ? world.gameTiming?.(camera) : undefined; },
    throwStone(count: number) {
      // Aiming games (a bow, a camera) act at once from chest height, without the sidearm throw.
      if (gameSpot?.gesture === 'aim') {
        world.throwStone?.(count, new THREE.Vector3(0, 1.4, .35).applyQuaternion(body.quaternion).add(body.position), body.rotation.y);
        return;
      }
      stoneQueue.push(count);
    },
    showDice(value: 'rolling' | number | null) { world.showDice?.(value); },
    blowBubble,
    showBubble,
    setGame(open: boolean, spot?: Spot) {
      gameSpot = open ? spot : undefined;
      if (open) { stand(); clearMotion(); }
      keys.clear();
      character.setGame(open);
    },
    dispose() {
      renderer.setAnimationLoop(null);
      resize.disconnect();
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('webglcontextlost', lost);
      disposeScene();
      renderer.dispose();
      renderer.forceContextLoss();
      host.removeAttribute('data-rendered');
      delete host.dataset.bubblePhase;
      delete host.dataset.cafePhase;
      host.replaceChildren();
    },
  };
}
