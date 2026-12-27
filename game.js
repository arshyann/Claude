// Entry point: renderer, game loop and mode flow.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as settingsStore from './settings.js';
import { loadAssets } from './assets.js';
import { buildEnvironment, buildTargets, updateTargets, createSky } from './environment.js';
import { TankModel, buildInterior } from './tank.js';
import { Effects } from './effects.js';
import { Sound } from './audio.js';
import { CameraRig } from './camera.js';
import { UI } from './ui.js';
import { Loader, Shells } from './weapons.js';
import { createBody, stepTank, muzzle, trace, wrap, MAX_HP } from './physics.js';
import { Net } from './multiplayer.js';
import { DRILLS, SPAWNS, heightAt } from './map.js';

const settings = settingsStore.load();
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1000);
scene.add(camera);
const sound = new Sound();

let composer, assets, sky, effects, rig, ui, targets, shells, menuTank;
let mode = 'menu', net = null, netStatus = '';
let me = null;           // { id, body, model, hp }
const remotes = new Map(); // id -> { id, body, goal, model, hp, goalAt }
const loader = new Loader();
let drill = null, stats, sendTimer = 0, respawnIn = 0, temp = 20, ambientTimer = 5, boost = 1;

function setupPipeline() {
  const w = innerWidth, h = innerHeight, ratio = Math.min(devicePixelRatio, 2) * settings.scale;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.far = settings.view + 120;
  camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = settings.shadows > 0;
  if (sky) {
    sky.sun.castShadow = settings.shadows > 0;
    if (settings.shadows && sky.sun.shadow.mapSize.x !== settings.shadows) {
      sky.sun.shadow.mapSize.set(settings.shadows, settings.shadows);
      sky.sun.shadow.map?.dispose(); sky.sun.shadow.map = null;
    }
  }
  scene.environmentIntensity = settings.reflections ? 1 : 0.25;
  composer?.passes.forEach(p => p.dispose?.());
  composer?.dispose();
  composer = null;
  if (!settings.post) return;
  composer = new EffectComposer(renderer);
  composer.setPixelRatio(ratio);
  composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));
  if (settings.ao) {
    const ao = new GTAOPass(scene, camera, w, h);
    ao.updateGtaoMaterial({ radius: 0.8, distanceExponent: 1, thickness: 1, scale: 1 });
    // Smoke sprites must not be drawn into the occlusion depth/normal pass.
    const hide = ao.overrideVisibility.bind(ao);
    ao.overrideVisibility = () => { hide(); scene.traverse(o => { if (o.isSprite) o.visible = false; }); };
    composer.addPass(ao);
  }
  if (settings.bloom) composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.35, 0.4, 1.4));
  composer.addPass(new OutputPass());
  if (settings.aa) composer.addPass(new SMAAPass(w * ratio, h * ratio));
}

const forward = new THREE.Vector3();
function render() { composer ? composer.render() : renderer.render(scene, camera); }

function makeTank(id, spawn) {
  const model = new TankModel(assets, id);
  scene.add(model.root);
  const body = createBody(spawn.x, spawn.z, spawn.h);
  model.update(body, 0);
  return { id, body, model, hp: MAX_HP };
}

function clearMatch() {
  me?.model.dispose(); me = null;
  for (const r of remotes.values()) r.model.dispose();
  remotes.clear();
  shells.clear(); effects.clear(); sound.stopAll();
  loader.reset(); respawnIn = 0; drill = null; temp = 20;
  for (const t of targets) { t.down = 0; t.mesh.visible = false; }
}

function toMenu(note = '') {
  if (net) { net.close(); net = null; }
  mode = 'menu';
  clearMatch();
  menuTank.root.visible = true;
  rig.interior.visible = false;
  document.exitPointerLock?.();
  ui.mainMenu(note);
}

