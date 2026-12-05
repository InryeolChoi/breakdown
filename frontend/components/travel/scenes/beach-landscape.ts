import * as THREE from 'three';

export const shoreExpression = '-5.0 + 2.5*sin(x*.115) + 1.35*sin(x*.24+.8) - .8*cos(x*.32)';
export const waterLevel = -.04;
export const swimLimit = 16;
export function shore(x: number) {
  return -5 + 2.5 * Math.sin(x * .115) + 1.35 * Math.sin(x * .24 + .8) - .8 * Math.cos(x * .32);
}

function terrainProfile(x: number, z: number) {
  const inland = z - shore(x);
  if (inland < 0) {
    const offshore = Math.min(-inland, 26);
    return waterLevel - offshore * (.10 + .008 * offshore);
  }
  const dune = Math.exp(-((x + 13) ** 2 / 250 + (z - 16) ** 2 / 51)) * 1.25;
  const hill = Math.exp(-((x - 29) ** 2 / 124 + (z - 24) ** 2 / 150)) * 1.65;
  const east = Math.exp(-((x - 43) ** 2 / 86 + (z - 24) ** 2 / 180)) * 11;
  const west = Math.exp(-((x + 44) ** 2 / 112 + (z - 24) ** 2 / 184)) * 8.4;
  const inlandRidge = Math.exp(-((z - 49 - Math.sin(x * .13) * 3) ** 2 / 94 + x ** 2 / 1220)) * 10.8;
  const rolls = (east + west + inlandRidge) * (1 + .09 * Math.sin(z * .42 + x * .31));
  return waterLevel + Math.min(inland / 9, 1) * (.59 + dune + hill + rolls + Math.sin(x * .16 + z * .24) * .23);
}

export function terrainHeight(x: number, z: number) {
  // Sample the same two triangles the terrain renderer uses for this strip.
  const col = Math.floor(x);
  const across = x - col;
  const left = shore(col);
  const right = shore(col + 1);
  const relative = z - THREE.MathUtils.lerp(left, right, across);
  const row = Math.floor(relative);
  const forward = relative - row;
  const a = terrainProfile(col, left + row);
  const b = terrainProfile(col + 1, right + row);
  const c = terrainProfile(col, left + row + 1);
  if (across + forward <= 1) return a + (b - a) * across + (c - a) * forward;
  const d = terrainProfile(col + 1, right + row + 1);
  return d + (c - d) * (1 - across) + (b - d) * (1 - forward);
}

export const pier = {x: 22, land: -3.86, end: -22.2, width: 3.25};
export function pierHeight(z: number) {
  const join = terrainHeight(pier.x, pier.land);
  return THREE.MathUtils.lerp(.5, join, THREE.MathUtils.smoothstep(z, pier.land - 3, pier.land));
}

