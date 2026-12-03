import * as THREE from 'three';

const radius = .29;
const height = 1.62;
const stepHeight = .24;
const uphillLimit = .68;
const sampleDistance = .20;

export type Solid = {
  name: string;
  bounds: THREE.Box3;
  footprint: THREE.Vector2[];
  top?: THREE.Mesh;
};

type Surface = {
  elevation(x: number, z: number): number;
  allows(x: number, z: number): boolean;
  waterDepth(x: number, z: number): number;
  solids: Solid[];
  surfaces: THREE.Mesh[];
};

function cross(a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

export function solidFromMesh(name: string, mesh: THREE.Mesh, top = false): Solid {
  mesh.updateWorldMatrix(true, false);
  const world = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const vertices = mesh.geometry.getAttribute('position');
  const points: THREE.Vector2[] = [];
  for (let i = 0; i < vertices.count; i++) {
    world.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
    bounds.expandByPoint(world);
    points.push(new THREE.Vector2(world.x, world.z));
  }
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  function half(sorted: THREE.Vector2[]) {
    const chain: THREE.Vector2[] = [];
    for (const point of sorted) {
      while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  }
  return {name, bounds, footprint: [...half(points), ...half(points.reverse())], top: top ? mesh : undefined};
}

export function createCharacterCollision(surface: Surface, bounds: readonly number[]) {
  const [minX, maxX, minZ, maxZ] = bounds;
  const normal = new THREE.Vector2();
  const active = new THREE.Vector2();
  const desired = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const point = new THREE.Vector3();
  let contact = '';
  let cameraContact = '';

  function outside(x: number, z: number, inset: number) {
    return x < minX + inset || x > maxX - inset || z < minZ + inset || z > maxZ - inset ||
      !surface.allows(x, z) || (inset > 0 &&
        (!surface.allows(x - inset, z) || !surface.allows(x + inset, z) ||
          !surface.allows(x, z - inset) || !surface.allows(x, z + inset)));
  }

  // A vertical capsule projects to a circle in the movement plane.
  function overlaps(x: number, z: number, padding: number, solid: Solid) {
    const {min, max} = solid.bounds;
    if (x < min.x - padding || x > max.x + padding || z < min.z - padding || z > max.z + padding) return false;
    let inside = true;
    let closest = Infinity;
    let nearestX = 0, nearestZ = 0;
    let offsetX = 0, offsetZ = 0;
    const polygon = solid.footprint;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const dx = b.x - a.x, dz = b.y - a.y;
      const px = x - a.x, pz = z - a.y;
      if (dx * pz - dz * px < 0) inside = false;
      const lengthSquared = dx * dx + dz * dz;
      if (lengthSquared < 1e-12) continue;
      const t = THREE.MathUtils.clamp((px * dx + pz * dz) / lengthSquared, 0, 1);
      const ox = px - dx * t, oz = pz - dz * t;
      const distance = ox * ox + oz * oz;
      if (distance < closest) {
        closest = distance;
        nearestX = dz;
        nearestZ = -dx;
        offsetX = ox;
        offsetZ = oz;
      }
    }
    if (!inside && closest >= padding ** 2) return false;
    if (inside || closest < 1e-10) normal.set(nearestX, nearestZ).normalize();
    else normal.set(offsetX, offsetZ).normalize();
    return true;
  }

  function topAt(solid: Solid, x: number, z: number) {
    if (!solid.top) return solid.bounds.max.y;
    ray.ray.origin.set(x, solid.bounds.max.y + .15, z);
    ray.ray.direction.set(0, -1, 0);
    return ray.intersectObject(solid.top, false)[0]?.point.y;
  }

  function floor(x: number, z: number, maxStepFrom = -Infinity) {
    let ground = surface.elevation(x, z);
    for (const solid of surface.solids) {
      if (!solid.top || solid.bounds.min.y > maxStepFrom + stepHeight || solid.bounds.max.y < ground) continue;
      if (!overlaps(x, z, 0, solid)) continue;
      const roof = topAt(solid, x, z);
      if (roof !== undefined && roof <= maxStepFrom + stepHeight) ground = Math.max(ground, roof);
    }
    return ground;
  }

  function blocks(x: number, z: number, foot: number, padding: number, ceiling: number, allowStep: boolean) {
    for (const solid of surface.solids) {
      if (foot >= solid.bounds.max.y - .004 || ceiling <= solid.bounds.min.y || !overlaps(x, z, padding, solid)) continue;
      if (allowStep && solid.top) {
        // Sample toward the obstacle so the capsule can step up before its center reaches the edge.
        const roof = topAt(solid, x, z) ?? topAt(solid, x - normal.x * padding, z - normal.y * padding);
        if (roof !== undefined && roof <= foot + stepHeight && solid.bounds.max.y <= foot + stepHeight + .08) continue;
      }
      return solid.name;
    }
    return '';
  }

  function boundary(x: number, z: number) {
    if (!outside(x, z, radius)) return false;
    normal.set(Number(x < minX + radius) - Number(x > maxX - radius), Number(z < minZ + radius) - Number(z > maxZ - radius));
    if (!normal.lengthSq()) {
      normal.set(Number(!outside(x + radius, z, radius)) - Number(!outside(x - radius, z, radius)),
        Number(!outside(x, z + radius, radius)) - Number(!outside(x, z - radius, radius)));
    }
    normal.normalize();
    return true;
  }

  function blockedMove(x: number, z: number, foot: number, fromX: number, fromZ: number, airborne: boolean, swimming: boolean) {
    if (boundary(x, z)) return '경계';
    const ground = surface.elevation(x, z);
    const rise = ground - surface.elevation(fromX, fromZ);
    if (!airborne && !swimming && rise > .003) {
      const dx = (surface.elevation(x + sampleDistance, z) - surface.elevation(x - sampleDistance, z)) / (2 * sampleDistance);
      const dz = (surface.elevation(x, z + sampleDistance) - surface.elevation(x, z - sampleDistance)) / (2 * sampleDistance);
      if (Math.hypot(dx, dz) > uphillLimit && dx * (x - fromX) + dz * (z - fromZ) > .0001) {
        normal.set(-dx, -dz).normalize();
        return '급경사';
      }
    }
    if (airborne && ground > foot + .075) {
      normal.set(fromX - x, fromZ - z).normalize();
      return '지형';
    }
    if (!airborne && rise > stepHeight) {
      normal.set(fromX - x, fromZ - z).normalize();
      return '단차';
    }
    const base = airborne || swimming ? foot : Math.max(foot, ground);
    return blocks(x, z, base, radius, base + height, !airborne && !swimming);
  }

  function move(position: THREE.Vector3, delta: THREE.Vector3, foot: number, airborne: boolean, swimming: boolean) {
    contact = '';
    const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.z) / .085));
    desired.set(delta.x / steps, delta.z / steps);
    for (let i = 0; i < steps; i++) {
      active.copy(desired);
      for (let slide = 0; slide < 3 && active.lengthSq() > 1e-10; slide++) {
        const x = position.x + active.x, z = position.z + active.y;
        const reason = blockedMove(x, z, foot, position.x, position.z, airborne, swimming);
        if (!reason) {
          position.x = x;
          position.z = z;
          break;
        }
        contact = reason;
        const into = active.dot(normal);
        if (!normal.lengthSq() || into >= -1e-6) break;
        active.addScaledVector(normal, -into);
      }
    }
  }

  function cameraDistance(origin: THREE.Vector3, direction: THREE.Vector3, wanted: number) {
    cameraContact = '';
    for (let i = .12; i <= wanted; i += .14) {
      point.copy(origin).addScaledVector(direction, i);
      if (point.y - .17 < surface.elevation(point.x, point.z)) cameraContact = '지형';
      else cameraContact = blocks(point.x, point.z, point.y - .17, .17, point.y + .17, false);
      if (cameraContact) return Math.max(.04, i - .19);
    }
    return wanted;
  }

  function ceiling(x: number, z: number, foot: number, targetFoot: number) {
    let limit = targetFoot;
    for (const solid of surface.solids) {
      const underside = solid.bounds.min.y - height - .004;
      if (underside < foot || underside >= limit || !overlaps(x, z, radius, solid)) continue;
      limit = underside;
    }
    return limit;
  }

  return {
    radius, height, floor, move, cameraDistance, ceiling,
    contact: () => contact,
    cameraContact: () => cameraContact,
    blocked(x: number, z: number) {
      const ground = surface.elevation(x, z);
      return boundary(x, z) || !!blocks(x, z, ground, radius, ground + height, true);
    },
    reachable(fromX: number, fromZ: number, x: number, z: number) {
      const distance = Math.hypot(x - fromX, z - fromZ);
      for (let offset = .15; offset < distance - .63; offset += .15) {
        const sampleX = THREE.MathUtils.lerp(fromX, x, offset / distance);
        const sampleZ = THREE.MathUtils.lerp(fromZ, z, offset / distance);
        const ground = surface.elevation(sampleX, sampleZ);
        if (blocks(sampleX, sampleZ, ground, .085, ground + .9, true)) return false;
      }
      return true;
    },
  };
}

