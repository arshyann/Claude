// Pooled particles, debris, tracers and ground scorch marks.
import * as THREE from 'three';
import { heightAt } from './map.js';

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 40; i++) {
    const a = i * 2.4, r = (i % 9) * 4, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
    const grad = g.createRadialGradient(x, y, 0, x, y, 26);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(scene, quality = 1) {
    this.scene = scene;
    this.quality = quality;
    const tex = puffTexture();
    this.pool = Array.from({ length: 320 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      s.visible = false;
      scene.add(s);
      return { s, life: 0, max: 1, v: new THREE.Vector3(), from: 1, to: 1, alpha: 1, rise: 0 };
    });
    this.next = 0;
    this.debris = Array.from({ length: 80 }, () => {
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.18), new THREE.MeshStandardMaterial({ color: 0x2c261e, roughness: 0.8 }));
      m.visible = false; scene.add(m);
      return { m, v: new THREE.Vector3(), life: 0 };
    });
    this.nextDebris = 0;
    const mark = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.marks = Array.from({ length: 40 }, () => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mark);
      m.visible = false; scene.add(m);
      return m;
    });
    this.nextMark = 0;
    this.tracers = Array.from({ length: 12 }, () => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 4, 1) }));
      m.visible = false; scene.add(m);
      return m;
    });
    this.flash = new THREE.PointLight(0xffa648, 0, 45, 2);
    scene.add(this.flash);
  }

  spawn(pos, { color = 0x888888, from = 1, to = 3, life = 1, alpha = 0.6, spread = 0, rise = 0, vel = [0, 0, 0], glow = false }) {
    const p = this.pool[this.next++ % this.pool.length];
    p.life = p.max = life; p.from = from; p.to = to; p.alpha = alpha; p.rise = rise;
    p.v.set(vel[0] + (Math.random() - 0.5) * spread, vel[1] + Math.random() * spread * 0.5, vel[2] + (Math.random() - 0.5) * spread);
    p.s.position.set(...pos);
    p.s.material.color.set(color);
    if (glow) p.s.material.color.multiplyScalar(5); // above the bloom threshold
    p.s.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.s.material.rotation = Math.random() * 6.3;
    p.s.visible = true;
  }

  burst(n, pos, opts) { for (let i = 0; i < Math.ceil(n * this.quality); i++) this.spawn(pos, opts); }

  throwDebris(pos, n, power) {
    for (let i = 0; i < n * this.quality; i++) {
      const d = this.debris[this.nextDebris++ % this.debris.length];
      d.m.position.set(...pos); d.m.visible = true; d.life = 2.5;
      d.v.set((Math.random() - 0.5) * power, Math.random() * power, (Math.random() - 0.5) * power);
    }
  }

  light(pos, strength) { this.flash.position.set(...pos); this.flash.intensity = strength; }

  muzzle(pos, dir) {
    this.light(pos, 900);
    this.spawn(pos, { color: 0xffc060, from: 1.5, to: 3.5, life: 0.09, alpha: 1, glow: true });
    for (let i = 1; i < 4; i++) this.spawn(pos.map((v, k) => v + dir[k] * i * 0.7), { color: 0xff8020, from: 1.6 - i * 0.3, to: 2, life: 0.11, alpha: 1, glow: true });
    this.burst(14, pos, { color: 0x9a948a, from: 0.8, to: 4.5, life: 1.8, alpha: 0.45, spread: 4, rise: 0.4, vel: dir.map(v => v * 4) });
  }

  impact(pos, kind) {
    if (kind === 'tank') {
      this.light(pos, 500);
      this.burst(6, pos, { color: 0xffb040, from: 1, to: 3, life: 0.25, alpha: 1, spread: 6, glow: true });
      this.burst(22, pos, { color: 0xffd080, from: 0.18, to: 0.05, life: 0.5, alpha: 1, spread: 22, rise: -14, glow: true });
      this.throwDebris(pos, 10, 10);
    } else {
      this.burst(16, pos, { color: kind === 'ground' ? 0x6b5a40 : 0x9a958c, from: 0.8, to: 4.5, life: 1.5, alpha: 0.7, spread: 7, rise: -1.5 });
      this.spawn(pos, { color: 0xff9030, from: 1, to: 3, life: 0.14, alpha: 1, glow: true });
      this.throwDebris(pos, 12, 11);
    }
    if (kind === 'ground') {
      const m = this.marks[this.nextMark++ % this.marks.length];
      m.position.set(pos[0], heightAt(pos[0], pos[2]) + 0.08, pos[2]);
      m.scale.setScalar(3 + Math.random() * 2); m.visible = true;
    }
  }

  explode(pos) {
    this.light(pos, 1600);
    this.burst(20, pos, { color: 0xff7a20, from: 2, to: 6, life: 0.7, alpha: 1, spread: 9, rise: 2, glow: true });
    this.burst(30, pos, { color: 0x1c1a18, from: 2, to: 8, life: 3.5, alpha: 0.8, spread: 7, rise: 2 });
    this.throwDebris(pos, 35, 18);
  }

  burning(pos, dt) {
    if (Math.random() < dt * 14 * this.quality) this.spawn(pos, { color: 0x201e1c, from: 1, to: 6, life: 4, alpha: 0.55, spread: 1, rise: 2.2 });
    if (Math.random() < dt * 10 * this.quality) this.spawn(pos, { color: 0xff6a18, from: 1.4, to: 0.4, life: 0.5, alpha: 0.9, spread: 1.5, rise: 2, glow: true });
  }

  dust(body, dt) {
    if (Math.abs(body.speed) < 1.5 || Math.random() > dt * Math.abs(body.speed) * 3 * this.quality) return;
    const s = Math.random() < 0.5 ? -1.5 : 1.5, z = -3.2 * Math.sign(body.speed);
    this.spawn([body.x + Math.cos(body.h) * s + Math.sin(body.h) * z, body.y + 0.4, body.z - Math.sin(body.h) * s + Math.cos(body.h) * z],
      { color: 0x8c7a5c, from: 1, to: 4, life: 1.6, alpha: 0.35, spread: 1.5, rise: 0.4 });
  }

  update(dt, camera) {
    if (Math.random() < dt * 3 * this.quality) {
      const c = camera.position;
      this.spawn([c.x + (Math.random() - 0.5) * 40, c.y + Math.random() * 4 - 1, c.z + (Math.random() - 0.5) * 40], { color: 0xc8b48c, from: 0.05, to: 0.08, life: 4, alpha: 0.6, vel: [1.5, 0, 0.5] });
    }
    for (const p of this.pool) {
      if (!p.s.visible) continue;
      p.life -= dt;
      if (p.life <= 0) { p.s.visible = false; continue; }
      const k = 1 - p.life / p.max;
      p.v.multiplyScalar(1 - dt * 1.5);
      p.v.y += p.rise * dt;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.from + (p.to - p.from) * Math.sqrt(k));
      p.s.material.opacity = p.alpha * (1 - k);
    }
    for (const d of this.debris) {
      if (!d.m.visible) continue;
      d.life -= dt; d.v.y -= 12 * dt;
      d.m.position.addScaledVector(d.v, dt);
      d.m.rotation.x += dt * 7; d.m.rotation.z += dt * 5;
      if (d.life <= 0 || d.m.position.y < heightAt(d.m.position.x, d.m.position.z)) d.m.visible = false;
    }
    this.flash.intensity *= Math.exp(-dt * 16);
  }

  clear() {
    for (const p of this.pool) p.s.visible = false;
    for (const m of this.marks) m.visible = false;
    for (const t of this.tracers) t.visible = false;
  }
}
