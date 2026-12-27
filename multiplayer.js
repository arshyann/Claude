// PeerJS star topology: every client talks to the host; the host relays and decides damage.
import { createBody, muzzle, newShell, stepShell, trace, damageFor, wrap, MAX_HP, GUN, TANK } from './physics.js';
import { SPAWNS, HALF } from './map.js';

const PREFIX = 'steeldom-';
const TIMEOUT = 10000, RESPAWN_MS = 6000;
export const STATE_KEYS = ['x', 'y', 'z', 'h', 'pitch', 'roll', 'tYaw', 'gPitch', 'speed', 'yawRate', 'trackL', 'trackR'];

const num = v => typeof v === 'number' && Number.isFinite(v);
export const cleanName = n => String(n ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Tanker';

export function validState(s) {
  return Array.isArray(s) && s.length === STATE_KEYS.length && s.every(num) && Math.abs(s[0]) <= HALF && Math.abs(s[2]) <= HALF && Math.abs(s[1]) < 60 && Math.abs(s[8]) < 30;
}
export const packState = b => STATE_KEYS.map(k => Math.round(b[k] * 1000) / 1000);
export const unpackState = (s, b = createBody()) => { STATE_KEYS.forEach((k, i) => { b[k] = s[i]; }); return b; };

export function makeCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
}

let loading;
function loadPeer() {
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  loading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
    s.onload = () => res(globalThis.Peer);
    s.onerror = () => { loading = null; s.remove(); rej(new Error('Could not download PeerJS. Check your internet connection.')); };
    document.head.appendChild(s);
  });
  return loading;
}

export class Net {
  /** on: lobby(players), status(text), start(), state(id, body, t), shot(msg), hit(msg), spawn(msg), left(id), closed(reason) */
  constructor(on = {}, PeerClass) {
    this.on = on; this.PeerClass = PeerClass;
    this.players = new Map(); this.conns = new Map(); this.shells = [];
    this.id = null; this.isHost = false; this.started = false; this.seq = 0;
    this.clientId = Math.random().toString(36).slice(2, 12);
  }

  emit(name, ...args) { this.on[name]?.(...args); }

  async openPeer(id) {
    const Peer = this.PeerClass || await loadPeer();
    return new Promise((res, rej) => {
      const peer = id ? new Peer(id) : new Peer();
      const timer = setTimeout(() => { peer.destroy(); rej(new Error('Timed out reaching the signalling server.')); }, 12000);
      peer.on('open', () => { clearTimeout(timer); res(peer); });
      peer.on('error', e => {
        clearTimeout(timer);
        const text = e.type === 'peer-unavailable' ? 'No room with that ID.' : `Connection error: ${e.type || e.message}`;
        this.lastError = text; this.emit('status', text); rej(new Error(text));
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    });
  }

  async host(name) {
    this.code = makeCode();
    this.peer = await this.openPeer(PREFIX + this.code);
    this.isHost = true; this.id = 0;
    this.players.set(0, this.newPlayer(0, name, this.clientId, true));
    this.peer.on('connection', c => this.accept(c));
    this.heartbeat();
    this.emit('status', 'Room open');
    this.lobby();
  }

  newPlayer(id, name, cid, ready = false) {
    return { id, name: cleanName(name), cid, ready, hp: MAX_HP, body: createBody(SPAWNS[id].x, SPAWNS[id].z, SPAWNS[id].h), seq: -1, seen: Date.now(), lastShot: 0, ammo: GUN.ammo, deadAt: 0, safeUntil: 0 };
  }

  accept(conn) {
    conn.on('data', m => this.fromClient(conn, m));
    conn.on('close', () => this.drop(conn));
    conn.on('error', () => this.drop(conn));
  }

  drop(conn) {
    for (const [id, c] of this.conns) {
      if (c !== conn) continue;
      this.conns.delete(id); this.players.delete(id);
      this.broadcast({ t: 'left', id }); this.emit('left', id); this.lobby();
    }
  }

  fromClient(conn, m) {
    if (!m || typeof m.t !== 'string') return;
    let id = [...this.conns].find(([, c]) => c === conn)?.[0];
    if (m.t === 'join') {
      if (id !== undefined) return;
      // The same browser rejoining replaces its old slot instead of taking a second one.
      const old = [...this.players.values()].find(p => p.id && p.cid === m.cid);
      if (old) { const c = this.conns.get(old.id); this.conns.delete(old.id); this.players.delete(old.id); c?.close(); this.broadcast({ t: 'left', id: old.id }); this.emit('left', old.id); }
      id = [1, 2, 3].find(i => !this.players.has(i));
      if (id === undefined) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); return; }
      this.conns.set(id, conn);
      this.players.set(id, this.newPlayer(id, m.name, String(m.cid), this.started));
      conn.send({ t: 'welcome', id });
      this.lobby();
      if (this.started) conn.send({ t: 'start' });
      return;
    }
    const p = this.players.get(id);
    if (!p) return;
    p.seen = Date.now();
    if (m.t === 'ready') { p.ready = !!m.v; this.lobby(); }
    else if (m.t === 'state') this.hostState(p, m);
    else if (m.t === 'fire') this.hostFire(p);
    else if (m.t === 'respawn') this.hostRespawn(p);
    else if (m.t === 'bye') { this.drop(conn); conn.close(); }
  }

