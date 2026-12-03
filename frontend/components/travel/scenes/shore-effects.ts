import * as THREE from 'three';

export function createShoreEffects(scene: THREE.Scene, level: number, low: boolean) {
  const rings = Array.from({length: 12}, () => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(.88, 1, 28),
      new THREE.MeshBasicMaterial({color: '#e3fff7', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide}));
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    scene.add(mesh);
    return {mesh, birth: -Infinity, strength: 0};
  });
  const particles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({color: '#e9fbf7', transparent: true, opacity: .86, depthWrite: false}), low ? 120 : 320);
  particles.count = 0;
  particles.frustumCulled = false;
  particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(particles);
  const model = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0), velocity = new THREE.Vector3();
  const drops: {x: number; y: number; z: number; dx: number; dz: number; dy: number; birth: number; size: number}[] = [];
  const gravity = 9.8;
  function trim() {
    if (drops.length > particles.instanceMatrix.count) drops.splice(0, drops.length - particles.instanceMatrix.count);
  }
  let cursor = 0;

  return {
    burst(time: number, x: number, z: number, heading: number, strength: number, spray = true) {
      const ring = rings[cursor++ % rings.length];
      ring.mesh.position.set(x, level + .012, z);
      ring.birth = time;
      ring.strength = strength;
      if (!spray) return;
      const count = Math.ceil(strength * (low ? 12 : 23));
      for (let i = 0; i < count; i++) {
        const direction = heading + (Math.random() - .5) * (strength > .6 ? 2.2 : 4);
        const velocity = (.34 + Math.random() * 1.15) * strength;
        drops.push({x, y: .04, z, dx: Math.sin(direction) * velocity, dz: Math.cos(direction) * velocity,
          dy: (.9 + Math.random() * 2.6) * strength, birth: time, size: .012 + Math.random() * strength * .024});
      }
      trim();
    },
    // A sheet of water thrown by a hand or foot: most drops fly the way the limb moves, low and
    // fast near the middle of the fan, with a few larger, slower ones. Called every frame while the
    // limb sweeps through the surface, so the sheet follows the limb.
    spray(time: number, x: number, z: number, heading: number, strength: number, count: number, scale = 1) {
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - .5) * (Math.random() < .75 ? .7 : 1.6);
        const speed = (1.3 + Math.random() * 2.2) * strength * (1 - Math.abs(spread) * .35);
        const rise = (1.5 + Math.random() * 2.1) * strength;
        const big = Math.random() < .18;
        drops.push({x: x + (Math.random() - .5) * .08, y: .02, z: z + (Math.random() - .5) * .08,
          dx: Math.sin(heading + spread) * speed, dz: Math.cos(heading + spread) * speed, dy: rise * (big ? .75 : 1),
          birth: time, size: scale * (big ? .015 + Math.random() * .009 : .005 + Math.random() * .009)});
      }
      trim();
    },
    ring(time: number, x: number, z: number, strength: number) {
      const ring = rings[cursor++ % rings.length];
      ring.mesh.position.set(x, level + .012, z);
      ring.birth = time;
      ring.strength = strength;
    },
    update(time: number) {
      for (const ring of rings) {
        const age = time - ring.birth;
        ring.mesh.visible = age < 1.35;
        if (!ring.mesh.visible) continue;
        ring.mesh.scale.setScalar(.11 + age * (.44 + ring.strength * 1.1));
        ring.mesh.material.opacity = Math.max(0, 1 - age / 1.35) ** 1.6 * (.15 + ring.strength * .42);
      }
      let active = 0;
      for (let i = drops.length - 1; i >= 0; i--) {
        const drop = drops[i];
        const age = time - drop.birth;
        const height = drop.y + drop.dy * age - gravity / 2 * age * age;
        if (height < -.02 || age > 1.3) { drops.splice(i, 1); continue; }
        model.position.set(drop.x + drop.dx * age, level + height, drop.z + drop.dz * age);
        // Drops stretch along their flight, more the faster they go.
        velocity.set(drop.dx, drop.dy - gravity * age, drop.dz);
        const speed = velocity.length();
        model.quaternion.setFromUnitVectors(up, velocity.divideScalar(speed || 1));
        model.scale.set(drop.size, drop.size * (1 + speed * .32), drop.size);
        model.updateMatrix();
        particles.setMatrixAt(active++, model.matrix);
      }
      particles.count = active;
      if (active) particles.instanceMatrix.needsUpdate = true;
    },
  };
}
