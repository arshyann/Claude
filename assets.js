// All textures are generated here at load time: albedo, normal, roughness, metalness and AO.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// Tileable value noise, several octaves.
function noise(size, seed, base = 4, octaves = 5) {
  const out = new Float32Array(size * size), r = rng(seed);
  let amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++, amp *= 0.55) {
    const n = base << o, grid = Float32Array.from({ length: n * n }, r);
    for (let y = 0; y < size; y++) {
      const gy = y / size * n, y0 = gy | 0, fy = gy - y0, sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % n;
      for (let x = 0; x < size; x++) {
        const gx = x / size * n, x0 = gx | 0, fx = gx - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % n;
        const a = grid[y0 * n + x0] + (grid[y0 * n + x1] - grid[y0 * n + x0]) * sx;
        const b = grid[y1 * n + x0] + (grid[y1 * n + x1] - grid[y1 * n + x0]) * sx;
        out[y * size + x] += amp * (a + (b - a) * sy);
      }
    }
    total += amp;
  }
  return out.map(v => v / total);
}

function texture(size, fill, srgb, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [r, gr, b] = fill(i);
    img.data.set([r, gr, b, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const sat = v => Math.max(0, Math.min(1, v));

/** Build a PBR material from a small recipe. */
function surface(size, { seed, color, color2, stain, rough = 0.85, metal = 0, bump = 2, repeat = 1, scratches = 0, cracks = false, planks = 0, ribs = 0 }) {
  const big = noise(size, seed, 4), fine = noise(size, seed + 7, 32, 3), blot = noise(size, seed + 13, 6);
  const height = new Float32Array(size * size), scratch = new Float32Array(size * size), r = rng(seed + 99);
  for (let i = 0; i < height.length; i++) {
    const x = i % size, y = (i / size) | 0;
    let h = big[i] * 0.6 + fine[i] * 0.4;
    if (cracks && Math.abs(big[i] - 0.5) < 0.006) h -= 0.35;
    if (planks && (x % (size / planks)) < 3) h -= 0.4;
    if (ribs) h += 0.25 * Math.sin(x / size * ribs * Math.PI * 2);
    height[i] = h;
  }
  for (let s = 0; s < scratches; s++) {
    let x = r() * size, y = r() * size;
    const a = r() * 6.28, len = 4 + r() * size / 14;
    for (let k = 0; k < len; k++, x += Math.cos(a), y += Math.sin(a)) scratch[((y | 0) & (size - 1)) * size + ((x | 0) & (size - 1))] = 1;
  }
  const dirt = i => sat((blot[i] - 0.52) * 5);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  const map = texture(size, i => {
    let c = mix(color, color2 || color, sat((big[i] - 0.45) * 4));
    if (stain) c = mix(c, stain, dirt(i) * 0.8);
    const shade = 0.82 + fine[i] * 0.36 - (cracks && Math.abs(big[i] - 0.5) < 0.006 ? 0.4 : 0);
    c = c.map(v => v * shade);
    return scratch[i] ? mix(c, [150, 146, 135], 0.65) : c;
  }, true, repeat);
  const normalMap = texture(size, i => {
    const x = i % size, y = (i / size) | 0, k = bump * size / 512;
    const dx = (at(x - 1, y) - at(x + 1, y)) * k, dy = (at(x, y + 1) - at(x, y - 1)) * k, l = Math.hypot(dx, dy, 1);
    return [128 + 127 * dx / l, 128 + 127 * dy / l, 128 + 127 / l];
  }, false, repeat);
  // One ORM texture: R = occlusion, G = roughness, B = metalness.
  const orm = texture(size, i => [
    255 * sat(0.55 + height[i] * 0.8),
    255 * sat(scratch[i] ? 0.35 : rough + (fine[i] - 0.5) * 0.3 + (stain ? dirt(i) * 0.15 : 0)),
    255 * sat(scratch[i] ? 0.9 : metal * (stain ? 1 - dirt(i) : 1)),
  ], false, repeat);
  return new THREE.MeshStandardMaterial({ map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 });
}

export const PAINTS = [
  { color: [78, 88, 52], color2: [96, 82, 55] }, { color: [150, 128, 88], color2: [112, 96, 70] },
  { color: [82, 92, 96], color2: [56, 64, 68] }, { color: [98, 62, 46], color2: [66, 72, 46] },
];

export async function loadAssets(size, progress) {
  const half = Math.max(256, size / 2), m = {};
  const jobs = [
    ...PAINTS.map((p, i) => [`paint${i}`, 'Painting armour', () => surface(size, { seed: 11 + i, ...p, stain: [92, 70, 48], rough: 0.55, metal: 0.45, bump: 1.4, scratches: 260, repeat: 0.35 })]),
    ['steel', 'Forging track steel', () => surface(half, { seed: 31, color: [62, 58, 52], stain: [96, 62, 36], rough: 0.6, metal: 0.85, scratches: 120 })],
    ['rubber', 'Moulding rubber', () => surface(256, { seed: 41, color: [30, 29, 27], stain: [90, 72, 50], rough: 0.95 })],
    ['ground', 'Laying terrain', () => surface(size, { seed: 51, color: [104, 92, 66], color2: [74, 80, 46], stain: [70, 52, 36], rough: 0.97, bump: 5, repeat: 40 })],
    ['asphalt', 'Surfacing roads', () => surface(half, { seed: 61, color: [52, 52, 50], stain: [34, 30, 26], rough: 0.9, bump: 3, cracks: true })],
    ['concrete', 'Pouring concrete', () => surface(size, { seed: 71, color: [132, 128, 118], color2: [112, 108, 100], stain: [80, 68, 52], rough: 0.9, bump: 2.5, cracks: true, repeat: 0.25 })],
    ['rust', 'Weathering metal', () => surface(half, { seed: 81, color: [112, 66, 40], color2: [70, 76, 74], stain: [50, 34, 24], rough: 0.7, metal: 0.55, ribs: 16, repeat: 0.3 })],
    ['wood', 'Cutting timber', () => surface(256, { seed: 91, color: [100, 76, 50], stain: [52, 40, 28], rough: 0.9, planks: 8, repeat: 0.5 })],
    ['rock', 'Breaking rock', () => surface(half, { seed: 101, color: [108, 102, 92], color2: [86, 84, 76], rough: 0.95, bump: 7 })],
    ['sand', 'Filling sandbags', () => surface(256, { seed: 111, color: [146, 126, 88], stain: [96, 80, 56], rough: 1, bump: 3 })],
  ];
  for (let i = 0; i < jobs.length; i++) {
    const [key, label, make] = jobs[i];
    progress(i / jobs.length, `${label} (texture set ${i + 1} of ${jobs.length})`);
    await new Promise(r => setTimeout(r, 16));
    m[key] = make();
  }
  m.glass = new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.15, metalness: 0.9 });
  m.lamp = new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffdc8a, emissiveIntensity: 2 });
  m.tail = new THREE.MeshStandardMaterial({ color: 0x701008, emissive: 0xff2a10, emissiveIntensity: 1.2 });
  m.foliage = new THREE.MeshStandardMaterial({ color: 0x66703a, roughness: 1, side: THREE.DoubleSide });
  progress(1, 'Textures ready');
  return m;
}

// Collects transformed geometry per material and merges it into few meshes.
export class Batch {
  constructor() { this.parts = new Map(); }
  add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    if (matrix) g.applyMatrix4(matrix);
    // Box-projected UVs keep texel density even, so large surfaces do not stretch.
    g.computeBoundingBox();
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
      uv[i * 2] = u * 0.45; uv[i * 2 + 1] = v * 0.45;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
    geo.dispose();
  }
  build(parent = new THREE.Group()) {
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    return parent;
  }
}