  hostState(p, m) {
    if (!validState(m.s) || !Number.isInteger(m.n) || m.n <= p.seq || p.hp <= 0) return;
    p.seq = m.n;
    // Ignore teleports: allow generous movement since the last accepted update.
    const now = Date.now(), dt = Math.min(2, (now - (p.moved || now - 1000)) / 1000);
    if (p.moved && Math.hypot(m.s[0] - p.body.x, m.s[2] - p.body.z) > 30 * dt + 3) return;
    p.moved = now;
    unpackState(m.s, p.body);
    p.body.gPitch = Math.max(TANK.minPitch, Math.min(TANK.maxPitch, p.body.gPitch));
    p.body.tYaw = wrap(p.body.tYaw);
    this.broadcast({ t: 'state', id: p.id, s: m.s, n: m.n }, p.id);
    if (p.id !== this.id) this.emit('state', p.id, p.body);
  }

  hostFire(p) {
    const now = Date.now();
    if (!this.started || p.hp <= 0 || p.ammo <= 0 || now - p.lastShot < GUN.cycle * 1000 - 400) return;
    p.lastShot = now; p.ammo--; p.safeUntil = 0;
    const { pos, dir } = muzzle(p.body);
    this.shells.push(newShell(p.id, pos, dir));
    const msg = { t: 'shot', id: p.id, pos, dir };
    this.broadcast(msg); this.emit('shot', msg);
  }

  hostRespawn(p) {
    if (p.hp > 0 || Date.now() - p.deadAt < RESPAWN_MS) return;
    const others = [...this.players.values()].filter(o => o !== p && o.hp > 0);
    const clear = s => Math.min(1e9, ...others.map(o => Math.hypot(o.body.x - s.x, o.body.z - s.z)));
    const s = SPAWNS.reduce((a, b) => (clear(b) > clear(a) ? b : a));
    Object.assign(p, { hp: MAX_HP, ammo: GUN.ammo, body: createBody(s.x, s.z, s.h), moved: 0, safeUntil: Date.now() + 3000 });
    const msg = { t: 'spawn', id: p.id, s: packState(p.body) };
    this.broadcast(msg); this.emit('spawn', msg); this.lobby();
  }

  // Host only: authoritative shell simulation.
  update(dt) {
    if (!this.isHost) return;
    for (let left = Math.min(dt, 1.5); left > 0; left -= 1 / 60) {
      const step = Math.min(left, 1 / 60);
      this.shells = this.shells.filter(sh => {
        const prev = stepShell(sh, step);
        const tanks = [...this.players.values()].filter(p => p.id !== sh.owner);
        const hit = trace(prev, sh.pos, tanks);
        if (!hit) return sh.age < GUN.life;
        const msg = { t: 'hit', by: sh.owner, point: hit.point, kind: hit.kind, id: null, dmg: 0, hp: 0 };
        if (hit.kind === 'tank') {
          const p = this.players.get(hit.id);
          msg.id = hit.id;
          if (p.hp > 0 && Date.now() >= p.safeUntil) {
            msg.dmg = damageFor(p.body, sh.vel);
            p.hp = Math.max(0, p.hp - msg.dmg);
            if (!p.hp) p.deadAt = Date.now();
          }
          msg.hp = p.hp;
        }
        this.broadcast(msg); this.emit('hit', msg);
        if (msg.dmg) this.lobby();
        return false;
      });
    }
  }

  roster() { return [...this.players.values()].sort((a, b) => a.id - b.id).map(({ id, name, ready, hp }) => ({ id, name, ready, hp })); }
  lobby() { const list = this.roster(); this.broadcast({ t: 'lobby', players: list }); this.emit('lobby', list); }
  broadcast(m, except) { if (this.isHost) for (const [id, c] of this.conns) if (id !== except && c.open) c.send(m); }

  start() {
    if (!this.isHost || this.started || [...this.players.values()].some(p => !p.ready)) return false;
    this.started = true;
    this.broadcast({ t: 'start' }); this.emit('start');
    return true;
  }

