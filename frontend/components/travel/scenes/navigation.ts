import {Vector3} from 'three';

type Blocked = (x: number, z: number) => boolean;

export function routeBetween(start: Vector3, end: Vector3, blocked: Blocked): Vector3[] {
  function clear(from: Vector3, to: Vector3) {
    const samples = Math.ceil(from.distanceTo(to) / .19);
    for (let step = 1; step <= samples; step++) {
      const ratio = step / samples;
      if (blocked(from.x + (to.x - from.x) * ratio, from.z + (to.z - from.z) * ratio)) return false;
    }
    return true;
  }
  if (clear(start, end)) return [end.clone()];

  const spacing = .5;
  const pointAt = (x: number, z: number) => new Vector3(x * spacing, 0, z * spacing);
  type Cell = {x: number; z: number; point: Vector3; previous?: Cell};
  const x = Math.round(start.x / spacing);
  const z = Math.round(start.z / spacing);
  const visited = new Set<string>();
  const queue: Cell[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const point = pointAt(x + dx, z + dz);
    if (blocked(point.x, point.z) || !clear(start, point)) continue;
    queue.push({x: x + dx, z: z + dz, point});
    visited.add(`${x + dx},${z + dz}`);
  }
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    if (cell.point.distanceTo(end) < spacing * 2 && clear(cell.point, end)) {
      const nodes = [end.clone()];
      for (let previous: Cell | undefined = cell; previous; previous = previous.previous) nodes.push(previous.point);
      nodes.reverse();
      const route: Vector3[] = [];
      let from = start;
      for (let index = 0; index < nodes.length; index++) {
        while (index < nodes.length - 1 && clear(from, nodes[index + 1])) index++;
        from = nodes[index];
        route.push(from);
      }
      return route;
    }
    for (const [dx, dz] of [[1,0], [-1,0], [0,1], [0,-1]]) {
      const nx = cell.x + dx;
      const nz = cell.z + dz;
      const key = `${nx},${nz}`;
      if (visited.has(key)) continue;
      const point = pointAt(nx, nz);
      if (blocked(point.x, point.z) || !clear(cell.point, point)) continue;
      visited.add(key);
      queue.push({x: nx, z: nz, point, previous: cell});
    }
  }
  return [];
}