export function addCollisionDebug(scene: THREE.Scene, surface: Surface, bounds: readonly number[],
  collision: ReturnType<typeof createCharacterCollision>) {
  const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(collision.radius, collision.height - collision.radius * 2, 5, 10),
    new THREE.MeshBasicMaterial({color: '#77f0ff', wireframe: true, depthTest: false, transparent: true, opacity: .55}));
  capsule.renderOrder = 8;
  scene.add(capsule);
  const lines: number[] = [];
  for (const solid of surface.solids) {
    const {min, max} = solid.bounds;
    solid.footprint.forEach((from, i) => {
      const to = solid.footprint[(i + 1) % solid.footprint.length];
      lines.push(from.x, min.y, from.y, from.x, max.y, from.y,
        from.x, max.y, from.y, to.x, max.y, to.y,
        from.x, min.y, from.y, to.x, min.y, to.y);
    });
  }
  const wire = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)),
    new THREE.LineBasicMaterial({color: '#fc8a59', transparent: true, opacity: .75}));
  scene.add(wire);
  const positions: number[] = [], colors: number[] = [];
  const color = new THREE.Color();
  for (let x = bounds[0]; x <= bounds[1]; x += 2) for (let z = bounds[2]; z <= bounds[3]; z += 2) {
    const ground = surface.elevation(x, z);
    positions.push(x, ground + .06, z);
    const slope = Math.hypot(surface.elevation(x + .2, z) - surface.elevation(x - .2, z),
      surface.elevation(x, z + .2) - surface.elevation(x, z - .2)) / .4;
    color.set(collision.blocked(x, z) || slope > uphillLimit ? '#ff664f' :
      surface.waterDepth(x, z) > 0 ? '#60bbff' : '#80e274');
    colors.push(color.r, color.g, color.b);
  }
  const points = new THREE.Points(new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)),
  new THREE.PointsMaterial({vertexColors: true, size: .13}));
  scene.add(points);
  return capsule;
}