function startPractice(index) {
  clearMatch();
  mode = 'practice';
  menuTank.root.visible = false;
  const d = DRILLS[index];
  ui.drillIndex = index;
  me = makeTank(0, { x: d.at[0], z: d.at[1], h: d.at[2] });
  drill = { ...d, gate: 0, time: 0, done: false };
  stats = { shots: 0, hits: 0 };
  for (const t of targets) t.mesh.visible = true;
  rig.reset(d.at[2] + (index === 1 ? Math.PI / 2 : 0));
  ui.hide(); ui.showHud(true);
  ui.message(`${d.name}: ${d.hint}`, 8);
}

function startBattle() {
  clearMatch();
  mode = 'battle';
  menuTank.root.visible = false;
  const player = net.players.get(net.id);
  me = makeTank(net.id, SPAWNS[net.id]);
  me.hp = player?.hp ?? MAX_HP;
  rig.reset(me.body.h);
  ui.hide(); ui.showHud(true);
  ui.message(document.body.classList.contains('touch') ? 'Battle started' : 'Battle started. Click to take control.', 4);
}

function remote(id) {
  let r = remotes.get(id);
  if (!r) {
    r = makeTank(id, SPAWNS[id]);
    r.goal = { ...r.body };
    remotes.set(id, r);
  }
  return r;
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  r.model.dispose(); remotes.delete(id); sound.remove(id);
}

function destroyed(tank) {
  const b = tank.body, p = [b.x, b.y + 2, b.z];
  tank.model.setDestroyed(true);
  effects.explode(p); sound.explosion(p);
}

function createNet() {
  const n = new Net({
    lobby: players => {
      if (n !== net) return;
      if (mode !== 'battle') ui.lobby(n, players, netStatus);
    },
    status: text => { netStatus = text; },
    start: () => { if (n === net) startBattle(); },
    state: (id, body) => { if (mode !== 'battle' || id === n.id) return; const r = remote(id); r.goal = { ...body }; r.goalAt = performance.now(); },
    shot: m => {
      if (mode !== 'battle') return;
      shells.add(m.id, m.pos, m.dir);
      effects.muzzle(m.pos, m.dir); sound.cannon(m.pos);
      const tank = m.id === n.id ? me : remotes.get(m.id);
      tank?.model.kick();
    },
    hit: m => {
      if (mode !== 'battle') return;
      effects.impact(m.point, m.kind); sound.impact(m.point, m.kind);
      // The host's verdict ends the matching visual shell.
      const i = shells.list.findIndex(s => s.owner === m.by);
      if (i >= 0) { const [s] = shells.list.splice(i, 1); if (s.mesh) s.mesh.visible = false; }
      if (m.kind !== 'tank') return;
      const victim = m.id === n.id ? me : remotes.get(m.id);
      if (!victim) return;
      const was = victim.hp;
      victim.hp = m.hp;
      if (m.by === n.id && m.dmg) { ui.flashHit(); ui.message(`Hit: ${m.dmg} damage`, 2); }
      if (m.id === n.id && m.dmg) { ui.flashHurt(); rig.kick(1); ui.message(`Hit by ${n.players.get(m.by)?.name || 'enemy'}: -${m.dmg}`, 3); }
      if (was > 0 && m.hp <= 0) {
        destroyed(victim);
        if (m.id === n.id) { respawnIn = 6.2; ui.message('Your tank is destroyed. Press fire to respawn once ready.', 9); }
      }
    },
    spawn: m => {
      if (mode !== 'battle') return;
      const mine = m.id === n.id, tank = mine ? me : remote(m.id);
      Object.assign(tank.body, n.players.get(m.id).body);
      if (!mine) tank.goal = { ...tank.body };
      tank.hp = MAX_HP;
      tank.model.setDestroyed(false);
      if (mine) { loader.reset(); rig.reset(tank.body.h); ui.message('Respawned: 3 seconds of protection', 3); }
    },
    left: id => { removeRemote(id); },
    closed: reason => { if (n === net) toMenu(reason); },
  });
  return n;
}

