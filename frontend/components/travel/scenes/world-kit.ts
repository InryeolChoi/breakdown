import * as THREE from 'three';
import {solidFromMesh, type Solid} from './character-collision';
import {isCoastModel, loadCoastCharacters, type CoastTravelerFactory} from './quaternius-traveler';

// Building blocks shared by the destinations: the character loader, sky, sun, low-poly terrain,
// colliders and drifting particles. Each destination keeps its own layout and content.

/**
 * Loads the skinned travelers for a destination. `avatar` comes from `?avatar=` (beach | casual |
 * formal | legacy) and `shading` from `?shading=`. A failed download falls back to the built-in
 * travelers so the place still opens.
 */
export async function prepareTravelers(avatar: string | null, shading?: string | null): Promise<CoastTravelerFactory | undefined> {
  if (avatar === 'legacy') return undefined;
  try {
    return await loadCoastCharacters(isCoastModel(avatar) ? avatar : 'beach', shading === 'original' ? 'original' : 'smooth');
  } catch (error) {
    console.warn('Skinned travelers unavailable; using the built-in travelers.', error);
    return undefined;
  }
}

export function gradientSky(scene: THREE.Scene, low: string, high: string, sun: THREE.Vector3, glare = '#574a33') {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      low: {value: new THREE.Color(low)}, high: {value: new THREE.Color(high)},
      sun: {value: sun.clone().normalize()}, glare: {value: new THREE.Color(glare)},
    },
    vertexShader: 'varying vec3 vDirection; void main(){vDirection=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      varying vec3 vDirection; uniform vec3 low; uniform vec3 high; uniform vec3 sun; uniform vec3 glare;
      void main() {
        vec3 ray=normalize(vDirection);
        vec3 result=mix(low,high,smoothstep(-.05,.63,ray.y));
        float shine=max(dot(ray,sun),0.0);
        result+=glare*pow(shine,17.0);
        gl_FragColor=vec4(result,1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -10;
  scene.add(dome);
  return dome;
}

export function sunlight(scene: THREE.Scene, {sky, ground, sun, hemisphere = 1.9, intensity = 2.2, from = [-27, 38, -23], reach = 40}:
  {sky: string; ground: string; sun: string; hemisphere?: number; intensity?: number; from?: [number, number, number]; reach?: number}) {
  scene.add(new THREE.HemisphereLight(sky, ground, hemisphere));
  const light = new THREE.DirectionalLight(sun, intensity);
  light.position.set(...from);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  Object.assign(light.shadow.camera, {left: -reach, right: reach, top: reach, bottom: -reach, near: .5, far: 130});
  light.shadow.normalBias = .055;
  light.shadow.bias = -.00015;
  scene.add(light, light.target);
  return light;
}

/** A faceted ground patch whose height and colour come from functions, like the Quy Nhon sand. */
export function terrain(scene: THREE.Scene, {width, depth, x = 0, z = 0, segments = 64, height, color}: {
  width: number; depth: number; x?: number; z?: number; segments?: number;
  height: (x: number, z: number) => number; color: (x: number, z: number, y: number) => THREE.ColorRepresentation;
}) {
  const geometry = new THREE.PlaneGeometry(width, depth, segments, Math.round(segments * depth / width)).toNonIndexed();
  geometry.rotateX(-Math.PI / 2);
  const points = geometry.attributes.position;
  const colors: number[] = [];
  const shade = new THREE.Color();
  for (let i = 0; i < points.count; i++) {
    const px = points.getX(i) + x, pz = points.getZ(i) + z;
    points.setXYZ(i, px, height(px, pz), pz);
  }
  for (let i = 0; i < points.count; i += 3) {
    // One colour per triangle, taken at its centre, keeps the low-poly look.
    const cx = (points.getX(i) + points.getX(i + 1) + points.getX(i + 2)) / 3;
    const cy = (points.getY(i) + points.getY(i + 1) + points.getY(i + 2)) / 3;
    const cz = (points.getZ(i) + points.getZ(i + 1) + points.getZ(i + 2)) / 3;
    shade.set(color(cx, cz, cy));
    for (let k = 0; k < 3; k++) colors.push(shade.r, shade.g, shade.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({vertexColors: true, roughness: .95, flatShading: true}));
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

/**
 * Collects colliders while placing simple shapes. `top` makes the shape something to stand on
 * (a step, a deck); otherwise it blocks the player and the camera.
 */
export function colliders(solids: Solid[] = []) {
  const material = new Map<string, THREE.MeshStandardMaterial>();
  function paint(color: string, roughness = .84) {
    const key = `${color}/${roughness}`;
    if (!material.has(key)) material.set(key, new THREE.MeshStandardMaterial({color, roughness}));
    return material.get(key)!;
  }
  function place(mesh: THREE.Mesh, parent: THREE.Object3D, name: string | undefined, top: boolean, shadow: boolean) {
    parent.add(mesh);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    if (name) solids.push(solidFromMesh(name, mesh, top));
    return mesh;
  }
  return {
    solids,
    paint,
    box(parent: THREE.Object3D, name: string | undefined, color: string, w: number, h: number, d: number,
      x: number, y: number, z: number, {yaw = 0, top = false, shadow = true, roughness = .84} = {}) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(color, roughness));
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      return place(mesh, parent, name, top, shadow);
    },
    cylinder(parent: THREE.Object3D, name: string | undefined, color: string, top: number, bottom: number, h: number,
      x: number, y: number, z: number, {sides = 10, stand = false, shadow = true} = {}) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, sides), paint(color));
      mesh.position.set(x, y, z);
      return place(mesh, parent, name, stand, shadow);
    },
    add(mesh: THREE.Mesh, name: string, top = false) {
      solids.push(solidFromMesh(name, mesh, top));
      return mesh;
    },
  };
}

