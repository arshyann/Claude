// Arena scenery built from map.js, plus sky and lighting presets.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batch } from './assets.js';
import { HALF, heightAt, OBSTACLES, CRATERS, TARGETS, DRILLS } from './map.js';

const box = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s);
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function lumpy(radius, detail = 2, amount = 0.3) {
  const g = new THREE.IcosahedronGeometry(radius, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + amount * Math.sin(v.x * 3.1 + v.y * 1.7) * Math.cos(v.z * 2.3 - v.y * 2.9));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Wall with real window openings and, if ruined, a ragged top edge.
function wall(len, height, ruined, windows = true) {
  const s = new THREE.Shape();
  s.moveTo(-len / 2, 0); s.lineTo(len / 2, 0);
  const steps = ruined ? 9 : 1;
  for (let i = 0; i <= steps; i++) s.lineTo(len / 2 - len * i / steps, ruined && i % steps ? height * (0.45 + rand() * 0.55) : height);
  if (windows) {
    for (let x = -len / 2 + 2.5; x < len / 2 - 2; x += 4) {
      const hole = new THREE.Path();
      const top = ruined ? height * 0.4 : height * 0.65;
      hole.moveTo(x - 0.8, 1.4); hole.lineTo(x + 0.8, 1.4); hole.lineTo(x + 0.8, top); hole.lineTo(x - 0.8, top);
      s.holes.push(hole);
    }
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.4, bevelEnabled: false });
  g.translate(0, 0, -0.2);
  return g;
}

