import * as THREE from 'three';
import { beam, box, cylinder, ellipse, light, palm, type World } from './model';

export function build(scene: THREE.Scene): World {
  light(scene, '#e4fcff', '#d5b78c', '#fff0ca', 2.9);
  box(scene, '#4daab2', 160, .7, 150, 0, -.61, -33);
  box(scene, '#f0d2a0', 31, .55, 19, 0, -.28, 5.2, -.04);
  const shore = ellipse(scene, '#82c6bc', 1, 0, -.23, -4.17, 17.4, .15, 2.1, 32);
  const waves = Array.from({length: 12}, (_, i) =>
    ellipse(scene, i % 2 ? '#a8e0d3' : '#b2e9dc', 1, i * 3 - 17, -.224, -6.2 - i % 3,
      2 + i % 3, .012, .055, 12));
  for (let i = 0; i < 9; i++) {
    const x = -48 + i * 12;
    ellipse(scene, '#82a9a0', 1, x, -.65, -35 - i % 3 * 3, 12, 2 + i % 4, 4, 9);
    ellipse(scene, '#eff5df', 1, x + 5, 9 + i % 3, -49, 6.6, 1.16, 2.8, 12);
  }
  const palms = [[-10, -1, 4.4], [-7.2, -.4, 3.8], [8, -.6, 4.8], [11, .75, 5.1], [-12, 5, 5.1]]
    .map(([x, z, h]) => palm(scene, x, z, h));
  const sling = new THREE.Group();
  sling.position.set(8.9, .79, .56);
  sling.rotation.y = -.38;
  scene.add(sling);
  const fabric = new THREE.BufferGeometry();
  const cloth: number[] = [];
  const colors: number[] = [];
  const stripes = ['#ce785f', '#da8a67', '#f6d493', '#d98a66'];
  function edge(x: number, side: number) {
    return [x, .23 * x * x, side * (.18 + .51 * Math.cos(x * Math.PI / 3.4))];
  }
  for (let i = 0; i < 16; i++) {
    const left = -1.7 + i * 3.4 / 16;
    const right = left + 3.4 / 16;
    cloth.push(...edge(left, -1), ...edge(right, -1), ...edge(right, 1),
      ...edge(left, -1), ...edge(right, 1), ...edge(left, 1));
    const color = new THREE.Color(stripes[i % stripes.length]);
    for (let vertex = 0; vertex < 6; vertex++) colors.push(color.r, color.g, color.b);
  }
  fabric.setAttribute('position', new THREE.Float32BufferAttribute(cloth, 3));
  fabric.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  fabric.computeVertexNormals();
  sling.add(new THREE.Mesh(fabric, new THREE.MeshStandardMaterial({vertexColors: true, side: THREE.DoubleSide})));
  for (const side of [-1, 1]) {
    const post = new THREE.Vector3(side * 2.19, 1.08, 0);
    beam(sling, '#a97854', .079, new THREE.Vector3(post.x, -.77, 0), post);
    for (const corner of [-1, 1])
      beam(sling, '#deb88a', .027, new THREE.Vector3(...edge(side * 1.7, corner)), post);
  }
  const boat = new THREE.Group();
  boat.position.set(-6, -.02, -9);
  scene.add(boat);
  ellipse(boat, '#336b7a', 1, 0, .24, 0, 2.36, .54, .78, 12);
  ellipse(boat, '#d09353', 1, 0, .52, 0, 2.09, .14, .62, 12);
  box(boat, '#eed8a3', 1.3, .68, .95, -.22, .88, 0);
  box(boat, '#4b7381', 1.55, .12, 1.12, -.22, 1.27, 0);
  beam(boat, '#c18a57', .046, new THREE.Vector3(.98, .6, 0), new THREE.Vector3(.98, 2.2, 0));
  box(boat, '#e4875f', .42, .24, .036, 1.2, 2.12, 0);
  for (let i = 0; i < 24; i++) {
    const x = Math.sin(i * 13.3) * 13;
    const z = 1 + Math.cos(i * 19.1) * 3.7;
    ellipse(scene, '#dec096', .15 + i % 4 * .041, x, .03, z, 1.8, .22, 1.2, 7);
  }
  const shells = new THREE.Group();
  shells.position.set(-4.7, 0, 1.75);
  scene.add(shells);
  for (let i = 0; i < 5; i++) {
    const foot = cylinder(shells, i % 2 ? '#f9ece7' : '#e39180', .035, .16, .1,
      Math.cos(i * 2.32) * .46, .08, Math.sin(i * 2.32) * .33, 9);
    foot.rotation.z = -.34 + i * .16;
  }
  const splash = new THREE.Group();
  scene.add(splash);
  const rings = Array.from({length: 6}, (_, i) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(.76, 1, 24),
      new THREE.MeshBasicMaterial({color: '#e1ffff', transparent: true, opacity: 0, depthWrite: false}));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(3 + i * .55, -.21, -6 - i * 1.4);
    splash.add(ring);
    return ring;
  });
  function throwStone(count: number) {
    const start = performance.now() / 1000;
    const stone = ellipse(scene, '#9b7864', .12, 2.8, .9, -3);
    activeThrow?.stone.removeFromParent();
    if (activeThrow) { activeThrow.stone.geometry.dispose(); activeThrow.stone.material.dispose(); }
    activeThrow = {count, start, stone};
  }
  let activeThrow: {count: number; start: number; stone: ReturnType<typeof ellipse>} | undefined;

  return {
    throwStone,
    onVisit(spot) {
      if (spot.id === 'shell') {
        const shell = shells.children.find(item => item.visible);
        if (shell) shell.visible = false;
        else spot.feedback = '주변의 조개를 모두 주웠어요.';
      }
    },
    background: '#b5dddd', fog: '#b5dddd', camera: [10, 9, 19], target: [0, 1, -2],
    spawn: [0, 4.1], bounds: [-14.2, 14.2, -3.6, 13],
    blocks: [[6.7, 11, -.06, 1.17], [-10.4, -9.6, -1.4, -.6], [-7.6, -6.8, -.8, 0]],
    spots: [{id: 'hammock', label: '해먹에 눕기', x: 8.9, z: .56, height: 1.6, pose: 'lie', seatY: .86, rotation: Math.PI / 2 - .38},
      {id: 'shell', label: '조개 줍기', x: -4.7, z: 1.75, feedback: '작은 분홍 조개를 주웠어요.'},
      {id: 'walk', label: '해변 산책', x: -.5, z: -2.94, feedback: '모래사장을 따라 걸어보세요.'},
      {id: 'skip', label: '물수제비', x: 3.1, z: -3.25}],
    animate(time, reduced) {
      if (!reduced) {
        shore.scale.z = 2.1 + Math.sin(time * 1.3) * .29;
        waves.forEach((wave, index) => { wave.position.z = -6.2 - index % 3 + Math.sin(time * 1.5 + index) * .38; });
        palms.forEach((tree, i) => { tree.rotation.z = Math.sin(time * 1.1 + i) * .018; });
        boat.position.y = Math.sin(time * 1.65) * .11;
        boat.rotation.z = Math.sin(time * 1.47) * .035;
      }
      if (!activeThrow) return;
      const {count, start, stone} = activeThrow;
      const elapsed = performance.now() / 1000 - start;
      const flight = Math.max(0, (elapsed - .33) / .25);
      stone.visible = flight < count;
      stone.position.set(2.8 + flight * .55, elapsed < .33 ? .95 * (1 - elapsed / .33) : -.11 + Math.abs(Math.sin(flight * Math.PI)) * .5, -3 - Math.min(1, elapsed / .33) * 3 - flight * 1.4);
      rings.forEach((ring, i) => {
        const age = elapsed - .33 - i * .25;
        ring.material.opacity = i < count && age >= 0 ? Math.max(0, .8 - age * 1.15) : 0;
        ring.scale.setScalar(Math.max(.1, age * 1.9));
      });
      if (elapsed > 3) {
        stone.removeFromParent();
        stone.geometry.dispose();
        stone.material.dispose();
        activeThrow = undefined;
      }
    },
  };
}