export function sky(scene: THREE.Scene) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(209, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      low: {value: new THREE.Color('#b9e8ff')}, high: {value: new THREE.Color('#2889d1')},
      sun: {value: new THREE.Vector3(-.7, .27, -.67).normalize()},
    },
    vertexShader: 'varying vec3 vDirection; void main(){vDirection=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      varying vec3 vDirection; uniform vec3 low; uniform vec3 high; uniform vec3 sun;
      void main() {
        vec3 ray=normalize(vDirection);
        vec3 result=mix(low,high,smoothstep(-.05,.63,ray.y));
        float glare=max(dot(ray,sun),0.0);
        result+=vec3(.34,.29,.20)*pow(glare,17.0);
        result+=vec3(.72,.87,.93)*smoothstep(.999,.9997,glare);
        gl_FragColor=vec4(result,1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -10;
  scene.add(dome);
}

export function land(scene: THREE.Scene) {
  const width = 125;
  const submergedRows = 28;
  const depth = submergedRows + 54;
  const terrain = new THREE.BufferGeometry();
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const wet = new THREE.Color('#c9b591');
  const dry = new THREE.Color('#efdbb5');
  const inland = new THREE.Color('#9b9d6b');
  const rise = new THREE.Color('#627958');
  const color = new THREE.Color();
  for (let row = 0; row <= depth; row++) for (let col = 0; col <= width; col++) {
    const x = col - 62;
    const distance = row - submergedRows;
    const z = shore(x) + distance;
    const h = terrainProfile(x, z);
    positions.push(x, h, z);
    uv.push(x / 12, z / 12);
    color.copy(wet).lerp(dry, THREE.MathUtils.smoothstep(distance, 0, 5)).lerp(inland,
      THREE.MathUtils.smoothstep(distance + Math.sin(x * .31) * 4, 12, 34));
    color.lerp(rise, THREE.MathUtils.smoothstep(h, 1.6, 6.5));
    color.multiplyScalar(1 + Math.sin(x * 12.3 + row * 2.9) * .029);
    colors.push(color.r, color.g, color.b);
    if (row && col) {
      const n = row * (width + 1) + col;
      indices.push(n - width - 2, n - 1, n - width - 1, n - 1, n, n - width - 1);
    }
  }
  terrain.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrain.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrain.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  terrain.setIndex(indices);
  terrain.computeVertexNormals();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  const grains = context.createImageData(128, 128);
  for (let i = 0; i < 128 ** 2; i++) {
    const x = i % 128, z = Math.floor(i / 128);
    const speckle = (Math.sin(i * 58.611) * 81323.45) % 1;
    const tone = 242 + 7 * speckle + 4 * Math.sin(x * Math.PI / 32 + z * Math.PI / 64);
    grains.data.set([tone, tone, tone, 255], i * 4);
  }
  context.putImageData(grains, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(terrain, new THREE.MeshStandardMaterial({map, vertexColors: true, roughness: 1}));
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

const swells = [
  {amplitude: .075, x: .165, z: .39, rate: .92},
  {amplitude: .037, x: -.29, z: .57, rate: 1.37},
  {amplitude: .018, x: .64, z: .20, rate: 1.81},
];

export function waveHeight(x: number, z: number, time: number) {
  const depth = shore(x) - z;
  return swells.reduce((height, wave) => height + wave.amplitude *
    Math.sin(x * wave.x + z * wave.z - time * wave.rate), 0) *
    THREE.MathUtils.smoothstep(depth, -.32, 3.2);
}

const swellShader = swells.map(wave =>
  `${wave.amplitude}*sin(p.x*${wave.x} + p.y*${wave.z} - t*${wave.rate})`).join(' + ');

export function sea(scene: THREE.Scene) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(300, 178, 112, 72), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      time: {value: 0}, quality: {value: 1},
      deep: {value: new THREE.Color('#116ba1')},
      coastal: {value: new THREE.Color('#40d9bb')},
      foam: {value: new THREE.Color('#f4f8e8')},
      haze: {value: new THREE.Color('#9edce1')},
    },
    vertexShader: `
      varying vec3 worldPoint;
      uniform float time;
      float waves(vec2 p,float t) { return ${swellShader}; }
      void main() {
        worldPoint=(modelMatrix*vec4(position,1.)).xyz;
        float x=worldPoint.x;
        float d=(${shoreExpression})-worldPoint.z;
        worldPoint.y+=waves(worldPoint.xz,time)*smoothstep(-.32,3.2,d);
        gl_Position=projectionMatrix*viewMatrix*vec4(worldPoint,1.);
      }`,
    fragmentShader: `
      varying vec3 worldPoint;
      uniform float time, quality; uniform vec3 deep,coastal,foam,haze;
      float waves(vec2 p,float t) { return ${swellShader}; }
      float fine(vec2 p) {
        float first=sin(dot(p,vec2(2.25,2.75))-time*2.03);
        if(quality<.5) return first * .011;
        return first * .011 + sin(dot(p,vec2(-4.2,1.35))-time*2.41)*.007 +
          sin(dot(p,vec2(5.11,4.25))-time*3.2)*.004;
      }
      void main() {
        vec2 p=worldPoint.xz;
        float x=p.x, d=(${shoreExpression})-p.y;
        float depth=max(0.,d)*(.10+.008*max(0.,d));
        float h=waves(p,time)+fine(p);
        float dx=waves(p+vec2(.12,0.),time)+fine(p+vec2(.12,0.))-h;
        float dz=waves(p+vec2(0.,.12),time)+fine(p+vec2(0.,.12))-h;
        vec3 normal=normalize(vec3(-dx,.12,-dz));
        vec3 eye=normalize(cameraPosition-worldPoint);
        vec3 halfSun=normalize(eye+normalize(vec3(-.61,.68,-.41)));
        float shine=pow(max(0.,dot(normal,halfSun)),82.);
        float fresnel=pow(1.-max(dot(normal,eye),0.),4.);
        vec3 water=mix(coastal,deep,smoothstep(.10,5.1,depth))+h*.14;
        water=mix(water,haze,fresnel*.30);
        water+=vec3(.75,.69,.47)*shine*.53;
        float cycle=time*.93+d*1.35+sin(x*.22)*.46;
        float lace=sin(x*1.7+p.y*2.3)+sin(x*3.4-p.y*.92)*.55;
        float breaker=pow(max(0.,sin(cycle+.21*lace)),15.)*(1.-smoothstep(.55,4.7,d));
        float runup=.34+sin(time*.91+sin(x*.10)*.64)*.43;
        float front=d-runup-lace*.055;
        float wash=exp(-front*front*41.)*smoothstep(-.55,.8,sin(cycle+.18));
        float foamAmount=min(.88,breaker*(.20+.39*smoothstep(-.65,1.2,lace))+wash*.65);
        water=mix(water,foam,foamAmount);
        water=mix(water,haze,smoothstep(57.,180.,distance(cameraPosition,worldPoint)));
        float opacity=mix(.23,.99,1.-exp(-depth*.78));
        opacity=mix(opacity,1.,max(fresnel*.52,smoothstep(20.,31.,d)));
        gl_FragColor=vec4(water,min(1.,opacity+foamAmount*.65)*smoothstep(-.27,.07,d+max(0.,h)));
        #include <colorspace_fragment>
      }`,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, waterLevel, -79);
  mesh.renderOrder = -2;
  scene.add(mesh);
  return {update(time: number) { mesh.material.uniforms.time.value = time; },
    setLow(low: boolean) { mesh.material.uniforms.quality.value = low ? 0 : 1; }};
}

