import {
  ADJUST_KEYS,
  hasAdjust,
  getAdjust,
  isAdjustDefault,
  applyAdjustImageData,
} from './adjust.js';

// Photo textures live in the local library (localhost:1337, assets/textures
// on disk served as /uploads/textures/*, CORS *, cache max-age=86400) since
// 2026-12-23; they used to be embedded dataURLs in textureAssets.js (385KB
// of bundle). Presets/autosave store the kind only, never the URL.
const TEXTURE_BASE = 'http://localhost:1337/uploads/textures/';
// Cache-bust suffix: texture files were replaced with uncompressed originals
// 2026-12-23; server sends max-age=86400, so bump this when files change.
const TEXTURE_V = '?v=20261223c';
// 2026-12-23: photo/cp texture files replaced with uncompressed originals
// (were capped at 512px on import). Pattern scale is texture px -> object
// px, so a larger file would enlarge the motif; dividing by newW/oldW
// keeps every saved preset's on-object feature size identical while
// sampling from the denser original.
const PHOTO_TEX_NORM = {
  goldPhoto: 1080 / 512,
  firePhoto: 1969 / 512,
  hotGoldPhoto: 1100 / 512,
  cp05: 480 / 288,
  cp06: 480 / 346,
  cp09: 480 / 442,
  cp10: 480 / 288,
  cp12: 480 / 384,
  cp14: 480 / 264,
  cp15: 2500 / 512,
};
const GOLD_FOIL_PHOTO = TEXTURE_BASE + 'gold-foil.jpg' + TEXTURE_V;
const SPARKLE_PHOTO_1 = TEXTURE_BASE + 'sparkle-1.png' + TEXTURE_V;
const SPARKLE_PHOTO_2 = TEXTURE_BASE + 'sparkle-2.png' + TEXTURE_V;
const FIRE_PHOTO = TEXTURE_BASE + 'fire.png' + TEXTURE_V;
const HOT_GOLD_PHOTO = TEXTURE_BASE + 'hot-gold.jpg' + TEXTURE_V;

export const FX_PRIO = {
  // backGlow （外光线） is the bottom-most layer of the whole stack: a heavy
  // backing halo under the outer glow that lifts the title off the cover
  // (本地用户 2026-12-24). Everything else paints over it.
  backGlow: 0.5,
  longShadow: 1.5,
  extrude3d: 1.7,
  outerGlow: 1,
  dropShadow: 2,
  gradientOverlay: 3.2,
  patternOverlay: 3.3,
  satin: 3.4,
  bevel: 3.5,
  gloss: 3.6,
  sparkle: 3.65,
  edgeFx: 5.5,
  innerGlow: 4,
  innerShadow: 5,
  stroke: 6,
};
// An enabled effect that can actually paint. A zero-width stroke paints
// nothing, but counting it as active forced the 1x silhouette composite
// path (and its ring mask saturated the AA edge: 32 source-over copies at
// offset 0 turn alpha 0.02 into 0.48), so the material edge went jagged
// at width 0 (本地用户 2026-12-23). Filtering it here means a lone 0-width
// stroke renders through orig() exactly like no stroke at all, and in a
// multi-stroke stack it adds 0 to the cumulative width, leaving the
// other bands untouched.
const isActiveEffect = (e) =>
  !!e &&
  e.enabled &&
  FX_PRIO[e.type] !== undefined &&
  !(e.type === 'stroke' && !(Number(e.width) > 0));
// Independent effect stack: each effect rendered from object alpha silhouette
// on offscreen canvas, composited with its own opacity/blendMode. Params in
// obj.extension.effectStack (serializable, editable, not baked).
// Fix 2026-12-21: innerShadow/innerGlow are clipped inside the silhouette
// (inverted-silhouette method, PS behaviour); stroke inside/center/outside
// are three distinct rings; object rotation is honoured when compositing.
let uid = 1;
// Per-type parameter defaults: the single source for newEffect() and
// normalizeEffect(). Field names are the contract shared with the panel
// (fxSpec.js) and the cache key; every value is a primitive or plain object so
// the stack stays JSON-serializable.
const FX_DEFAULTS = {
  stroke: { color: '#000000', width: 6, position: 'outside' },
  dropShadow: { color: '#000000', angle: 45, distance: 8, blur: 8, spread: 0 },
  innerShadow: { color: '#000000', angle: 45, distance: 8, blur: 8, spread: 0 },
  outerGlow: { size: 18, spread: 0 },
  // size = 扩散 (dilation radius, ~1.8x the outer-glow default 18),
  // blur = 柔和. Both reuse the px fields buildFxCache already scales.
  backGlow: { color: '#1a0f00', opacity: 0.7, size: 32, blur: 28 },
  innerGlow: { size: 18, spread: 0 },
  bevel: {
    color: '#ffffff',
    size: 6,
    depth: 1,
    angle: 45,
    altitude: 45,
    highlightColor: '#ffffff',
    shadowColor: '#000000',
    highlightOpacity: 1,
    shadowOpacity: 1,
    gradient: null,
  },
  gradientOverlay: {
    gradient: { dir: 'vertical', spread: 1, stops: ['#ffe45c', '#ff8c00'] },
  },
  patternOverlay: { pattern: '', textureKind: '', scale: 1, offsetX: 0, offsetY: 0 },
  gloss: { color: '#ffffff', size: 45, angle: -18, soft: 60, gradient: null },
  // color '' = shards/particles follow the glyph colours (sampled from the
  // composite); a hex or gradient overrides. spread = how far debris flies.
  edgeFx: {
    mode: 'feibai',
    amount: 24,
    size: 5,
    angle: 0,
    seed: 7,
    spread: 30,
    color: '',
    gradient: null,
  },
  sparkle: { color: '#ffffff', amount: 50, size: 14, seed: 5, gradient: null, blendMode: 'screen' },
  extrude3d: { color: '#1a2a6c', length: 28, angle: 45, fade: 0.65 },
  satin: { color: '#000000', distance: 10, size: 12, angle: 45, invert: false },
  longShadow: { color: '#000000', length: 40, angle: 45, fade: 0.5, gradient: null },
};
// 本地用户's per-mode starting points (2026-12-22 reference images). Angle
// convention: 0deg = right, positive = clockwise/downwards on screen, so
// right-up is 315deg. Applied only on an explicit mode switch in the panel.
export const EDGE_FX_DEFAULTS = {
  dissolve: { amount: 50, size: 6, spread: 78, angle: 315 },
  break: { amount: 15, size: 2, spread: 50, angle: 0 },
  feibai: { amount: 24, size: 5, spread: 30, angle: 0 },
};
const FX_BASE = { enabled: true, opacity: 1, blendMode: 'source-over', color: '#ff2a2a' };
// Defaults contain nested objects (gradient); copy them out so two effects
// never end up sharing one gradient instance.
function cloneDefault(v) {
  return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
}
export function newEffect(type) {
  const d = { ...FX_BASE, ...(FX_DEFAULTS[type] || { size: 18, spread: 0 }) };
  const out = { id: 'fx' + Date.now() + '-' + uid++, type };
  Object.keys(d).forEach((k) => {
    out[k] = cloneDefault(d[k]);
  });
  return out;
}
// Fill in missing fields only (old objects, presets saved before a field
// existed). Never overwrites an existing value, including an explicit null
// such as a switched-off `gradient`.
export function normalizeEffect(e) {
  if (!e || !e.type) return e;
  // Pre-2026-12-22 edgeFx had no colour UI, so the FX_BASE red sitting in
  // old stacks is not a user choice: reset it to follow-the-glyph.
  if (e.type === 'edgeFx' && e.color === '#ff2a2a' && !e.gradient) e.color = '';
  const d = { ...FX_BASE, ...(FX_DEFAULTS[e.type] || {}) };
  Object.keys(d).forEach((k) => {
    if (e[k] === undefined) e[k] = cloneDefault(d[k]);
  });
  return e;
}
export function ensureStack(obj) {
  obj.extension = obj.extension || {};
  if (!Array.isArray(obj.extension.effectStack)) {
    obj.extension.effectStack = [];
    // migrate legacy single shadow/stroke
    if (obj.shadow && obj.shadow.blur !== undefined) {
      obj.extension.effectStack.push({
        ...newEffect('dropShadow'),
        color: obj.shadow.color || '#000',
        blur: obj.shadow.blur || 0,
        distance: Math.hypot(obj.shadow.offsetX || 0, obj.shadow.offsetY || 0),
        angle: (Math.atan2(obj.shadow.offsetY || 0, obj.shadow.offsetX || 0) * 180) / Math.PI,
      });
      obj.shadow = null;
    }
    if (obj.stroke && obj.strokeWidth) {
      obj.extension.effectStack.push({
        ...newEffect('stroke'),
        color: typeof obj.stroke === 'string' ? obj.stroke : '#000',
        width: obj.strokeWidth,
      });
      obj.stroke = null;
      obj.strokeWidth = 0;
    }
  }
  if (obj.extension.fillOpacity === undefined) obj.extension.fillOpacity = 1;
  if (obj.extension.scaleEffects === undefined) obj.extension.scaleEffects = true;
  // Reference scale captured once: toggling/scaling never jumps visually.
  if (!obj.extension.fxBaseScale) obj.extension.fxBaseScale = avgScale(obj);
  // Objects restored from old JSON/presets may miss a field; undefined would
  // reach the maths as NaN, so normalise the whole stack in place.
  obj.extension.effectStack.forEach(normalizeEffect);
  return obj.extension.effectStack;
}
function avgScale(obj) {
  const sx = Math.abs(obj.scaleX || 1);
  const sy = Math.abs(obj.scaleY || 1);
  return Math.sqrt(sx * sy) || 1;
}
// Effective effect-size factor. scaleEffects on (default): effects grow
// with the object relative to fxBaseScale. Off: frozen at the factor in
// effect when switched off, so stroke/shadow px stay constant while the
// object scales. setScaleEffects re-bases on toggle: no visual jump.
export function fxScaleFactor(obj) {
  const ext = obj.extension || {};
  if (ext.scaleEffects === false) return ext.fxFrozenFactor || 1;
  const base = fin(ext.fxBaseScale, 0) > 0 ? ext.fxBaseScale : avgScale(obj);
  const f = avgScale(obj) / base;
  return Number.isFinite(f) && f > 0 ? Math.min(f, 64) : 1;
}
export function setScaleEffects(obj, on) {
  ensureStack(obj);
  const cur = fxScaleFactor(obj);
  obj.extension.scaleEffects = !!on;
  if (on) obj.extension.fxBaseScale = avgScale(obj) / cur;
  else obj.extension.fxFrozenFactor = cur;
  obj.__fxCache = null;
  obj.__fxCache2 = null;
  obj.__fxBrokenKey = null;
  obj.dirty = true;
}
// Export padding: the single source of truth shared with ServersPlugin so an
// exported bitmap is never smaller than what the engine actually paints.
// Mirrors effectLayer's `reach + blur + 4` formula (stroke widths accumulate,
// disabled effects contribute nothing, filters add their own margin). Pure —
// no DOM — so it can be unit-tested in node.
export function fxPadFor(obj) {
  const ext = (obj && obj.extension) || {};
  const stack = (Array.isArray(ext.effectStack) ? ext.effectStack : []).filter(
    (e) => e && e.enabled
  );
  // Legacy shadow / stroke (attributeShadow / old JSON) are painted by orig()
  // but never entered the pad, so exports clipped them. Counted before the
  // stack check so a shadow-only object still gets its margin (R-38).
  let pad = 0;
  const legacyShadow = obj && obj.shadow;
  if (legacyShadow && (legacyShadow.blur || legacyShadow.offsetX || legacyShadow.offsetY)) {
    pad = Math.max(
      pad,
      Math.ceil(
        Math.hypot(legacyShadow.offsetX || 0, legacyShadow.offsetY || 0) +
          (legacyShadow.blur || 0) +
          4
      )
    );
  }
  if (obj && obj.stroke && obj.strokeWidth && obj.stroke !== 'rgba(0,0,0,0)') {
    pad = Math.max(pad, Math.ceil((obj.strokeWidth || 0) / 2 + 4));
  }
  pad = Math.max(pad, warpPad(obj));
  // No early return on empty stack: mask feather / filters below still
  // need their export margin on mask/filter-only objects.
  const f = fxScaleFactor(obj);
  let cum = 0;
  stack.forEach((e) => {
    if (e.type === 'stroke' && !(Number(e.width) > 0)) return; // paints nothing
    const blur =
      e.type === 'backGlow'
        ? (e.blur || 0) * f
        : String(e.type || '').includes('Glow')
        ? (e.size || 0) * f
        : e.type === 'satin'
        ? ((e.size || 0) * f) / 2
        : (e.blur || 0) * f;
    if (e.type === 'stroke') cum += (e.width || 0) * f; // stacked strokes accumulate
    const reach = Math.max(
      e.type === 'stroke' ? cum : 0,
      (e.distance || 0) * f + blur,
      blur,
      (e.spread || 0) * f,
      (e.length || 0) * f,
      e.type === 'gloss' ? 0 : (e.size || 0) * f,
      e.type === 'edgeFx'
        ? (e.mode === 'feibai' ? (e.size || 0) * 6 + 8 : (e.spread ?? 90) + (e.size || 0) * 2 + 8) *
            f
        : 0,
      // backGlow halo extends dilation + blur tail beyond the glyph.
      e.type === 'backGlow' ? ((e.size || 0) + (e.blur || 0)) * f : 0
    );
    pad = Math.max(pad, Math.ceil(reach + blur + 4));
  });
  const flt = ext.filters || {};
  if (Object.values(flt).some((v) => typeof v === 'number' && v > 0))
    pad = Math.max(pad, Math.ceil((flt.glow || 0) * 2 + (flt.border || 0) + (flt.blur || 0) + 4));
  const mask = ext.layerMask;
  if (mask && mask.enabled && mask.feather) pad = Math.max(pad, Math.ceil(mask.feather + 4));
  // Face-brightness halo (>150%) paints outside the glyph box.
  const faceB = Math.max(50, Math.min(300, fin(ext.faceBrightness, 100) || 100));
  if (faceB > 150) pad = Math.max(pad, Math.ceil(((faceB - 150) / 150) * 36 + 8));
  return pad;
}
// SVG-imported objects are path/group (name 'svg元素') or svg-src images.
// Their effects render rasterized from the alpha silhouette (same as any
// object); only vector SVG export cannot carry the effect stack.
export function isSvgObject(obj) {
  if (!obj) return false;
  if (obj.type === 'path') return true;
  if (obj.name && String(obj.name).includes('svg')) return true;
  if (obj.type === 'image' && obj.getSrc && String(obj.getSrc() || '').startsWith('data:image/svg'))
    return true;
  if (obj.getObjects) return obj.getObjects().some((o) => o.type === 'path');
  return false;
}
function silhouette(obj, keepLegacy, renderScale = 1) {
  if (obj.__fxGuard) return null;
  obj.__fxGuard = true;
  // Clean glyph only: legacy stroke/shadow must not enter the silhouette,
  // otherwise changing stroke width resizes it and shifts shadow angle/size,
  // and shadow blur dilutes the stroke (本地用户 2026-12-21). keepLegacy is only
  // for the composite FILL bitmap (mask/filter/layer-blend force the
  // composite path, which would otherwise drop legacy stroke/shadow).
  const saved = {
    shadow: obj.shadow,
    stroke: obj.stroke,
    strokeWidth: obj.strokeWidth,
  };
  if (!keepLegacy) {
    obj.shadow = null;
    obj.stroke = null;
    obj.strokeWidth = 0;
  }
  const group = obj.group;
  if (group) obj.group = undefined;
  const clip = obj.clipPath;
  let clipLeft = null;
  let clipTop = null;
  if (
    clip &&
    clip.absolutePositioned &&
    typeof obj.getBoundingRect === 'function' &&
    typeof obj.getCenterPoint === 'function'
  ) {
    const br = obj.getBoundingRect(true, true);
    let w = br.width;
    let h = br.height;
    if (obj.shadow) {
      const sh = obj.shadow;
      const blur = sh.blur || 0;
      const sx = sh.nonScaling ? 1 : Math.abs(obj.scaleX || 1);
      const sy = sh.nonScaling ? 1 : Math.abs(obj.scaleY || 1);
      w += 2 * Math.round(Math.abs(sh.offsetX || 0) + blur) * sx;
      h += 2 * Math.round(Math.abs(sh.offsetY || 0) + blur) * sy;
    }
    const ctr = obj.getCenterPoint();
    const dx = Math.ceil(w) / 2 - ctr.x;
    const dy = Math.ceil(h) / 2 - ctr.y;
    if (dx || dy) {
      clipLeft = clip.left;
      clipTop = clip.top;
      clip.left = clipLeft + dx;
      clip.top = clipTop + dy;
    }
  }
  try {
    const el = obj.toCanvasElement({ multiplier: renderScale });
    if (!el || !el.width || !el.height || el.width > 8192 || el.height > 8192) return null;
    return el;
  } finally {
    if (clipLeft !== null) {
      clip.left = clipLeft;
      clip.top = clipTop;
    }
    if (group) obj.group = group;
    Object.assign(obj, saved);
    obj.__fxGuard = false;
  }
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
// Adjustment layers snapshot the whole device-pixel canvas every frame;
// allocating 2-3 fresh full-canvas bitmaps per frame churned 22-33MB/frame
// at 1440x1920 (audit-B). A tiny pool (max 3, the scope=one worst case)
// reuses them. Reuse must not leak state: ctx.reset() clears the bitmap
// and every state slot (transform/filter/GCO/alpha/shadow/clip); resizing
// does the same. The manual fallback covers engines without reset().
const __adjPool = [];
function acquirePooledCanvas(w, h) {
  w = Math.max(1, Math.ceil(w));
  h = Math.max(1, Math.ceil(h));
  for (let i = 0; i < __adjPool.length; i++) {
    const c = __adjPool[i];
    if (c.width === w && c.height === h) {
      __adjPool.splice(i, 1);
      const x = c.getContext('2d');
      if (x.reset) x.reset();
      else {
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.globalAlpha = 1;
        x.globalCompositeOperation = 'source-over';
        x.filter = 'none';
        x.shadowBlur = 0;
        x.shadowOffsetX = 0;
        x.shadowOffsetY = 0;
        x.imageSmoothingEnabled = true;
        x.clearRect(0, 0, w, h);
      }
      return c;
    }
  }
  const c = __adjPool.pop() || makeCanvas(w, h);
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}
function releasePooledCanvas(c) {
  if (c && __adjPool.length < 3 && !__adjPool.includes(c)) __adjPool.push(c);
}
// A render-time throw is catastrophic in fabric: Object.render and
// Group.render save/transform the live ctx and restore AFTER drawObject, so
// an exception inside the effect stack leaves the ctx transformed. The next
// renderAll then clears under that transform (incomplete clear) and applies
// the object/group transform again on top, compounding scale/translate every
// frame -- the white checkerboard fan/trail 本地用户 saw on 2026-12-22. Every
// numeric/colour input is therefore sanitised here, and obj.render below is
// wrapped so it can never throw into fabric.
const fin = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clampPx = (v, max = 512) => Math.max(0, Math.min(max, fin(v, 0)));
function safeColor(c, fallback = '#000000') {
  if (typeof c !== 'string' || !c || c === 'undefined' || c === 'NaN') return fallback;
  return c;
}
function safeStops(grad) {
  if (!grad || !Array.isArray(grad.stops)) return null;
  const stops = grad.stops.filter(
    (c) => typeof c === 'string' && c && c !== 'undefined' && c !== 'NaN'
  );
  return stops.length >= 2 ? stops : null;
}
// Gradient aligned to the object box (ox,oy,w,h) in the target canvas.
// Spread scales the gradient around the box centre (PS-style): 1 = exactly
// spans the object, <1 compresses it to the middle with end colours
// extending, >1 stretches it beyond the object. Top/left anchoring made
// spread also shift the midpoint, which is not a diffusion control.
function gradientStyle(x, grad, ox, oy, w, h) {
  const spread = Math.max(0.1, Math.min(2, grad.spread || 1));
  let g;
  if (grad.angle) {
    const a = ((grad.angle - 90) * Math.PI) / 180;
    const len = Math.max(w, h) * spread;
    const cx = ox + w / 2;
    const cy = oy + h / 2;
    g = x.createLinearGradient(
      cx - (Math.cos(a) * len) / 2,
      cy - (Math.sin(a) * len) / 2,
      cx + (Math.cos(a) * len) / 2,
      cy + (Math.sin(a) * len) / 2
    );
  } else if (grad.dir === 'horizontal') {
    const cx = ox + w / 2;
    g = x.createLinearGradient(cx - (w * spread) / 2, 0, cx + (w * spread) / 2, 0);
  } else if (grad.dir === 'radial') {
    const r = Math.max(w, h) * 0.5 * spread;
    g = x.createRadialGradient(ox + w / 2, oy + h / 2, 0, ox + w / 2, oy + h / 2, r);
  } else {
    const cy = oy + h / 2;
    g = x.createLinearGradient(0, cy - (h * spread) / 2, 0, cy + (h * spread) / 2);
  }
  const stops = safeStops(grad) || ['#000000', '#ffffff'];
  stops.forEach((st, i) => {
    const raw =
      grad.positions && grad.positions[i] !== undefined
        ? grad.positions[i]
        : stops.length > 1
        ? i / (stops.length - 1)
        : 0;
    try {
      g.addColorStop(Math.max(0, Math.min(1, fin(raw, 0))), st);
    } catch (e) {
      void e; // unparsable colour string: skip the stop, never throw
    }
  });
  return g;
}
function hasGradient(e) {
  return !!safeStops(e.gradient);
}
function tinted(src, color, grad) {
  const c = makeCanvas(src.width, src.height);
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = safeStops(grad)
    ? gradientStyle(x, grad, 0, 0, c.width, c.height)
    : safeColor(color);
  x.fillRect(0, 0, c.width, c.height);
  return c;
}
// --- Signed-distance morphology (stroke dilation / erosion) ---
// The old ring was 32 copies of the silhouette shifted around a circle.
// Once the stroke radius passes ~10px the copies sit >2px apart along the
// arc, so the outer edge turns into fine radial comb teeth / scallops
// (本地用户 2026-12-22 screenshot: thick navy stroke, striated edge). A true
// Euclidean distance field has no angular sampling at all: the ring edge
// is the exact r-offset contour with 1px anti-aliasing, at any width, and
// O(w*h) instead of O(copies * w*h). Felzenszwalb separable EDT, two
// passes (columns, then rows) over typed arrays.
function edt1d(f, d, v, z, n) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}
// Squared distance to the nearest seed pixel for every cell of grid
// (0 = seed, INF = not), transformed in place.
function edt2d(grid, w, h) {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, d, v, z, h);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, d, v, z, w);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
  return grid;
}
// Mask canvas (outW x outH, src placed at ox,oy) whose alpha is the
// coverage of the level-offset contour of the silhouette: level > 0
// dilates by level px, level < 0 erodes by -level px. Returns null when
// the silhouette alpha is mostly soft (feathered photo / gradient alpha):
// thresholding that to a seed contour would change its shape, so callers
// fall back to shifted copies, which preserve soft alpha.
function sdfMask(src, ox, oy, outW, outH, level) {
  if (outW * outH > 12000000) return null; // huge canvas: copies are cheaper
  let data;
  try {
    data = src.getContext('2d').getImageData(0, 0, src.width, src.height).data;
  } catch (e) {
    void e; // tainted canvas: fall back to copies
    return null;
  }
  let maxA = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > maxA) maxA = data[i];
  let nonzero = 0;
  let soft = 0;
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i];
    if (a > maxA * 0.03) {
      nonzero++;
      // Soft relative to the object's own max alpha, so a uniformly
      // translucent glyph (maxA 100, flat interior) is not "soft".
      if (a > maxA * 0.07 && a < maxA * 0.94) soft++;
    }
  }
  if (!nonzero || soft / nonzero > 0.45) return null;
  // Seed = alpha above half coverage; a uniformly translucent object
  // (maxA < 200, e.g. baked opacity) seeds at half its own max instead.
  const thr = maxA >= 200 ? 128 : maxA / 2;
  const INF = (outW + outH) * (outW + outH);
  const toSeed = new Float64Array(outW * outH).fill(INF);
  // toBg starts all-zero: every non-seed cell (including everything
  // outside the src rect) is background, only seed cells are INF.
  const toBg = new Float64Array(outW * outH);
  let seeds = 0;
  for (let y = 0; y < src.height; y++) {
    const row = (y + oy) * outW + ox;
    const srow = y * src.width;
    for (let x = 0; x < src.width; x++) {
      if (data[(srow + x) * 4 + 3] >= thr) {
        toSeed[row + x] = 0;
        toBg[row + x] = INF;
        seeds++;
      }
    }
  }
  if (!seeds) return null;
  edt2d(toSeed, outW, outH);
  edt2d(toBg, outW, outH);
  const c = makeCanvas(outW, outH);
  const x2 = c.getContext('2d');
  const img = x2.createImageData(outW, outH);
  const px = img.data;
  for (let i = 0; i < outW * outH; i++) {
    // Signed distance to the alpha contour: raw EDT distances measure to
    // pixel centres, so the contour sits half a pixel inside the first
    // background pixel / outside the last seed pixel.
    const raw = Math.sqrt(toSeed[i]) - Math.sqrt(toBg[i]);
    const dist = raw > 0 ? raw - 0.5 : raw + 0.5;
    const cov = Math.max(0, Math.min(1, level - dist + 0.5));
    px[i * 4] = 255;
    px[i * 4 + 1] = 255;
    px[i * 4 + 2] = 255;
    px[i * 4 + 3] = Math.round(cov * 255);
  }
  x2.putImageData(img, 0, 0);
  return c;
}
// Copy count for the shifted-copy fallback: keep arc spacing <= 0.8px so
// scallops stay sub-pixel even when the SDF path is unavailable.
const copyCount = (r, base, cap = 256) =>
  Math.min(cap, Math.max(base, Math.ceil((2 * Math.PI * Math.abs(r)) / 0.8)));
