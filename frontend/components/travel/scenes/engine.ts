import * as THREE from 'three';
import { box, ellipse, type Spot, type World } from './model';
import { routeBetween } from './navigation';

export type SceneControl = {
  visit(id: string): void;
  throwStone(count: number): void;
  showDice(value: 'rolling' | number | null): void;
};
type Build = (scene: THREE.Scene) => World;

export function mountWorld(
  host: HTMLDivElement, build: Build, low: boolean, onAction: (spot: Spot) => void, onFailure: (message: string) => void,
) {
  const scene = new THREE.Scene();
  const world = build(scene);
  const background = new THREE.Color(world.background);
  scene.background = background;
  if (world.fog) scene.fog = new THREE.Fog(world.fog, 29, 95);
  const camera = new THREE.PerspectiveCamera(41, 1, .1, 150);
  const center = new THREE.Vector3(...world.target);
  const offset = new THREE.Vector3(...world.camera).sub(center);
  let yaw = 0;
  let zoom = 1;
  const view = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const body = new THREE.Group();
  const [x, z] = world.spawn;
  body.position.set(x, 0, z);
  body.rotation.y = .24;
  scene.add(body);
  const person = new THREE.Group();
  body.add(person);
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
  const markers = world.spots.map(spot => {
    const button = document.createElement('button');
    button.className = 'world-marker';
    button.textContent = spot.label;
    button.onclick = () => visit(spot.id);
    return {spot, button};
  });

  function disposeScene() {
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
        material.dispose();
      }
    });
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({antialias: !low, powerPreference: 'low-power'});
  } catch {
    disposeScene();
    throw new Error('3D를 시작할 수 없어요. WebGL 2를 지원하는 브라우저에서 다시 시도해 주세요.');
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 1.65));
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '3D 여행 공간');
  host.append(canvas, ...markers.map(item => item.button));
  let width = 1;
  let height = 1;
  const resize = new ResizeObserver(() => {
    width = Math.max(host.clientWidth, 1);
    height = Math.max(host.clientHeight, 1);
    camera.aspect = width / height;
    camera.fov = width < 700 ? 54 : 41;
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
  let hasTarget = false;
  let remaining: THREE.Vector3[] = [];
  let pending: Spot | undefined;
  let resting: Spot | undefined;
  let drag: {id: number; x: number; y: number; previous: number; moved: boolean} | undefined;
  const isBlocked = (x: number, z: number) =>
    x < minX || x > maxX || z < minZ || z > maxZ ||
    world.blocks.some(([left, right, back, front]) => x > left - .23 && x < right + .23 && z > back - .23 && z < front + .23);

  function stand() {
    if (!resting) return;
    body.position.copy(target);
    person.rotation.x = 0;
    blanket.visible = false;
    for (const leg of legs) leg.rotation.x = 0;
    resting = undefined;
  }

  function arrive(spot: Spot) {
    if (spot.rotation !== undefined) body.rotation.y = spot.rotation;
    if (spot.pose) {
      resting = spot;
      body.position.set(spot.x, spot.seatY ?? 0, spot.z);
      if (spot.pose === 'sit') {
        person.position.y = -.42;
        for (const leg of legs) leg.rotation.x = -Math.PI / 2;
      } else {
        person.rotation.x = -Math.PI / 2;
        person.position.set(0, .30, .67);
        blanket.visible = spot.pose === 'blanket';
      }
    }
    world.onVisit?.(spot);
    onAction(spot);
  }

  function travelTo(point: THREE.Vector3, spot?: Spot) {
    const route = routeBetween(body.position, point, isBlocked);
    const first = route.shift();
    if (!first) return;
    pending = spot;
    target.copy(first);
    remaining = route;
    hasTarget = true;
  }

  function visit(id: string) {
    const spot = world.spots.find(item => item.id === id);
    if (!spot) return;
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
  function keydown(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLElement) ||
      event.target.closest('input, textarea, select, [contenteditable], dialog') || !directions.has(key)) return;
    event.preventDefault();
    keys.add(key);
  }
  function keyup(event: KeyboardEvent) { keys.delete(event.key.toLowerCase()); }
  function blur() { keys.clear(); }
  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, previous: event.clientX, moved: false};
    canvas.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    drag.moved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 7;
    if (drag.moved) yaw = THREE.MathUtils.clamp(yaw - (event.clientX - drag.previous) * .006, -.67, .83);
    drag.previous = event.clientX;
  }
  function up(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const moved = drag.moved;
    drag = undefined;
    if (moved) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(pointer, camera);
    if (!ray.ray.intersectPlane(ground, hit) || isBlocked(hit.x, hit.z)) return;
    stand();
    person.position.set(0, 0, 0);
    travelTo(hit);
  }
  function cancel() { drag = undefined; }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom + event.deltaY * .001, .63, 1.48);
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
    movement.set(0, 0, 0);
    keyboard.set(Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft')), 0,
      Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup')));
    if (keyboard.lengthSq()) {
      stand();
      person.position.set(0, 0, 0);
      hasTarget = false;
      pending = undefined;
      movement.copy(keyboard).normalize().applyAxisAngle(yAxis, yaw + Math.atan2(offset.x, offset.z)).multiplyScalar(1.83 * dt);
    } else if (hasTarget) {
      movement.subVectors(target, body.position);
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
      } else movement.setLength(Math.min(distance, 1.83 * dt));
    }
    waypoint.visible = hasTarget;
    waypoint.position.set(target.x, .038, target.z);
    shadow.position.set(body.position.x, .029, body.position.z);
    shadow.visible = !resting;
    if (!resting) {
      const {x, z} = body.position;
      if (!isBlocked(x + movement.x, z)) body.position.x += movement.x;
      if (!isBlocked(body.position.x, z + movement.z)) body.position.z += movement.z;
      const walking = Math.hypot(body.position.x - x, body.position.z - z) > .0001;
      stalled = hasTarget && !walking ? stalled + dt : 0;
      if (stalled > .4) { hasTarget = false; pending = undefined; }
      if (walking) body.rotation.y = Math.atan2(movement.x, movement.z);
      const step = reduced.matches ? 0 : walking ? Math.sin(time * 13) : 0;
      torso.position.y = .88 + (walking && !reduced.matches ? Math.abs(step) * .06 : 0);
      arms.forEach((arm, i) => { arm.rotation.x = step * .55 * (i ? 1 : -1); });
      legs.forEach((leg, i) => { leg.rotation.x = step * .54 * (i ? -1 : 1); });
    }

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
    camera.updateMatrixWorld();
    const screenScale = Math.min(1, width / 680);
    for (const {spot, button} of markers) {
      projected.set(spot.x, spot.height ?? .9, spot.z).project(camera);
      const screenX = (projected.x + 1) * width / 2;
      const screenY = (1 - projected.y) * height / 2;
      button.hidden = projected.z > 1 || screenX < 28 || screenX > width - 28 || screenY < 56 || screenY > height - 52;
      button.style.transform = `translate(${screenX}px,${screenY}px) translate(-50%, -50%) scale(${.85 + screenScale * .15})`;
    }
    world.animate?.(time, reduced.matches);
    renderer.render(scene, camera);
    if (!host.hasAttribute('data-rendered')) host.setAttribute('data-rendered', '');
  });
  return {
    visit,
    throwStone(count: number) { world.throwStone?.(count); },
    showDice(value: 'rolling' | number | null) { world.showDice?.(value); },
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
      host.replaceChildren();
    },
  };
}
