import * as THREE from 'three';
import { box, cylinder, ellipse, light, sign, type World } from './model';

export function build(scene: THREE.Scene): World {
  light(scene, '#f5f9ff', '#8f9ead', '#fff1d5', 2.7);
  box(scene, '#a9c9cf', 95, .5, 95, 0, -.9, -10);
  box(scene, '#697c91', 100, .1, 10, 0, -.58, -11.5);
  for (let i = -14; i <= 14; i++)
    box(scene, '#f4e0bc', 1.4, .02, .06, i * 1.9, -.52, -11.5);
  box(scene, '#8a9cae', 20, .7, 12.4, 0, -.45, .2);
  box(scene, '#c5d8dc', 20, .15, 12.4, 0, -.075, .2);
  for (let x = -9; x < 10; x++) box(scene, '#a6c0ca', .024, .012, 12.35, x, .007, .2);
  for (let z = -5; z < 7; z++) box(scene, '#a6c0ca', 20, .012, .024, 0, .007, z);
  box(scene, '#e9b66c', 18.9, .02, .08, 0, .025, 4.4);
  box(scene, '#324c61', 20, .37, .34, 0, 4.54, -5.85);
  box(scene, '#637d92', 20, .48, .28, 0, .24, -5.85);
  for (let i = 0; i <= 8; i++) box(scene, '#6f8ca3', .12, 4.3, .19, -10 + i * 2.5, 2.35, -5.85);
  for (let i = 0; i < 8; i++) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.42, 4.02),
      new THREE.MeshBasicMaterial({color: '#a9d9ff', transparent: true, opacity: .16, depthWrite: false}));
    glass.position.set(-8.75 + i * 2.5, 2.38, -5.82);
    scene.add(glass);
    box(scene, '#bad9e5', 2.28, .023, .025, glass.position.x, 3.86, -5.71);
  }
  box(scene, '#2d4b5f', 5.4, 1.0, .18, 4.98, 4.0, -5.57);
  sign(scene, ['DEPARTURES', 'TICKETS  /  WAITING AREA'], 4.98, 4.0, -5.47, 5.17, .83, '#2d4b5f', '#ffdca2');
  for (let i = 0; i < 5; i++) box(scene, '#4f8095', .57, .022, .10, 1.35 + i * .75, .021, 1.3);
  const plane = new THREE.Group();
  plane.position.set(-4.7, .85, -10);
  plane.rotation.y = .14;
  scene.add(plane);
  ellipse(plane, '#f5f2e7', 1, 0, .35, 0, 5.1, .68, .64);
  ellipse(plane, '#e9a45b', 1, -.1, .16, .06, 4.8, .35, .60);
  ellipse(plane, '#fdf6e7', 1, .12, .45, .02, 4.8, .62, .64);
  for (let i = 0; i < 12; i++) box(plane, '#385265', .21, .14, .035, -2.7 + i * .49, .57, .64);
  box(plane, '#304e65', .65, .19, .05, 3.78, .60, .46, -.27);
  const wing = box(plane, '#d6edf0', 1.65, .13, 7, -.5, .24, 0, -.37);
  wing.rotation.z = .03;
  box(plane, '#e29247', .98, 1.8, .18, -4, 1.03, 0).rotation.z = .24;
  for (const z of [-1.6, 1.6]) {
    ellipse(plane, '#cddfe5', .56, .5, .03, z, 1.25, .65, .65);
    ellipse(plane, '#3b647b', .3, 1.03, .03, z, .42, .8, .8);
  }
  for (const x of [-1.3, 2.8]) cylinder(plane, '#253d4c', .24, .24, .25, x, -.45, .32).rotation.x = Math.PI / 2;

  box(scene, '#26506a', 5, 1.13, 1.45, 3.8, .56, -2.52);
  box(scene, '#faf0d5', 5.15, .18, 1.56, 3.8, 1.18, -2.52);
  box(scene, '#d6964c', 4.78, .09, .04, 3.8, .77, -1.78);
  sign(scene, ['TICKETS', 'BREAKDOZE INTERNATIONAL'], 3.8, .46, -1.77, 3, .59, '#26506a', '#f8dfac');
  for (const x of [2.7, 4.7]) {
    box(scene, '#375c69', .72, .47, .17, x, 1.49, -2.68);
    box(scene, '#a6d8cf', .60, .32, .02, x, 1.51, -2.58);
  }
  const die = new THREE.Group();
  die.position.set(3.85, 1.58, -2.08);
  die.rotation.y = .32;
  scene.add(die);
  box(die, '#ffedd0', .65, .65, .65, 0, 0, 0);
  const counts = [
    [[0, 0]], [[-.17, .17], [.17, -.17]], [[-.17, .17], [0, 0], [.17, -.17]],
    [[-.17, -.17], [-.17, .17], [.17, -.17], [.17, .17]],
    [[-.17, -.17], [-.17, .17], [0, 0], [.17, -.17], [.17, .17]],
    [[-.17, -.17], [-.17, 0], [-.17, .17], [.17, -.17], [.17, 0], [.17, .17]],
  ];
  const rotations = [[0, 0], [-Math.PI / 2, 0], [0, Math.PI / 2], [0, -Math.PI / 2], [Math.PI / 2, 0], [0, Math.PI]];
  for (const [i, points] of counts.entries()) {
    const face = new THREE.Group();
    face.rotation.set(rotations[i][0], rotations[i][1], 0);
    die.add(face);
    for (const [x, y] of points) ellipse(face, '#234b62', .046, x, y, .327, 1, 1, .2);
  }
  let dice: 'rolling' | number | null = null;
  const diceRotation = new THREE.Quaternion();

  for (const z of [-.8, 2.1]) {
    for (let i = 0; i < 4; i++) {
      const x = -7.25 + i * 1.08;
      box(scene, '#437a87', .95, .18, .84, x, .54, z);
      box(scene, '#548f96', .95, .55, .15, x, .83, z - .36).rotation.x = -.12;
      box(scene, '#798fa0', .06, .50, .48, x - .34, .26, z);
    }
  }
  for (const x of [-8.8, 8.5]) {
    cylinder(scene, '#b98256', .52, .38, .75, x, .38, -4.35);
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3;
      ellipse(scene, '#518d77', .6, x + Math.sin(angle) * .4, 1.1 + (i % 2) * .22, -4.35 + Math.cos(angle) * .4, .45, 1.1, .49).rotation.z = Math.sin(angle) * .6;
    }
  }
  for (const z of [-23, -17]) for (let i = 0; i < 6; i++)
    box(scene, i % 2 ? '#94b3c6' : '#9bb9cb', 3.5, .9 + i % 3, 2.6, -14 + i * 5.4, -.4, z);
  return {
    background: '#abcddc', fog: '#abcddc', camera: [11, 9.5, 19], target: [0, 1.2, -1],
    spawn: [.25, 2.75], bounds: [-9.5, 9.5, -5.5, 6],
    blocks: [[1.2, 6.4, -3.35, -1.75], [-8, -3.55, -1.4, -.35], [-8, -3.55, 1.5, 2.55]],
    spots: [{id: 'roll', label: '주사위', x: 3.85, z: -1.65, height: 2.05},
      {id: 'sit', label: '의자에 앉기', x: -5.1, z: 2.1, height: 1.2, pose: 'sit', seatY: .59, rotation: 0}],
    showDice(value) {
      dice = value;
      const [x, y] = typeof value === 'number' ? rotations[value - 1] : [0, 0];
      diceRotation.setFromEuler(new THREE.Euler(x, y, 0)).invert();
      diceRotation.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.18, .32, 0)));
    },
    animate(time, reduced) {
      const rolling = dice === 'rolling' && !reduced;
      die.position.y = rolling ? 1.58 + Math.abs(Math.sin(time * 13)) * .73 : 1.58;
      if (rolling) die.rotation.set(time * 14, time * 17, time * 10);
      else die.quaternion.slerp(diceRotation, reduced ? 1 : .16);
    },
  };
}
