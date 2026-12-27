// Tracked-vehicle simulation, collision and ballistics. No rendering dependencies.
import { HALF, heightAt, surfaceAt, OBSTACLES } from './map.js';

export const TANK = { maxFwd: 13, maxRev: 6, accel: 4.2, brake: 11, drag: 2.6, turn: 0.75, turretRate: 0.85, gunRate: 0.35, minPitch: -0.14, maxPitch: 0.34, radius: 1.9, halfLen: 3.6, halfWid: 1.85, height: 3 };
export const GUN = { speed: 220, gravity: 9.81, life: 4, cycle: 3.5, restock: 6, rack: 4, ammo: 40 };
export const MAX_HP = 1000;

export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, t, step) => v + clamp(t - v, -step, step);

export function createBody(x = 0, z = 0, h = 0) {
  return { x, y: heightAt(x, z), z, h, speed: 0, yawRate: 0, pitch: 0, roll: 0, susp: 0, suspV: 0, vy: 0, tYaw: 0, tRate: 0, gPitch: 0, trackL: 0, trackR: 0 };
}

// Rotate a hull-local vector into world space (Euler order YXZ, as used by the renderer).
export function toWorld(b, x, y, z) {
  let c = Math.cos(b.roll), s = Math.sin(b.roll);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(b.pitch); s = Math.sin(b.pitch);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(b.h); s = Math.sin(b.h);
  return [x * c + z * s, y, -x * s + z * c];
}

// Muzzle position and shell direction, shared by visuals and hit detection.
export function muzzle(b) {
  const cp = Math.cos(b.gPitch), dx = Math.sin(b.tYaw) * cp, dy = Math.sin(b.gPitch), dz = Math.cos(b.tYaw) * cp;
  const dir = toWorld(b, dx, dy, dz);
  const o = toWorld(b, dx * 5.6, 2.25 + dy * 5.6, dz * 5.6);
  return { pos: [b.x + o[0], b.y + o[1], b.z + o[2]], dir };
}

export function insideObstacle(x, z, o, pad = 0) {
  const dx = x - o.x, dz = z - o.z, c = Math.cos(o.rot), s = Math.sin(o.rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) <= o.hw + pad && Math.abs(lz) <= o.hd + pad;
}

