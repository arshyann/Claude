// Synthesised, positional audio (Web Audio). No sound files needed.
export class Sound {
  constructor() { this.ctx = null; this.engines = new Map(); }

  // Must be called from a user gesture.
  start(settings) {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const c = this.ctx = new Ctx();
    this.bus = {};
    this.master = c.createGain();
    const limit = c.createDynamicsCompressor();
    this.master.connect(limit); limit.connect(c.destination);
    for (const k of ['engine', 'weapons', 'ambient', 'ui']) { this.bus[k] = c.createGain(); this.bus[k].connect(this.master); }
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = last * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = last * 1.8; }
    this.volumes(settings);
    const wind = this.loop('lowpass', 420, this.bus.ambient);
    wind.gain.gain.value = 0.35;
    const lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = 0.09; depth.gain.value = 180;
    lfo.connect(depth); depth.connect(wind.filter.frequency); lfo.start();
  }

  volumes(s) {
    if (!this.ctx) return;
    this.master.gain.value = s.master;
    for (const k in this.bus) this.bus[k].gain.value = s[k];
  }

  loop(type, freq, out) {
    const c = this.ctx, src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
    src.buffer = this.noise; src.loop = true;
    filter.type = type; filter.frequency.value = freq;
    gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(out);
    src.start();
    return { src, filter, gain };
  }

  panner(pos, out) {
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower'; p.distanceModel = 'inverse';
    p.refDistance = 12; p.rolloffFactor = 1.1;
    this.move(p, pos);
    p.connect(out);
    return p;
  }

  move(p, [x, y, z]) {
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
  }

  listener(pos, fwd) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upY.value = 1;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
  }

  burst({ pos, bus = 'weapons', type = 'lowpass', from = 1000, to = 100, dur = 0.5, vol = 1, delay = 0, q = 1 }) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noise;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g);
    g.connect(pos ? this.panner(pos, this.bus[bus]) : this.bus[bus]);
    src.start(t, Math.random() * 2, dur); src.stop(t + dur);
  }

  thump(pos, freq, dur, vol) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(25, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.panner(pos, this.bus.weapons));
    o.start(t); o.stop(t + dur);
  }

  cannon(p) { this.burst({ pos: p, from: 5000, to: 80, dur: 1.4, vol: 2.5 }); this.thump(p, 110, 0.7, 2.5); this.burst({ pos: p, from: 600, to: 60, dur: 1.5, vol: 0.6, delay: 0.25 }); }
  impact(p, kind) {
    if (kind === 'tank') { this.burst({ pos: p, type: 'bandpass', from: 2400, to: 900, dur: 0.5, vol: 3, q: 9 }); this.thump(p, 180, 0.3, 1.5); }
    else this.burst({ pos: p, from: 1500, to: 70, dur: 1, vol: 1.6 });
    this.burst({ pos: p, type: 'highpass', from: 2500, to: 1200, dur: 0.7, vol: 0.25, delay: 0.2 });
  }
  explosion(p) { this.burst({ pos: p, from: 2500, to: 40, dur: 2.4, vol: 3 }); this.thump(p, 80, 1.5, 3); for (let i = 1; i < 7; i++) this.burst({ pos: p, type: 'bandpass', from: 3000 - i * 300, to: 500, dur: 0.15, vol: 0.5, delay: 0.3 * i, q: 5 }); }
  loaded() { this.burst({ bus: 'weapons', type: 'bandpass', from: 1600, to: 500, dur: 0.12, vol: 1.2, q: 6 }); this.burst({ bus: 'weapons', type: 'bandpass', from: 700, to: 300, dur: 0.18, vol: 1.2, q: 4, delay: 0.16 }); }
  click() { this.burst({ bus: 'ui', type: 'bandpass', from: 1800, to: 1400, dur: 0.05, vol: 0.8, q: 8 }); }
  clank(p) { this.burst({ pos: p, bus: 'engine', type: 'bandpass', from: 1100 + Math.random() * 700, to: 500, dur: 0.08, vol: 0.5, q: 7 }); }
  ambience(focus) {
    const p = [focus.x + (Math.random() - 0.5) * 200, 5, focus.z + (Math.random() - 0.5) * 200], r = Math.random();
    if (r < 0.4) this.burst({ pos: p, bus: 'ambient', from: 220, to: 40, dur: 2.5, vol: 3 });
    else if (r < 0.7) this.burst({ pos: p, bus: 'ambient', type: 'bandpass', from: 520, to: 380, dur: 1.4, vol: 0.8, q: 25 });
    else for (let i = 0; i < 3; i++) this.burst({ bus: 'ambient', type: 'bandpass', from: 3800, to: 4600, dur: 0.1, vol: 0.25, q: 30, delay: i * 0.17 });
  }

  // Continuous engine, track and turret sound per tank.
  engine(id, body, dt, alive = true) {
    if (!this.ctx) return;
    let e = this.engines.get(id);
    if (!e) {
      const c = this.ctx, pan = this.panner([body.x, body.y, body.z], this.bus.engine), gain = c.createGain(), lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 320; gain.gain.value = 0;
      const base = 34 + (typeof id === 'number' ? id : 0) * 4;
      const oscs = [1, 1.5, 2.02].map(m => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = base * m * 0.4; o.connect(lp); o.start(); return { o, m }; });
      lp.connect(gain); gain.connect(pan);
      const tracks = this.loop('bandpass', 900, pan), turret = this.loop('bandpass', 2300, pan);
      turret.filter.Q.value = 14;
      e = { pan, gain, lp, oscs, base, tracks, turret, rpm: 0.4, clank: 0 };
      this.engines.set(id, e);
    }
    const speed = Math.abs(body.speed) / 13 + Math.abs(body.yawRate) * 0.4;
    const rpm = alive ? 1 + speed * 1.4 : 0.3;
    e.rpm += (rpm - e.rpm) * Math.min(1, dt * 1.8); // spool gives start-up, revving and shutdown
    const t = this.ctx.currentTime;
    for (const { o, m } of e.oscs) o.frequency.setTargetAtTime(e.base * m * e.rpm, t, 0.05);
    e.lp.frequency.setTargetAtTime(160 + e.rpm * 260, t, 0.1);
    e.gain.gain.setTargetAtTime(alive ? 0.22 + speed * 0.18 : 0, t, 0.3);
    e.tracks.gain.gain.setTargetAtTime(Math.min(0.5, speed * 0.5), t, 0.1);
    e.turret.gain.gain.setTargetAtTime(Math.min(0.25, Math.abs(body.tRate || 0) * 0.3), t, 0.05);
    this.move(e.pan, [body.x, body.y + 1, body.z]);
    e.clank += Math.abs(body.speed) * dt;
    if (e.clank > 1.4) { e.clank = 0; this.clank([body.x, body.y, body.z]); if (Math.random() < 0.15) this.burst({ pos: [body.x, body.y, body.z], bus: 'engine', type: 'bandpass', from: 300, to: 150, dur: 0.25, vol: 0.8, q: 6 }); }
  }

  remove(id) {
    const e = this.engines.get(id);
    if (!e) return;
    for (const { o } of e.oscs) o.stop();
    e.tracks.src.stop(); e.turret.src.stop(); e.pan.disconnect();
    this.engines.delete(id);
  }
  stopAll() { for (const id of [...this.engines.keys()]) this.remove(id); }
}
