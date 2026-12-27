// Global adjust helpers (phase 3 C1): collect eligible photo/frame targets,
// analyze rendered pixels, compute converging unify deltas and apply them.
// Pure helpers plus one DOM sampling function; no Vue/fabric imports and no
// DOM access at module load so node tests can import it directly.
import { getAdjust, normalizeAdjust, setAdjust } from './adjust.js';
import { resolveElementKind } from './elementType.js';

const PLACEHOLDER_MARK = 'kuaitu-collage-placeholder';
const SAMPLE_EDGE = 128;
const SAMPLE_CENTER = 0.76;
const UNIFY_DAMP = 0.9;
const UNIFY_LIMIT = 70;
const UNIFY_SAT_OFFSET = 0.03;
const UNIFY_SAT_GAMMA = 0.85;

const clampInt100 = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round(n);
  return r < -100 ? -100 : r > 100 ? 100 : r;
};

const srcOf = (obj) => {
  if (!obj) return '';
  if (typeof obj.getSrc === 'function') {
    try {
      const s = obj.getSrc();
      if (typeof s === 'string') return s;
    } catch (e) {
      void e;
    }
  }
  if (typeof obj.src === 'string') return obj.src;
  const el = obj._element || obj._originalElement;
  return el && typeof el.src === 'string' ? el.src : '';
};

// Equivalent to collage/runtime.js isPlaceholderFrame: our generated SVG
// placeholder marker, or an image whose src is still empty while it carries
// the placeholder signature key. Real user SVGs must not be mistaken for it.
function isPlaceholderFrame(obj) {
  const src = srcOf(obj);
  if (src && src.includes(PLACEHOLDER_MARK)) return true;
  return !src && !!obj._phKey;
}

// Only real photos and frame images are global-adjust targets. Material,
// text/title, shapes, groups, adjustment layers and infrastructure never are.
function isEligibleTarget(obj, source) {
  if (!obj || typeof obj !== 'object' || obj === source) return false;
  if (source && source.id && obj.id === source.id) return false;
  if (obj.visible === false) return false;
  if (obj.id === 'workspace' || obj.id === 'global-vignette') return false;
  if (obj._collageControl) return false;
  if (/^(divider|skew)-/.test(String(obj.id || ''))) return false;
  if (obj.type === 'GuideLine' || obj.isGuideLine) return false;
  const kind = resolveElementKind(obj);
  if (kind !== 'image' && kind !== 'frame') return false;
  if (isPlaceholderFrame(obj)) return false;
  return true;
}

// mode='all': real images + real frames; mode='frames': real frames only.
// Input order is canvas z order, so the filtered result keeps z order.
export function collectAdjustTargets(objects, source, mode) {
  const list = Array.isArray(objects) ? objects : [];
  const framesOnly = mode === 'frames';
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const obj = list[i];
    if (!isEligibleTarget(obj, source)) continue;
    const kind = resolveElementKind(obj);
    if (kind === 'frame') out.push(obj);
    else if (!framesOnly && kind === 'image') out.push(obj);
  }
  return out;
}

// Alpha below 128 is ignored. Luminance uses Rec.709 weights on the channel
// means; rbRatio is meanR/max(meanB,1); saturation is the mean HSV S (0..1).
export function analyzeImageData(imageData) {
  if (!imageData || !imageData.data) return null;
  const data = imageData.data;
  const n = data.length;
  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumS = 0;
  for (let i = 0; i + 3 < n; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    sumR += r;
    sumG += g;
    sumB += b;
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const min = r < g ? (r < b ? r : b) : g < b ? g : b;
    sumS += max > 0 ? (max - min) / max : 0;
    count += 1;
  }
  if (!count) return null;
  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const luminance = 0.2126 * meanR + 0.7152 * meanG + 0.0722 * meanB;
  const rbRatio = meanR / Math.max(meanB, 1);
  const saturation = sumS / count;
  return { count, meanR, meanG, meanB, luminance, rbRatio, saturation };
}

const finitePositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

function statsLuminance(stats) {
  if (!stats || typeof stats !== 'object') return 0;
  if (finitePositive(stats.luminance)) return stats.luminance;
  const r = stats.meanR;
  const g = stats.meanG;
  const b = stats.meanB;
  if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0 ? lum : 0;
  }
  return 0;
}

function statsRbRatio(stats) {
  if (!stats || typeof stats !== 'object') return 0;
  if (finitePositive(stats.rbRatio)) return stats.rbRatio;
  const r = stats.meanR;
  const b = stats.meanB;
  if (Number.isFinite(r) && Number.isFinite(b)) {
    const ratio = r / Math.max(b, 1);
    return ratio > 0 ? ratio : 0;
  }
  return 0;
}

function statsSaturation(stats) {
  if (!stats || typeof stats !== 'object') return 0;
  const s = stats.saturation;
  return typeof s === 'number' && Number.isFinite(s) && s >= 0 ? s : 0;
}

function clampDelta(v) {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v);
  return r < -UNIFY_LIMIT ? -UNIFY_LIMIT : r > UNIFY_LIMIT ? UNIFY_LIMIT : r;
}

