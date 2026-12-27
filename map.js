// Pure arena data (no rendering): terrain, obstacles, spawns, practice drills.
export const HALF = 225;

const bump = (x, z, cx, cz, r, h) => {
  const d = Math.hypot(x - cx, z - cz) / r;
  return d >= 1 ? 0 : h * (1 - d * d) ** 2;
};

export const CRATERS = [[25, 40, 9], [-40, -15, 11], [60, -50, 8], [-15, 75, 7], [5, -90, 10]];

export function heightAt(x, z) {
  let h = 0.7 * Math.sin(x * 0.031) * Math.cos(z * 0.027) + 0.25 * Math.sin((x + z) * 0.11);
  h += bump(x, z, -110, 30, 60, 9) + bump(x, z, 120, -40, 55, 8) + bump(x, z, 30, 140, 45, 6);
  h += bump(x, z, 60, 80, 35, -3.5) + bump(x, z, -70, -100, 40, -3);
  for (const [cx, cz, r] of CRATERS) h += bump(x, z, cx, cz, r, -1.6);
  // Flatten roads so they read as graded surfaces.
  const road = Math.min(Math.abs(x), Math.abs(z));
  if (road < 12) h *= Math.min(1, Math.max(0.15, (road - 4) / 8));
  return h;
}

export function surfaceAt(x, z) {
  if (Math.min(Math.abs(x), Math.abs(z)) < 5) return { name: 'asphalt', grip: 1, speed: 1 };
  if (Math.hypot(x - 60, z - 80) < 26 || Math.hypot(x + 70, z + 100) < 30) return { name: 'mud', grip: 0.55, speed: 0.65 };
  return { name: 'dirt', grip: 0.85, speed: 0.9 };
}

// Obstacles are oriented boxes: centre, half width (x), half depth (z), height, yaw.
function build() {
  const list = [];
  const add = (type, x, z, w, d, h, rot = 0) => list.push({ type, x, z, hw: w / 2, hd: d / 2, h, rot, y: heightAt(x, z) });
  add('warehouse', -55, 55, 30, 18, 10); add('warehouse', 62, 35, 18, 32, 9, 0.12);
  add('ruin', 38, -38, 20, 14, 8, -0.3); add('ruin', -35, -55, 16, 16, 7, 0.4); add('ruin', 95, 95, 18, 12, 7, 0.8);
  add('bunker', -14, 26, 9, 7, 3.2, 0.5); add('bunker', 18, -22, 9, 7, 3.2, -2.4); add('bunker', -120, -60, 12, 9, 3.6, 1);
  for (const [x, z, r] of [[14, 14, 0.2], [20, 17, 1.6], [-24, -6, 0.9], [80, -5, 0], [-80, 9, 1.57], [10, 100, 0.4], [-100, 90, 2], [104, 60, 1.1]]) add('container', x, z, 2.6, 6.2, 2.7, r);
  for (const [x, z, r] of [[-7, 45, 0], [7, -55, 0], [45, 7, 1.57], [-48, -7, 1.57], [30, 62, 0.6], [-62, 22, -0.5], [72, -72, 0.9], [-90, -25, 0]]) add('barrier', x, z, 7, 1.1, 1.5, r);
  for (const [x, z, r] of [[-30, 15, 0.7], [28, 8, -0.9], [-5, -35, 0], [50, -95, 1.2], [-130, 70, 0.3]]) add('wall', x, z, 14, 1.2, 3.4, r);
  for (const [x, z] of [[-140, -140], [140, 140], [-140, 140], [140, -140]]) add('tower', x, z, 4, 4, 11);
  for (const [x, z, r] of [[9, -10, 0.8], [-52, 98, 2.2], [88, -88, -1]]) add('wreck', x, z, 3.6, 7, 2.3, r);
  for (let i = 0; i < 26; i++) {
    const a = i * 2.399, r = 70 + (i * 37) % 135;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 12 || Math.abs(z) < 12) continue;
    if (list.some(o => Math.hypot(o.x - x, o.z - z) < 20)) continue;
    add('rock', x, z, 3 + (i % 4), 3 + ((i * 3) % 4), 1.8 + (i % 3) * 0.7, i);
  }
  return list;
}
export const OBSTACLES = build();

export const SPAWNS = [
  { x: -170, z: -170, h: Math.PI / 4 }, { x: 170, z: 170, h: -3 * Math.PI / 4 },
  { x: -170, z: 170, h: 3 * Math.PI / 4 }, { x: 170, z: -170, h: -Math.PI / 4 },
];

// Practice range sits in the southern part of the map.
export const TARGETS = [
  { x: -30, z: -130, move: 0 }, { x: 0, z: -135, move: 0 }, { x: 32, z: -128, move: 0 }, { x: 55, z: -150, move: 0 },
  { x: -20, z: -165, move: 22 }, { x: 25, z: -185, move: 30 },
];

const gates = pts => pts.map(([x, z]) => ({ x, z }));
export const DRILLS = [
  { name: 'Free driving', at: [0, -190, 0], hint: 'Explore the arena.' },
  { name: 'Turret aiming', at: [0, -90, Math.PI / 2], hint: 'Hull faces away. Swing the turret south onto the targets.' },
  { name: 'Target shooting', at: [0, -80, Math.PI], hint: 'Destroy the four fixed targets.' },
  { name: 'Moving targets', at: [0, -100, Math.PI], hint: 'Lead the two moving targets: shells take time to arrive.' },
  { name: 'Accuracy challenge', at: [0, -40, Math.PI], hint: 'Ten shots from long range. Make each one count.', shots: 10 },
  { name: 'Obstacle course', at: [-100, -190, 0], hint: 'Drive through the gates in order.', gates: gates([[-100, -170], [-88, -150], [-108, -130], [-90, -110]]) },
  { name: 'Reverse driving', at: [100, -190, Math.PI], hint: 'Back through the gates. Only reversing counts.', reverse: true, gates: gates([[100, -175], [106, -155], [98, -135]]) },
  { name: 'Slope driving', at: [-170, 30, Math.PI / 2], hint: 'Climb over the western hill.', gates: gates([[-135, 30], [-110, 30], [-80, 30]]) },
  { name: 'Reload practice', at: [0, -90, Math.PI], hint: 'Fire the ready rack dry, then press R to restock it.' },
  { name: 'Tank handling', at: [0, -190, 0], hint: 'Loop through mud, road and hill.', gates: gates([[-70, -100], [0, -60], [60, 80], [0, 0]]) },
];