export function trail(scene: THREE.Scene, points: [number, number][], width: number) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const vertices: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const center = new THREE.Color('#dfc6a1');
  const edges = new THREE.Color('#bcb184');
  for (let row = 0; row <= 128; row++) {
    const point = curve.getPointAt(row / 128);
    const tangent = curve.getTangentAt(row / 128);
    for (let column = 0; column < 5; column++) {
      const side = (column - 2) / 2 * (width * .5 + Math.sin(row * .32) * .26);
      const x = point.x + tangent.z * side;
      const z = point.z - tangent.x * side;
      vertices.push(x, terrainHeight(x, z) + .024, z);
      const color = center.clone().lerp(edges, column === 0 || column === 4 ? .56 : .02);
      colors.push(color.r, color.g, color.b);
      if (row && column) {
        const n = row * 5 + column;
        indices.push(n - 6, n - 1, n - 5, n - 1, n, n - 5);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const path = new THREE.Mesh(geometry,
    new THREE.MeshStandardMaterial({vertexColors: true, roughness: 1, side: THREE.DoubleSide}));
  path.receiveShadow = true;
  scene.add(path);
}

export function relief(parent: THREE.Object3D, color: string, x: number, y: number, z: number,
  sx: number, sy: number, sz: number, seed: number) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const px = points.getX(i);
    const py = points.getY(i);
    const pz = points.getZ(i);
    const weight = 1 + .18 * Math.sin(px * 8.1 + py * 5.3 + pz * 9.1 + seed);
    points.setXYZ(i, px * weight, py * weight, pz * weight);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({color, flatShading: true}));
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}