const BUILD = {
  warehouse(add, m, o) {
    const w = o.hw * 2, d = o.hd * 2, h = o.h * 0.75;
    for (const s of [-1, 1]) {
      add(m.concrete, wall(w, h, false), 0, 0, s * (o.hd - 0.2));
      add(m.concrete, wall(d, h, false, false), s * (o.hw - 0.2), 0, 0, 0, Math.PI / 2);
      const slope = Math.atan2(o.h - h, o.hd);
      add(m.rust, box(w + 1, 0.15, Math.hypot(o.hd, o.h - h) + 0.4), 0, (o.h + h) / 2, s * o.hd / 2, s * slope);
      for (let x = -o.hw; x <= o.hw; x += 5) add(m.rust, box(0.35, h, 0.35), x, h / 2, s * o.hd);
    }
    add(m.rust, box(5, 4.5, 0.2), 0, 2.25, o.hd + 0.05);
    add(m.steel, cyl(0.12, 0.12, h, 10), o.hw + 0.2, h / 2, o.hd - 1);
    for (const x of [-o.hw + 0.4, o.hw - 0.4]) add(m.concrete, wall(d, o.h - h, false, false), x, h - 0.2, 0, 0, Math.PI / 2);
  },
  ruin(add, m, o) {
    for (const s of [-1, 1]) {
      add(m.concrete, wall(o.hw * 2, o.h, true), 0, 0, s * (o.hd - 0.2));
      add(m.concrete, wall(o.hd * 2, o.h, true), s * (o.hw - 0.2), 0, 0, 0, Math.PI / 2);
    }
    add(m.concrete, box(o.hw * 1.3, 0.3, o.hd), -o.hw * 0.2, o.h * 0.3, 0, 0.1, 0, 0.3);
    for (let i = 0; i < 40; i++) add(i % 4 ? m.concrete : m.rust, i % 4 ? lumpy(0.3 + rand() * 0.6, 0) : cyl(0.04, 0.04, 2 + rand() * 2, 6), (rand() - 0.5) * o.hw * 2.3, 0.25, (rand() - 0.5) * o.hd * 2.3, rand() * 3, rand() * 3, rand() * 3);
  },
  bunker(add, m, o) {
    const s = new THREE.Shape([[-o.hd, 0], [o.hd, 0], [o.hd * 0.6, o.h], [-o.hd * 0.6, o.h]].map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(s, { depth: o.hw * 2 - 0.6, bevelThickness: 0.3, bevelSize: 0.3, bevelOffset: -0.3, bevelSegments: 2 });
    g.translate(0, 0, -(o.hw - 0.3)); g.rotateY(Math.PI / 2);
    add(m.concrete, g);
    add(m.rubber, box(o.hw, 0.45, 0.2), 0, o.h * 0.62, o.hd * 0.76, -0.4);
    for (let i = 0; i < 40; i++) {
      const row = (i / 14) | 0;
      add(m.sand, lumpy(0.45, 1, 0.08).scale(1.2, 0.5, 0.8), -o.hw + (i % 14) * o.hw / 6.5 + row * 0.3, 0.2 + row * 0.38, o.hd + 0.5);
    }
  },
  container(add, m, o) {
    add(m.rust, box(o.hw * 2 - 0.15, o.h - 0.15, o.hd * 2 - 0.15), 0, o.h / 2, 0);
    for (const s of [-1, 1]) {
      for (let z = -o.hd + 0.3; z < o.hd; z += 0.42) add(m.rust, box(0.1, o.h - 0.3, 0.2), s * (o.hw - 0.05), o.h / 2, z);
      for (const z of [-o.hd, o.hd]) add(m.steel, box(0.18, o.h, 0.18), s * (o.hw - 0.08), o.h / 2, z - Math.sign(z) * 0.08);
      add(m.steel, cyl(0.03, 0.03, o.h - 0.3, 8), s * 0.5, o.h / 2, o.hd);
    }
  },
  barrier(add, m, o) {
    const s = new THREE.Shape([[-0.55, 0], [0.55, 0], [0.45, 0.35], [0.18, 0.6], [0.13, o.h], [-0.13, o.h], [-0.18, 0.6], [-0.45, 0.35]].map(p => new THREE.Vector2(...p)));
    for (const x of [-2.35, 0, 2.35]) {
      const g = new THREE.ExtrudeGeometry(s, { depth: 2.25, bevelThickness: 0.05, bevelSize: 0.05, bevelOffset: -0.05 });
      g.translate(0, 0, -1.125); g.rotateY(Math.PI / 2);
      add(m.concrete, g, x, 0, 0);
    }
  },
  wall(add, m, o) {
    add(m.concrete, wall(o.hw * 2, o.h, true, false), 0, 0, 0);
    for (let i = 0; i < 18; i++) add(m.concrete, lumpy(0.2 + rand() * 0.4, 0), (rand() - 0.5) * o.hw * 2, 0.2, (rand() - 0.5) * 3, rand(), rand(), rand());
  },
  tower(add, m, o) {
    for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) add(m.wood, box(0.28, o.h - 2.5, 0.28), x, (o.h - 2.5) / 2, z);
    for (const s of [-1, 1]) for (let y = 1.5; y < 8; y += 3) { add(m.steel, box(0.08, 4.3, 0.08), s * 1.6, y, 0, 0.82); add(m.steel, box(0.08, 4.3, 0.08), 0, y, s * 1.6, 0, 0, 0.82); }
    add(m.wood, box(4.6, 0.2, 4.6), 0, o.h - 2.5, 0);
    for (const s of [-1, 1]) { add(m.wood, box(4.4, 1.1, 0.15), 0, o.h - 1.85, s * 2.15); add(m.wood, box(0.15, 1.1, 4.4), s * 2.15, o.h - 1.85, 0); }
    add(m.rust, new THREE.ConeGeometry(3.6, 1.2, 4), 0, o.h, 0, 0, Math.PI / 4);
    for (const x of [-2, 2]) for (const z of [-2, 2]) add(m.wood, box(0.14, 2.6, 0.14), x, o.h - 1.2, z);
  },
  wreck(add, m) {
    add(m.rust, box(3.2, 0.9, 6.6, 0.3), 0, 0.85, 0);
    add(m.rust, box(2.4, 0.8, 2.8, 0.35), 0.3, 1.7, -0.4, 0, 0.5, 0.12);
    add(m.rust, cyl(0.12, 0.16, 3.6, 14), 1.2, 1.55, 1.6, 1.72, 0.5);
    for (const s of [-1, 1]) for (let z = -2.4; z <= 2.4; z += 1.2) if (rand() > 0.2) add(m.steel, cyl(0.45, 0.45, 0.4, 18), s * 1.6, 0.45, z, 0, 0, Math.PI / 2);
  },
  rock(add, m, o) {
    add(m.rock, lumpy(1, 3, 0.35).scale(o.hw * 1.05, o.h * 0.8, o.hd * 1.05), 0, o.h * 0.25, 0);
    for (let i = 0; i < 5; i++) add(m.rock, lumpy(0.5 + rand() * 0.5, 1), (rand() - 0.5) * o.hw * 3, 0.1, (rand() - 0.5) * o.hd * 3);
  },
};