/**
 * Drifting points (snow, steam, petals, sparks) recycled inside a box. `drift` returns the velocity
 * for a particle at a time; particles leaving the box re-enter at the opposite side.
 */
// A round sprite with a soft edge, so flakes, steam and petals are not drawn as squares.
let dot: THREE.CanvasTexture | undefined;
function softDot() {
  if (dot) return dot;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  const fade = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(.45, 'rgba(255,255,255,.75)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = fade;
  context.fillRect(0, 0, 64, 64);
  dot = new THREE.CanvasTexture(canvas);
  return dot;
}

export function drifting(scene: THREE.Scene, {count, color, size, min, max, opacity = .9, drift, additive = false}: {
  count: number; color: string; size: number; min: THREE.Vector3; max: THREE.Vector3; opacity?: number; additive?: boolean;
  drift: (index: number, time: number, out: THREE.Vector3) => void;
}) {
  const positions = new Float32Array(count * 3);
  const span = max.clone().sub(min);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = min.x + Math.random() * span.x;
    positions[i * 3 + 1] = min.y + Math.random() * span.y;
    positions[i * 3 + 2] = min.z + Math.random() * span.z;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({color, size, transparent: true, opacity, map: softDot(),
    depthWrite: false, sizeAttenuation: true, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending}));
  points.frustumCulled = false;
  scene.add(points);
  const velocity = new THREE.Vector3();
  let last = 0;
  return {
    points,
    update(time: number, reduced: boolean) {
      const dt = Math.min(.05, time - last);
      last = time;
      if (reduced) return;
      for (let i = 0; i < count; i++) {
        drift(i, time, velocity);
        for (let axis = 0; axis < 3; axis++) {
          const low = min.getComponent(axis), size = span.getComponent(axis);
          let value = positions[i * 3 + axis] + velocity.getComponent(axis) * dt;
          if (value < low) value += size; else if (value > low + size) value -= size;
          positions[i * 3 + axis] = value;
        }
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}

/** Smooth 2D value noise for terrain, deterministic per seed. */
export function ridges(x: number, z: number, seed = 0) {
  return Math.sin(x * .071 + seed) * Math.cos(z * .063 - seed * .7) * .6 +
    Math.sin(x * .19 + z * .13 + seed * 1.3) * .25 + Math.sin(x * .41 - z * .37 + seed * 2.1) * .1;
}