// Converging delta toward the base stats: because exposure/temp/saturation
// are ratios of the current rendered statistics, re-sampling after one pass
// shrinks the remaining gap and the next delta is much smaller.
// exposure ~ 100*log2(baseLum/targetLum), temp ~ 200*ln(baseRB/targetRB),
// saturation ~ 100*((baseSat+0.03)/(targetSat+0.03))^0.85-1. Each term gets
// 0.9 damping * strength/100 and is clamped to +-70. Invalid/zero stats -> 0.
export function computeUnifyDelta(baseStats, targetStats, strength) {
  const zero = { exposure: 0, temp: 0, saturation: 0 };
  if (!baseStats || !targetStats) return zero;
  const s = Number(strength);
  if (!Number.isFinite(s) || s <= 0) return zero;
  const k = (Math.min(100, s) / 100) * UNIFY_DAMP;

  const baseLum = statsLuminance(baseStats);
  const targetLum = statsLuminance(targetStats);
  const baseRb = statsRbRatio(baseStats);
  const targetRb = statsRbRatio(targetStats);
  // Invalid/zero luminance or red/blue ratio (e.g. pure black) cannot be
  // unified: return all zeros instead of a non-zero saturation-only delta.
  if (baseLum <= 0 || targetLum <= 0 || baseRb <= 0 || targetRb <= 0) {
    return zero;
  }

  const exposureRaw = 100 * Math.log2(baseLum / targetLum);
  const tempRaw = 200 * Math.log(baseRb / targetRb);

  const baseSat = statsSaturation(baseStats);
  const targetSat = statsSaturation(targetStats);
  const satRaw =
    100 *
    (Math.pow((baseSat + UNIFY_SAT_OFFSET) / (targetSat + UNIFY_SAT_OFFSET), UNIFY_SAT_GAMMA) - 1);

  return {
    exposure: clampDelta(exposureRaw * k),
    temp: clampDelta(tempRaw * k),
    saturation: clampDelta(satRaw * k),
  };
}

function sampleMultiplier(obj) {
  const sx = Number.isFinite(obj.scaleX) ? Math.abs(obj.scaleX) : 1;
  const sy = Number.isFinite(obj.scaleY) ? Math.abs(obj.scaleY) : 1;
  let w = Math.abs((Number(obj.width) || 0) * sx);
  let h = Math.abs((Number(obj.height) || 0) * sy);
  if (!(w > 0) || !(h > 0)) {
    w = Math.abs(Number(obj.width) || 0);
    h = Math.abs(Number(obj.height) || 0);
  }
  const longEdge = Math.max(w, h);
  if (!(longEdge > 0)) return 1;
  const m = SAMPLE_EDGE / longEdge;
  return m < 1 ? m : 1;
}

// Sample the object's current rendered pixels (including its existing adjust
// stack). toCanvasElement already applies clipPath for frame images. We take
// the center 76% to reduce vignette/stroke/glow edge pollution, never upscale
// (multiplier <= 1), and release the temporary canvas immediately.
export function sampleObjectStats(obj) {
  if (!obj || typeof obj.toCanvasElement !== 'function') return null;
  let el = null;
  try {
    const multiplier = sampleMultiplier(obj);
    el = obj.toCanvasElement({ multiplier });
    if (!el || !(el.width > 0) || !(el.height > 0)) return null;
    const ctx = typeof el.getContext === 'function' ? el.getContext('2d') : null;
    if (!ctx || typeof ctx.getImageData !== 'function') return null;
    const w = el.width | 0;
    const h = el.height | 0;
    const cw = Math.max(1, Math.floor(w * SAMPLE_CENTER));
    const ch = Math.max(1, Math.floor(h * SAMPLE_CENTER));
    const sx = Math.max(0, Math.floor((w - cw) / 2));
    const sy = Math.max(0, Math.floor((h - ch) / 2));
    const img = ctx.getImageData(sx, sy, cw, ch);
    return analyzeImageData(img);
  } catch (e) {
    return null;
  } finally {
    if (el) {
      try {
        el.width = 0;
        el.height = 0;
      } catch (e) {
        void e;
      }
    }
  }
}

// Copy all 13 adjust params from source to every target (even all-zero, so
// the edited flag is recorded). No history step: caller saves once.
export function applyAdjustToAll(canvas, source, mode) {
  if (!canvas || !source || typeof canvas.getObjects !== 'function') return 0;
  const targets = collectAdjustTargets(canvas.getObjects(), source, mode);
  if (!targets.length) return 0;
  const params = normalizeAdjust(getAdjust(source));
  for (let i = 0; i < targets.length; i += 1) {
    setAdjust(targets[i], { ...params });
  }
  return targets.length;
}

// Unify every eligible target (mode='all') toward the source's current
// rendered look. Only exposure/temp/saturation are added onto each target's
// existing adjust; other params stay untouched and the source is unchanged.
// Sample failures skip the target; strength=0 records stats but changes
// nothing. No history step: caller saves once.
export function unifyAdjustToSource(canvas, source, strength) {
  if (!canvas || !source || typeof canvas.getObjects !== 'function') {
    return { total: 0, changed: 0, skipped: 0, deltas: [] };
  }
  const targets = collectAdjustTargets(canvas.getObjects(), source, 'all');
  const base = sampleObjectStats(source);
  if (!base) {
    return { total: 0, changed: 0, skipped: targets.length, deltas: [] };
  }
  const deltas = [];
  let changed = 0;
  let skipped = 0;
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i];
    const stats = sampleObjectStats(target);
    if (!stats) {
      skipped += 1;
      continue;
    }
    const delta = computeUnifyDelta(base, stats, strength);
    const nonzero = delta.exposure !== 0 || delta.temp !== 0 || delta.saturation !== 0;
    if (nonzero) {
      const cur = getAdjust(target);
      setAdjust(target, {
        exposure: clampInt100(cur.exposure + delta.exposure),
        temp: clampInt100(cur.temp + delta.temp),
        saturation: clampInt100(cur.saturation + delta.saturation),
      });
      changed += 1;
    }
    deltas.push({ id: target.id || null, ...delta });
  }
  return { total: targets.length, changed, skipped, deltas };
}