// Push a circle out of an oriented box; returns [dx, dz] or null.
function pushOut(x, z, r, o) {
  const dx = x - o.x, dz = z - o.z, c = Math.cos(o.rot), s = Math.sin(o.rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const nx = clamp(lx, -o.hw, o.hw), nz = clamp(lz, -o.hd, o.hd);
  let px = lx - nx, pz = lz - nz;
  const d = Math.hypot(px, pz);
  if (d >= r) return null;
  if (d > 1e-6) { px *= (r - d) / d; pz *= (r - d) / d; }
  else if (o.hw - Math.abs(lx) < o.hd - Math.abs(lz)) { px = Math.sign(lx || 1) * (o.hw - Math.abs(lx) + r); pz = 0; }
  else { pz = Math.sign(lz || 1) * (o.hd - Math.abs(lz) + r); px = 0; }
  return [px * c + pz * s, -px * s + pz * c];
}

function collide(b, others, obstacles) {
  let hit = false;
  for (const off of [1.9, 0, -1.9]) {
    const px = b.x + Math.sin(b.h) * off, pz = b.z + Math.cos(b.h) * off;
    for (const o of obstacles) {
      if (Math.abs(o.x - px) > 30 || Math.abs(o.z - pz) > 30) continue;
      const p = pushOut(px, pz, TANK.radius, o);
      if (p) { b.x += p[0]; b.z += p[1]; hit = true; }
    }
    for (const t of others) {
      for (const off2 of [1.9, 0, -1.9]) {
        const dx = px - (t.x + Math.sin(t.h) * off2), dz = pz - (t.z + Math.cos(t.h) * off2), d = Math.hypot(dx, dz);
        if (d > 1e-6 && d < TANK.radius * 2) { const k = (TANK.radius * 2 - d) / d * 0.5; b.x += dx * k; b.z += dz * k; hit = true; }
      }
    }
  }
  b.x = clamp(b.x, -HALF + 4, HALF - 4);
  b.z = clamp(b.z, -HALF + 4, HALF - 4);
  return hit;
}

/** input: throttle -1..1, steer -1..1 (positive = left), brake, boost, aimYaw/aimPitch (world radians) */
export function stepTank(b, input, dt, others = [], obstacles = OBSTACLES) {
  const surf = surfaceAt(b.x, b.z);
  const thr = clamp(input.throttle || 0, -1, 1), steer = clamp(input.steer || 0, -1, 1);
  const boost = input.boost ? 1.3 : 1;
  const target = thr * (thr >= 0 ? TANK.maxFwd : TANK.maxRev) * surf.speed * boost;
  if (input.brake) b.speed = approach(b.speed, 0, TANK.brake * surf.grip * dt);
  else if (thr) b.speed = approach(b.speed, target, (Math.sign(target) === -Math.sign(b.speed) && b.speed ? TANK.brake : TANK.accel * boost) * surf.grip * dt);
  else b.speed = approach(b.speed, 0, TANK.drag * dt);
  // Gravity along the hull: nose-up (negative pitch) slows the tank.
  b.speed += 9.81 * Math.sin(b.pitch) * 0.35 * dt;
  if (!thr && Math.abs(b.speed) < 0.15) b.speed = 0;

  const turn = steer * TANK.turn * surf.grip * (1 - 0.35 * Math.min(1, Math.abs(b.speed) / TANK.maxFwd));
  b.yawRate = approach(b.yawRate, turn, 2.2 * dt);
  b.h = wrap(b.h + b.yawRate * dt);

  const ox = b.x, oz = b.z;
  b.x += Math.sin(b.h) * b.speed * dt;
  b.z += Math.cos(b.h) * b.speed * dt;
  if (collide(b, others, obstacles)) {
    const moved = ((b.x - ox) * Math.sin(b.h) + (b.z - oz) * Math.cos(b.h)) / dt;
    b.speed = clamp(moved, -Math.abs(b.speed), Math.abs(b.speed));
  }

  // Ground contact: sample under the four track ends.
  const at = (lx, lz) => heightAt(b.x + lx * Math.cos(b.h) + lz * Math.sin(b.h), b.z - lx * Math.sin(b.h) + lz * Math.cos(b.h));
  const fl = at(1.6, 3), fr = at(-1.6, 3), rl = at(1.6, -3), rr = at(-1.6, -3);
  const ground = (fl + fr + rl + rr) / 4;
  b.pitch += (-Math.atan((fl + fr - rl - rr) / 12) - b.pitch) * Math.min(1, dt * 8);
  b.roll += (Math.atan((fl + rl - fr - rr) / 6.4) - b.roll) * Math.min(1, dt * 8);
  if (b.y > ground + 0.05) { b.vy -= 9.81 * dt; b.y += b.vy * dt; }
  if (b.y <= ground + 0.05) { if (b.vy < -2) b.suspV += b.vy * 0.08; b.y = ground; b.vy = 0; }
  // Damped spring gives the hull a heavy nod under acceleration (cosmetic).
  const accel = (b.speed - (b.lastSpeed || 0)) / dt;
  b.lastSpeed = b.speed;
  b.suspV += (-b.susp * 40 - b.suspV * 7 - clamp(accel, -10, 10) * 0.035) * dt;
  b.susp = clamp(b.susp + b.suspV * dt, -0.08, 0.08);

  b.trackL += (b.speed - b.yawRate * 1.6) * dt;
  b.trackR += (b.speed + b.yawRate * 1.6) * dt;

  if (input.aimYaw !== undefined) {
    const want = wrap(input.aimYaw - b.h), diff = wrap(want - b.tYaw);
    b.tRate = approach(b.tRate, clamp(diff * 3, -TANK.turretRate, TANK.turretRate), 2.5 * dt);
    b.tYaw = wrap(b.tYaw + b.tRate * dt);
    // Compensate hull tilt so the gun holds the requested world elevation.
    const tilt = -b.pitch * Math.cos(b.tYaw) + b.roll * Math.sin(b.tYaw);
    b.gPitch = approach(b.gPitch, clamp(input.aimPitch - tilt, TANK.minPitch, TANK.maxPitch), TANK.gunRate * dt);
  }
  return b;
}

// Entry fraction of segment p->q against a box centred at o with yaw, or Infinity.
export function segmentBox(p, q, o, baseY, height) {
  const c = Math.cos(o.rot), s = Math.sin(o.rot);
  const loc = v => { const dx = v[0] - o.x, dz = v[2] - o.z; return [dx * c - dz * s, v[1] - baseY, dx * s + dz * c]; };
  const a = loc(p), b = loc(q), lo = [-o.hw, 0, -o.hd], hi = [o.hw, height, o.hd];
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) { if (a[i] < lo[i] || a[i] > hi[i]) return Infinity; continue; }
    let u = (lo[i] - a[i]) / d, v = (hi[i] - a[i]) / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

export const tankBox = b => ({ x: b.x, z: b.z, rot: b.h, hw: TANK.halfWid, hd: TANK.halfLen });

/** First thing hit between p and q. tanks: [{id, body}], extra: [{id, box, y, h}] */
export function trace(p, q, tanks = [], extra = [], obstacles = OBSTACLES) {
  let best = { t: Infinity };
  const test = (t, kind, id) => { if (t < best.t) best = { t, kind, id }; };
  for (const o of obstacles) test(segmentBox(p, q, o, o.y - 1, o.h + 1), 'world');
  for (const k of tanks) test(segmentBox(p, q, tankBox(k.body), k.body.y, TANK.height), 'tank', k.id);
  for (const e of extra) test(segmentBox(p, q, e.box, e.y, e.h), 'target', e.id);
  const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), n = Math.max(2, Math.ceil(len / 2));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (t >= best.t) break;
    if (p[1] + (q[1] - p[1]) * t <= heightAt(p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t)) { test(t, 'ground'); break; }
  }
  if (best.t === Infinity) return null;
  best.point = p.map((v, i) => v + (q[i] - v) * best.t);
  return best;
}

export function stepShell(s, dt) {
  const prev = s.pos.slice();
  s.vel[1] -= GUN.gravity * dt;
  s.pos = s.pos.map((v, i) => v + s.vel[i] * dt);
  s.age += dt;
  return prev;
}

export const newShell = (owner, pos, dir) => ({ owner, pos: pos.slice(), vel: dir.map(v => v * GUN.speed), age: 0 });

// Armour: frontal hits do least, rear hits most.
export function damageFor(body, shellVel) {
  const len = Math.hypot(shellVel[0], shellVel[2]) || 1;
  const facing = (shellVel[0] * Math.sin(body.h) + shellVel[2] * Math.cos(body.h)) / len;
  return facing < -0.6 ? 200 : facing > 0.6 ? 360 : 280;
}
