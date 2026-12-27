// Loader / ammunition state and visible shell flight.
import { GUN, newShell, stepShell, trace } from './physics.js';

export class Loader {
  constructor() { this.reset(); }
  reset() { this.ammo = GUN.ammo; this.rack = GUN.rack; this.timer = 0; this.restocking = false; }
  get ready() { return !this.timer && this.rack > 0 && this.ammo > 0; }
  get progress() { return this.timer ? 1 - this.timer / (this.restocking ? GUN.restock : GUN.cycle) : this.ready ? 1 : 0; }
  fire() {
    if (!this.ready) return false;
    this.rack--; this.ammo--;
    this.timer = GUN.cycle; this.restocking = false;
    return true;
  }
  restock() {
    if (this.restocking || this.rack >= Math.min(GUN.rack, this.ammo)) return false;
    this.restocking = true; this.timer = GUN.restock;
    return true;
  }
  /** Returns true on the frame a load completes. */
  update(dt) {
    if (!this.timer) return false;
    this.timer = Math.max(0, this.timer - dt);
    if (this.timer) return false;
    if (this.restocking) { this.rack = Math.min(GUN.rack, this.ammo); this.restocking = false; }
    return true;
  }
}

// Client-side shells. In multiplayer they are visual only; in practice they decide hits.
export class Shells {
  constructor(tracers = []) { this.tracers = tracers; this.list = []; }
  add(owner, pos, dir) {
    const s = newShell(owner, pos, dir);
    s.mesh = this.tracers.find(t => !t.visible);
    if (s.mesh) { s.mesh.visible = true; s.mesh.position.set(...pos); }
    this.list.push(s);
  }
  update(dt, tanks, targets, onHit) {
    this.list = this.list.filter(s => {
      let hit = null;
      for (let left = dt; left > 0 && !hit; left -= 1 / 60) {
        const prev = stepShell(s, Math.min(left, 1 / 60));
        hit = trace(prev, s.pos, tanks.filter(t => t.id !== s.owner), targets);
      }
      if (!hit && s.age < GUN.life) {
        s.mesh?.position.set(...s.pos);
        s.mesh?.lookAt(s.pos[0] + s.vel[0], s.pos[1] + s.vel[1], s.pos[2] + s.vel[2]);
        return true;
      }
      if (s.mesh) s.mesh.visible = false;
      onHit(s, hit);
      return false;
    });
  }
  clear() { for (const s of this.list) if (s.mesh) s.mesh.visible = false; this.list = []; }
}