async function connect(action, text) {
  if (net) net.close();
  const n = net = createNet();
  netStatus = text;
  ui.connecting(text);
  try { await action(n); if (n === net && mode !== 'battle') ui.lobby(n, n.roster(), netStatus); }
  catch (e) { if (n === net) { n.close(); net = null; ui.multiplayer(e.message); } }
}

function fire() {
  if (!me || ui.open || (mode !== 'practice' && mode !== 'battle')) return;
  if (me.hp <= 0) { if (mode === 'battle' && !respawnIn) net.respawn(); return; }
  if (!loader.fire()) return;
  rig.kick(0.9);
  if (mode === 'battle') { net.fire(); return; }
  const { pos, dir } = muzzle(me.body);
  stats.shots++;
  shells.add(0, pos, dir);
  me.model.kick(); effects.muzzle(pos, dir); sound.cannon(pos);
}

function practiceHit(shell, hit) {
  if (!hit) return;
  effects.impact(hit.point, hit.kind); sound.impact(hit.point, hit.kind);
  if (hit.kind === 'target' && !targets[hit.id].down) {
    targets[hit.id].down = 6;
    stats.hits++;
    ui.flashHit();
    ui.message(`Target hit at ${Math.round(Math.hypot(hit.point[0] - me.body.x, hit.point[2] - me.body.z))} m`, 2);
  }
}

function updateDrill(dt) {
  if (drill.done) return;
  drill.time += dt;
  if (drill.gates) {
    const g = drill.gates[drill.gate];
    if (Math.hypot(me.body.x - g.x, me.body.z - g.z) < 5 && (!drill.reverse || me.body.speed < -0.2)) {
      drill.gate++; sound.click();
      if (drill.gate === drill.gates.length) { drill.done = true; ui.message(`Course complete in ${drill.time.toFixed(1)} s`, 8); }
    }
  } else if (drill.shots && stats.shots >= drill.shots && !shells.list.length) {
    drill.done = true;
    ui.message(`Challenge over: ${stats.hits} of ${stats.shots} hit`, 8);
  }
}

function drillText() {
  let text = `${drill.name}\nShots ${stats.shots} · Hits ${stats.hits} · Accuracy ${stats.shots ? Math.round(stats.hits / stats.shots * 100) : 0}%`;
  if (drill.gates && !drill.done) {
    const g = drill.gates[drill.gate];
    text += `\nGate ${drill.gate + 1}/${drill.gates.length}: ${Math.round(Math.hypot(me.body.x - g.x, me.body.z - g.z))} m · ${drill.time.toFixed(0)} s`;
  }
  return text;
}

// Simulation step shared by the render loop and the hidden-tab timer.
function simulate(dt, time) {
  if (net?.isHost) net.update(dt);
  if (!me) return;
  const paused = ui.open && mode === 'practice';
  if (paused) return;
  const controls = ui.open ? {} : ui.controlsState();
  const [lx, ly] = ui.input.look;
  if (!ui.open && (lx || ly)) rig.aim(lx * Math.abs(lx) * 650 * dt, ly * Math.abs(ly) * 450 * dt);
  // Boost drains as the engine heats up.
  temp += ((controls.boost && boost ? 118 : 72 + Math.abs(me.body.speed) * 1.5) - temp) * Math.min(1, dt * 0.15);
  if (temp > 105) boost = 0; else if (temp < 90) boost = 1;
  controls.boost = controls.boost && !!boost;
  const alive = me.hp > 0;
  const others = [...remotes.values()].map(r => r.body);
  const input = alive ? { ...controls, aimYaw: rig.yaw, aimPitch: rig.pitch } : {};
  for (let left = Math.min(dt, 0.25); left > 0; left -= 1 / 60) stepTank(me.body, input, Math.min(left, 1 / 60), others);

  if (loader.update(dt)) sound.loaded();
  respawnIn = Math.max(0, respawnIn - dt);
  if (mode === 'battle') {
    sendTimer -= dt;
    if (sendTimer <= 0 && alive) { sendTimer = 1 / 20; net.sendState(me.body); }
    // Interpolate remote tanks toward their latest state, extrapolated by its age.
    const k = 1 - Math.exp(-dt * 12);
    for (const r of remotes.values()) {
      const g = r.goal, b = r.body, age = Math.min(0.2, (performance.now() - (r.goalAt || 0)) / 1000);
      const tx = g.x + Math.sin(g.h) * g.speed * age, tz = g.z + Math.cos(g.h) * g.speed * age;
      if (Math.hypot(tx - b.x, tz - b.z) > 15) Object.assign(b, g);
      else {
        b.x += (tx - b.x) * k; b.z += (tz - b.z) * k;
        for (const f of ['y', 'pitch', 'roll', 'gPitch', 'speed', 'yawRate', 'trackL', 'trackR']) b[f] += (g[f] - b[f]) * k;
        for (const f of ['h', 'tYaw']) b[f] += wrap(g[f] - b[f]) * k;
      }
    }
  }
  const tanks = [me, ...remotes.values()].filter(t => mode === 'battle');
  updateTargets(targets, time, dt);
  shells.update(dt, tanks, mode === 'practice' ? targets.filter(t => !t.down) : [], mode === 'practice' ? practiceHit : () => {});
  if (mode === 'practice') updateDrill(dt);
}

