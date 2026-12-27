// Driver, gunner and third-person views with aim angles, zoom, shake and obstruction checks.
import * as THREE from 'three';
import { toWorld, muzzle, trace, TANK } from './physics.js';
import { heightAt } from './map.js';

export const MODES = ['third', 'driver', 'gunner'];

export class CameraRig {
  constructor(camera, settings, interior) {
    this.camera = camera; this.s = settings; this.interior = interior;
    this.mode = 'third'; this.yaw = 0; this.pitch = 0; this.zoom = 0; this.shake = 0;
    this.pos = new THREE.Vector3(); this.blend = 1; this.from = new THREE.Vector3();
    camera.add(interior);
    interior.visible = false;
  }
  reset(heading) { this.yaw = heading; this.pitch = 0; this.shake = 0; this.mode = 'third'; this.blend = 1; }
  cycle() {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    this.from.copy(this.camera.position); this.blend = 0;
  }
  toggleSight() { this.mode = this.mode === 'gunner' ? 'third' : 'gunner'; this.blend = 1; }
  zoomStep() { this.zoom = (this.zoom + 1) % 3; }
  aim(dx, dy) {
    const sens = 0.0022 * (this.mode === 'gunner' ? this.s.aimSens / (1.5 + this.zoom * 1.5) : this.s.camSens);
    this.yaw -= dx * sens;
    this.pitch = Math.max(TANK.minPitch - 0.15, Math.min(TANK.maxPitch, this.pitch - dy * sens * (this.s.invert ? -1 : 1)));
  }
  kick(amount) { this.shake = Math.min(1.5, this.shake + amount * this.s.shake); }

  update(body, dt, time) {
    const cam = this.camera;
    const world = (x, y, z) => { const v = toWorld(body, x, y, z); return new THREE.Vector3(body.x + v[0], body.y + v[1], body.z + v[2]); };
    const look = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    let fov = 62;
    this.interior.visible = this.mode === 'driver';
    if (this.mode === 'third') {
      const pivot = new THREE.Vector3(body.x, body.y + 3.2, body.z);
      const want = pivot.clone().addScaledVector(look, -this.s.camDist);
      want.y += this.s.camHeight - 2;
      const hit = trace(pivot.toArray(), want.toArray());
      if (hit) want.lerpVectors(pivot, want, Math.max(0.12, hit.t - 0.06));
      want.y = Math.max(want.y, heightAt(want.x, want.z) + 0.8);
      if (this.pos.distanceTo(want) > 30) this.pos.copy(want);
      this.pos.lerp(want, 1 - Math.exp(-dt * 14));
      cam.position.copy(this.pos);
      cam.lookAt(pivot.addScaledVector(look, 30));
    } else if (this.mode === 'driver') {
      cam.position.copy(world(0, 2.2 + body.susp, 2.4));
      // Buttoned-up driver looks along the hull, with limited head movement.
      const rel = Math.max(-0.6, Math.min(0.6, Math.atan2(Math.sin(this.yaw - body.h), Math.cos(this.yaw - body.h))));
      cam.lookAt(cam.position.clone().add(new THREE.Vector3(Math.sin(body.h + rel), -Math.sin(body.pitch) + this.pitch * 0.3, Math.cos(body.h + rel))));
      fov = 75;
      const v = Math.abs(body.speed) * 0.00035;
      cam.position.y += Math.sin(time * 37) * v;
      cam.position.x += Math.sin(time * 29) * v;
    } else {
      const { pos, dir } = muzzle(body);
      // Sit just beyond the muzzle and above the bore so the barrel never blocks the optic.
      cam.position.set(pos[0] + dir[0] * 0.3, pos[1] + 0.25, pos[2] + dir[2] * 0.3);
      cam.lookAt(cam.position.x + dir[0] * 50, cam.position.y + dir[1] * 50, cam.position.z + dir[2] * 50);
      fov = [30, 15, 7.5][this.zoom];
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * 4);
      if (this.mode === 'third') cam.position.lerpVectors(this.from, this.pos, this.blend);
    }
    this.shake *= Math.exp(-dt * 6);
    if (this.shake > 0.002) {
      cam.rotation.x += (Math.random() - 0.5) * this.shake * 0.04;
      cam.rotation.y += (Math.random() - 0.5) * this.shake * 0.04;
    }
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 12); cam.updateProjectionMatrix(); }
  }
}