function ground(m) {
  const g = new THREE.PlaneGeometry(HALF * 2 + 300, HALF * 2 + 300, 375, 375);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, colors = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, heightAt(x, z));
    let c = 0.85 + 0.25 * Math.sin(x * 0.07 + Math.sin(z * 0.05) * 3) * Math.sin(z * 0.063);
    if (Math.hypot(x - 60, z - 80) < 26 || Math.hypot(x + 70, z + 100) < 30) c *= 0.55;
    if (CRATERS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * 0.6)) c *= 0.5;
    colors.push(c, c, c);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const mat = m.ground.clone();
  mat.vertexColors = true;
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function road(m, alongX) {
  const g = new THREE.PlaneGeometry(9, HALF * 2, 6, 220);
  g.rotateX(-Math.PI / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, heightAt(x, z) + (alongX ? 0.07 : 0.05));
    uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 90);
  }
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, m.asphalt);
  mesh.receiveShadow = true;
  return mesh;
}

function scatter(scene, geo, mat, count, scale) {
  const inst = new THREE.InstancedMesh(geo, mat, count), d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const x = (rand() - 0.5) * HALF * 2, z = (rand() - 0.5) * HALF * 2;
    const onRoad = Math.min(Math.abs(x), Math.abs(z)) < 6;
    d.position.set(x, heightAt(x, z), z);
    d.rotation.set(0, rand() * 6.3, 0);
    d.scale.setScalar(onRoad ? 0 : scale * (0.5 + rand()));
    d.updateMatrix();
    inst.setMatrixAt(i, d.matrix);
  }
  inst.receiveShadow = true;
  scene.add(inst);
}