function screenPoint() {
  const { pos, dir } = muzzle(me.body);
  const end = pos.map((v, i) => v + dir[i] * 500);
  const hit = trace(pos, end, [...remotes.values()], mode === 'practice' ? targets : []);
  const v = new THREE.Vector3(...(hit ? hit.point : end));
  const range = hit ? Math.round(Math.hypot(v.x - pos[0], v.z - pos[2])) : 0;
  v.project(camera);
  return { range, gunPoint: v.z < 1 ? [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight] : null };
}

let last = performance.now(), frames = 0, fpsAt = last, fps = 0;
const focus = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  if (settings.fps && now - last < 1000 / settings.fps - 1) return;
  const dt = Math.min(0.25, Math.max(0.001, (now - last) / 1000)), time = now / 1000;
  last = now;
  frames++;
  if (now - fpsAt > 1000) { fps = frames; frames = 0; fpsAt = now; }
  simulate(dt, time);

  if (me) {
    const all = [me, ...remotes.values()];
    for (const t of all) {
      t.model.update(t.body, dt, camera.position);
      sound.engine(t.id, t.body, dt, t.hp > 0 && !(ui.open && mode === 'practice'));
      if (t.hp > 0) effects.dust(t.body, dt);
      if (t.hp < MAX_HP * 0.35) effects.burning([t.body.x, t.body.y + 2, t.body.z - 0.5], dt);
    }
    rig.update(me.body, dt, time);
    // The player's own model is hidden in the two first-person views.
    me.model.root.visible = rig.mode === 'third';
    focus.set(me.body.x, me.body.y, me.body.z);
    ambientTimer -= dt;
    if (ambientTimer < 0) { ambientTimer = 4 + Math.random() * 9; sound.ambience(focus); }
  } else {
    const a = time * 0.09;
    camera.position.set(Math.sin(a) * 12, heightAt(0, -60) + 4.2, -60 + Math.cos(a) * 12);
    camera.lookAt(-Math.cos(a) * 3, heightAt(0, -60) + 1.6, -60 + Math.sin(a) * 3);
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
    focus.set(0, heightAt(0, -60), -60);
  }
  effects.update(dt, camera);
  sky.update(time, focus, camera);
  camera.getWorldDirection(forward);
  sound.listener(camera.position, forward);
  render();
  if (me && (mode === 'battle' || mode === 'practice')) {
    camera.updateMatrixWorld();
    ui.update(dt, {
      body: me.body, hp: me.hp, yaw: rig.yaw, mode: rig.mode, loader, temp, boost: ui.controlsState().boost && !!boost, fps, respawnIn,
      multi: mode === 'battle', players: mode === 'battle' && net ? net.roster() : [], stats: mode === 'practice' ? drillText() : '',
      status: mode === 'practice' ? 'PRACTICE' : `${netStatus} · Room ${net?.code}`, ...screenPoint(),
    });
  }
}

