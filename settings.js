// Settings, graphics presets and local persistence.
export const PRESETS = {
  low:    { textures: 256,  shadows: 0,    aa: false, ao: false, reflections: false, bloom: false, scale: 0.7, view: 260, particles: 0.35, post: false },
  medium: { textures: 512,  shadows: 1024, aa: true,  ao: false, reflections: true,  bloom: true,  scale: 1,   view: 400, particles: 0.7,  post: true },
  high:   { textures: 1024, shadows: 2048, aa: true,  ao: true,  reflections: true,  bloom: true,  scale: 1,   view: 600, particles: 1,    post: true },
  ultra:  { textures: 2048, shadows: 4096, aa: true,  ao: true,  reflections: true,  bloom: true,  scale: 1.5, view: 800, particles: 1,    post: true },
};

const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export const DEFAULTS = {
  name: 'Commander', preset: touch ? 'low' : 'high', ...PRESETS[touch ? 'low' : 'high'],
  lighting: 'afternoon', fps: 0, showFps: false,
  mouse: 1, camSens: 1, aimSens: 1, camDist: 12, camHeight: 4.5, shake: 1, invert: false, swap: false,
  master: 0.8, engine: 0.7, weapons: 0.9, ambient: 0.5, ui: 0.5,
};

export function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('steel-settings')) || {}; } catch { /* private mode */ }
  const out = { ...DEFAULTS };
  for (const k in DEFAULTS) if (typeof saved[k] === typeof DEFAULTS[k]) out[k] = saved[k];
  return out;
}

export function save(s) {
  try { localStorage.setItem('steel-settings', JSON.stringify(s)); } catch { /* ignore */ }
}

export function applyPreset(s, name) {
  s.preset = name;
  if (PRESETS[name]) Object.assign(s, PRESETS[name]);
}
