import {BufferGeometry, MathUtils, Vector3} from 'three';

// The Quaternius meshes store one vertex per face corner, with many normals baked to the face
// direction, so the surface lights as hard facets even though material flatShading is off.
// This rewrites only the normal attribute: vertices that share a position average the normals of
// neighbouring faces within `creaseDegrees`. Sharper edges (hems, hair clumps) keep their facets.
// Vertex count, triangles, skin weights and animation stay untouched.
export function smoothNormals(geometry: BufferGeometry, creaseDegrees: number) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position || !normal) return;
  const index = geometry.index;
  const triangles = (index ? index.count : position.count) / 3;
  const corner = (t: number, k: number) => index ? index.getX(t * 3 + k) : t * 3 + k;
  const threshold = Math.cos(MathUtils.degToRad(creaseDegrees));

  // Area-weighted face normals and their unit directions.
  const faces = new Float32Array(triangles * 3);
  const units = new Float32Array(triangles * 3);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let t = 0; t < triangles; t++) {
    a.fromBufferAttribute(position, corner(t, 0));
    b.fromBufferAttribute(position, corner(t, 1));
    c.fromBufferAttribute(position, corner(t, 2));
    c.sub(b);
    a.sub(b);
    c.cross(a);
    faces.set([c.x, c.y, c.z], t * 3);
    const length = c.length() || 1;
    units.set([c.x / length, c.y / length, c.z / length], t * 3);
  }

  // Faces touching each welded position, and each vertex's own faces.
  const key = (v: number) => `${position.getX(v).toFixed(5)},${position.getY(v).toFixed(5)},${position.getZ(v).toFixed(5)}`;
  const welded = new Map<string, number[]>();
  const own: number[][] = Array.from({length: position.count}, () => []);
  for (let t = 0; t < triangles; t++) for (let k = 0; k < 3; k++) {
    const v = corner(t, k);
    own[v].push(t);
    const id = key(v);
    const list = welded.get(id);
    if (list) list.push(t); else welded.set(id, [t]);
  }

  const reference = new Vector3(), sum = new Vector3();
  for (let v = 0; v < position.count; v++) {
    if (!own[v].length) continue;
    reference.set(0, 0, 0);
    for (const t of own[v]) reference.x += units[t * 3], reference.y += units[t * 3 + 1], reference.z += units[t * 3 + 2];
    reference.normalize();
    sum.set(0, 0, 0);
    for (const t of welded.get(key(v))!) {
      if (units[t * 3] * reference.x + units[t * 3 + 1] * reference.y + units[t * 3 + 2] * reference.z < threshold) continue;
      sum.x += faces[t * 3];
      sum.y += faces[t * 3 + 1];
      sum.z += faces[t * 3 + 2];
    }
    if (sum.lengthSq() === 0) continue;
    sum.normalize();
    normal.setXYZ(v, sum.x, sum.y, sum.z);
  }
  normal.needsUpdate = true;
}

// Crease angle per Quaternius material name: skin smooths broadly, clothing and hair keep their cut.
// Small decals (eyes, brows, earrings) are left as authored.
export function creaseFor(material: string): number | undefined {
  if (material === 'Skin') return 70;
  if (/^(Eye|Eyebrows|Earrings)$/.test(material)) return undefined;
  if (material.startsWith('Hair')) return 42;
  return 38;
}

// Matte, non-metallic surfaces. The authored 0.4 metalness has no environment map to reflect,
// so it darkened the albedo and left a specular highlight on each facet.
export function surfaceFor(material: string) {
  if (material === 'Skin') return {roughness: .68, metalness: 0};
  if (material.startsWith('Hair')) return {roughness: .62, metalness: 0};
  if (/^(Eye|Eyebrows)$/.test(material)) return {roughness: .5, metalness: 0};
  if (/^(Gold|Earrings)$/.test(material)) return {roughness: .45, metalness: .35};
  return {roughness: .86, metalness: 0};
}
