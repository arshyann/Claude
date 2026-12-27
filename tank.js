// Procedural tank model: bevelled armour, lathe-turned gun, road wheels, sprockets and animated track links.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batch } from './assets.js';

const box = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (rt, rb, h, seg = 20) => new THREE.CylinderGeometry(rt, rb, h, seg);
const H = Math.PI / 2;

// Extrude a side profile [z, y] across the given width, with bevelled edges.
function profile(points, width, bevel = 0.07) {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-H);
  return g;
}

// Extrude a top-down outline [x, z] upwards (used for the faceted turret).
function plan(points, height, bevel = 0.12) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: height - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  g.rotateX(-H);
  g.translate(0, bevel, 0);
  return g;
}

function toothed(radius, teeth, width) {
  const s = new THREE.Shape();
  for (let i = 0; i <= teeth * 4; i++) {
    const a = i / (teeth * 4) * Math.PI * 2, r = i % 4 < 2 ? radius : radius * 0.86;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width / 2);
  g.rotateY(H);
  return g;
}

// Closed loop the track links follow, in the [z, y] plane.
const LOOP = [[-3.35, 0.72], [-2.75, 0.1], [2.75, 0.1], [3.4, 0.74], [3.3, 1.12], [2.4, 1.14], [-2.5, 1.14], [-3.3, 1.1]];
const SEG = LOOP.map((a, i) => { const b = LOOP[(i + 1) % LOOP.length]; return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; });
const LENGTH = SEG.reduce((s, x) => s + x.len, 0);
const LINKS = 76;

function loopPoint(d) {
  d = ((d % LENGTH) + LENGTH) % LENGTH;
  for (const s of SEG) {
    if (d <= s.len) {
      const t = d / s.len;
      return { z: s.a[0] + (s.b[0] - s.a[0]) * t, y: s.a[1] + (s.b[1] - s.a[1]) * t, angle: -Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) };
    }
    d -= s.len;
  }
  return { z: LOOP[0][0], y: LOOP[0][1], angle: 0 };
}

