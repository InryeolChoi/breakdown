import * as THREE from 'three';
import { box, cylinder, ellipse, light, sign, type World } from './model';

export function build(scene: THREE.Scene): World {
  light(scene, '#d5e1ff', '#9e879a', '#ffd1a0', 2.6);
  box(scene, '#7b7294', 15, .5, 10, 0, -.47, 0);
  for (let i = 0; i < 20; i++) box(scene, i % 2 ? '#b69e9f' : '#aa9297', .73, .22, 9.9, -7.1 + i * .75, -.11, 0);
  box(scene, '#a19ab6', 15, 4.4, .24, 0, 2.2, -4.96);
  box(scene, '#b5a5bc', .24, 4.4, 10, -7.43, 2.2, 0);
  box(scene, '#706d91', 15, .12, .28, 0, .08, -4.83);
  box(scene, '#504d72', 6.25, 3.03, .13, 2.2, 2.57, -4.78);
  box(scene, '#6f8aa9', 5.98, 2.75, .12, 2.2, 2.56, -4.69);
  ellipse(scene, '#d9daf7', .32, 3.96, 3.45, -4.60, 1, 1, .08);
  for (let i = 0; i < 15; i++) {
    const h = .22 + Math.abs(Math.sin(i * 5)) * .65;
    box(scene, i % 2 ? '#596d8f' : '#626d89', .29, h, .06, -.65 + i * .4, 1.2 + h / 2, -4.57);
    box(scene, '#d9b7a4', .045, .055, .01, -.65 + i * .4, 1.36, -4.53);
  }
  const rain = new THREE.BufferGeometry();
  const coords = new Float32Array(60 * 6);
  const drops = Array.from({length: 60}, (_, i) => ({x: -.66 + (i * 97 % 593) / 100, y: (i * 73 % 245) / 100}));
  rain.setAttribute('position', new THREE.BufferAttribute(coords, 3));
  const streaks = new THREE.LineSegments(rain, new THREE.LineBasicMaterial({color: '#d9e8ff', transparent: true, opacity: .54}));
  streaks.frustumCulled = false;
  scene.add(streaks);
  box(scene, '#515474', .12, 2.95, .17, 2.2, 2.57, -4.48);
  box(scene, '#515474', 6.18, .12, .17, 2.2, 2.59, -4.48);
  box(scene, '#b9acc7', 6.68, .14, .45, 2.2, 1.11, -4.53);
  box(scene, '#766887', 3.55, .38, 4.2, -4.2, .22, -1.21);
  box(scene, '#766384', 3.48, 1.2, .26, -4.2, .62, -3.28);
  box(scene, '#ead8cc', 3.42, .34, 4.02, -4.2, .56, -1.2);
  box(scene, '#a77991', 3.46, .19, 2.81, -4.2, .81, -.58);
  for (let i = 0; i < 7; i++) box(scene, '#bb8da2', .025, .022, 2.78, -5.75 + i * .51, .915, -.58);
  ellipse(scene, '#f3e4d6', .65, -4.45, .83, -2.59, 1.29, .28, .72);
  ellipse(scene, '#d9bdce', .42, -3.28, .85, -2.59, .87, .42, .87);
  ellipse(scene, '#d3a884', 1, -.5, .011, 1.07, 3.24, .021, 1.77);
  ellipse(scene, '#dbb99d', 1, -.5, .028, 1.07, 2.97, .015, 1.52);
  box(scene, '#a47772', 3.78, .23, 1.5, 3.6, 1.27, -2.76);
  for (const x of [2, 5.19]) for (const z of [-3.30,-2.21]) box(scene, '#8b666d', .15, 1.16, .15, x, .58, z);
  box(scene, '#82708d', 1.02, .14, .96, 3.65, .67, -1.40);
  box(scene, '#8a7893', 1.02, .61, .11, 3.65, .98, -1.0);
  cylinder(scene, '#6e5f7f', .23, .31, .08, 4.91, 1.43, -3.1);
  cylinder(scene, '#7a6c85', .05, .05, .62, 4.91, 1.72, -3.1);
  cylinder(scene, '#f0c18a', .21, .46, .36, 4.91, 2.05, -3.1);
  const lamp = new THREE.PointLight('#ffbf80', 11, 8);
  lamp.position.set(4.91, 1.95, -3.1);
  scene.add(lamp);
  sign(scene, ['AIR MAIL'], -4.7, 2.8, -4.814, 1.7, .65, '#746685', '#f3dbc2');
  const paper = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position',
    new THREE.Float32BufferAttribute([2.76,1.41,-2.8, 3.86,1.46,-2.98, 2.97,1.53,-2.61, 2.85,1.41,-2.35, 2.97,1.53,-2.61, 3.86,1.46,-2.98], 3)),
    new THREE.MeshBasicMaterial({color: '#f7e3cc', side: THREE.DoubleSide}));
  scene.add(paper);
  return {
    background: '#7b819f', camera: [8, 8.1, 15], target: [0, 1.0, -1],
    spawn: [.32, 2.8], bounds: [-7, 7, -4.54, 4.63],
    blocks: [[-6.1, -2.4, -3.5, .93], [1.6, 5.6, -3.55, -1.88], [3.1, 4.18, -1.88, -.93]],
    spots: [
      {id: 'bed', label: '침대에 눕기', x: -4.2, z: -1.24, pose: 'lie', seatY: .92, height: 1.7},
      {id: 'window', label: '창밖 바라보기', x: .54, z: -3.99, rotation: Math.PI, height: 1.55, feedback: '창에 부딪히는 빗소리를 들어보세요.'},
      {id: 'blanket', label: '이불 뒤집어쓰기', x: -4.2, z: -.02, pose: 'blanket', seatY: .92, height: 1.2},
      {id: 'plane', label: '종이비행기', x: 3.55, z: -2.55, height: 1.95},
    ],
    animate(time, reduced) {
      drops.forEach(({x, y}, i) => {
        const dy = 1.31 + ((y + (reduced ? 0 : 10000 - time * 1.52)) % 2.45 + 2.45) % 2.45;
        coords.set([x, dy, -4.49, x - .042, dy - .10, -4.49], i * 6);
      });
      rain.attributes.position.needsUpdate = true;
    },
  };
}