async function boot() {
  const bar = document.getElementById('loadbar'), label = document.getElementById('loadtext');
  const progress = (v, text) => { bar.style.width = `${Math.round(v * 100)}%`; label.textContent = text; };
  assets = await loadAssets(settings.textures, (v, text) => progress(v * 0.75, text));
  progress(0.78, 'Building the arena');
  await new Promise(r => setTimeout(r, 30));
  buildEnvironment(scene, assets);
  targets = buildTargets(scene, assets);
  targets.forEach(t => { t.mesh.visible = false; });
  progress(0.88, 'Assembling vehicles');
  await new Promise(r => setTimeout(r, 30));
  menuTank = new TankModel(assets, 0);
  menuTank.update(createBody(0, -60, 0.6), 0);
  scene.add(menuTank.root);
  sky = createSky(scene, renderer);
  sky.set(settings.lighting);
  effects = new Effects(scene, settings.particles);
  shells = new Shells(effects.tracers);
  rig = new CameraRig(camera, settings, buildInterior(assets));

  ui = new UI(settings, {
    click: () => { sound.start(settings); sound.click(); },
    practice: () => startPractice(0),
    drill: i => startPractice(i),
    host: () => connect(n => n.host(settings.name), 'Creating room…'),
    join: code => connect(n => n.join(code, settings.name), 'Connecting…'),
    leave: () => toMenu(),
    resume: () => { ui.hide(); if (!document.body.classList.contains('touch')) canvas.requestPointerLock?.()?.catch?.(() => {}); },
    menu: () => { if ((mode === 'practice' || mode === 'battle') && !ui.open) { ui.keys.clear(); document.exitPointerLock?.(); ui.pause(mode === 'practice'); } },
    fire,
    reload: () => { if (me?.hp > 0 && !ui.open && loader.restock()) ui.message('Restocking ready rack', 2); },
    camera: () => { if (me && !ui.open) rig.cycle(); },
    sight: () => rig.toggleSight(),
    zoom: () => { if (rig.mode !== 'gunner') { rig.mode = 'gunner'; rig.zoom = 0; } else if (rig.zoom < 2) rig.zoomStep(); else { rig.mode = 'third'; rig.zoom = 0; } },
    wheel: d => { if (rig.mode === 'gunner') rig.zoom = Math.max(0, Math.min(2, rig.zoom - d)); else settings.camDist = Math.max(8, Math.min(24, settings.camDist + d)); },
    look: (x, y) => rig.aim(x, y),
    respawn: () => { if (mode === 'battle') net.respawn(); },
    settings: key => {
      sound.volumes(settings);
      effects.quality = settings.particles;
      if (key === 'textures') { location.reload(); return; }
      if (key === 'lighting') sky.set(settings.lighting);
      if (['preset', 'shadows', 'aa', 'ao', 'reflections', 'bloom', 'post', 'scale', 'view'].includes(key)) {
        if (key === 'preset') effects.quality = settings.particles;
        setupPipeline();
      }
    },
  });

  addEventListener('resize', setupPipeline);
  addEventListener('pagehide', () => net?.close());
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); ui.show(document.createTextNode('The graphics context was lost. Reload the page and lower the graphics preset.')); });
  setupPipeline();
  progress(0.95, 'Compiling shaders');
  await renderer.compileAsync(scene, camera);
  progress(1, 'Ready');
  document.getElementById('loading').remove();
  ui.mainMenu();
  requestAnimationFrame(t => { last = t; frame(t); });
  // Browsers pause rendering in hidden tabs; keep the match alive at a low rate.
  let hiddenAt = 0;
  setInterval(() => {
    const now = performance.now();
    if (document.hidden && mode === 'battle') { simulate(Math.min(1.5, (now - (hiddenAt || now - 1000)) / 1000), now / 1000); hiddenAt = now; }
    else hiddenAt = 0;
  }, 500);
}

boot();