  async join(code, name) {
    this.code = String(code).trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(this.code)) throw new Error('Room IDs are 6 letters or digits.');
    this.name = cleanName(name);
    this.peer = await this.openPeer();
    await this.connect();
    this.heartbeat();
  }

  connect() {
    return new Promise((res, rej) => {
      const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
      const timer = setTimeout(() => { conn.close(); rej(new Error(this.lastError || 'Timed out. Wrong ID, or a firewall is blocking WebRTC.')); }, 12000);
      conn.on('open', () => conn.send({ t: 'join', name: this.name, cid: this.clientId }));
      conn.on('data', m => {
        if (m?.t === 'full') { clearTimeout(timer); this.closing = true; rej(new Error('That room is full (4 players).')); return; }
        if (m?.t === 'welcome') { clearTimeout(timer); this.host_ = conn; this.id = m.id; this.lastHost = Date.now(); this.emit('status', 'Connected'); res(); }
        this.fromHost(m);
      });
      conn.on('close', () => { if (this.host_ === conn) this.lost(); });
    });
  }

  fromHost(m) {
    if (!m || typeof m.t !== 'string') return;
    this.lastHost = Date.now();
    if (m.t === 'lobby' && Array.isArray(m.players)) {
      const ids = new Set(m.players.map(p => p.id));
      for (const id of this.players.keys()) if (!ids.has(id)) this.players.delete(id);
      for (const p of m.players.slice(0, 4)) {
        if (![0, 1, 2, 3].includes(p.id)) continue;
        const cur = this.players.get(p.id) || this.newPlayer(p.id, p.name, '');
        Object.assign(cur, { name: cleanName(p.name), ready: !!p.ready, hp: num(p.hp) ? p.hp : 0 });
        this.players.set(p.id, cur);
      }
      this.emit('lobby', this.roster());
    } else if (m.t === 'start') { this.started = true; this.emit('start'); }
    else if (m.t === 'state' && validState(m.s)) {
      const p = this.players.get(m.id);
      if (p && m.n > p.seq) { p.seq = m.n; unpackState(m.s, p.body); this.emit('state', m.id, p.body); }
    } else if (m.t === 'shot' && m.pos?.every(num) && m.dir?.every(num)) this.emit('shot', m);
    else if (m.t === 'hit' && m.point?.every(num)) { const p = this.players.get(m.id); if (p) p.hp = m.hp; this.emit('hit', m); }
    else if (m.t === 'spawn' && validState(m.s)) {
      const p = this.players.get(m.id);
      if (p) { p.hp = MAX_HP; unpackState(m.s, p.body); }
      this.emit('spawn', m);
    } else if (m.t === 'left') { this.players.delete(m.id); this.emit('left', m.id); }
    else if (m.t === 'bye') this.close('The host closed the room.');
  }

  async lost() {
    if (this.closing || this.retrying) return;
    this.retrying = true; this.host_ = null;
    for (let i = 1; i <= 3 && !this.closing; i++) {
      this.emit('status', `Reconnecting (${i}/3)…`);
      await new Promise(r => setTimeout(r, 1500));
      try {
        this.players.clear();
        await this.connect();
        this.retrying = false; return;
      } catch { /* try again */ }
    }
    this.close('Lost the connection to the host. The match has ended.');
  }

  heartbeat() {
    this.timer = setInterval(() => {
      if (this.isHost) {
        for (const [id, c] of this.conns) {
          if (Date.now() - this.players.get(id).seen > TIMEOUT) { this.drop(c); c.close(); }
        }
        this.broadcast({ t: 'ping' });
      } else if (this.host_) {
        this.host_.send({ t: 'ping' });
        if (Date.now() - this.lastHost > TIMEOUT) { const c = this.host_; this.lost(); c.close(); }
      }
    }, 1000);
  }

  send(m) { if (this.host_?.open) this.host_.send(m); }
  sendState(body) {
    const me = this.players.get(this.id);
    if (!me) return;
    if (this.isHost) this.hostState(me, { s: packState(body), n: ++this.seq });
    else this.send({ t: 'state', s: packState(body), n: ++this.seq });
  }
  fire() { this.isHost ? this.hostFire(this.players.get(0)) : this.send({ t: 'fire' }); }
  respawn() { this.isHost ? this.hostRespawn(this.players.get(0)) : this.send({ t: 'respawn' }); }
  ready(v) { if (!this.isHost) this.send({ t: 'ready', v }); }

  close(reason) {
    if (this.closing && !this.peer) return;
    this.closing = true;
    clearInterval(this.timer);
    if (this.isHost) this.broadcast({ t: 'bye' });
    else this.send({ t: 'bye' });
    const peer = this.peer; this.peer = null;
    setTimeout(() => peer?.destroy(), 200);
    if (reason) this.emit('closed', reason);
  }
}