export class TankModel {
  constructor(assets, variant = 0) {
    const paint = assets[`paint${variant % 4}`], { steel, rubber, glass, lamp, tail, wood } = assets;
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.hull = new THREE.Group();
    this.root.add(this.hull);

    // Hull
    const h = new Batch(), d = new Batch();
    h.add(paint, profile([[-3.45, 0.95], [-3.2, 0.55], [2.8, 0.55], [3.55, 1.15], [1.9, 1.75], [-3.45, 1.75]], 2.35));
    h.add(paint, profile([[-3.55, 1.25], [3.55, 1.25], [2.3, 1.72], [-3.55, 1.72]], 3.5, 0.05));
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) h.add(paint, box(0.09, 0.55, 0.98, 0.03), side * 1.82, 1.12, -2.55 + i * 1.02, 0, 0, side * (i % 3 === variant % 3 ? 0.05 : 0));
      h.add(paint, box(0.55, 0.3, 1.5, 0.08), side * 1.38, 1.87, -1.9);
      h.add(steel, cyl(0.04, 0.04, 2.6, 8), side * 1.6, 1.8, 0.4, H);
      h.add(steel, box(0.34, 0.24, 0.2, 0.08), side * 1.35, 1.62, 3.08);
      d.add(lamp, cyl(0.09, 0.09, 0.04, 16), side * 1.35, 1.62, 3.2, H);
      d.add(tail, box(0.22, 0.09, 0.04), side * 1.4, 1.5, -3.57);
      h.add(steel, cyl(0.17, 0.2, 0.55, 14), side * 0.7, 1.35, -3.6, H);
      d.add(steel, new THREE.TorusGeometry(0.14, 0.04, 8, 16), side * 0.9, 0.85, 3.3, 0, H);
      for (let i = 0; i < 17; i++) d.add(steel, cyl(0.028, 0.028, 0.03, 6), side * 1.66, 1.74, -3.2 + i * 0.32);
    }
    for (let i = 0; i < 9; i++) d.add(steel, box(1.7, 0.035, 0.07, 0.01), 0, 1.76, -3.1 + i * 0.13);
    h.add(paint, cyl(0.42, 0.45, 0.09, 28), 0, 1.78, 2.05);
    for (const x of [-0.2, 0, 0.2]) d.add(glass, box(0.14, 0.08, 0.1, 0.02), x, 1.86, 2.38);
    for (let i = 0; i < 14; i++) d.add(steel, new THREE.SphereGeometry(0.035, 6, 4), -1.05 + (i % 7) * 0.35, 1.76, i < 7 ? 1.55 : -2.35);
    d.add(wood, cyl(0.035, 0.035, 1.8, 8), -1.5, 2.06, -0.2, H);
    d.add(steel, box(0.24, 0.05, 0.34), -1.5, 2.06, 0.8);
    d.add(steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[1.45, 1.8, 1.6], [1.6, 1.86, 0.4], [1.5, 1.8, -0.8], [1.62, 1.82, -1.1]].map(p => new THREE.Vector3(...p))), 30, 0.035, 8));
    h.build(this.hull);
    this.details = d.build();
    this.hull.add(this.details);

    // Turret
    this.turret = new THREE.Group();
    this.turret.position.set(0, 1.78, -0.25);
    this.hull.add(this.turret);
    const t = new Batch(), wide = 1.35 + (variant % 2) * 0.1;
    t.add(steel, cyl(1.18, 1.18, 0.16, 40), 0, 0.06, 0);
    t.add(paint, plan([[-0.55, 1.75], [0.55, 1.75], [wide, 0.65], [wide, -1.15], [1, -2.05], [-1, -2.05], [-wide, -1.15], [-wide, 0.65]], 0.82), 0, 0.1, 0);
    t.add(paint, cyl(0.4, 0.46, 0.24, 24), -0.55, 1.02, -0.45);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; t.add(glass, box(0.16, 0.09, 0.07, 0.02), -0.55 + Math.sin(a) * 0.45, 1.1, -0.45 + Math.cos(a) * 0.45, 0, a); }
    t.add(paint, cyl(0.32, 0.34, 0.08, 20), 0.55, 0.95, -0.4);
    t.add(paint, box(0.42, 0.3, 0.5, 0.07), 0.6, 1.05, 0.55);
    t.add(glass, box(0.28, 0.17, 0.03), 0.6, 1.07, 0.82);
    t.add(paint, box(1.9, 0.42, 0.5, 0.09), 0, 0.5, -2.25);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) t.add(steel, cyl(0.075, 0.075, 0.34, 12), side * (wide + 0.08), 0.68, 0.45 - i * 0.22, 0.7, 0, -side * 0.9);
      t.add(steel, cyl(0.018, 0.03, 0.2, 8), side * 0.9, 0.98, -1.75);
      t.add(steel, cyl(0.008, 0.014, 2.1 + variant * 0.2, 6), side * 0.9, 2.05 + variant * 0.1, -1.75);
      t.add(steel, box(0.06, 0.06, 1.1), side * (wide + 0.03), 0.42, -0.75);
    }
    t.add(steel, cyl(0.045, 0.045, 0.75, 10), -0.55, 1.3, -0.05, H);
    t.add(steel, box(0.14, 0.14, 0.28), -0.55, 1.28, -0.35);
    t.build(this.turret);

    // Gun
    this.gun = new THREE.Group();
    this.gun.position.set(0, 0.47, 0.25);
    this.turret.add(this.gun);
    this.barrel = new THREE.Group();
    this.gun.add(this.barrel);
    const g = new Batch();
    g.add(paint, box(1.05, 0.66, 0.6, 0.2), 0, 0, 1.55);
    g.build(this.gun);
    const lathe = new THREE.LatheGeometry([[0.001, 0], [0.21, 0], [0.19, 0.8], [0.14, 0.9], [0.135, 2], [0.19, 2.08], [0.19, 2.7], [0.125, 2.78], [0.11, 4], [0.15, 4.04], [0.15, 4.35], [0.07, 4.35], [0.07, 4.1], [0.001, 4.1]].map(p => new THREE.Vector2(...p)), 28);
    const b = new Batch();
    b.add(paint, lathe, 0, 0, 1.7, H);
    b.build(this.barrel);
    this.recoil = 0;

    // Running gear
    this.wheels = [];
    const wheel = (side, z, y, r, sprocket) => {
      const w = new THREE.Group(), wb = new Batch();
      if (sprocket) { for (const o of [-0.17, 0.17]) wb.add(steel, toothed(r, 14, 0.09), o); wb.add(paint, cyl(r * 0.6, r * 0.6, 0.44, 20), 0, 0, 0, 0, 0, H); }
      else {
        for (const o of [-0.14, 0.14]) { wb.add(rubber, cyl(r, r, 0.17, 26), o, 0, 0, 0, 0, H); wb.add(paint, cyl(r * 0.76, r * 0.76, 0.19, 22), o, 0, 0, 0, 0, H); }
        wb.add(steel, cyl(r * 0.24, r * 0.3, 0.52, 14), 0, 0, 0, 0, 0, H);
        for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; wb.add(steel, cyl(0.035, 0.035, 0.5, 6), 0, Math.sin(a) * r * 0.5, Math.cos(a) * r * 0.5, 0, 0, H); }
      }
      wb.build(w);
      w.position.set(side * 1.5, y, z);
      this.root.add(w);
      this.wheels.push({ w, side, r });
    };
    const susp = new Batch();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const z = -2.3 + i * 0.92;
        wheel(side, z, 0.5, 0.41);
        susp.add(steel, box(0.16, 0.16, 0.7), side * 1.2, 0.66, z + 0.24, 0.5);
        susp.add(steel, cyl(0.07, 0.07, 0.3, 10), side * 1.2, 0.8, z + 0.5, 0, 0, H);
      }
      wheel(side, -3.02, 0.76, 0.35, true);
      wheel(side, 3.05, 0.77, 0.34);
      for (const z of [-1.5, 0.1, 1.7]) wheel(side, z, 1.01, 0.11);
    }
    susp.build(this.root);

    const link = new Batch();
    link.add(steel, box(0.62, 0.07, 0.2, 0.02));
    link.add(rubber, box(0.5, 0.05, 0.11, 0.02), 0, -0.055, 0);
    link.add(steel, box(0.07, 0.11, 0.08, 0.02), 0, 0.07, 0);
    for (const x of [-0.33, 0.33]) link.add(steel, cyl(0.035, 0.035, 0.1, 8), x, 0, 0.1, 0, 0, H);
    this.tracks = [];
    for (const [mat, list] of link.parts) {
      const merged = new Batch(); merged.parts.set(mat, list);
      const geo = merged.build().children[0].geometry;
      const inst = [-1, 1].map(side => {
        const m = new THREE.InstancedMesh(geo, mat, LINKS);
        m.castShadow = true; m.position.x = side * 1.5; m.frustumCulled = false;
        this.root.add(m);
        return m;
      });
      this.tracks.push(inst);
    }
    this.dummy = new THREE.Object3D();
    this.setTracks(0, 0);
    this.destroyed = false;
    this.originals = [];
  }

  setTracks(left, right) {
    // Hull-left is +x, matching physics.trackL.
    [right, left].forEach((offset, side) => {
      for (let i = 0; i < LINKS; i++) {
        const p = loopPoint(i / LINKS * LENGTH - offset);
        this.dummy.position.set(0, p.y, p.z);
        this.dummy.rotation.set(p.angle, 0, 0);
        this.dummy.updateMatrix();
        for (const inst of this.tracks) inst[side].setMatrixAt(i, this.dummy.matrix);
      }
      for (const inst of this.tracks) inst[side].instanceMatrix.needsUpdate = true;
    });
  }

  kick() { this.recoil = 1; }

  update(body, dt, camPos) {
    this.root.position.set(body.x, body.y, body.z);
    this.root.rotation.set(body.pitch, body.h, body.roll);
    this.hull.position.y = body.susp;
    this.turret.rotation.y = body.tYaw;
    this.gun.rotation.x = -body.gPitch;
    this.recoil = Math.max(0, this.recoil - dt * 2.5);
    this.barrel.position.z = -0.55 * this.recoil ** 2;
    const far = camPos ? this.root.position.distanceTo(camPos) : 0;
    this.details.visible = far < 90; // distance level of detail
    if (far < 200) this.setTracks(body.trackL, body.trackR);
    for (const { w, side, r } of this.wheels) w.rotation.x = (side > 0 ? body.trackL : body.trackR) / r;
  }

  setDestroyed(on) {
    if (on === this.destroyed) return;
    this.destroyed = on;
    if (on) {
      this.burnt ??= new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.95, metalness: 0.3 });
      this.root.traverse(o => { if (o.isMesh) { this.originals.push([o, o.material]); o.material = this.burnt; } });
    } else {
      for (const [o, m] of this.originals) o.material = m;
      this.originals = [];
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse(o => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.burnt?.dispose();
  }
}