// Small-radius (<2px) dilation/erosion that preserves the original
// anti-aliased edge: per-pixel alpha max (dilate) / min (erode) over disk
// offsets with bilinear sampling. The shifted-copy fallback it replaces
// stacked copies source-over / destination-in, so alpha saturated
// (1-(1-a)^32) or collapsed (a^17) and the edge became a hard threshold
// contour -- the jagged fringe at stroke widths 0-2px. Returns null for
// huge canvases / tainted src so callers keep the copy fallback.
function alphaMorph(src, ox, oy, outW, outH, r, dilate) {
  if (outW * outH > 6000000) return null;
  let data;
  try {
    data = src.getContext('2d').getImageData(0, 0, src.width, src.height).data;
  } catch (e) {
    void e; // tainted canvas: fall back to copies
    return null;
  }
  const sw = src.width;
  const sh = src.height;
  const sample = (sx, sy) => {
    if (sx < -1 || sy < -1 || sx > sw || sy > sh) return 0;
    const x0 = Math.floor(sx);
    const y0 = Math.floor(sy);
    const fx = sx - x0;
    const fy = sy - y0;
    const at = (xx, yy) =>
      xx < 0 || yy < 0 || xx >= sw || yy >= sh ? 0 : data[(yy * sw + xx) * 4 + 3];
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bot = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bot * fy;
  };
  // Centre + two rings cover the disk, not just its boundary.
  const offsets = [[0, 0]];
  const ring = (rad, n) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      offsets.push([Math.cos(a) * rad, Math.sin(a) * rad]);
    }
  };
  ring(r, 24);
  if (r > 0.4) ring(r / 2, 12);
  const c = makeCanvas(outW, outH);
  const x2 = c.getContext('2d');
  const img = x2.createImageData(outW, outH);
  const px = img.data;
  const m = Math.ceil(r) + 1;
  const xLo = Math.max(0, ox - m);
  const xHi = Math.min(outW, ox + sw + m);
  const yLo = Math.max(0, oy - m);
  const yHi = Math.min(outH, oy + sh + m);
  for (let y = yLo; y < yHi; y++) {
    for (let x = xLo; x < xHi; x++) {
      let v = dilate ? 0 : 255;
      for (let i = 0; i < offsets.length; i++) {
        const a = sample(x - ox - offsets[i][0], y - oy - offsets[i][1]);
        if (dilate ? a > v : a < v) v = a;
        if (dilate ? v >= 255 : v <= 0) break;
      }
      const idx = (y * outW + x) * 4;
      px[idx] = 255;
      px[idx + 1] = 255;
      px[idx + 2] = 255;
      px[idx + 3] = Math.round(v);
    }
  }
  x2.putImageData(img, 0, 0);
  return c;
}
// Eroded silhouette: SDF level -r, alpha-min for small r, else copies.
function eroded(src, r) {
  if (!(r > 0)) {
    // Erosion by 0 is the silhouette itself, alpha-exact.
    const c = makeCanvas(src.width, src.height);
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }
  if (r >= 2) {
    const m = sdfMask(src, 0, 0, src.width, src.height, -r);
    if (m) return m;
  } else {
    const m = alphaMorph(src, 0, 0, src.width, src.height, r, false);
    if (m) return m;
  }
  const c = makeCanvas(src.width, src.height);
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'destination-in';
  const n = copyCount(r, 16, 48);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    x.drawImage(src, Math.cos(a) * r, Math.sin(a) * r);
  }
  return c;
}
// Texture cache. Every distinct dataURL used to be kept forever, so undo /
// autosave cycles leaked Image objects; a small LRU bounds it (R-10).
const PAT_MAX = 16;
// Pixel budget too (phase5): 16 originals at 2500x2500 would decode to
// ~400MB; count alone does not bound bitmap memory. Evicted textures
// reload from the local library on next use (waiter invalidation below).
const PAT_MAX_PIXELS = 16 * 1024 * 1024;
const __patCache = {};
const __patKeys = [];
function __patTouch(key) {
  const i = __patKeys.indexOf(key);
  if (i >= 0) __patKeys.splice(i, 1);
  __patKeys.push(key);
}
function __patPixels() {
  let px = 0;
  __patKeys.forEach((k) => {
    const im = __patCache[k];
    if (im && im.naturalWidth) px += im.naturalWidth * im.naturalHeight;
  });
  return px;
}
function __patTrim() {
  while (__patKeys.length > 1 && (__patKeys.length > PAT_MAX || __patPixels() > PAT_MAX_PIXELS)) {
    const old = __patKeys.shift();
    delete __patCache[old];
  }
}
function patternImage(src, obj) {
  const hit = __patCache[src];
  if (hit) {
    __patTouch(src);
    if (hit.__failed) {
      // Local library may have been started since: retry after 30s instead
      // of staying blank for the whole session.
      if (Date.now() - hit.__failedAt < 30000) return null;
      delete __patCache[src];
    } else {
      if (hit.complete && hit.naturalWidth) return hit;
      if (obj) (hit.__waiters = hit.__waiters || new Set()).add(obj);
      return null;
    }
  }
  // (trim runs again on load, when natural size becomes known)
  const im = new Image();
  if (/^https?:/.test(src)) im.crossOrigin = 'anonymous';
  im.__waiters = new Set(obj ? [obj] : []);
  // Texture loaded async: invalidate waiting objects' composite cache and
  // repaint, otherwise first render stays blank until manual refresh.
  im.onload = () => {
    im.__waiters.forEach((o) => {
      o.__fxCache = null;
      o.__fxBrokenKey = null;
      o.dirty = true;
      if (o.canvas) o.canvas.requestRenderAll();
      else if (o.group && o.group.canvas) o.group.canvas.requestRenderAll();
    });
    im.__waiters.clear();
    __patTrim();
  };
  im.onerror = () => {
    // Keep the failed entry (LRU-bounded): deleting it made every following
    // frame create a fresh Image and re-request the broken texture.
    // patternImage retries it after 30s (local library started meanwhile).
    im.__failed = true;
    im.__failedAt = Date.now();
    im.__waiters.clear();
    if (/^http:\/\/localhost:1337\//.test(src) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kuaitu:texture-load-failed', { detail: { src } }));
    }
  };
  im.src = src;
  __patCache[src] = im;
  __patTouch(src);
  __patTrim();
  return null;
}

// Procedural texture library (gold foil / ice / hot-stamp gold / glow):
// deterministic seeded 1024px tiles (was 256: at title size the tile was
// stretched ~4x and the grain went soft, 本地用户 2026-12-23), generated once
// and cached lazily per kind. Stored in the stack as textureKind only --
// no dataURL bloat in autosave JSON. Feature sizes below are drawn at the
// 1024 tile scale; effectLayer divides the pattern scale by
// PROC_TILE_SCALE for these kinds so the on-object feature size and every
// saved preset keep their exact previous appearance, just sampled from a
// 4x denser tile. Photo textures are full Images already (no tile cap);
// their ceiling is the file itself (originals restored 2026-12-23).
const __texCache = {};
function seededRng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function textureTile(kind, obj) {
  // Photo sticker: async image, waiter invalidates the composite on load.
  if (kind === 'goldPhoto') return patternImage(GOLD_FOIL_PHOTO, obj);
  if (kind === 'firePhoto') return patternImage(FIRE_PHOTO, obj);
  if (kind === 'hotGoldPhoto') return patternImage(HOT_GOLD_PHOTO, obj);
  // chengpin sticker textures served by the local library (2026-12-22):
  // kind cp00..cp16 -> /uploads/textures/cpNN.png (cp14 is jpeg).
  if (/^cp\d\d$/.test(kind)) {
    const ext = kind === 'cp14' ? 'jpg' : 'png';
    return patternImage(`${TEXTURE_BASE}${kind}.${ext}${TEXTURE_V}`, obj);
  }
  // Local-library photo texture referenced by name: file:<name> ->
  // /uploads/textures/<name>.jpg (photo texture, norm=1 in effectLayer).
  const fileMatch = /^file:([a-z0-9_-]+)$/.exec(kind);
  if (fileMatch) return patternImage(`${TEXTURE_BASE}${fileMatch[1]}.jpg${TEXTURE_V}`, obj);
  if (__texCache[kind]) return __texCache[kind];
  const S = 1024;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  const rnd = seededRng(kind.length * 977 + kind.charCodeAt(0) * 131);
  const vgrad = (stops, horiz) => {
    const g = horiz ? x.createLinearGradient(0, 0, S, 0) : x.createLinearGradient(0, 0, S * 0.4, S);
    stops.forEach((col, i) => g.addColorStop(i / (stops.length - 1), col));
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
  };
  if (kind === 'goldFoil') {
    vgrad(['#7a4d00', '#c9930a', '#ffe9a8', '#e8b64c', '#8a5a00']);
    for (let i = 0; i < 6000; i++) {
      const px = rnd() * S;
      const py = rnd() * S;
      const r = 2.8 + rnd() * 16.8;
      x.fillStyle = rnd() > 0.45 ? 'rgba(255,240,180,0.6)' : 'rgba(90,55,0,0.42)';
      x.beginPath();
      x.moveTo(px, py);
      x.lineTo(px + r, py + r * 0.4);
      x.lineTo(px + r * 0.3, py + r);
      x.closePath();
      x.fill();
    }
    // Fine gold dust between the flakes (意境 reference: sparse sparkle).
    for (let i = 0; i < 1680; i++) {
      x.fillStyle = rnd() > 0.5 ? 'rgba(255,248,210,0.8)' : 'rgba(120,75,0,0.5)';
      x.beginPath();
      x.arc(rnd() * S, rnd() * S, 1.6 + rnd() * 3.6, 0, Math.PI * 2);
      x.fill();
    }
  } else if (kind === 'ice') {
    vgrad(['#eafcff', '#7dd3fc', '#2563eb', '#7c3aed']);
    x.strokeStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 46; i++) {
      let px = rnd() * S;
      let py = rnd() * S;
      x.lineWidth = 2.4 + rnd() * 5.6;
      x.beginPath();
      x.moveTo(px, py);
      const seg = 3 + Math.floor(rnd() * 4);
      for (let k = 0; k < seg; k++) {
        px += (rnd() - 0.5) * 280;
        py += (rnd() - 0.5) * 280;
        x.lineTo(px, py);
      }
      x.stroke();
    }
    for (let i = 0; i < 70; i++) {
      const px = rnd() * S;
      const py = rnd() * S;
      const r = 8 + rnd() * 20;
      x.strokeStyle = 'rgba(255,255,255,0.9)';
      x.lineWidth = 4;
      x.beginPath();
      x.moveTo(px - r, py);
      x.lineTo(px + r, py);
      x.moveTo(px, py - r);
      x.lineTo(px, py + r);
      x.stroke();
    }
  } else if (kind === 'tangjin') {
    vgrad(['#8a5a00', '#e8b64c', '#fff3c4', '#d4a017', '#7a4d00'], true);
    for (let i = 0; i < 900; i++) {
      const py = rnd() * S;
      const len = 80 + rnd() * 360;
      x.strokeStyle = rnd() > 0.5 ? 'rgba(255,240,190,0.28)' : 'rgba(100,60,0,0.22)';
      x.lineWidth = 1.6 + rnd() * 4.4;
      x.beginPath();
      x.moveTo(rnd() * S, py);
      x.lineTo(rnd() * S + len, py + (rnd() - 0.5) * 12);
      x.stroke();
    }
  } else if (kind === 'glow') {
    vgrad(['#0b1030', '#1e1b4b', '#312e81']);
    const cols = ['56,189,248', '217,70,239', '255,255,255', '34,211,238'];
    for (let i = 0; i < 60; i++) {
      const px = rnd() * S;
      const py = rnd() * S;
      const r = 56 + rnd() * 184;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      const col = cols[Math.floor(rnd() * cols.length)];
      g.addColorStop(0, `rgba(${col},0.55)`);
      g.addColorStop(1, `rgba(${col},0)`);
      x.fillStyle = g;
      x.fillRect(px - r, py - r, r * 2, r * 2);
    }
  } else {
    return null;
  }
  __texCache[kind] = c;
  return c;
}