export function buildEnvironment(scene, m) {
  scene.add(ground(m), road(m, false), road(m, true));
  // One merged batch per map quadrant so off-screen areas are frustum culled.
  const batches = Array.from({ length: 4 }, () => new Batch());
  for (const o of OBSTACLES) {
    const batch = batches[(o.x > 0 ? 1 : 0) + (o.z > 0 ? 2 : 0)];
    const matrix = new THREE.Matrix4().makeRotationY(o.rot).setPosition(o.x, o.y, o.z);
    BUILD[o.type]((mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => batch.add(mat, geo, x, y, z, rx, ry, rz, matrix), m, o);
  }
  // Poles, streetlights, road signs, dashes, perimeter wall and gate markers.
  const extra = new Batch();
  for (let v = -200; v <= 200; v += 40) {
    if (!v) continue;
    const y = heightAt(7, v);
    extra.add(m.wood, cyl(0.14, 0.2, 9, 10), 7.5, y + 4.4, v, 0, 0, (rand() - 0.5) * 0.12);
    extra.add(m.wood, box(2.2, 0.12, 0.12), 7.5, y + 8.4, v);
    const y2 = heightAt(v, -7);
    extra.add(m.steel, cyl(0.08, 0.12, 6, 10), v, y2 + 3, -7.2, (rand() - 0.5) * 0.25);
    extra.add(m.steel, box(0.3, 0.14, 1.5), v, y2 + 5.95, -6.6);
  }
  for (const [x, z] of [[6, 30], [-6, -30], [30, -6], [-30, 6]]) {
    const y = heightAt(x, z);
    extra.add(m.steel, cyl(0.05, 0.05, 2.4, 8), x, y + 1.2, z);
    extra.add(m.rust, cyl(0.6, 0.6, 0.06, 6), x, y + 2.5, z, Math.PI / 2, x * 0.1);
  }
  for (let v = -HALF; v < HALF; v += 9) for (const s of [-HALF, HALF]) {
    extra.add(m.concrete, box(9, 3, 0.8), v + 4.5, heightAt(v + 4.5, s) + 1, s);
    extra.add(m.concrete, box(0.8, 3, 9), s, heightAt(s, v + 4.5) + 1, v + 4.5);
  }
  for (const d of DRILLS) for (const g of d.gates || []) for (const s of [-5, 5]) {
    extra.add(m.rust, new THREE.ConeGeometry(0.35, 1.2, 10), g.x + s, heightAt(g.x + s, g.z) + 0.6, g.z);
  }
  for (const b of [...batches, extra]) scene.add(b.build());
  scatter(scene, lumpy(0.3, 0), m.rock, 900, 1);
  const blade = new THREE.PlaneGeometry(0.09, 0.6).translate(0, 0.28, 0);
  const tuft = new Batch();
  for (let i = 0; i < 7; i++) tuft.add(m.foliage, blade.clone(), (rand() - 0.5) * 0.5, 0, (rand() - 0.5) * 0.5, (rand() - 0.5) * 0.6, rand() * 6, 0);
  scatter(scene, tuft.build().children[0].geometry, m.foliage, 3500, 1);
}

export function buildTargets(scene, m) {
  return TARGETS.map((t, i) => {
    const group = new THREE.Group(), b = new Batch();
    b.add(m.wood, box(3.4, 2.4, 0.25), 0, 2.1, 0);
    for (const x of [-1.4, 1.4]) b.add(m.steel, box(0.2, 1.2, 0.2), x, 0.5, 0);
    for (const s of [-0.14, 0.14]) { b.add(m.rust, new THREE.TorusGeometry(0.85, 0.09, 6, 32), 0, 2.1, s); b.add(m.rust, cyl(0.28, 0.28, 0.04, 20), 0, 2.1, s, Math.PI / 2); }
    b.build(group);
    scene.add(group);
    const target = { id: i, mesh: group, base: t, x: t.x, z: t.z, down: 0, box: { x: t.x, z: t.z, rot: 0, hw: 1.7, hd: 0.3 }, y: heightAt(t.x, t.z), h: 3.3 };
    group.position.set(t.x, target.y, t.z);
    return target;
  });
}

export function updateTargets(targets, time, dt) {
  for (const t of targets) {
    if (t.base.move) t.x = t.base.x + Math.sin(time * 0.28 + t.id) * t.base.move;
    t.y = heightAt(t.x, t.z);
    t.box.x = t.x;
    t.down = Math.max(0, t.down - dt);
    t.mesh.position.set(t.x, t.y, t.z);
    t.mesh.rotation.x += ((t.down ? -1.45 : 0) - t.mesh.rotation.x) * Math.min(1, dt * 8);
  }
}

const LIGHT = {
  afternoon: { top: 0x3f6797, horizon: 0xe2b98c, sun: 0xffc98a, intensity: 3.6, hemi: 0.5, dir: [-0.6, 0.45, 0.35], fog: 0.0032, exposure: 0.95, cloud: 0.45 },
  overcast: { top: 0x6d7780, horizon: 0xaab0b0, sun: 0xdfe6ee, intensity: 1.3, hemi: 1.1, dir: [0.3, 0.85, 0.2], fog: 0.0048, exposure: 1, cloud: 0.95 },
};

export function createSky(scene, renderer) {
  const uniforms = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() }, cloud: { value: 0.5 }, time: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position,1.0)).xyww; }',
    fragmentShader: `
      uniform vec3 top, horizon, sunDir, sunColor; uniform float cloud, time; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = mix(horizon, top, pow(max(d.y,0.0), 0.55));
        vec2 p = d.xz / (max(d.y,0.0) + 0.18) * 1.6 + time * 0.008;
        float n = 0.0, a = 0.5; for(int i=0;i<5;i++){ n += a*noise(p); p *= 2.1; a *= 0.5; }
        float cover = smoothstep(1.0 - cloud, 1.0 - cloud + 0.4, n) * smoothstep(0.0, 0.2, d.y);
        c = mix(c, horizon * (0.65 + n * 0.6), cover);
        float s = max(dot(d, normalize(sunDir)), 0.0);
        c += sunColor * (pow(s, 900.0) * 8.0 + pow(s, 12.0) * 0.25) * (1.0 - cover * 0.8);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), material);
  sky.frustumCulled = false;
  const sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight(0xbcd0e8, 0x5a4a36);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 250 });
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.04;
  scene.add(sky, sun, sun.target, hemi);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget, dir = new THREE.Vector3();
  return {
    sun,
    set(name) {
      const l = LIGHT[name] || LIGHT.afternoon;
      uniforms.top.value.set(l.top); uniforms.horizon.value.set(l.horizon); uniforms.sunColor.value.set(l.sun);
      uniforms.sunDir.value.fromArray(l.dir); uniforms.cloud.value = l.cloud;
      dir.fromArray(l.dir).normalize();
      sun.color.set(l.sun); sun.intensity = l.intensity; hemi.intensity = l.hemi;
      scene.fog = new THREE.FogExp2(l.horizon, l.fog);
      renderer.toneMappingExposure = l.exposure;
      // Image-based lighting and reflections come from the sky itself.
      const env = new THREE.Scene();
      env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), material));
      envTarget?.dispose();
      envTarget = pmrem.fromScene(env);
      scene.environment = envTarget.texture;
    },
    update(time, focus, camera) {
      uniforms.time.value = time;
      sky.position.copy(camera.position);
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(dir, 100);
    },
  };
}