// Fighting compartment, visible only from the driver's seat.
export function buildInterior(assets) {
  const { steel, rubber, glass } = assets, b = new Batch(), group = new THREE.Group();
  const wall = assets.concrete.clone();
  wall.color.set(0x8d947c);
  // Vision port frame: opening is 1.2 x 0.34 at 0.7 m.
  b.add(wall, box(2.4, 0.75, 0.12), 0, 0.57, -0.75);
  b.add(wall, box(2.4, 0.75, 0.12), 0, -0.57, -0.75);
  for (const s of [-1, 1]) {
    b.add(wall, box(0.65, 0.4, 0.12), s * 0.93, 0, -0.75);
    b.add(wall, box(0.12, 2, 1.8), s * 1.15, 0, -0.1);
    b.add(steel, box(0.05, 0.42, 0.06), s * 0.61, 0, -0.68);
    for (let i = 0; i < 5; i++) b.add(rubber, box(0.07, 0.07, 0.3), s * 1.05, -0.3 + i * 0.16, -0.45);
    b.add(steel, cyl(0.02, 0.02, 0.45, 8), s * 0.3, -0.52, -0.55, -0.5);
    b.add(rubber, cyl(0.035, 0.035, 0.13, 10), s * 0.3, -0.31, -0.67, -0.5);
  }
  for (const y of [-0.21, 0.21]) b.add(rubber, box(1.26, 0.07, 0.09), 0, y, -0.68);
  for (let i = 0; i < 24; i++) b.add(steel, new THREE.SphereGeometry(0.012, 6, 4), -0.9 + (i % 12) * 0.164, i < 12 ? 0.29 : -0.27, -0.68);
  b.add(steel, box(1.1, 0.25, 0.08), 0, -0.4, -0.66, -0.3);
  for (const x of [-0.38, -0.13, 0.13, 0.38]) {
    b.add(glass, cyl(0.085, 0.085, 0.02, 24), x, -0.39, -0.61, H - 0.3);
    b.add(steel, new THREE.TorusGeometry(0.09, 0.012, 8, 24), x, -0.385, -0.6, -0.3);
  }
  b.add(wall, box(2.4, 0.1, 1.8), 0, 0.85, -0.1);
  b.build(group);
  group.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
  const light = new THREE.PointLight(0xffb060, 0.5, 3);
  light.position.set(0, 0.3, -0.3);
  group.add(light);
  return group;
}