// Thumbnail source for the texture-library grid (effectPanel, 本地用户
// 2026-12-23): photo/chengpin kinds point at the same local-library files
// textureTile loads; procedural kinds reuse their generated tile canvas
// (obj-independent) as a cached dataURL. '' for unknown kinds -- the
// panel falls back to a text block, also on img load error.
const __texThumbCache = {};
export function textureThumbSrc(kind) {
  if (kind === 'goldPhoto') return GOLD_FOIL_PHOTO;
  if (kind === 'firePhoto') return FIRE_PHOTO;
  if (kind === 'hotGoldPhoto') return HOT_GOLD_PHOTO;
  if (/^cp\d\d$/.test(kind)) {
    return TEXTURE_BASE + kind + (kind === 'cp14' ? '.jpg' : '.png') + TEXTURE_V;
  }
  // file:<name> points at the same local-library jpg as textureTile.
  const fileMatch = /^file:([a-z0-9_-]+)$/.exec(kind);
  if (fileMatch) return TEXTURE_BASE + fileMatch[1] + '.jpg' + TEXTURE_V;
  if (__texThumbCache[kind]) return __texThumbCache[kind];
  const tile = textureTile(kind, null);
  if (!tile || !tile.toDataURL) return '';
  __texThumbCache[kind] = tile.toDataURL();
  return __texThumbCache[kind];
}
// Render one effect into its own padded layer. Returns {canvas, pad}.
function effectLayer(src, e, cumWidth, obj, renderScale = 1) {
  const blur = clampPx(
    e.type.includes('Glow') && e.type !== 'backGlow'
      ? e.size
      : e.type === 'satin'
      ? (e.size || 0) / 2
      : e.type === 'bevel'
      ? (e.size || 0) / 4
      : e.blur,
    512 * renderScale
  );
  const reach = Math.min(
    1024 * renderScale,
    Math.max(
      clampPx(cumWidth || e.width, 1024 * renderScale),
      clampPx(e.distance, 512 * renderScale) + blur,
      blur,
      clampPx(e.spread, 512 * renderScale),
      clampPx(e.length, 1024 * renderScale),
      clampPx(e.size, 512 * renderScale)
    )
  );
  const pad =
    e.type === 'gloss' || e.type === 'sparkle'
      ? 4 * renderScale
      : e.type === 'backGlow'
      ? // dilation radius + ~3 sigma of the blur(blur/2) tail
        Math.ceil(clampPx(e.size, 512 * renderScale) + blur * 1.5 + 4 * renderScale)
      : e.type === 'edgeFx'
      ? Math.ceil(
          (e.mode === 'feibai'
            ? (e.size || 0) * 6 + 8 * renderScale
            : (e.spread ?? 90) + (e.size || 0) * 2 + 8 * renderScale) +
            4 * renderScale
        )
      : Math.ceil(reach + blur + 4 * renderScale);
  const layer = makeCanvas(src.width + pad * 2, src.height + pad * 2);
  const x = layer.getContext('2d');
  // Lazy: stroke/inner/edgeFx/gloss/sparkle/overlay/satin/bevel never read
  // the tinted silhouette; building it unconditionally cost one full-size
  // canvas + draw + fill per such effect per cache rebuild (opt-I1).
  let img = null;
  const getImg = () => img || (img = tinted(src, e.color, e.gradient));
  let dx = 0;
  let dy = 0;
  if (e.distance) {
    const a = ((e.angle || 0) * Math.PI) / 180;
    dx = Math.cos(a) * e.distance;
    dy = Math.sin(a) * e.distance;
  }
  if (e.type === 'stroke') {
    // Zero-width stroke paints nothing (renderFx already filters it out
    // of the active stack; this guards direct callers). Building the
    // ring anyway saturated the AA edge into a jagged fringe.
    if (!(Number(e.width) > 0)) return { canvas: layer, pad };
    // Build the ring as an alpha mask first, then tint it once in layer
    // coordinates. Drawing 32 shifted copies of an already-gradient image
    // shifts the gradient by up to the stroke width per copy and leaves
    // seams where a different copy ends up on top.
    const mask = makeCanvas(layer.width, layer.height);
    const mx = mask.getContext('2d');
    const ringMask = (r) => {
      // Exact distance-field dilation (see sdfMask): no angular sampling,
      // so thick strokes keep a smooth edge instead of comb-tooth burrs.
      if (r >= 2) {
        const m = sdfMask(src, pad, pad, layer.width, layer.height, r);
        if (m) {
          mx.drawImage(m, 0, 0);
          return;
        }
      } else if (r > 0) {
        // Alpha-max dilation keeps the AA ramp; stacked copies saturated
        // it into a jagged threshold contour at small widths.
        const m = alphaMorph(src, pad, pad, layer.width, layer.height, r, true);
        if (m) {
          mx.drawImage(m, 0, 0);
          return;
        }
      }
      const n = copyCount(r, 32);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        mx.drawImage(src, pad + Math.cos(a) * r, pad + Math.sin(a) * r);
      }
    };
    if (e.position === 'inside') {
      mx.drawImage(src, pad, pad);
      mx.globalCompositeOperation = 'destination-out';
      mx.drawImage(eroded(src, cumWidth || e.width), pad, pad);
    } else if (e.position === 'center') {
      ringMask((cumWidth || e.width) / 2);
      mx.globalCompositeOperation = 'destination-out';
      mx.drawImage(eroded(src, (cumWidth || e.width) / 2), pad, pad);
    } else {
      ringMask(cumWidth || e.width);
      mx.globalCompositeOperation = 'destination-out';
      mx.drawImage(src, pad, pad);
    }
    mx.globalCompositeOperation = 'source-in';
    mx.fillStyle = hasGradient(e)
      ? gradientStyle(mx, e.gradient, pad, pad, src.width, src.height)
      : e.color;
    mx.fillRect(0, 0, mask.width, mask.height);
    x.drawImage(mask, 0, 0);
    return { canvas: layer, pad };
  }
  if (e.type === 'innerShadow' || e.type === 'innerGlow') {
    // Inverted silhouette, blurred and offset, clipped back inside:
    // the shadow/glow creeps in from the edge and never spills outside.
    const inv = makeCanvas(src.width, src.height);
    const ix = inv.getContext('2d');
    // Inner shadow/glow must honour the gradient too; filling with the
    // solid colour made their gradient editor a no-op.
    ix.fillStyle = hasGradient(e)
      ? gradientStyle(ix, e.gradient, 0, 0, inv.width, inv.height)
      : e.color;
    ix.fillRect(0, 0, inv.width, inv.height);
    ix.globalCompositeOperation = 'destination-out';
    ix.drawImage(src, 0, 0);
    if (blur) x.filter = `blur(${blur / 2}px)`;
    x.drawImage(inv, pad + dx, pad + dy);
    x.filter = 'none';
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(src, pad, pad);
    return { canvas: layer, pad };
  }

  if (e.type === 'edgeFx') {
    // Applied as a final destination-out post-process on the composite
    // (buildFxCache), so it can eat stroke/gloss too; layer itself is empty.
    return { canvas: layer, pad };
  }
  if (e.type === 'extrude3d') {
    const len = Math.max(0, e.length || 0);
    if (len >= 0.5) {
      const a = ((e.angle || 0) * Math.PI) / 180;
      const steps = Math.ceil(len);
      const stride = Math.max(1, Math.ceil(steps / 200));
      const fade = Math.max(0, Math.min(1, e.fade ?? 0.65));
      // Side face: stepped copies darkening towards the end face, so the
      // extrusion reads as a solid 3D side instead of a flat long shadow.
      // 8 pre-shaded levels reused for every step (tinting per step was
      // up to 200 full-canvas fills per cache rebuild).
      const shades = [];
      for (let lv = 0; lv < 8; lv++) {
        const side = tinted(src, e.color, e.gradient);
        const sx = side.getContext('2d');
        sx.globalCompositeOperation = 'source-atop';
        sx.fillStyle = `rgba(0,0,0,${(fade * ((lv + 1) / 8) * 0.75).toFixed(3)})`;
        sx.fillRect(0, 0, side.width, side.height);
        shades.push(side);
      }
      for (let i = steps; i >= 1; i -= stride) {
        const lv = Math.min(7, Math.floor((i / steps) * 8));
        x.drawImage(shades[lv], pad + Math.cos(a) * i, pad + Math.sin(a) * i);
      }
      // End face outline in the side colour, slightly lighter.
      x.save();
      x.globalAlpha = 0.9;
      x.drawImage(getImg(), pad + Math.cos(a) * steps, pad + Math.sin(a) * steps);
      x.restore();
    }
    return { canvas: layer, pad };
  }
  if (e.type === 'sparkle') {
    // Irregular face highlight / starlight: soft diffuse blotches plus
    // 4-point star glints scattered over the glyph face, clipped inside
    // the silhouette. Deterministic seed; counts capped (MaaS review:
    // additive stacks + big composites are the memory/overexposure risk).
    const amount = Math.max(0, Math.min(100, e.amount ?? 50)) / 100;
    if (amount > 0) {
      // User-supplied starlight stickers replace the procedural stars.
      // Both sheets are composited (seed picks the lead sheet/flip), tinted
      // only when a non-white colour/gradient is chosen so the stickers'
      // own pale-gold glow survives by default. Until they load, fall
      // through to the procedural stars; the waiter rebuilds on load.
      const sheetA = patternImage(SPARKLE_PHOTO_1, obj);
      const sheetB = patternImage(SPARKLE_PHOTO_2, obj);
      if (sheetA && sheetB) {
        const seed = Math.abs(Math.round(e.seed || 5));
        const sheets = seed % 2 ? [sheetB, sheetA] : [sheetA, sheetB];
        const mask = makeCanvas(src.width, src.height);
        const mx = mask.getContext('2d');
        const scale = Math.max(0.35, Math.min(3, (e.size || 14) / renderScale / 14));
        sheets.forEach((im, i) => {
          const w = src.width * (i ? 0.82 : 1.18) * scale;
          const h = (w * im.naturalHeight) / Math.max(1, im.naturalWidth);
          mx.save();
          mx.globalAlpha = i ? amount * 0.75 : 0.3 + amount * 0.7;
          mx.translate(src.width / 2 + (i ? src.width * 0.08 : -src.width * 0.04), src.height / 2);
          mx.rotate(((seed % 7) - 3) * 0.035 * (i ? -1 : 1));
          if ((seed >> (i + 1)) % 2) mx.scale(-1, 1);
          mx.drawImage(im, -w / 2, -h / 2, w, h);
          mx.restore();
        });
        const tint =
          hasGradient(e) ||
          (e.color && !['#ffffff', '#fff', 'white'].includes(e.color.toLowerCase()));
        if (tint) {
          mx.globalCompositeOperation = 'source-in';
          mx.fillStyle = hasGradient(e)
            ? gradientStyle(mx, e.gradient, 0, 0, mask.width, mask.height)
            : safeColor(e.color, '#ffffff');
          mx.fillRect(0, 0, mask.width, mask.height);
        }
        x.drawImage(mask, pad, pad);
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(src, pad, pad);
        return { canvas: layer, pad };
      }
      const rnd = seededRng((e.seed || 5) * 2246822519);
      const mask = makeCanvas(src.width, src.height);
      const mx = mask.getContext('2d');
      const base = Math.max(2, e.size || 14);
      const blotches = Math.min(30, Math.round(amount * 26));
      for (let i = 0; i < blotches; i++) {
        const px = rnd() * src.width;
        const py = rnd() * src.height;
        const r = base * (1.6 + rnd() * 2.8);
        const g = mx.createRadialGradient(px, py, 0, px, py, r);
        const a = 0.1 + rnd() * 0.22;
        g.addColorStop(0, `rgba(0,0,0,${a.toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        mx.fillStyle = g;
        mx.fillRect(px - r, py - r, r * 2, r * 2);
      }
      const stars = Math.min(64, Math.round(amount * 52));
      for (let i = 0; i < stars; i++) {
        const px = rnd() * src.width;
        const py = rnd() * src.height;
        const r = base * (0.45 + rnd() * 1.15);
        const wdt = Math.max(0.6, r * 0.11);
        const rot = (rnd() - 0.5) * 0.7;
        mx.save();
        mx.translate(px, py);
        mx.rotate(rot);
        mx.fillStyle = `rgba(0,0,0,${(0.45 + rnd() * 0.55).toFixed(3)})`;
        mx.beginPath();
        // 4-point star: long vertical/horizontal spikes, pinched waist.
        mx.moveTo(0, -r);
        mx.quadraticCurveTo(wdt, -wdt, r * 0.72, 0);
        mx.quadraticCurveTo(wdt, wdt, 0, r);
        mx.quadraticCurveTo(-wdt, wdt, -r * 0.72, 0);
        mx.quadraticCurveTo(-wdt, -wdt, 0, -r);
        mx.fill();
        mx.beginPath();
        mx.arc(0, 0, Math.max(0.8, r * 0.14), 0, Math.PI * 2);
        mx.fill();
        mx.restore();
      }
      // Tint the mask once (colour or gradient), then clip to the glyph.
      mx.globalCompositeOperation = 'source-in';
      mx.fillStyle = hasGradient(e)
        ? gradientStyle(mx, e.gradient, 0, 0, mask.width, mask.height)
        : safeColor(e.color, '#ffffff');
      mx.fillRect(0, 0, mask.width, mask.height);
      x.drawImage(mask, pad, pad);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(src, pad, pad);
    }
    return { canvas: layer, pad };
  }
  if (e.type === 'gloss') {
    // Gloss band: rotated white gradient over the top of the glyph,
    // clipped inside the silhouette (destination-in below via overlay path
    // is not used here, so clip explicitly).
    const hPct = Math.max(5, Math.min(100, e.size || 45)) / 100;
    const soft = Math.max(0, Math.min(100, e.soft ?? 60)) / 100;
    const ang = ((e.angle || 0) * Math.PI) / 180;
    x.save();
    x.translate(pad + src.width / 2, pad + src.height / 2);
    x.rotate(ang);
    const bh = src.height * hPct;
    const g = x.createLinearGradient(0, -src.height / 2, 0, -src.height / 2 + bh);
    const col = safeColor(e.color, '#ffffff');
    g.addColorStop(0, col);
    g.addColorStop(Math.max(0.05, 1 - soft), col);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.globalAlpha = 0.85;
    // Gradient gloss: paint the colour gradient first, then use the band
    // gradient as its alpha falloff (destination-in reads source alpha).
    x.fillStyle = hasGradient(e)
      ? gradientStyle(x, e.gradient, -src.width / 2, -src.height / 2, src.width, src.height)
      : g;
    const diag = Math.hypot(src.width, src.height);
    x.fillRect(-diag / 2, -src.height / 2 - diag * 0.1, diag, bh + diag * 0.1);
    if (hasGradient(e)) {
      // The colour gradient has no alpha falloff of its own: erase with a
      // transparent-to-black ramp so the band still fades out downwards.
      const fade = x.createLinearGradient(0, -src.height / 2, 0, -src.height / 2 + bh);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(Math.max(0.05, 1 - soft), 'rgba(0,0,0,0)');
      fade.addColorStop(1, 'rgba(0,0,0,1)');
      x.globalCompositeOperation = 'destination-out';
      x.fillStyle = fade;
      x.fillRect(-diag / 2, -src.height / 2 - diag * 0.1, diag, bh + diag * 0.1);
      x.globalCompositeOperation = 'source-over';
    }
    x.restore();
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(src, pad, pad);
    return { canvas: layer, pad };
  }
  if (e.type === 'longShadow') {
    const len = Math.max(0, e.length || 0);
    // length 0 must paint nothing: the old `steps = max(1, ceil(len))` still
    // stamped one 1px copy, spilling outside the silhouette.
    if (len >= 0.5) {
      const a = ((e.angle || 0) * Math.PI) / 180;
      const steps = Math.ceil(len);
      const stride = Math.max(1, Math.ceil(steps / 200)); // thin out >200 steps
      const fade = Math.max(0, Math.min(1, e.fade || 0));
      for (let i = steps; i >= 1; i -= stride) {
        x.save();
        x.globalAlpha = 1 - fade * (i / steps);
        x.drawImage(getImg(), pad + Math.cos(a) * i, pad + Math.sin(a) * i);
        x.restore();
      }
    }
    return { canvas: layer, pad };
  }
  if (
    e.type === 'gradientOverlay' ||
    e.type === 'patternOverlay' ||
    e.type === 'satin' ||
    e.type === 'bevel'
  ) {
    if (e.type === 'gradientOverlay') {
      x.fillStyle = hasGradient(e)
        ? gradientStyle(x, e.gradient, pad, pad, src.width, src.height)
        : e.color;
      x.fillRect(0, 0, layer.width, layer.height);
    } else if (e.type === 'patternOverlay' && (e.pattern || e.textureKind)) {
      const im = e.textureKind ? textureTile(e.textureKind, obj) : patternImage(e.pattern, obj);
      if (im) {
        // Procedural tiles are generated at 1024px (4x the old 256 tile)
        // with features drawn 4x larger; dividing the pattern scale keeps
        // the on-object feature size identical to saved presets while
        // sampling 4x denser. Photo textures use the full image as-is.
        // file: kinds are local-library photo textures (norm=1), not 1024px
        // procedural tiles, so they must not divide by 4.
        const proc =
          e.textureKind &&
          !/Photo$/.test(e.textureKind) &&
          !/^cp\d\d$/.test(e.textureKind) &&
          !/^file:/.test(e.textureKind);
        const ps =
          Math.max(0.05, Math.min(10, e.scale || 1)) /
          (proc ? 4 : PHOTO_TEX_NORM[e.textureKind] || 1);
        const ox = e.offsetX || 0;
        const oy = e.offsetY || 0;
        x.save();
        x.translate(pad + ox, pad + oy); // offsets are object-local px
        x.scale(ps, ps); // 1 texture px = ps object px
        x.fillStyle = x.createPattern(im, 'repeat');
        // Fill the whole layer from the (possibly negative) offset origin so a
        // shifted tile never leaves a blank strip; src alpha clips it below.
        x.fillRect(-(pad + ox) / ps, -(pad + oy) / ps, layer.width / ps, layer.height / ps);
        x.restore();
      }
    } else if (e.type === 'satin') {
      // sgn must be declared before its first use: it used to be read one
      // statement earlier, throwing a TDZ ReferenceError and aborting the
      // whole effect stack.
      const sgn = e.invert ? -1 : 1;
      const a = ((e.angle || 0) * Math.PI) / 180;
      const d = Math.max(0, e.distance || 0);
      const bx = sgn * Math.cos(a) * d;
      const by = sgn * Math.sin(a) * d;
      const soft = Math.max(0, e.size || 0); // size is the blur radius, not e.blur
      const m1 = tinted(src, e.color, null);
      if (soft > 0) x.filter = `blur(${soft / 2}px)`;
      x.drawImage(m1, pad + bx, pad + by);
      x.globalCompositeOperation = 'destination-out';
      x.drawImage(m1, pad - bx, pad - by);
      x.globalCompositeOperation = 'source-over';
      x.filter = 'none';
    } else if (e.type === 'bevel') {
      const a = ((e.angle ?? 45) * Math.PI) / 180;
      const W = Math.max(1, e.size || 1);
      const alt = Math.max(0, Math.min(90, e.altitude ?? 45));
      const dep = Math.max(0.2, Math.min(5, e.depth ?? 1));
      // depth drives both the rim alpha and the effective offset; altitude
      // flattens that offset (altitude 0 = no bevel at all).
      const sDep = Math.min(1, 0.45 + 0.11 * dep);
      const dEff = W * Math.sin((alt * Math.PI) / 180) * Math.min(1.5, 0.4 + 0.6 * dep);
      const aH = Math.max(0, Math.min(1, e.highlightOpacity ?? 1)) * sDep;
      const aS = Math.max(0, Math.min(1, e.shadowOpacity ?? 1)) * sDep;
      const soft = W / 4;
      // Edge ring only (src minus eroded): full offset silhouettes covered the
      // fill interior and destroyed the title colour.
      const ring = makeCanvas(src.width, src.height);
      const rx = ring.getContext('2d');
      rx.drawImage(src, 0, 0);
      rx.globalCompositeOperation = 'destination-out';
      rx.drawImage(eroded(src, W), 0, 0);
      rx.globalCompositeOperation = 'source-over';
      const put = (c, alpha) => {
        x.save();
        x.globalAlpha = alpha;
        if (soft > 0.4) x.filter = `blur(${soft}px)`;
        x.drawImage(c, pad, pad);
        x.restore();
      };
      if (dEff >= 0.5) {
        const ux = Math.cos(a) * dEff;
        const uy = Math.sin(a) * dEff;
        // One rim ring per light side: the silhouette shifted by +u is
        // removed, leaving the edge band that faces the light (and the
        // mirrored band for the shadow side). `fill` is either a flat colour
        // or a gradient painted inside the ring.
        const rim = (sx, sy, fill, alpha) => {
          const c = makeCanvas(src.width, src.height);
          const cx = c.getContext('2d');
          cx.drawImage(ring, 0, 0);
          cx.globalCompositeOperation = 'destination-out';
          cx.drawImage(src, sx, sy);
          cx.globalCompositeOperation = 'source-in';
          cx.fillStyle = fill(cx, c);
          cx.fillRect(0, 0, c.width, c.height);
          put(c, alpha);
        };
        if (hasGradient(e)) {
          // R-01/R-02: the gradient used to be a single box gradient with
          // max(aH, aS), so highlightOpacity/shadowOpacity were ignored and
          // the angle had no direction. Now each side is tinted with the same
          // gradient oriented along the light angle, and each side keeps its
          // own alpha (an explicit gradient.angle still wins).
          const grad = {
            ...e.gradient,
            angle: e.gradient.angle ?? e.angle ?? 45,
          };
          const gradFill = (cx, c) => gradientStyle(cx, grad, 0, 0, c.width, c.height);
          rim(-ux, -uy, gradFill, aS);
          rim(ux, uy, gradFill, aH);
        } else {
          // Backlit edge first, lit edge on top of it.
          rim(-ux, -uy, () => e.shadowColor || '#000000', aS);
          rim(ux, uy, () => e.highlightColor || '#ffffff', aH);
        }
      }
    }
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(src, pad, pad);
    return { canvas: layer, pad };
  }
  if (e.type === 'backGlow') {
    // Bottom backing halo （外光线）: dilated silhouette copies (radius =
    // size/扩散） under a heavy blur (blur/柔和）, tinted once. Copies
    // saturate alpha inside the dilation zone, so the halo reads as a
    // solid heavy cushion behind the outer glow instead of a second
    // faint glow; layer opacity (default 0.7) is applied at composite.
    const r = clampPx(e.size, 512 * renderScale);
    // Copies go to a temp canvas unfiltered, then ONE blur pass: filtering
    // every copy is the slow path, and the single pass also melts the
    // ring scallops when blur is small relative to the radius.
    const tmp = makeCanvas(layer.width, layer.height);
    const tx = tmp.getContext('2d');
    if (r > 0) {
      const n = copyCount(r, 32, 128);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        tx.drawImage(getImg(), pad + Math.cos(a) * r, pad + Math.sin(a) * r);
      }
    }
    tx.drawImage(getImg(), pad, pad);
    if (blur) x.filter = `blur(${blur / 2}px)`;
    x.drawImage(tmp, 0, 0);
    return { canvas: layer, pad };
  }
  // dropShadow / outerGlow: behind the object, own blur and offset.
  if (blur) x.filter = `blur(${blur / 2}px)`;
  if (e.spread) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      x.drawImage(getImg(), pad + dx + Math.cos(a) * e.spread, pad + dy + Math.sin(a) * e.spread);
    }
  }
  x.drawImage(getImg(), pad + dx, pad + dy);
  return { canvas: layer, pad };
}
// Clipping mask shape must be shape-only: cloned base stroke/shadow/effects
// otherwise leave a residual outline around the clipped layer (2026-12-22).
export function cleanClipClone(c) {
  if (!c) return c;
  const clean = (o) => {
    o.set({
      stroke: null,
      strokeWidth: 0,
      shadow: null,
      opacity: 1,
      fill: '#000000',
      objectCaching: false,
    });
    o.extension = {};
    o.clipPath = undefined;
    o.dirty = true;
    // Group base: children carry their own stroke/shadow, clean recursively
    // or their outlines survive inside the clip shape.
    if (o.getObjects) o.getObjects().forEach(clean);
  };
  clean(c);
  // Centre-origin + absolute: syncClippingMask() rewrites left/top/scale/
  // angle from the live base on every render, so grouping/moving either
  // layer (or the group) keeps the mask glued to the base shape.
  const ctr = c.getCenterPoint ? c.getCenterPoint() : { x: c.left || 0, y: c.top || 0 };
  c.set({
    absolutePositioned: true,
    originX: 'center',
    originY: 'center',
    left: ctr.x,
    top: ctr.y,
  });
  return c;
}
// Clipping base keeps its own stroke/shadow/effect stack visible (PS
// behaviour; suppressing them read as "effects removed", 本地用户 2026-12-22).
// Only the clip CLONE is cleaned (cleanClipClone). This hook now just
// migrates legacy saves, installs the renderer and watches deletion.
export function suppressClippingBase(base) {
  if (!base) return;
  base.extension = base.extension || {};
  // Migrate saves made by the previous version, which emptied effectStack
  // and parked the original in extension.__clipBaseSaved.
  const legacy = base.extension.__clipBaseSaved;
  if (legacy) {
    if (legacy.effectStack && !(base.extension.effectStack || []).length) {
      base.extension.effectStack = legacy.effectStack;
    }
    if (legacy.stroke && !base.stroke) base.stroke = legacy.stroke;
    if (legacy.strokeWidth && !base.strokeWidth) base.strokeWidth = legacy.strokeWidth;
    if (legacy.shadow && !base.shadow) base.shadow = legacy.shadow;
    delete base.extension.__clipBaseSaved;
  }
  installEffectRenderer(base);
  base.__clipSuppressed = false; // base effects stay visible (本地用户 2026-12-22)
  base.objectCaching = false;
  base.dirty = true;
  // Deleting the clipped layer (any delete path) must give the base its
  // effects back; release is not the only way a clip ends.
  if (base.canvas && !base.__clipWatch) {
    base.__clipWatch = true;
    base.canvas.on('object:removed', (opt) => {
      const removed = opt && opt.target;
      if (removed && removed.extension?.clipping?.baseId === base.id) {
        restoreClippingBase(base, removed);
        if (base.canvas) base.canvas.requestRenderAll();
      }
    });
  }
}
function findObjectById(objs, id) {
  for (const o of objs || []) {
    if (!o) continue;
    if (o.id === id) return o;
    if (o.getObjects) {
      const hit = findObjectById(o.getObjects(), id);
      if (hit) return hit;
    }
  }
  return null;
}
// Glue the clip shape to the LIVE base transform. The old snapshot
// (absolutePositioned clone taken at creation) stayed behind when the
// pair was grouped and the group moved, and when the base moved alone.
// Decompose the base's absolute matrix (group/selection included) onto
// the clone each render; flip folds into signed scaleY, skew into skewX.
export function syncClippingMask(obj, knownBase) {
  const clip = obj && obj.clipPath;
  const baseId = obj && obj.extension && obj.extension.clipping && obj.extension.clipping.baseId;
  if (!clip || typeof clip.set !== 'function' || (!baseId && !knownBase)) return false;
  const canvas = obj.canvas || (obj.group && obj.group.canvas);
  const base = knownBase || (canvas && findObjectById(canvas.getObjects(), baseId));
  if (!base || !base.calcTransformMatrix) return false;
  const m = base.calcTransformMatrix();
  const scaleX = Math.hypot(m[0], m[1]) || 1;
  const det = m[0] * m[3] - m[1] * m[2];
  const scaleY = det / scaleX || 1;
  const angle = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  const skewX = (Math.atan((m[0] * m[2] + m[1] * m[3]) / scaleX / scaleY) * 180) / Math.PI;
  const next = {
    absolutePositioned: true,
    originX: 'center',
    originY: 'center',
    left: m[4],
    top: m[5],
    scaleX,
    scaleY,
    angle,
    skewX: Number.isFinite(skewX) ? skewX : 0,
    skewY: 0,
    flipX: false,
    flipY: false,
  };
  const changed = Object.keys(next).some((k) =>
    typeof next[k] === 'number' ? Math.abs((clip[k] || 0) - next[k]) > 0.001 : clip[k] !== next[k]
  );
  if (changed) {
    clip.set(next);
    clip.dirty = true;
    if (clip.setCoords) clip.setCoords();
    obj.dirty = true;
  }
  return changed;
}
export function restoreClippingBase(base, except) {
  if (!base) return;
  // Another layer may still be clipped to the same base; only restore when
  // the last clip goes away, or the residual outline returns for the rest.
  if (base.canvas) {
    const hasClip = (objs) =>
      (objs || []).some(
        (o) =>
          o &&
          o !== except &&
          (o.extension?.clipping?.baseId === base.id || (o.getObjects && hasClip(o.getObjects())))
      );
    if (hasClip(base.canvas.getObjects())) return;
  }
  base.__clipSuppressed = false;
  base.dirty = true;
}
// ---- Effect composite cache (2026-12-22 perf) ----
// Previously every frame rebuilt the silhouette plus one offscreen layer
// per effect (stroke = 32 shifted copies, glow spread = 16), so 3 titles
// already dropped frames while dragging and 7 titles lagged even slowly.
// Now the whole effect stack + fill is composited ONCE into a bitmap keyed
// by every input that can change its pixels; a drag frame is a single
// drawImage. While scaling/rotating, the cached bitmap is stretched /
// rotated (slight softness mid-gesture) and rebuilt sharp on 'modified'.
// Texture dataURLs can be megabytes: serialising the full payload into the
// cache key cost ~2ms per frame. Length + head + tail identifies the image
// without hashing it.
function fxKeyEffect(e) {
  if (e.type !== 'patternOverlay' || !e.pattern) return e;
  const s = String(e.pattern);
  return { ...e, pattern: s.length + '|' + s.slice(0, 64) + '|' + s.slice(-64) };
}
// Rolling numeric hash: brush points / polygon points / path commands are
// too large to serialise into the key every frame, but a plain weighted sum
// collided when points moved. Order-sensitive, no big intermediate string.
function fxHashNums(nums) {
  let h = 2166136261;
  for (let i = 0; i < nums.length; i++) {
    h ^= Math.round((Number(nums[i]) || 0) * 10000) | 0;
    h = Math.imul(h, 16777619);
  }
  return nums.length + ':' + (h >>> 0).toString(36);
}
function fxKeyPoints(points) {
  if (!Array.isArray(points) || !points.length) return null;
  const nums = [];
  points.forEach((pt) => {
    if (Array.isArray(pt)) nums.push(pt[0], pt[1]);
    else if (pt) nums.push(pt.x, pt.y);
  });
  return fxHashNums(nums);
}
function fxKeyPathCmds(path) {
  if (!Array.isArray(path) || !path.length) return null;
  let h = 2166136261;
  let n = 0;
  path.forEach((cmd) => {
    (Array.isArray(cmd) ? cmd : [cmd]).forEach((v) => {
      n++;
      if (typeof v === 'number') {
        h ^= Math.round(v * 10000) | 0;
      } else {
        const str = String(v);
        for (let i = 0; i < str.length; i++) h ^= str.charCodeAt(i) << i % 16;
      }
      h = Math.imul(h, 16777619);
    });
  });
  return n + ':' + (h >>> 0).toString(36);
}
const __fxPatternIds = new WeakMap();
let __fxPatternSeq = 1;
function fxKeyFill(fill) {
  if (!fill || typeof fill === 'string') return fill || null;
  if (fill.source) {
    // Pattern fill: source may be a megabyte dataURL (or a live canvas with
    // no serialisable identity). Head/tail for strings, identity for live.
    const src = fill.source;
    let id;
    if (typeof src === 'string') {
      id = src.length + '|' + src.slice(0, 48) + '|' + src.slice(-48);
    } else {
      if (!__fxPatternIds.has(fill)) __fxPatternIds.set(fill, __fxPatternSeq++);
      id = 'live' + __fxPatternIds.get(fill);
    }
    return {
      pattern: id,
      repeat: fill.repeat || '',
      offsetX: fill.offsetX || 0,
      offsetY: fill.offsetY || 0,
      patternTransform: fill.patternTransform || null,
    };
  }
  try {
    return JSON.parse(JSON.stringify(fill));
  } catch (e) {
    void e;
    return String(fill);
  }
}
function fxKeyClip(clip, obj) {
  // Relative offset: grouping/moving the pair changes absolute clip coords
  // but not the clipped pixels, so it must not bust the composite cache.
  let rel = null;
  if (clip && obj && obj.calcTransformMatrix) {
    const m = obj.calcTransformMatrix();
    const ctr =
      clip.originX === 'center' && clip.originY === 'center'
        ? { x: clip.left || 0, y: clip.top || 0 }
        : clip.getCenterPoint
        ? clip.getCenterPoint()
        : { x: clip.left || 0, y: clip.top || 0 };
    const dx = ctr.x - m[4];
    const dy = ctr.y - m[5];
    const ang = Math.atan2(m[1], m[0]);
    const sx = Math.hypot(m[0], m[1]) || 1;
    const sy = Math.hypot(m[2], m[3]) || 1;
    rel = [
      Math.round(((dx * Math.cos(ang) + dy * Math.sin(ang)) / sx) * 100) / 100,
      Math.round(((-dx * Math.sin(ang) + dy * Math.cos(ang)) / sy) * 100) / 100,
    ];
  }
  if (!clip || typeof clip !== 'object') return null;
  return [
    clip.type || '',
    rel ? rel[0] : clip.left || 0,
    rel ? rel[1] : clip.top || 0,
    clip.width || 0,
    clip.height || 0,
    clip.scaleX || 1,
    clip.scaleY || 1,
    clip.angle || 0,
    clip.skewX || 0,
    clip.skewY || 0,
    clip.flipX ? 1 : 0,
    clip.flipY ? 1 : 0,
    clip.radius || 0,
    clip.rx || 0,
    clip.ry || 0,
    clip.absolutePositioned ? 1 : 0,
    fxKeyFill(clip.fill),
    fxKeyPoints(clip.points),
    fxKeyPathCmds(clip.path),
  ];
}
function fxKeyMask(mask) {
  if (!mask) return null;
  return {
    enabled: !!mask.enabled,
    invert: !!mask.invert,
    feather: mask.feather || 0,
    brush: (mask.brush || []).map((st) => {
      const pts = st.points || [];
      const nums = [];
      pts.forEach((pt) => nums.push(pt[0], pt[1]));
      return [st.mode, st.size, st.hardness, fxHashNums(nums)];
    }),
  };
}
function fxKeyShadow(shadow) {
  if (!shadow) return null;
  return [
    shadow.color || '',
    shadow.blur || 0,
    shadow.offsetX || 0,
    shadow.offsetY || 0,
    shadow.affectStroke ? 1 : 0,
    shadow.nonScaling ? 1 : 0,
  ];
}
// One object's pixel inputs. Group children are baked into the group
// silhouette, so their content AND transform must be in the key recursively
// (a child text/fill/move change used to hit the stale group bitmap).
// Top-level left/top/opacity are applied at draw time and stay out (drag
// must not rebuild), except when a clipPath makes position change pixels.
function fxAdjustKey(obj) {
  if (!hasAdjust(obj)) return null;
  const adj = getAdjust(obj);
  if (isAdjustDefault(adj)) return null;
  return ADJUST_KEYS.map((k) => adj[k]);
}
function fxAdjustState(obj) {
  const has = hasAdjust(obj);
  const adj = has ? getAdjust(obj) : null;
  const bypass = !!(obj && obj.__adjustBypass);
  const active = has && !bypass && !isAdjustDefault(adj);
  const pixel = active && ADJUST_KEYS.some((k) => k !== 'vignette' && adj[k] !== 0);
  const vignette = active ? adj.vignette : 0;
  return { has, adj, bypass, active, pixel, vignette };
}
function fxKeyObj(obj, active, depth, isChild) {
  const src = obj.getSrc ? String(obj.getSrc() || '') : '';
  const ext = obj.extension || {};
  const clipped = !!(obj.clipPath || ext.clipping);
  const kids =
    depth < 16 && obj.getObjects
      ? obj.getObjects().map((c) => {
          const cStack = ((c.extension && c.extension.effectStack) || []).filter(isActiveEffect);
          return fxKeyObj(c, cStack, depth + 1, true);
        })
      : null;
  const key = [
    obj.type,
    obj.text || '',
    obj.fontFamily || '',
    obj.fontSize || 0,
    obj.fontWeight || '',
    obj.fontStyle || '',
    obj.charSpacing || 0,
    obj.lineHeight || 0,
    obj.textAlign || '',
    obj.styles || null,
    obj.underline ? 1 : 0,
    obj.overline ? 1 : 0,
    obj.linethrough ? 1 : 0,
    obj.textBackgroundColor || '',
    obj.backgroundColor || '',
    obj.direction || '',
    obj.pathSide || '',
    obj.pathAlign || '',
    obj.path && !Array.isArray(obj.path) ? fxKeyClip(obj.path, obj) : null,
    obj.width || 0,
    obj.height || 0,
    obj.cropX || 0,
    obj.cropY || 0,
    src.length,
    src.slice(0, 48),
    src.slice(-48),
    fxKeyFill(obj.fill),
    fxKeyFill(obj.stroke),
    obj.strokeWidth || 0,
    obj.strokeDashArray || null,
    obj.paintFirst || '',
    obj.strokeLineCap || '',
    obj.strokeLineJoin || '',
    obj.fillRule || '',
    fxKeyShadow(obj.shadow),
    obj.rx || 0,
    obj.ry || 0,
    obj.radius || 0,
    fxKeyPoints(obj.points),
    Array.isArray(obj.path) ? fxKeyPathCmds(obj.path) : null,
    Array.isArray(obj.filters)
      ? obj.filters.map((f) => {
          if (!f) return null;
          const o = { ...f };
          delete o.image;
          return o;
        })
      : null,
    obj.globalCompositeOperation || 'source-over',
    obj.skewX || 0,
    obj.skewY || 0,
    isChild || (clipped && !(ext.clipping && obj.clipPath))
      ? [
          obj.left || 0,
          obj.top || 0,
          obj.scaleX || 1,
          obj.scaleY || 1,
          obj.angle || 0,
          obj.flipX ? 1 : 0,
          obj.flipY ? 1 : 0,
          obj.originX || '',
          obj.originY || '',
        ]
      : null,
    isChild ? [obj.opacity ?? 1, obj.visible === false ? 0 : 1] : null,
    ext.fillOpacity,
    ext.clipping ? ext.clipping.baseId : '',
    fxKeyClip(obj.clipPath, obj),
    fxKeyMask(ext.layerMask),
    ext.filters || null,
    ext.textWarp || null,
    ext.faceBrightness ?? 100,
    ext.faceLightColor || '',
    ext.adjustment || null,
    (active || []).map(fxKeyEffect),
    Math.round(fxScaleFactor(obj) * 1000) / 1000,
    kids,
  ];
  const adjKey = fxAdjustKey(obj);
  if (adjKey) key.push(adjKey);
  if (obj.__adjustBypass) key.push(1);
  return key;
}
// Cache-key memo (opt-I1): fxCacheKey used to JSON.stringify the whole
// pixel-input graph every frame for every effect object (plus once more
// inside buildFxCache on rebuild frames). Instead, a flat signature of
// primitives + object identities mirroring fxKeyObj's field list is built
// into a reused buffer and compared element-wise with the stored one;
// only a signature change pays for the full stringify. Nested mutable
// state the panel edits in place is flattened too: effect fields and
// their gradient stops, gradient-fill colorStops/coords, mask brush
// strokes (rolling hash, no allocation), polygon points, path commands
// (numeric hash), per-char styles, extension filters/warp/adjustment.
// A missed field would serve a stale bitmap, so this list must stay in
// lockstep with fxKeyObj above; when in doubt push more (a false change
// only recomputes the key, and the key comparison still gates rebuilds).
const __fxKeyMemo = new WeakMap();
const __fxSigBuf = [];
function sigPlain(sig, v, depth) {
  if (v === null || v === undefined || typeof v !== 'object') {
    sig.push(v === undefined ? null : v);
    return;
  }
  if (depth <= 0) {
    sig.push(v);
    return;
  }
  if (Array.isArray(v)) {
    sig.push(v.length);
    for (let i = 0; i < v.length; i++) sigPlain(sig, v[i], depth - 1);
    return;
  }
  const keys = Object.keys(v);
  sig.push(keys.length);
  for (let i = 0; i < keys.length; i++) {
    sig.push(keys[i]);
    sigPlain(sig, v[keys[i]], depth - 1);
  }
}
function sigFill(sig, fill) {
  if (!fill || typeof fill === 'string') {
    sig.push(fill || null);
    return;
  }
  if (fill.source) {
    // Pattern: identity for live sources, the string itself otherwise
    // (=== on the same string instance is O(1); a replaced dataURL is a
    // different value and compares unequal by content).
    sig.push(fill.source, fill.repeat || '', fill.offsetX || 0, fill.offsetY || 0);
    sigPlain(sig, fill.patternTransform || null, 2);
    return;
  }
  if (fill.colorStops || fill.type === 'linear' || fill.type === 'radial') {
    sig.push(fill.type || '', fill.gradientUnits || '');
    sigPlain(sig, fill.coords || null, 2);
    sigPlain(sig, fill.gradientTransform || null, 2);
    const stops = fill.colorStops || [];
    sig.push(stops.length);
    stops.forEach((st) => sig.push(st && st.offset, st && st.color, st && st.opacity));
    return;
  }
  sig.push(fill);
  sigPlain(sig, fill, 1);
}
function sigPoints(sig, points) {
  if (!Array.isArray(points) || !points.length) {
    sig.push(null);
    return;
  }
  sig.push(points.length);
  points.forEach((pt) => {
    if (Array.isArray(pt)) sig.push(pt[0], pt[1]);
    else if (pt) sig.push(pt.x, pt.y);
    else sig.push(null, null);
  });
}
function sigPathHash(path) {
  if (!Array.isArray(path) || !path.length) return null;
  let h = 2166136261;
  let n = 0;
  path.forEach((cmd) => {
    (Array.isArray(cmd) ? cmd : [cmd]).forEach((v) => {
      n++;
      if (typeof v === 'number') h ^= Math.round(v * 10000) | 0;
      else {
        const str = String(v);
        for (let i = 0; i < str.length; i++) h ^= str.charCodeAt(i) << i % 16;
      }
      h = Math.imul(h, 16777619);
    });
  });
  return n + ':' + (h >>> 0).toString(36);
}
function sigClip(sig, clip, obj) {
  if (!clip || typeof clip !== 'object') {
    sig.push(null);
    return;
  }
  // fxKeyClip keys the relative offset; pushing both transforms here is
  // coarser (a group move recomputes the key string) but never stale.
  sig.push(
    clip.type || '',
    clip.left || 0,
    clip.top || 0,
    clip.width || 0,
    clip.height || 0,
    clip.scaleX || 1,
    clip.scaleY || 1,
    clip.angle || 0,
    clip.skewX || 0,
    clip.skewY || 0,
    clip.flipX ? 1 : 0,
    clip.flipY ? 1 : 0,
    clip.radius || 0,
    clip.rx || 0,
    clip.ry || 0,
    clip.absolutePositioned ? 1 : 0,
    obj ? obj.left || 0 : 0,
    obj ? obj.top || 0 : 0,
    obj ? obj.scaleX || 1 : 1,
    obj ? obj.scaleY || 1 : 1,
    obj ? obj.angle || 0 : 0
  );
  sigFill(sig, clip.fill);
  sigPoints(sig, clip.points);
  sig.push(sigPathHash(clip.path));
}
function sigEffect(sig, e) {
  const keys = Object.keys(e);
  sig.push(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = e[k];
    sig.push(k);
    if (k === 'gradient' && v && typeof v === 'object') {
      sig.push(v.dir || '', v.spread, v.angle);
      sigPlain(sig, v.stops || null, 2);
      sigPlain(sig, v.positions || null, 2);
    } else if (v && typeof v === 'object') {
      sigPlain(sig, v, 3);
    } else {
      sig.push(v === undefined ? null : v);
    }
  }
}
function sigObj(sig, obj, active, depth, isChild) {
  const ext = obj.extension || {};
  const clipped = !!(obj.clipPath || ext.clipping);
  sig.push(
    obj.type,
    obj.text || '',
    obj.fontFamily || '',
    obj.fontSize || 0,
    obj.fontWeight || '',
    obj.fontStyle || '',
    obj.charSpacing || 0,
    obj.lineHeight || 0,
    obj.textAlign || ''
  );
  sigPlain(sig, obj.styles || null, 5);
  sig.push(
    obj.underline ? 1 : 0,
    obj.overline ? 1 : 0,
    obj.linethrough ? 1 : 0,
    obj.textBackgroundColor || '',
    obj.backgroundColor || '',
    obj.direction || '',
    obj.pathSide || '',
    obj.pathAlign || ''
  );
  if (obj.path && !Array.isArray(obj.path)) sigClip(sig, obj.path, obj);
  else sig.push(null);
  sig.push(
    obj.width || 0,
    obj.height || 0,
    obj.cropX || 0,
    obj.cropY || 0,
    obj.getSrc ? String(obj.getSrc() || '') : ''
  );
  sigFill(sig, obj.fill);
  sigFill(sig, obj.stroke);
  sig.push(obj.strokeWidth || 0);
  sigPlain(sig, obj.strokeDashArray || null, 2);
  sig.push(
    obj.paintFirst || '',
    obj.strokeLineCap || '',
    obj.strokeLineJoin || '',
    obj.fillRule || ''
  );
  const sh = obj.shadow;
  if (sh)
    sig.push(
      sh.color || '',
      sh.blur || 0,
      sh.offsetX || 0,
      sh.offsetY || 0,
      sh.affectStroke ? 1 : 0,
      sh.nonScaling ? 1 : 0
    );
  else sig.push(null);
  sig.push(obj.rx || 0, obj.ry || 0, obj.radius || 0);
  sigPoints(sig, obj.points);
  sig.push(Array.isArray(obj.path) ? sigPathHash(obj.path) : null);
  if (Array.isArray(obj.filters)) {
    sig.push(obj.filters.length);
    obj.filters.forEach((f) => {
      if (!f) sig.push(null);
      else {
        sig.push(f);
        sigPlain(sig, f, 1);
      }
    });
  } else sig.push(null);
  sig.push(obj.globalCompositeOperation || 'source-over', obj.skewX || 0, obj.skewY || 0);
  if (isChild || (clipped && !(ext.clipping && obj.clipPath))) {
    sig.push(
      obj.left || 0,
      obj.top || 0,
      obj.scaleX || 1,
      obj.scaleY || 1,
      obj.angle || 0,
      obj.flipX ? 1 : 0,
      obj.flipY ? 1 : 0,
      obj.originX || '',
      obj.originY || ''
    );
  } else sig.push(null);
  if (isChild) sig.push(obj.opacity ?? 1, obj.visible === false ? 0 : 1);
  else sig.push(null);
  sig.push(ext.fillOpacity, ext.clipping ? ext.clipping.baseId : '');
  sigClip(sig, obj.clipPath, obj);
  const mask = ext.layerMask;
  if (!mask) sig.push(null);
  else {
    sig.push(mask.enabled ? 1 : 0, mask.invert ? 1 : 0, mask.feather || 0);
    const brush = mask.brush || [];
    sig.push(brush.length);
    brush.forEach((st) => {
      const pts = st.points || [];
      let h = 2166136261;
      for (let i = 0; i < pts.length; i++) {
        h ^= Math.round((Number(pts[i][0]) || 0) * 10000) | 0;
        h = Math.imul(h, 16777619);
        h ^= Math.round((Number(pts[i][1]) || 0) * 10000) | 0;
        h = Math.imul(h, 16777619);
      }
      sig.push(st.mode, st.size, st.hardness, pts.length, h >>> 0);
    });
  }
  sigPlain(sig, ext.filters || null, 3);
  sigPlain(sig, ext.textWarp || null, 3);
  sig.push(ext.faceBrightness ?? 100, ext.faceLightColor || '');
  sigPlain(sig, ext.adjustment || null, 3);
  const act = active || [];
  sig.push(act.length);
  act.forEach((e) => sigEffect(sig, e));
  sig.push(Math.round(fxScaleFactor(obj) * 1000) / 1000);
  if (depth < 16 && obj.getObjects) {
    const kids = obj.getObjects();
    sig.push(kids.length);
    kids.forEach((c) => {
      const cStack = ((c.extension && c.extension.effectStack) || []).filter(isActiveEffect);
      sigObj(sig, c, cStack, depth + 1, true);
    });
  } else sig.push(null);
  const adjKey = fxAdjustKey(obj);
  if (adjKey) {
    sig.push(adjKey.length);
    for (let i = 0; i < adjKey.length; i++) sig.push(adjKey[i]);
  }
  if (obj.__adjustBypass) sig.push(1);
}
// Exported for tests (key coverage assertions); used internally as well.
export function fxCacheKey(obj, active) {
  if (!obj || typeof obj !== 'object') return JSON.stringify(fxKeyObj(obj, active, 0, false));
  const buf = __fxSigBuf;
  buf.length = 0;
  sigObj(buf, obj, active, 0, false);
  const memo = __fxKeyMemo.get(obj);
  if (memo && memo.sig.length === buf.length) {
    let same = true;
    for (let i = 0; i < buf.length; i++) {
      const a = buf[i];
      const b = memo.sig[i];
      if (a !== b && !(a !== a && b !== b)) {
        same = false;
        break;
      }
    }
    if (same) return memo.key;
  }
  const key = JSON.stringify(fxKeyObj(obj, active, 0, false));
  __fxKeyMemo.set(obj, { sig: buf.slice(), key });
  return key;
}
function fxGeomKey(obj) {
  return [
    obj.scaleX || 1,
    obj.scaleY || 1,
    obj.angle || 0,
    obj.flipX ? 1 : 0,
    obj.flipY ? 1 : 0,
    obj.skewX || 0,
    obj.skewY || 0,
  ]
    .map((v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))
    .join('|');
}
function fxTransforming(obj) {
  const canvas = obj.canvas || (obj.group && obj.group.canvas);
  const t = canvas && canvas._currentTransform;
  if (!t || !t.target) return false;
  if (t.target === obj) return true;
  for (let g = obj.group; g; g = g.group) if (t.target === g) return true;
  const objs = t.target.getObjects ? t.target.getObjects() : [];
  return objs.includes(obj);
}
export function warpOf(obj) {
  const w = obj && obj.extension && obj.extension.textWarp;
  if (!w || !w.mode || w.mode === 'none') return null;
  const amount = Math.max(-100, Math.min(100, Number(w.amount) || 0));
  return amount ? { mode: w.mode, amount } : null;
}
export function warpPad(obj) {
  const w = warpOf(obj);
  if (!w) return 0;
  const h = Math.abs((obj && obj.height) || 100);
  return Math.ceil((Math.abs(w.amount) / 100) * h * 0.6) + 4;
}
function applyWarp(composite, w) {
  if (!w || !composite) return composite;
  const W = composite.width;
  const H = composite.height;
  const amp = (w.amount / 100) * H * 0.45;
  const out = makeCanvas(W, H + Math.ceil(Math.abs(amp)) * 2);
  const x = out.getContext('2d');
  const slices = Math.max(8, Math.min(160, Math.ceil(W / 4)));
  const sw = W / slices;
  for (let i = 0; i < slices; i++) {
    const t = slices === 1 ? 0.5 : i / (slices - 1);
    const u = t * 2 - 1;
    let dy = 0;
    let sy = 1;
    if (w.mode === 'arc') dy = amp * (1 - u * u);
    else if (w.mode === 'wave') dy = amp * Math.sin(t * Math.PI * 2);
    else if (w.mode === 'trapezoid') sy = 1 + (w.amount / 100) * 0.6 * u;
    const dh = H * Math.max(0.2, sy);
    x.drawImage(composite, i * sw, 0, sw + 1, H, i * sw, (out.height - dh) / 2 + dy, sw + 1, dh);
  }
  return out;
}

// Edge effects, corrected semantics (本地用户 2026-12-22, reference images):
//   break    破损 = the glyph cracks and triangular shards fly off towards
//            `angle`, denser/bigger damage at the leading end (破碎）.
//   dissolve 消散 = fine particles drift outwards into a fading fog
//            （粒子飘散）; the glyph face itself is never eaten.
//   feibai   飞白 = dry-brush horizontal streaks eaten into the edge band.
// Applied as a post-process on the composite so fill, stroke and gloss are
// damaged together. Shard/particle colour: e.color '' follows the glyph
// (sampled from the composite itself), a hex or e.gradient overrides.
// Deterministic seed: same params, same debris (cache/export stable).
// Counts are capped: additive debris on a big composite is the memory and
// overexposure risk (MaaS review 2026-12-22).
function applyEdgeFx(x, composite, e, glyphBox, renderScale = 1) {
  const amount = Math.max(0, Math.min(100, e.amount ?? 45)) / 100;
  if (!amount) return;
  // e.size/e.spread already carry f*renderScale; the caps must scale too
  // or the 2x bucket saturates grain/spread at the 1x ceiling (opt-I2).
  const grain = Math.max(1, Math.min(40 * renderScale, e.size || 6));
  const spread = Math.max(0, Math.min(320 * renderScale, e.spread ?? 90));
  const rnd = seededRng((e.seed || 7) * 2654435761);
  const W = composite.width;
  const H = composite.height;
  const mode = e.mode || 'feibai';
  const ang = ((e.angle || 0) * Math.PI) / 180;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const pxn = -uy; // perpendicular
  const pyn = ux;
  const opacity = Math.max(0, Math.min(1, e.opacity ?? 1));
  // Projection range of the box corners onto the direction axis: t01 = 0 at
  // the trailing end, 1 at the leading (angle) end.
  const corners = [0, W * ux, H * uy, W * ux + H * uy];
  const pMin = Math.min(...corners);
  const pSpan = Math.max(1, Math.max(...corners) - pMin);
  const t01 = (px, py) => Math.max(0, Math.min(1, (px * ux + py * uy - pMin) / pSpan));
  const snapshot = () => {
    const c = makeCanvas(W, H);
    c.getContext('2d').drawImage(composite, 0, 0);
    return c;
  };
  const before = snapshot();
  const gb = glyphBox || { x: 0, y: 0, w: W, h: H };
  const glyphAlpha = (() => {
    try {
      return before.getContext('2d').getImageData(0, 0, W, H).data;
    } catch (err) {
      void err;
      return null;
    }
  })();
  const onGlyph = (px, py) =>
    !glyphAlpha ||
    glyphAlpha[
      (Math.max(0, Math.min(H - 1, Math.floor(py))) * W +
        Math.max(0, Math.min(W - 1, Math.floor(px)))) *
        4 +
        3
    ] > 40;
  const glyphPoint = () => [gb.x + rnd() * gb.w, gb.y + rnd() * gb.h];
  // Fill a debris alpha mask with the chosen colour/gradient, or, in
  // follow mode, with the glyph's own colours: the pre-damage composite
  // blurred and scaled up about the centre so its colours bleed out to
  // where the debris sits.
  const fillMask = (mask) => {
    const c = makeCanvas(W, H);
    const cx = c.getContext('2d');
    cx.drawImage(mask, 0, 0);
    cx.globalCompositeOperation = 'source-in';
    if (hasGradient(e)) {
      cx.fillStyle = gradientStyle(cx, e.gradient, 0, 0, W, H);
      cx.fillRect(0, 0, W, H);
    } else if (e.color) {
      cx.fillStyle = safeColor(e.color);
      cx.fillRect(0, 0, W, H);
    } else {
      // Follow-the-glyph: average opaque colour of the pre-damage
      // composite, shaded light-to-dark. Sampling the bitmap directly
      // (blur/scale) drags transparent-black into the debris and turns
      // gold shards muddy brown (offline pixel test 2026-12-22).
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      try {
        const d = glyphAlpha || before.getContext('2d').getImageData(0, 0, W, H).data;
        for (let i = 0; i < d.length; i += 16) {
          if (d[i + 3] > 200) {
            r += d[i];
            g += d[i + 1];
            b += d[i + 2];
            n++;
          }
        }
      } catch (err) {
        void err;
      }
      if (n) {
        r /= n;
        g /= n;
        b /= n;
      } else {
        r = g = b = 0;
      }
      const shade = (k) =>
        `rgb(${Math.min(255, Math.round(r * k))},${Math.min(255, Math.round(g * k))},${Math.min(
          255,
          Math.round(b * k)
        )})`;
      const grad = cx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, shade(1.45));
      grad.addColorStop(0.5, shade(1));
      grad.addColorStop(1, shade(0.55));
      cx.fillStyle = grad;
      cx.fillRect(0, 0, W, H);
    }
    return c;
  };
  const erase = (mask, alpha) => {
    x.save();
    x.globalAlpha = alpha;
    x.globalCompositeOperation = 'destination-out';
    x.drawImage(mask, 0, 0);
    x.restore();
  };
  const paint = (mask, alpha) => {
    x.save();
    x.globalAlpha = alpha;
    x.drawImage(fillMask(mask), 0, 0);
    x.restore();
  };
  const poly = (cx, cxp, cyp, r, sides, rot, elong) => {
    cx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      const rr = r * (0.55 + rnd() * 0.7);
      const vx = cxp + Math.cos(a) * rr * (elong || 1);
      const vy = cyp + Math.sin(a) * rr;
      if (i === 0) cx.moveTo(vx, vy);
      else cx.lineTo(vx, vy);
    }
    cx.closePath();
    cx.fill();
  };

  if (mode === 'feibai') {
    const speck = makeCanvas(W, H);
    const sx = speck.getContext('2d');
    sx.fillStyle = '#000';
    const count = Math.min(2600, Math.round((((W + H) / 2) * amount * 1.5) / renderScale));
    for (let i = 0; i < count; i++) {
      const len = grain * (2.2 + rnd() * 5) * Math.max(0.35, spread / (30 * renderScale));
      const th = Math.max(0.5, grain * (0.1 + rnd() * 0.24));
      sx.beginPath();
      sx.ellipse(rnd() * W, rnd() * H, len / 2, th / 2, (rnd() - 0.5) * 0.12, 0, Math.PI * 2);
      sx.fill();
    }
    // Keep the streaks inside the edge band: alpha minus its erosion.
    const bandR = Math.max(2, grain * 1.2 + spread * 0.18 * (0.5 + amount));
    const band = makeCanvas(W, H);
    const bx = band.getContext('2d');
    bx.drawImage(before, 0, 0);
    bx.globalCompositeOperation = 'destination-out';
    bx.drawImage(eroded(before, bandR), 0, 0);
    sx.globalCompositeOperation = 'destination-in';
    sx.drawImage(band, 0, 0);
    erase(speck, opacity);
    // Custom colour/gradient: lay the same dry-brush streaks back over the
    // glyph in that colour (follow mode leaves the eaten streaks bare).
    if (e.color || hasGradient(e)) {
      const over = makeCanvas(W, H);
      const ox = over.getContext('2d');
      ox.drawImage(speck, 0, 0);
      ox.globalCompositeOperation = 'destination-in';
      ox.drawImage(before, 0, 0);
      paint(over, opacity * 0.75);
    }
    return;
  }

  if (mode === 'break') {
    // Cracks + polygonal bites, acceptance biased to the leading end so
    // the trailing characters stay solid and the leading end shatters.
    const bite = makeCanvas(W, H);
    const bx = bite.getContext('2d');
    bx.fillStyle = '#000';
    const bites = Math.min(180, Math.round(amount * 160));
    for (let i = 0; i < bites; i++) {
      const [cxp, cyp] = glyphPoint();
      const t = t01(cxp, cyp);
      if (rnd() > amount * Math.pow(t, 1.8) * 1.4) continue;
      poly(
        bx,
        cxp,
        cyp,
        grain * (0.5 + rnd() * 1.0) * (0.65 + 0.35 * t),
        5 + Math.floor(rnd() * 3),
        rnd() * 3,
        1.5
      );
    }
    const cracks = Math.min(80, Math.round(amount * 70));
    for (let i = 0; i < cracks; i++) {
      const [cxp, cyp] = glyphPoint();
      const t = t01(cxp, cyp);
      if (rnd() > amount * Math.pow(t, 1.6) * 1.2) continue;
      const len = grain * (2 + rnd() * 5) * (0.6 + 0.4 * t);
      const a = ang + (rnd() - 0.5) * 1.5;
      bx.save();
      bx.translate(cxp, cyp);
      bx.rotate(a);
      bx.beginPath();
      bx.moveTo(0, 0);
      bx.lineTo(len, (rnd() - 0.5) * grain);
      bx.lineTo(len * 0.4, grain * (0.15 + rnd() * 0.25));
      bx.closePath();
      bx.fill();
      bx.restore();
    }
    erase(bite, opacity);
    // Flying shards: elongated triangles thrown along `angle` from origins
    // biased to the leading end, shrinking and thinning with distance.
    const shards = makeCanvas(W, H);
    const sx = shards.getContext('2d');
    const count = Math.min(120, Math.round(20 + amount * 90));
    let placedShards = 0;
    for (let i = 0; i < count * 8 && placedShards < count; i++) {
      const [ox0, oy0] = glyphPoint();
      if (!onGlyph(ox0, oy0)) continue;
      const t = t01(ox0, oy0);
      if (rnd() > 0.45 + Math.pow(t, 1.2) * 0.75) continue;
      const d = spread * Math.pow(rnd(), 1.15) * (0.25 + amount);
      const side = (rnd() - 0.5) * spread * 0.45;
      const cxp = ox0 + ux * d + pxn * side;
      const cyp = oy0 + uy * d + pyn * side;
      const shrink = 1 - Math.min(0.35, (d / (spread + 1)) * 0.6);
      const r = grain * (1.5 + rnd() * 1.7) * shrink * (0.75 + t * 0.35);
      sx.fillStyle = `rgba(0,0,0,${(0.35 + rnd() * 0.65).toFixed(3)})`;
      sx.save();
      sx.translate(cxp, cyp);
      sx.rotate(ang + (rnd() - 0.5) * 1.6);
      sx.beginPath();
      sx.moveTo(r * 1.45, 0);
      sx.lineTo(-r * (0.5 + rnd() * 0.7), r * (0.35 + rnd() * 0.5));
      sx.lineTo(-r * (0.2 + rnd() * 0.6), -r * (0.35 + rnd() * 0.5));
      sx.closePath();
      sx.fill();
      sx.restore();
      placedShards++;
    }
    // Fine debris dust between the shards.
    const dust = Math.min(350, Math.round(amount * 300));
    for (let i = 0; i < dust * 6; i++) {
      const [ox0, oy0] = glyphPoint();
      if (!onGlyph(ox0, oy0)) continue;
      const t = t01(ox0, oy0);
      if (rnd() > 0.35 + Math.pow(t, 1.2) * 0.85) continue;
      const d = spread * Math.pow(rnd(), 1.05) * (0.2 + amount);
      sx.fillStyle = `rgba(0,0,0,${(0.3 + rnd() * 0.7).toFixed(3)})`;
      sx.beginPath();
      sx.arc(
        ox0 + ux * d + pxn * (rnd() - 0.5) * spread * 0.4,
        oy0 + uy * d + pyn * (rnd() - 0.5) * spread * 0.4,
        renderScale + rnd() * grain * 0.55,
        0,
        Math.PI * 2
      );
      sx.fill();
    }
    // Debris sits outside the glyph: clipping keeps big shards from
    // covering (and visually re-damaging) the face itself.
    sx.globalCompositeOperation = 'destination-out';
    sx.drawImage(before, 0, 0);
    paint(shards, opacity);
    return;
  }

  // dissolve: particles only -- the glyph face stays intact (本地用户
  // 2026-12-22: 消散相对满意，但不应该让字面破损）. No edge speckle, no
  // destination-out bite; the fog below is clipped outside the glyph so
  // custom-colour particles cannot speckle over the face either.
  const fog = makeCanvas(W, H);
  const fx = fog.getContext('2d');
  // Denser target: clipping to outside the glyph discards the share
  // that used to land on the face.
  const target = Math.min(2600, Math.round(260 + amount * 2200));
  let placed = 0;
  const seedPhase = (e.seed || 7) * 1.37;
  for (let i = 0; i < target * 24 && placed < target; i++) {
    const [ox0, oy0] = glyphPoint();
    if (!onGlyph(ox0, oy0)) continue;
    const t = t01(ox0, oy0);
    // Stream field: neighbouring sources share a fate, so particles leave
    // in wisps/streaks instead of an even mist.
    const stream =
      0.5 +
      0.5 *
        Math.sin((ox0 / renderScale) * 0.043 + (oy0 / renderScale) * 0.071 + seedPhase) *
        Math.sin((ox0 / renderScale) * 0.017 - (oy0 / renderScale) * 0.029 + seedPhase * 0.6);
    if (rnd() > (0.1 + 0.9 * Math.pow(t, 2.4)) * (0.25 + 0.75 * stream)) continue;
    // Power-law distance: most particles hug the glyph, a sparse tail
    // reaches the full spread. Never beyond spread (pad stays exact).
    let d = spread * Math.pow(rnd(), 2.1);
    if (rnd() < 0.1) d = spread * (0.68 + rnd() * 0.32);
    const gauss = (rnd() + rnd() + rnd() - 1.5) / 1.5;
    const side = gauss * (1.2 * renderScale + d * 0.55) * (0.6 + stream * 0.7);
    const cxp = ox0 + ux * d + pxn * side;
    const cyp = oy0 + uy * d + pyn * side;
    if (cxp < 0 || cyp < 0 || cxp >= W || cyp >= H) continue;
    const fade = 1 - (spread > 0 ? d / spread : 0) * 0.72;
    const r =
      renderScale *
      Math.max(0.35, (0.35 + rnd() * 0.55) * Math.sqrt(grain / renderScale) * (1.15 - fade * 0.35));
    fx.fillStyle = `rgba(0,0,0,${((0.25 + rnd() * 0.75) * fade).toFixed(3)})`;
    fx.beginPath();
    fx.arc(cxp, cyp, r, 0, Math.PI * 2);
    fx.fill();
    placed++;
  }
  fx.globalCompositeOperation = 'destination-out';
  fx.drawImage(before, 0, 0);
  paint(fog, opacity);
}
// Pixel-input signature of the silhouette source for the layer memo.
// Anything that can change src pixels must appear here: text content and
// font metrics, fill (gradient stops / pattern identity), per-char
// styles, image source, object geometry, legacy stroke/shadow, clip.
function fxLayerSrcSig(obj, src, f, renderScale) {
  const trim = (v) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v || null) || '';
    return s.length > 256 ? s.length + '|' + s.slice(0, 128) + '|' + s.slice(-128) : s;
  };
  return [
    renderScale,
    src.width,
    src.height,
    Math.round(f * 1000),
    obj.type || '',
    obj.text || '',
    obj.fontFamily || '',
    obj.fontSize || 0,
    obj.fontWeight || '',
    obj.fontStyle || '',
    obj.charSpacing || 0,
    obj.lineHeight || 0,
    trim(obj.fill),
    trim(obj.styles),
    obj.getSrc ? trim(String(obj.getSrc() || '')) : '',
    obj.width || 0,
    obj.height || 0,
    obj.scaleX || 1,
    obj.scaleY || 1,
    obj.angle || 0,
    obj.flipX ? 1 : 0,
    obj.flipY ? 1 : 0,
    obj.skewX || 0,
    obj.skewY || 0,
    trim(obj.stroke),
    obj.strokeWidth || 0,
    trim(obj.shadow),
    obj.clipPath ? 'clip' : '',
  ].join('|');
}

// renderScale is the cache bucket (opt-I2): 1 = editing bucket, 2 = lazy
// hi-res bucket built when ctxScale > 1.05 outside a drag (export / zoom).
// The silhouette is rasterised at multiplier=renderScale and every px
// parameter is scaled by g = f * renderScale (f = relative object scale,
// renderScale = absolute bucket), so the 2x bitmap is the same picture at
// twice the resolution. Cache geometry fields (srcW/srcH/pad/compW/compH)
// stay in 1x logical units; drawing divides by renderScale. Percentages
// and ratios (gloss size, amount, fade, gradient spread, vignette,
// sharpness) are never scaled.
// Global fx layer-memo budget (phase5 memory): the per-object 64MB cap let
// two titles retain 80-104MB of layer canvases. All objects now share one
// 64MB LRU (single object at most 48MB so scrubbing the active title keeps
// its working set); eviction only drops the memo reference -- a canvas a
// live composite still draws from stays alive through that reference.
const FX_MEMO_GLOBAL_MAX = 64 * 1024 * 1024;
const FX_MEMO_OBJ_MAX = 48 * 1024 * 1024;
const __fxMemoGlobal = new Map();
let __fxMemoGlobalBytes = 0;
let __fxMemoUidSeq = 0;
function fxMemoKey(obj, mkey) {
  if (!obj.__fxMemoUid) obj.__fxMemoUid = ++__fxMemoUidSeq;
  return obj.__fxMemoUid + '|' + mkey;
}
function fxMemoTouch(obj, mkey, bytes) {
  const key = fxMemoKey(obj, mkey);
  const hit = __fxMemoGlobal.get(key);
  if (hit) {
    __fxMemoGlobal.delete(key);
    __fxMemoGlobal.set(key, hit);
    return;
  }
  __fxMemoGlobal.set(key, { obj, mkey, bytes });
  __fxMemoGlobalBytes += bytes;
  while (__fxMemoGlobalBytes > FX_MEMO_GLOBAL_MAX && __fxMemoGlobal.size > 1) {
    const oldKey = __fxMemoGlobal.keys().next().value;
    const old = __fxMemoGlobal.get(oldKey);
    __fxMemoGlobal.delete(oldKey);
    __fxMemoGlobalBytes -= old.bytes;
    const memo = old.obj.__fxLayerMemo;
    if (memo && memo.delete(old.mkey)) {
      old.obj.__fxLayerMemoBytes = Math.max(0, (old.obj.__fxLayerMemoBytes || 0) - old.bytes);
    }
  }
}
function fxMemoForget(obj, mkey) {
  const key = fxMemoKey(obj, mkey);
  const hit = __fxMemoGlobal.get(key);
  if (hit) {
    __fxMemoGlobal.delete(key);
    __fxMemoGlobalBytes -= hit.bytes;
  }
}
// Release every cached bitmap an object owns. Called when it leaves the
// canvas (delete / clear / loadFromJSON replacing the scene): without this
// the composite + memo canvases of removed titles linger until GC pressure
// (measured 80-104MB across a cover change). Re-adding the same object
// simply rebuilds its caches on next render.
export function releaseFxCaches(obj) {
  if (!obj) return;
  try {
    obj.__fxCache = null;
  } catch (e) {
    void e;
  }
  obj.__fxCache2 = null;
  if (obj.__fxLayerMemo) {
    obj.__fxLayerMemo.forEach((entry, mkey) => fxMemoForget(obj, mkey));
    obj.__fxLayerMemo.clear();
    obj.__fxLayerMemoBytes = 0;
  }
  if (obj.cacheCanvas) {
    obj.cacheCanvas.width = 0;
    obj.cacheCanvas.height = 0;
  }
}

function buildFxCache(obj, activeRaw, renderScale = 1) {
  const src = silhouette(obj, false, renderScale);
  const f = fxScaleFactor(obj);
  const g = f * renderScale;
  const active =
    g === 1
      ? activeRaw.map((e) => ({
          ...e,
          color: e.type === 'edgeFx' ? e.color || '' : safeColor(e.color),
          width: clampPx(e.width, 1024),
          distance: clampPx(e.distance),
          blur: clampPx(e.blur),
          // gloss size is a percentage of glyph height, not px (opt-I1).
          size: e.type === 'gloss' ? clampPx(e.size, 100) : clampPx(e.size),
          spread: clampPx(e.spread, 320),
          length: clampPx(e.length, 1024),
        }))
      : activeRaw.map((e) => {
          const c = {
            ...e,
            color: e.type === 'edgeFx' ? e.color || '' : safeColor(e.color),
            width: clampPx(fin(e.width) * g, 1024 * renderScale),
            distance: clampPx(fin(e.distance) * g, 512 * renderScale),
            blur: clampPx(fin(e.blur) * g, 512 * renderScale),
            // gloss size is %: scaling it by f turned a 45% band into 90%
            // when the object doubled (opt-I1). All other size fields are px.
            size:
              e.type === 'gloss'
                ? clampPx(fin(e.size), 100)
                : clampPx(fin(e.size) * g, 512 * renderScale),
            // spread default 90 is edgeFx-only: applying it to every
            // effect inflated stroke/gloss/bevel pads (and warp amplitude,
            // which reads composite height) whenever g !== 1 (opt-I2).
            spread: clampPx(
              fin(e.spread ?? (e.type === 'edgeFx' ? 90 : 0)) * g,
              (f === 1 ? 320 : 640) * renderScale
            ),
            length: clampPx(fin(e.length) * g, 1024 * renderScale),
          };
          if (e.type === 'patternOverlay') {
            c.scale = (e.scale ?? 1) * g; // texture px -> layer px
            c.offsetX = (e.offsetX || 0) * g; // object-local px
            c.offsetY = (e.offsetY || 0) * g;
          }
          return c;
        });
  if (!src) return null;
  const cumWidths = new WeakMap();
  let cum = 0;
  active
    .filter((e) => e.type === 'stroke')
    .forEach((e) => {
      cum += e.width || 0;
      cumWidths.set(e, cum);
    });
  const sorted = [...active]
    .map((e, i) => [e, i])
    .sort((a, b) => FX_PRIO[a[0].type] - FX_PRIO[b[0].type] || b[1] - a[1])
    .map(([e]) => e);
  // Incremental layer reuse (2026-12-23 perf): scrubbing one parameter used
  // to rebuild every effect layer. Layers whose full pixel-input signature
  // is unchanged are reused from a per-object memo; only the changed layer
  // (and stroke layers below a changed cumulative width) recompute. The
  // signature covers the silhouette source (text/font/fill/styles/image
  // src/geometry/legacy stroke+shadow/clip), the scaled effect params and
  // the cumulative stroke width. Texture layers are not memoised until
  // their image has loaded (a blank waiting layer must not stick).
  const srcSig = fxLayerSrcSig(obj, src, f, renderScale);
  const memo = obj.__fxLayerMemo || (obj.__fxLayerMemo = new Map());
  let memoBytes = obj.__fxLayerMemoBytes || 0;
  const layers = sorted.map((e) => {
    const cum = cumWidths.get(e);
    const texReady =
      e.type !== 'patternOverlay' ||
      (e.textureKind ? !!textureTile(e.textureKind, obj) : !!patternImage(e.pattern, obj));
    const sparkReady = e.type !== 'sparkle' || !!patternImage(SPARKLE_PHOTO_1, obj);
    let canvas = null;
    let pad = 0;
    let mkey = null;
    if (texReady && sparkReady) {
      mkey = srcSig + '|' + (cum || 0) + '|' + JSON.stringify(e);
      const hit = memo.get(mkey);
      if (hit) {
        memo.delete(mkey);
        memo.set(mkey, hit); // LRU touch
        fxMemoTouch(obj, mkey, hit.bytes);
        canvas = hit.canvas;
        pad = hit.pad;
      }
    }
    if (!canvas) {
      const built = effectLayer(src, e, cum, obj, renderScale);
      canvas = built.canvas;
      pad = built.pad;
      if (mkey) {
        const bytes = canvas.width * canvas.height * 4;
        memo.set(mkey, { canvas, pad, bytes });
        memoBytes += bytes;
        // Byte-bounded LRU: per-object cap, then the shared global cap
        // (phase5). Global eviction may drop this object's older entries,
        // so re-read its byte count afterwards.
        while (memoBytes > FX_MEMO_OBJ_MAX && memo.size > 1) {
          const oldKey = memo.keys().next().value;
          memoBytes -= memo.get(oldKey).bytes;
          memo.delete(oldKey);
          fxMemoForget(obj, oldKey);
        }
        obj.__fxLayerMemoBytes = memoBytes;
        fxMemoTouch(obj, mkey, bytes);
        memoBytes = obj.__fxLayerMemoBytes || 0;
      }
    }
    return {
      canvas,
      pad,
      opacity: e.opacity ?? 1,
      blendMode: e.blendMode || 'source-over',
      above: FX_PRIO[e.type] >= 3,
    };
  });
  const fltRaw = (obj.extension && obj.extension.filters) || {};
  // Filter px quantities scale with the bucket; vignette % and sharpness
  // amount do not (the 3x3 kernel is 1 device px in either bucket).
  const flt =
    renderScale === 1
      ? fltRaw
      : {
          ...fltRaw,
          glow: (fltRaw.glow || 0) * renderScale,
          blur: (fltRaw.blur || 0) * renderScale,
          border: (fltRaw.border || 0) * renderScale,
          mosaic: (fltRaw.mosaic || 0) * renderScale,
        };
  const adjSt = fxAdjustState(obj);
  const fltForApply = {
    ...flt,
    vignette: adjSt.bypass ? 0 : adjSt.has ? adjSt.adj.vignette : flt.vignette ?? 0,
    sharpness: adjSt.has || adjSt.bypass ? 0 : flt.sharpness ?? 0,
  };
  const mask = obj.extension && obj.extension.layerMask;
  const legacyPad =
    Math.max(
      obj.shadow
        ? Math.ceil(
            Math.hypot(obj.shadow.offsetX || 0, obj.shadow.offsetY || 0) +
              (obj.shadow.blur || 0) +
              4
          )
        : 0,
      obj.stroke && obj.strokeWidth ? Math.ceil(obj.strokeWidth / 2 + 4) : 0
    ) * renderScale;
  const faceB = Math.max(
    50,
    Math.min(300, fin(obj.extension && obj.extension.faceBrightness, 100) || 100)
  );
  const pad = Math.max(
    0,
    ...layers.map((l) => l.pad),
    Math.ceil((flt.glow || 0) * 2 + (flt.border || 0) + (flt.blur || 0) + 4 * renderScale),
    // Feather blurs the mask edge outwards: without this margin the reveal
    // ring is clipped at the composite edge.
    mask && mask.enabled ? Math.ceil(((mask.feather || 0) + 4) * renderScale) : 0,
    legacyPad,
    warpPad(obj) * renderScale,
    faceB > 150 ? Math.ceil((((faceB - 150) / 150) * 36 + 8) * renderScale) : 0
  );
  const hasFilters =
    Object.values(fltForApply).some((v) => typeof v === 'number' && v > 0) ||
    (typeof fltForApply.vignette === 'number' && fltForApply.vignette !== 0);
  // Q2(a): the layer mask is a pure brush mask. Without any brush stroke the
  // mask is fully white, i.e. a no-op, so it must not force the composite
  // path either (a mask that is merely enabled changes nothing) -- unless it
  // is inverted: an inverted empty mask is fully black and hides the layer.
  const brushOn = !!(mask && mask.enabled && ((mask.brush && mask.brush.length) || mask.invert));
  // Layer blend (obj.globalCompositeOperation) blends the WHOLE layer --
  // fill plus effects -- against the backdrop. The layered path can only
  // blend the fill (via orig) while effect layers use their own blendMode,
  // so a blended layer must composite first and blend as one bitmap.
  const objBlend = !!(
    obj.globalCompositeOperation && obj.globalCompositeOperation !== 'source-over'
  );
  const canComposite =
    layers.every((l) => l.blendMode === 'source-over') ||
    hasFilters ||
    brushOn ||
    objBlend ||
    active.some((e) => e.type === 'edgeFx') ||
    faceB !== 100 ||
    !!warpOf(obj) ||
    adjSt.active;
  let composite = null;
  if (canComposite) {
    composite = makeCanvas(src.width + pad * 2, src.height + pad * 2);
    const x = composite.getContext('2d');
    const drawLayer = (l) => {
      x.save();
      x.globalAlpha = l.opacity;
      // Per-effect blend mode must survive the composite path too, otherwise
      // any layer with filters/mask silently lost its blend mode.
      x.globalCompositeOperation = l.blendMode;
      x.drawImage(l.canvas, pad - l.pad, pad - l.pad);
      x.restore();
    };
    layers.filter((l) => !l.above).forEach(drawLayer);
    const fillSrc0 = obj.stroke || obj.shadow ? silhouette(obj, true, renderScale) || src : src;
    if (faceB > 150) {
      // Halo first (under the fill): blurred tinted glyph, alpha capped so
      // 300% reads as a hot title, not a white blob (MaaS review).
      x.save();
      x.globalAlpha = Math.min(0.5, ((faceB - 150) / 150) * 0.5);
      if ('filter' in x)
        x.filter = `blur(${Math.round((6 + ((faceB - 150) / 150) * 14) * renderScale)}px)`;
      x.drawImage(
        tinted(fillSrc0, (obj.extension && obj.extension.faceLightColor) || '#ffffff', null),
        pad + (src.width - fillSrc0.width) / 2,
        pad + (src.height - fillSrc0.height) / 2
      );
      x.restore();
    }
    x.save();
    x.globalAlpha = (obj.extension && obj.extension.fillOpacity) ?? 1;
    if (faceB !== 100 && 'filter' in x) {
      // Beyond-normal face brightness: filter gain past 100% plus saturation
      // so colours stay saturated instead of washing to white; the additive
      // pass below pushes past what a single brightness() can show.
      const k = faceB / 100;
      x.filter =
        faceB > 100
          ? `brightness(${(1 + (k - 1) * 0.85).toFixed(3)}) saturate(${(1 + (k - 1) * 0.4).toFixed(
              3
            )}) contrast(1.05)`
          : `brightness(${k.toFixed(3)})`;
    }
    // Fill bitmap keeps legacy stroke/shadow (the effect silhouette src is
    // stripped clean): forcing the composite for mask/filter/layer-blend
    // must not silently drop them. Centre-aligned, its box may be larger.
    const fillSrc = fillSrc0;
    x.drawImage(
      fillSrc,
      pad + (src.width - fillSrc.width) / 2,
      pad + (src.height - fillSrc.height) / 2
    );
    x.restore();
    if (faceB > 100) {
      // Additive pass clipped to the glyph alpha: this is what breaks past
      // the normal display brightness ceiling and makes the title pop out
      // of a feed of covers. Alpha capped against overexposure.
      x.save();
      x.globalCompositeOperation = 'lighter';
      x.globalAlpha = Math.min(0.62, ((faceB - 100) / 200) * 0.62);
      x.drawImage(
        tinted(fillSrc, (obj.extension && obj.extension.faceLightColor) || '#ffffff', null),
        pad + (src.width - fillSrc.width) / 2,
        pad + (src.height - fillSrc.height) / 2
      );
      x.restore();
    }
    layers.filter((l) => l.above).forEach(drawLayer);
    if (brushOn) {
      // Brush layer mask (Q2a): the brush hides / reveals by alpha, because
      // destination-in reads the SOURCE ALPHA only (a black opaque stroke
      // would keep every pixel - R-22 follow-up found by pixel QA).
      //   ma  = stroke coverage: paint strokes add alpha, erase strokes cut it
      //         back to 0 with destination-out (so erase only undoes paint).
      //   mc  = reveal mask: full white minus the paint coverage; stroke
      //         centre ends at alpha 0, feather ring is partial alpha.
      //   invert: keep only what a paint stroke covered (mc complement).
      // Strokes are stored normalized (0..1 of the object box) so they
      // survive scaling / rotation / save-load.
      const ma = makeCanvas(src.width, src.height);
      const ax = ma.getContext('2d');
      // Solid core (radius r*hard) + soft falloff ring to r. The core is a
      // plain fill: a radial gradient whose stop 0 sits at radius 0 collapses
      // to alpha 0 at its very centre in Chrome (and inside an arc clip when
      // rho0 === rho1), which made a 100% hardness brush paint nothing.
      const stamp = (cx, cy, r, hard, erase) => {
        // paint adds coverage alpha; eraser cuts the coverage back to 0
        ax.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
        ax.fillStyle = 'rgba(0,0,0,1)';
        const core = r * hard;
        if (core > 0.01) {
          ax.beginPath();
          ax.arc(cx, cy, core, 0, Math.PI * 2);
          ax.fill();
        }
        if (r - core > 0.01) {
          const g = ax.createRadialGradient(cx, cy, core, cx, cy, r);
          g.addColorStop(0, 'rgba(0,0,0,1)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ax.fillStyle = g;
          ax.beginPath();
          ax.arc(cx, cy, r, 0, Math.PI * 2);
          ax.fill();
        }
      };
      mask.brush.forEach((st) => {
        const r = Math.max(
          1,
          ((st.size || 40) / 2) * (src.width / Math.max(1, obj.width || src.width))
        );
        const hard = Math.max(0, Math.min(1, st.hardness ?? 0.8));
        const erase = st.mode === 'erase';
        const pts = st.points || [];
        pts.forEach((pt) => stamp(pt[0] * src.width, pt[1] * src.height, r, hard, erase));
        // dense strokes: stamp midway between consecutive points so fast
        // pointer moves do not leave gaps (pixel QA A13 follow-up)
        for (let k = 1; k < pts.length; k++) {
          const p0 = pts[k - 1];
          const p1 = pts[k];
          const dist = Math.hypot((p1[0] - p0[0]) * src.width, (p1[1] - p0[1]) * src.height);
          const steps = Math.floor(dist / Math.max(1, r * 0.5));
          for (let s = 1; s < steps; s++) {
            const t = s / steps;
            stamp(
              (p0[0] + (p1[0] - p0[0]) * t) * src.width,
              (p0[1] + (p1[1] - p0[1]) * t) * src.height,
              r,
              hard,
              erase
            );
          }
        }
      });
      const mc = makeCanvas(src.width, src.height);
      const mx = mc.getContext('2d');
      mx.fillStyle = '#ffffff';
      mx.fillRect(0, 0, mc.width, mc.height);
      // white minus coverage: the painted core becomes fully transparent
      mx.globalCompositeOperation = 'destination-out';
      mx.drawImage(ma, 0, 0);
      mx.globalCompositeOperation = 'source-over';
      x.save();
      // Feather blurs the mask edge (the old code feathered the identity
      // step, which was a no-op once that step was removed).
      if (mask.feather) x.filter = `blur(${mask.feather * renderScale}px)`;
      if (mask.invert) {
        // Inverted mask: keep only the area the paint strokes covered.
        // ma is the stroke coverage as alpha: destination-in keeps the painted
        // centre and hides the rest.
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(ma, pad, pad);
      } else {
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(mc, pad, pad);
      }
      x.restore();
    }
    if (adjSt.pixel) {
      try {
        const img = x.getImageData(0, 0, composite.width, composite.height);
        applyAdjustImageData(img, adjSt.adj);
        x.putImageData(img, 0, 0);
      } catch (e) {
        void e; // tainted canvas: skip color adjust only
      }
    }
    if (hasFilters) applyFilters(x, composite, fltForApply, pad, src);
    // Edge damage last (after mask/filter, before warp bends it with glyph).
    active
      .filter((e) => e.type === 'edgeFx')
      .forEach((e) =>
        applyEdgeFx(x, composite, e, { x: pad, y: pad, w: src.width, h: src.height }, renderScale)
      );
    const warp = warpOf(obj);
    if (warp) composite = applyWarp(composite, warp);
  }
  return {
    key: fxCacheKey(obj, activeRaw),
    geom: fxGeomKey(obj),
    renderScale,
    scaleX: obj.scaleX || 1,
    scaleY: obj.scaleY || 1,
    angle: obj.angle || 0,
    flipX: !!obj.flipX,
    flipY: !!obj.flipY,
    // Logical (1x) geometry: drawing code is bucket-agnostic.
    srcW: src.width / renderScale,
    srcH: src.height / renderScale,
    pad: pad / renderScale,
    // The hi-res bucket keeps only the composite (a 900x1100 title is
    // ~16MB at 2x; retaining its layers too would approach 100MB) --
    // unless per-effect blend modes force the layered path, where the
    // layers ARE the render and must exist at bucket resolution so
    // export/zoom no longer stretches 1x effect layers (2026-12-23).
    layers: renderScale > 1 && canComposite ? [] : layers,
    composite,
    compW: composite ? composite.width / renderScale : 0,
    compH: composite ? composite.height / renderScale : 0,
  };
}

function drawVignette(ctx, w, h, value, pad = 0) {
  const v = Number(value);
  if (!Number.isFinite(v) || v === 0) return;
  const alpha = Math.min(0.9, Math.abs(v) / 100);
  const rgb = v < 0 ? '255,255,255' : '0,0,0';
  const cx = pad + w / 2;
  const cy = pad + h / 2;
  const r = Math.max(w, h) * 0.72;
  const g = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, r);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(1, `rgba(${rgb},${alpha})`);
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = g;
  ctx.fillRect(pad, pad, w, h);
  ctx.restore();
}
// Lightweight filters applied to the composite bitmap (phase 4):
// sharpness (3x3 convolution), blur, mosaic (pixelate), glow (shadowBlur),
// border (stroke around object box), vignette (radial darkening, atop).
function applyFilters(x, composite, flt, pad, src) {
  const snap = () => {
    const c = makeCanvas(composite.width, composite.height);
    c.getContext('2d').drawImage(composite, 0, 0);
    return c;
  };
  if (flt.mosaic > 0) {
    const k = Math.max(2, Math.round(flt.mosaic));
    const small = makeCanvas(composite.width / k, composite.height / k);
    small.getContext('2d').drawImage(composite, 0, 0, small.width, small.height);
    x.save();
    x.clearRect(0, 0, composite.width, composite.height);
    x.imageSmoothingEnabled = false;
    x.drawImage(small, 0, 0, composite.width, composite.height);
    x.restore();
  }
  if (flt.blur > 0) {
    const c = snap();
    x.save();
    x.clearRect(0, 0, composite.width, composite.height);
    x.filter = `blur(${flt.blur}px)`;
    x.drawImage(c, 0, 0);
    x.restore();
  }
  if (flt.sharpness > 0) {
    const a = Math.min(2, flt.sharpness / 50);
    const w = composite.width;
    const h = composite.height;
    let img;
    try {
      img = x.getImageData(0, 0, w, h);
    } catch (e) {
      void e; // tainted canvas (cross-origin pattern): skip sharpness only
      img = null;
    }
    if (!img) {
      // fall through to glow/vignette/border below
    } else {
      const out = x.createImageData(w, h);
      const d = img.data;
      const o = out.data;
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const idx = (j * w + i) * 4;
          for (let ch = 0; ch < 3; ch++) {
            const c0 = d[idx + ch];
            const up = j > 0 ? d[idx - w * 4 + ch] : c0;
            const dn = j < h - 1 ? d[idx + w * 4 + ch] : c0;
            const lf = i > 0 ? d[idx - 4 + ch] : c0;
            const rt = i < w - 1 ? d[idx + 4 + ch] : c0;
            o[idx + ch] = Math.max(0, Math.min(255, c0 + (a * (4 * c0 - up - dn - lf - rt)) / 4));
          }
          o[idx + 3] = d[idx + 3];
        }
      }
      x.putImageData(out, 0, 0);
    }
  }
  if (flt.glow > 0) {
    const c = snap();
    x.save();
    x.shadowColor = flt.glowColor || '#ffe45c';
    x.shadowBlur = flt.glow;
    x.drawImage(c, 0, 0);
    x.drawImage(c, 0, 0);
    x.restore();
  }
  if (flt.vignette !== 0) {
    drawVignette(x, src.width, src.height, flt.vignette, pad);
  }
  if (flt.border > 0) {
    const bw = Math.min(flt.border, src.width, src.height);
    if (bw > 0) {
      x.save();
      x.strokeStyle = flt.borderColor || '#ffffff';
      x.lineWidth = bw;
      x.strokeRect(pad + bw / 2, pad + bw / 2, src.width - bw, src.height - bw);
      x.restore();
    }
  }
}

// Heal gradient stops poisoned by the color-picker NaN echo ('#fff3c4NaN'):
// fabric addColorStop throws on them every frame and the title vanishes.
// Runs before every render (poison can be written after install), cheap
// idempotent check, covers fill and stroke gradients.
function healGradStops(grad) {
  if (!grad || !Array.isArray(grad.colorStops)) return;
  grad.colorStops.forEach((st) => {
    if (!st) return;
    if (typeof st.color === 'string' && st.color.includes('NaN')) {
      st.color = st.color.replace(/NaN/g, '') || '#000000';
    }
    if (!Number.isFinite(Number(st.offset))) st.offset = 0;
    st.offset = Math.max(0, Math.min(1, Number(st.offset)));
    if (st.opacity !== undefined && !Number.isFinite(Number(st.opacity))) delete st.opacity;
  });
}
function healObjGradients(obj) {
  if (!obj) return;
  healGradStops(obj.fill);
  healGradStops(obj.stroke);
}
// Panel scrub state: while a numeric scrub is in flight the renderer
// uses a 0.5x preview bucket; releasing rebuilds at settled resolution
// (PS-style drag-low / release-high, 本地用户 2026-12-23).
export function setFxScrubbing(obj, on) {
  if (!obj) return;
  obj.__fxScrubbing = !!on;
  if (!on && obj.canvas) obj.canvas.requestRenderAll();
}

export function installEffectRenderer(obj) {
  if (!obj) return;
  // Workspace/guide lines are infrastructure, not artwork: wrapping them
  // (objectCaching off, pattern-fill guard) broke the checkerboard canvas
  // and the clip region after restore (2026-12-22 rootfix).
  if (
    obj.id === 'workspace' ||
    obj.type === 'GuideLine' ||
    obj.isGuideLine ||
    obj._collageControl ||
    /^(divider|skew)-/.test(obj.id || '')
  ) {
    // Collage handles are functional controls, not artwork: wrapping them
    // migrated the red dot's white stroke into an effect stack whose
    // composite render ignored visible=false, so the dot leaked into
    // every export despite the export hide-list (Q9, 本地用户 2026-12-24).
    return;
  }
  // Effect layers draw outside the object box; fabric cache canvas is sized
  // to the box and clips them, especially for group children.
  obj.objectCaching = false;
  if (obj.__fxInstalled) return;
  // The never-throw render wrapper below must cover EVERY object, not only
  // effect-stack carriers. Only graft an extension when the object already
  // has one or carries legacy shadow/stroke to migrate, so plain shapes do
  // not gain effect data just by being guarded.
  try {
    if (obj.extension || obj.shadow || (obj.stroke && obj.strokeWidth)) ensureStack(obj);
  } catch (e) {
    // Migration must never break canvas.add (title preset first click
    // vanished, second crashed): keep legacy shadow/stroke, plain render.
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[kuaitu fx] ensureStack failed, legacy render kept', e);
    }
  }
  const orig = obj.render.bind(obj);
  obj.__fxInstalled = true;
  let fxCache1 = obj.__fxCache || null;
  try {
    Object.defineProperty(obj, '__fxCache', {
      configurable: true,
      enumerable: false,
      get() {
        return fxCache1;
      },
      set(v) {
        fxCache1 = v;
        if (!v) obj.__fxCache2 = null;
      },
    });
  } catch (e) {
    void e; // frozen object: bucket 2 still key-checked on every use
  }
  if (obj.on) {
    obj.on('modified', () => {
      obj.__fxCache = null;
      if (obj.canvas) obj.canvas.requestRenderAll();
    });
    // Leaving the canvas releases cached bitmaps (phase5); see
    // releaseFxCaches. Undo/load paths create fresh objects, and a
    // re-added object rebuilds on next render.
    obj.on('removed', () => releaseFxCaches(obj));
  }
  const renderFx = function (ctx) {
    healObjGradients(this);
    syncClippingMask(this);
    const stack = (this.extension && this.extension.effectStack) || [];
    const active = stack.filter(isActiveEffect);
    const adj = this.extension && this.extension.adjustment;
    if (adj && !this.__fxGuard) {
      // Adjustment layer: snapshot everything drawn below, redraw it with
      // brightness/contrast/saturation filter; layers above draw after.
      // The filter runs on an offscreen canvas and the result is copied back
      // 1:1 in device pixels: `ctx.filter` + globalCompositeOperation 'copy'
      // on the live context was off by the retina scale (R-26).
      const srcCanvas = ctx.canvas;
      if (srcCanvas && srcCanvas.width && adj.scope === 'one' && this.canvas) {
        // Only the layer directly below: erase its alpha from the snapshot,
        // then paint its filtered rendering back (opaque layers exact).
        const objs = this.canvas.getObjects();
        const below = objs[objs.indexOf(this) - 1];
        if (below && below.id !== 'workspace' && !(below.extension && below.extension.adjustment)) {
          const snap = acquirePooledCanvas(srcCanvas.width, srcCanvas.height);
          const alone = acquirePooledCanvas(srcCanvas.width, srcCanvas.height);
          const filtered = acquirePooledCanvas(srcCanvas.width, srcCanvas.height);
          try {
            snap.getContext('2d').drawImage(srcCanvas, 0, 0);
            const ax = alone.getContext('2d');
            const m = ctx.getTransform ? ctx.getTransform() : null;
            if (m) ax.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
            below.__fxGuard = true;
            try {
              below.render(ax);
            } finally {
              below.__fxGuard = false;
            }
            const fx2 = filtered.getContext('2d');
            fx2.filter = `brightness(${Math.max(
              0,
              1 + (adj.brightness || 0) / 100
            )}) contrast(${Math.max(0, 1 + (adj.contrast || 0) / 100)}) saturate(${Math.max(
              0,
              1 + (adj.saturation || 0) / 100
            )})`;
            fx2.drawImage(alone, 0, 0);
            const sx2 = snap.getContext('2d');
            sx2.globalCompositeOperation = 'destination-out';
            sx2.drawImage(alone, 0, 0);
            sx2.globalCompositeOperation = 'source-over';
            sx2.drawImage(filtered, 0, 0);
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = 'copy';
            ctx.drawImage(snap, 0, 0);
            ctx.restore();
          } finally {
            releasePooledCanvas(snap);
            releasePooledCanvas(alone);
            releasePooledCanvas(filtered);
          }
          return;
        }
      }
      if (srcCanvas && srcCanvas.width) {
        const snap = acquirePooledCanvas(srcCanvas.width, srcCanvas.height);
        const out = acquirePooledCanvas(srcCanvas.width, srcCanvas.height);
        try {
          snap.getContext('2d').drawImage(srcCanvas, 0, 0);
          const ox = out.getContext('2d');
          ox.filter = `brightness(${Math.max(
            0,
            1 + (adj.brightness || 0) / 100
          )}) contrast(${Math.max(0, 1 + (adj.contrast || 0) / 100)}) saturate(${Math.max(
            0,
            1 + (adj.saturation || 0) / 100
          )})`;
          ox.drawImage(snap, 0, 0);
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = 'copy';
          ctx.drawImage(out, 0, 0);
          ctx.restore();
        } finally {
          releasePooledCanvas(snap);
          releasePooledCanvas(out);
        }
      }
      return;
    }
    const maskOn = !!(
      this.extension &&
      this.extension.layerMask &&
      this.extension.layerMask.enabled &&
      ((this.extension.layerMask.brush && this.extension.layerMask.brush.length) ||
        this.extension.layerMask.invert)
    );
    const filterOn = !!(
      this.extension &&
      this.extension.filters &&
      Object.values(this.extension.filters).some((v) => typeof v === 'number' && v > 0)
    );
    const warpOn = !!warpOf(this);
    const edgeOn = active.some((e) => e.type === 'edgeFx');
    const faceOn =
      Math.max(
        50,
        Math.min(300, fin(this.extension && this.extension.faceBrightness, 100) || 100)
      ) !== 100;
    const adjSt = fxAdjustState(this);
    if (
      (!active.length && !maskOn && !filterOn && !warpOn && !faceOn && !adjSt.active) ||
      this.__fxGuard
    ) {
      orig(ctx);
      return;
    }
    const key = fxCacheKey(this, active);
    const geom = fxGeomKey(this);
    // A failed build (oversized silhouette, throw) must not retry the whole
    // silhouette every frame; only a key/geom change re-arms it.
    if (this.__fxBrokenKey === key + '|' + geom) {
      orig(ctx);
      return;
    }
    const transforming = fxTransforming(this);
    const m0 = ctx.getTransform ? ctx.getTransform() : null;
    const ctxScale0 = m0 ? Math.hypot(m0.a, m0.b) : 1;
    const objBlend = !!(
      this.globalCompositeOperation && this.globalCompositeOperation !== 'source-over'
    );
    // Bucket selection (opt-I2): editing/dragging always uses the 1x
    // bucket (stretched mid-gesture, rebuilt sharp on modified). A static
    // ctxScale > 1.05 (export multiplier, zoomed view) lazily builds the
    // 2x composite bucket. A stack whose per-effect blend modes cannot be
    // represented by one composite (no forced-composite feature) stays on
    // the 1x layered path so blends against the backdrop stay exact.
    // Resolution buckets (2026-12-23 sharpness+perf): dragging/scrubbing/
    // text-editing renders from the 1x bucket (scrub: 0.5x preview);
    // settled editing upgrades to 2x, zoom/export follow the effective
    // scale in half steps up to 4x so the bitmap is recomputed at (near)
    // the target resolution instead of stretched (export mult 3.41 used
    // to stretch the old 2x bucket 1.7x). A key that changed within the
    // last 250ms stays on 1x and schedules one upgrade render, so
    // continuous parameter scrubbing never builds hi-res per frame.
    const nowMs = Date.now();
    if (this.__fxLastKey !== key) {
      this.__fxLastKey = key;
      this.__fxKeyAt = nowMs;
    }
    const scrubbing = !!this.__fxScrubbing;
    const settled = !transforming && !this.isEditing && !scrubbing;
    const keyFresh = nowMs - (this.__fxKeyAt || 0) < 250;
    let wantScale = 1;
    if (scrubbing) wantScale = 0.5;
    else if (settled && !keyFresh) {
      wantScale = Math.min(4, Math.max(2, Math.ceil(ctxScale0 * 2) / 2));
      // Pixel budget: composite + retained layers must stay bounded;
      // step the bucket down until the estimate fits ~16.7MP.
      const estW = (this.width || 0) * Math.abs(this.scaleX || 1);
      const estH = (this.height || 0) * Math.abs(this.scaleY || 1);
      while (wantScale > 1 && estW * estH * wantScale * wantScale > 16777216) {
        wantScale = Math.max(1, wantScale - 0.5);
      }
    } else if (settled && keyFresh && !this.__fxUpgradeTimer) {
      const self = this;
      this.__fxUpgradeTimer = setTimeout(() => {
        self.__fxUpgradeTimer = null;
        if (self.canvas) self.canvas.requestRenderAll();
      }, 280);
    }
    let cache = null;
    if (wantScale !== 1) {
      cache = this.__fxCache2;
      if (!cache || cache.key !== key || cache.geom !== geom || cache.renderScale !== wantScale) {
        // A key change invalidates the other bucket too; drop it now
        // instead of retaining a stale bitmap until the next zoom change.
        // (Before assigning __fxCache2: the __fxCache setter clears it.)
        if (this.__fxCache && this.__fxCache.key !== key) this.__fxCache = null;
        cache = buildFxCache(this, active, wantScale);
        this.__fxCache2 = cache;
      }
      // Hi-res build impossible (silhouette over the 8192 cap) or nothing
      // drawable in it: fall back to the 1x bucket, never plain render.
      if (!cache || (!cache.composite && !(cache.layers && cache.layers.length))) cache = null;
    }
    if (!cache) {
      cache = this.__fxCache;
      if (!cache || cache.key !== key || (cache.geom !== geom && !transforming)) {
        cache = buildFxCache(this, active);
        this.__fxCache = cache;
        if (this.__fxCache2 && this.__fxCache2.key !== key) this.__fxCache2 = null;
      }
    }
    if (!cache) {
      this.__fxBrokenKey = key + '|' + geom;
      orig(ctx);
      return;
    }
    const center = this.getCenterPoint
      ? this.getCenterPoint()
      : {
          x: this.left + (this.width * this.scaleX) / 2,
          y: this.top + (this.height * this.scaleY) / 2,
        };
    // Zoomed-in / export rendering without a hi-res bucket (blend-mode
    // stacks, text editing): keep the fill vector-sharp via orig() and
    // draw cached 1x effect layers only. Normal editing zoom and the 2x
    // bucket use the single-drawImage composite.
    const ctxScale = ctxScale0;
    // While text is being edited the cursor/selection are painted by the
    // plain render only; the composite bitmap would swallow them and the
    // title looks frozen/black-edited (2026-12-22). Layered path instead
    // (mask/filter/layer-blend are temporarily off while editing, by design).
    // Otherwise mask, filters and layer blend exist ONLY in the composite
    // bitmap: the layered path (zoomed in, legacy stroke/shadow) used to
    // drop them silently, so they force the composite at any zoom. Legacy
    // stroke/shadow ride inside the composite fill bitmap (buildFxCache).
    const useComposite =
      cache.composite &&
      !this.isEditing &&
      (cache.renderScale !== 1 ||
        maskOn ||
        filterOn ||
        warpOn ||
        edgeOn ||
        faceOn ||
        objBlend ||
        adjSt.active ||
        (!this.stroke && !this.shadow && (transforming || ctxScale <= 1.05)));
    ctx.save();
    ctx.globalAlpha = this.opacity ?? 1;
    if (this.group && !this.group._transformDone && this.group.calcTransformMatrix) {
      ctx.transform(...this.group.calcTransformMatrix());
    }
    ctx.translate(center.x, center.y);
    const dAngle = ((this.angle || 0) - cache.angle) * (Math.PI / 180);
    if (dAngle) ctx.rotate(dAngle);
    const sx = ((this.scaleX || 1) / cache.scaleX) * (!!this.flipX === cache.flipX ? 1 : -1);
    const sy = ((this.scaleY || 1) / cache.scaleY) * (!!this.flipY === cache.flipY ? 1 : -1);
    if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
    if (useComposite) {
      // Layer blend: the whole composite blends against the backdrop, the
      // same GCO fabric's own render would have set for the fill alone.
      ctx.globalCompositeOperation = this.globalCompositeOperation || 'source-over';
      const compW = cache.compW || cache.srcW + cache.pad * 2;
      const compH = cache.compH || cache.srcH + cache.pad * 2;
      ctx.drawImage(cache.composite, -compW / 2, -compH / 2, compW, compH);
      ctx.restore();
      return;
    }
    const drawCached = (above) => {
      cache.layers
        .filter((l) => l.above === above)
        .forEach((l) => {
          ctx.save();
          ctx.globalAlpha = (this.opacity ?? 1) * l.opacity;
          ctx.globalCompositeOperation = l.blendMode;
          ctx.drawImage(
            l.canvas,
            -cache.srcW / 2 - l.pad,
            -cache.srcH / 2 - l.pad,
            l.canvas.width / (cache.renderScale || 1),
            l.canvas.height / (cache.renderScale || 1)
          );
          ctx.restore();
        });
    };
    drawCached(false);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = (this.extension && this.extension.fillOpacity) ?? 1;
    orig(ctx);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = this.opacity ?? 1;
    if (this.group && !this.group._transformDone && this.group.calcTransformMatrix) {
      ctx.transform(...this.group.calcTransformMatrix());
    }
    ctx.translate(center.x, center.y);
    if (dAngle) ctx.rotate(dAngle);
    if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
    drawCached(true);
    ctx.restore();
  };
  // Never throw into fabric (see safeColor note): a throw here leaves the
  // live ctx transformed, and every following frame compounds that transform
  // into the checkerboard fan. On any failure restore the ctx exactly as it
  // arrived, drop the cache, remember the failing key so we do not retry (and
  // re-throw) every frame, and fall back to the plain object render.
  obj.render = function (ctx) {
    // Restore fabric's own visible semantics (fabric Object.render starts
    // with if (!this.visible) return): the effect composite path below
    // drew hidden objects anyway, leaking export-hidden guides/placeholders
    // and eye-hidden effect layers into exports and the canvas (Q9).
    if (!this.visible) return;
    // Serialised-JSON leftovers that fabric's own render throws on:
    // a plain-object clipPath/path (shouldCache/render missing) or a plain
    // pattern fill whose source is not a live image/canvas. Drop them
    // before any drawing so orig() cannot throw mid-transform.
    if (this.clipPath && typeof this.clipPath.shouldCache !== 'function') {
      this.clipPath = undefined;
    }
    // (fabric.Path.path is its command array -- only text-on-a-path has a
    // live Path object here, and only that can arrive as a plain object.)
    if (this.path && !Array.isArray(this.path) && typeof this.path.render !== 'function') {
      this.path = undefined;
    }
    ['fill', 'stroke'].forEach((k) => {
      const v = this[k];
      if (
        v &&
        typeof v === 'object' &&
        !v.toLive &&
        v.source &&
        typeof v.source === 'object' &&
        !(typeof HTMLCanvasElement !== 'undefined' && v.source instanceof HTMLCanvasElement) &&
        !(typeof HTMLImageElement !== 'undefined' && v.source instanceof HTMLImageElement) &&
        !v.source.getContext
      ) {
        this[k] = safeColor(v.color);
      }
    });
    const m = ctx && ctx.getTransform ? ctx.getTransform() : null;
    const alpha = ctx ? ctx.globalAlpha : 1;
    const comp = ctx ? ctx.globalCompositeOperation : 'source-over';
    const filt = ctx ? ctx.filter : 'none';
    const restoreCtx = () => {
      if (!ctx) return;
      try {
        if (m && ctx.setTransform) ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
        ctx.globalAlpha = alpha;
        ctx.globalCompositeOperation = comp;
        if ('filter' in ctx) ctx.filter = filt || 'none';
      } catch (e) {
        void e;
      }
    };
    try {
      renderFx.call(this, ctx);
    } catch (err) {
      restoreCtx();
      this.__fxCache = null;
      try {
        const stack = (this.extension && this.extension.effectStack) || [];
        const active = stack.filter(isActiveEffect);
        this.__fxBrokenKey = fxCacheKey(this, active) + '|' + fxGeomKey(this);
      } catch (e) {
        void e;
      }
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[kuaitu fx] effect render failed, plain render fallback', err);
      }
      try {
        orig(ctx);
      } catch (e2) {
        // Even the plain render is broken: orig() saved the ctx before
        // transforming and never restored it, so pop that one save to keep
        // fabric's save/restore stack balanced, then restore the transform.
        // Without the pop, group/canvas restores land one level short and
        // the transform compounds into the fan on the next frame.
        try {
          if (ctx && ctx.restore) ctx.restore();
        } catch (e3) {
          void e3;
        }
        restoreCtx();
        void e2;
      }
    }
  };
}
// Install the effect renderer on every object that enters the canvas, so
// objects rebuilt by loadFromJSON (undo / redo / JSON load / autosave restore)
// and by copy-paste render their stack again (R-09). Only objects that already
// carry `extension` are installed: a plain new shape has nothing to render and
// must not get an effectStack grafted on. No fabric prototype is touched.
// Idempotent per canvas: a canvas gets exactly one 'object:added' listener,
// which also keeps Vite HMR re-runs from stacking duplicates.
export function attachEffectAutoInstall(canvas) {
  if (!canvas || canvas.__fxAutoInstall) return;
  canvas.__fxAutoInstall = true;
  const installTree = (obj) => {
    if (!obj) return;
    installEffectRenderer(obj);
    if (obj.getObjects) obj.getObjects().forEach(installTree);
  };
  canvas.getObjects().forEach(installTree);
  canvas.on('object:added', (opt) => {
    // A group is added as ONE object; its children never fire object:added.
    // Installing only the top level left restored/merged group children
    // unguarded and effect-less (black titles, fan on throw).
    try {
      installTree(opt && opt.target);
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[kuaitu fx] auto-install failed, object kept', e);
      }
    }
  });
  // Global fan killer: whatever threw last frame (any plugin, controls,
  // overlay), the live ctx must start this frame at the retina transform.
  // clearContext runs before before:render, so a polluted frame can leave
  // one frame of remnants; the next clear is exact again and the fan can
  // never compound.
  const resetCtx = (ctx) => {
    if (!ctx) return;
    try {
      const r =
        canvas.getRetinaScaling && canvas.enableRetinaScaling ? canvas.getRetinaScaling() : 1;
      if (ctx.setTransform) ctx.setTransform(r, 0, 0, r, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if ('filter' in ctx) ctx.filter = 'none';
      if ('shadowBlur' in ctx) ctx.shadowBlur = 0;
    } catch (e) {
      void e;
    }
  };
  canvas.on('before:render', () => {
    const syncTree = (objs) =>
      (objs || []).forEach((o) => {
        syncClippingMask(o);
        if (o.getObjects) syncTree(o.getObjects());
      });
    syncTree(canvas.getObjects());
    resetCtx(canvas.getContext && canvas.getContext());
    if (canvas.contextTop) resetCtx(canvas.contextTop);
  });
  // Last line of defence: renderAll itself never throws into event
  // handlers. On failure reset both contexts and schedule ONE clean frame.
  const origRenderAll = canvas.renderAll.bind(canvas);
  let recovering = false;
  canvas.renderAll = function () {
    try {
      return origRenderAll();
    } catch (err) {
      resetCtx(canvas.getContext && canvas.getContext());
      if (canvas.contextTop) resetCtx(canvas.contextTop);
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[kuaitu] render failed, ctx reset and one clean frame scheduled', err);
      }
      if (!recovering) {
        recovering = true;
        const raf =
          typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (fn) => setTimeout(fn, 16);
        raf(() => {
          recovering = false;
          try {
            origRenderAll();
          } catch (e) {
            void e;
            resetCtx(canvas.getContext && canvas.getContext());
            if (canvas.contextTop) resetCtx(canvas.contextTop);
          }
        });
      }
      return canvas;
    }
  };
}
// Strip transient group-text-edit state from a serialised canvas JSON and
// undo the hidden-original half of it. Autosave/history snapshots taken
// mid-edit used to persist the temp copy plus visible=false on the real
// child; after refresh the child stayed hidden forever and the temp copy
// became a permanent duplicate (2026-12-22). Returns true if it changed
// anything. Pure JSON in/out so load/getJson/autosave can all share it.
export function sanitizeCanvasJson(json) {
  if (!json || !Array.isArray(json.objects)) return false;
  let changed = false;
  // A poisoned autosave must never restore a fan-era viewport/clip/background:
  // those made the checkerboard fill the screen, the ruler sit mid-canvas
  // and content clip to a small offset rect (2026-12-22 screenshot).
  ['viewportTransform', 'clipPath', 'backgroundImage', 'overlayImage'].forEach((k) => {
    if (json[k] !== undefined) {
      delete json[k];
      changed = true;
    }
  });
  if (json.background !== undefined && typeof json.background !== 'string') {
    delete json.background;
    changed = true;
  }
  // Only the explicit temp marker identifies a temp copy. `groupCopyed` is
  // fabric's own serialisation flag for objects copied out of a group --
  // treating it as temp deleted legitimate layers on restore.
  const isTemp = (o) => !!(o && o.extension && o.extension.__tempGroupText);
  // Collect first, at every depth: a temp copy nested inside a group used
  // to survive (only its marker was stripped), becoming a permanent
  // duplicate, and its hidden original could sit in another subtree.
  const hiddenIds = new Set();
  const collect = (objs) =>
    (objs || []).forEach((o) => {
      if (!o) return;
      if (isTemp(o) && o.extension.__tempForId) hiddenIds.add(o.extension.__tempForId);
      if (o.objects) collect(o.objects);
    });
  collect(json.objects);
  const strip = (objs) =>
    (objs || [])
      .filter((o) => {
        if (isTemp(o)) {
          changed = true;
          return false;
        }
        return true;
      })
      .map((o) => {
        if (!o) return o;
        if (o.extension && o.extension.__tempForId !== undefined) {
          delete o.extension.__tempForId;
          changed = true;
        }
        if (o.extension && o.extension.__hiddenForTemp) {
          delete o.extension.__hiddenForTemp;
          if (o.visible === false) o.visible = true;
          changed = true;
        }
        // The hidden original only exists while its temp copy does; if the
        // temp was persisted, that child -- and only that child -- must come
        // back visible. Unhiding every hidden group child when the temp
        // carried no id resurrected layers the user had hidden on purpose.
        if (o.visible === false && hiddenIds.has(o.id)) {
          o.visible = true;
          changed = true;
        }
        if (o.objects) o.objects = strip(o.objects);
        return o;
      });
  json.objects = strip(json.objects);
  // Heal workspace + non-finite geometry recursively.
  const heal = (objs) =>
    (objs || []).forEach((o) => {
      if (!o) return;
      ['left', 'top', 'angle', 'skewX', 'skewY'].forEach((k) => {
        if (o[k] !== undefined && !Number.isFinite(o[k])) {
          o[k] = 0;
          changed = true;
        }
      });
      ['scaleX', 'scaleY'].forEach((k) => {
        if (o[k] !== undefined && (!Number.isFinite(o[k]) || o[k] === 0)) {
          o[k] = 1;
          changed = true;
        }
      });
      if (o.id === 'workspace') {
        o.left = 0;
        o.top = 0;
        o.scaleX = 1;
        o.scaleY = 1;
        o.angle = 0;
        o.selectable = false;
        o.hasControls = false;
        o.evented = false;
        // Pattern fill is recreated by WorkspacePlugin on import; a
        // serialised pattern dataURL can hang enliven and restore.
        if (o.fill && typeof o.fill === 'object') o.fill = '#ffffff';
        if (!Number.isFinite(o.width) || o.width <= 0) o.width = 900;
        if (!Number.isFinite(o.height) || o.height <= 0) o.height = 1200;
        changed = true;
      }
      if (o.objects) heal(o.objects);
    });
  heal(json.objects);
  return changed;
}
export function hasTransientEdit(canvas) {
  if (!canvas || !canvas.getObjects) return false;
  const walk = (o) =>
    !!(
      o &&
      (o.isEditing ||
        o.__groupTextTemp ||
        (o.extension && o.extension.__tempGroupText) ||
        (o.getObjects && o.getObjects().some(walk)))
    );
  return canvas.getObjects().some(walk);
}
