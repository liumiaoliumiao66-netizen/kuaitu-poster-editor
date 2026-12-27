// Pure adjustment model + pixel pipeline (phase 3a). No Vue/fabric/DOM
// imports so it can be unit-tested directly in node.
export const ADJUST_KEYS = Object.freeze([
  'exposure',
  'brightness',
  'contrast',
  'highlights',
  'shadows',
  'saturation',
  'vibrance',
  'temp',
  'tint',
  'clarity',
  'sharpness',
  'vignette',
  'fade',
]);

export const ADJUST_DEFAULTS = Object.freeze(
  ADJUST_KEYS.reduce((acc, k) => {
    acc[k] = 0;
    return acc;
  }, {})
);

const clampInt = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round(n);
  return r < -100 ? -100 : r > 100 ? 100 : r;
};

export function normalizeAdjust(raw) {
  const out = {};
  const src = raw && typeof raw === 'object' ? raw : null;
  for (let i = 0; i < ADJUST_KEYS.length; i += 1) {
    const k = ADJUST_KEYS[i];
    out[k] = src ? clampInt(src[k]) : 0;
  }
  return out;
}

export function isAdjustDefault(adj) {
  const n = normalizeAdjust(adj);
  for (let i = 0; i < ADJUST_KEYS.length; i += 1) {
    if (n[ADJUST_KEYS[i]] !== 0) return false;
  }
  return true;
}

export function hasAdjust(obj) {
  const ext = obj && obj.extension;
  return !!(ext && typeof ext === 'object' && ext.adjust && typeof ext.adjust === 'object');
}

export function getAdjust(obj) {
  const ext = obj && obj.extension;
  if (ext && typeof ext === 'object' && ext.adjust && typeof ext.adjust === 'object') {
    return normalizeAdjust(ext.adjust);
  }
  const flt =
    ext && typeof ext === 'object' && ext.filters && typeof ext.filters === 'object'
      ? ext.filters
      : null;
  const out = normalizeAdjust(null);
  if (flt) {
    if (typeof flt.vignette === 'number' && Number.isFinite(flt.vignette)) {
      out.vignette = clampInt(flt.vignette);
    }
    if (typeof flt.sharpness === 'number' && Number.isFinite(flt.sharpness)) {
      out.sharpness = clampInt(flt.sharpness);
    }
  }
  return out;
}

const dropLegacyKeys = (filters) => {
  if (!filters || typeof filters !== 'object') return { changed: false, value: filters };
  if (!('vignette' in filters) && !('sharpness' in filters)) {
    return { changed: false, value: filters };
  }
  const next = { ...filters };
  delete next.vignette;
  delete next.sharpness;
  return { changed: true, value: Object.keys(next).length ? next : undefined };
};

const invalidate = (obj) => {
  obj.__fxCache = null;
  obj.__fxCache2 = null;
  obj.__fxBrokenKey = null;
  obj.dirty = true;
};

export function setAdjust(obj, partial) {
  if (!obj || typeof obj !== 'object') return normalizeAdjust(partial);
  const hadExt = obj.extension && typeof obj.extension === 'object' ? obj.extension : {};
  const ext = { ...hadExt };
  const hadAdjust = ext.adjust && typeof ext.adjust === 'object';
  let base;
  if (hadAdjust) {
    base = normalizeAdjust(ext.adjust);
  } else {
    const flt = ext.filters && typeof ext.filters === 'object' ? ext.filters : null;
    base = normalizeAdjust({
      vignette: flt && typeof flt.vignette === 'number' ? flt.vignette : 0,
      sharpness: flt && typeof flt.sharpness === 'number' ? flt.sharpness : 0,
    });
    if (flt) {
      const dropped = dropLegacyKeys(flt);
      if (dropped.changed) {
        if (dropped.value) ext.filters = dropped.value;
        else delete ext.filters;
      }
    }
  }
  const src = partial && typeof partial === 'object' ? partial : {};
  const merged = {};
  for (let i = 0; i < ADJUST_KEYS.length; i += 1) {
    const k = ADJUST_KEYS[i];
    merged[k] = src[k] !== undefined ? src[k] : base[k];
  }
  const next = normalizeAdjust(merged);
  ext.adjust = next;
  obj.extension = ext;
  invalidate(obj);
  return next;
}

export function resetAdjust(obj) {
  if (!obj || typeof obj !== 'object') return normalizeAdjust(null);
  const hadExt = obj.extension && typeof obj.extension === 'object' ? obj.extension : {};
  const ext = { ...hadExt };
  if (ext.filters && typeof ext.filters === 'object') {
    const dropped = dropLegacyKeys(ext.filters);
    if (dropped.changed) {
      if (dropped.value) ext.filters = dropped.value;
      else delete ext.filters;
    }
  }
  const next = normalizeAdjust(null);
  ext.adjust = next;
  obj.extension = ext;
  invalidate(obj);
  return next;
}

// Shared edited-image decision for the downloadMaterial original-bytes
// shortcut. Any extension.adjust object (even all zero) means rendered
// pixels no longer equal the source bytes. Pure so offline tests can import.
export function isEditedExtension(ext, obj) {
  const e = ext && typeof ext === 'object' ? ext : {};
  const o = obj || {};
  if (e.adjust && typeof e.adjust === 'object') return true;
  const stack = Array.isArray(e.effectStack) ? e.effectStack : [];
  if (stack.some((it) => it && it.enabled !== false)) return true;
  if (Array.isArray(o.filters) && o.filters.length) return true;
  if (e.layerMask || e.adjustment || e.smartObject) return true;
  if (o.clipPath) return true;
  if (o.cropX || o.cropY) return true;
  const natW = o._originalElement?.naturalWidth || o.width;
  const natH = o._originalElement?.naturalHeight || o.height;
  if (o.width && natW && Math.abs(o.width - natW) > 0.5) return true;
  if (o.height && natH && Math.abs(o.height - natH) > 0.5) return true;
  if (o.shadow || o.stroke) return true;
  if (o.opacity !== undefined && o.opacity < 1) return true;
  if (o.flipX || o.flipY) return true;
  if (o.angle && Math.abs(o.angle % 360) > 0.01) return true;
  const extraKeys = Object.keys(e).filter(
    (k) => !['elementKind', 'effectStack', 'fillOpacity', 'scaleEffects', 'fxBaseScale'].includes(k)
  );
  if (extraKeys.length) return true;
  return false;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function applyDetailPass(data, w, h, radius, strength, tmpP, tmpA, out) {
  if (!strength) return;
  const n = w * h;
  // Horizontal alpha-weighted box mean of luminance (premultiplied by alpha).
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let sumP = 0;
    let sumA = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const xx = k < 0 ? 0 : k >= w ? w - 1 : k;
      const idx = (row + xx) * 4;
      const a = data[idx + 3];
      if (a) {
        const lum = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
        sumP += Math.round((lum * a) / 255);
        sumA += a;
      }
    }
    for (let x = 0; x < w; x += 1) {
      tmpP[row + x] = sumP;
      tmpA[row + x] = sumA;
      const xOut = x - radius;
      const xIn = x + radius + 1;
      const xxOut = xOut < 0 ? 0 : xOut >= w ? w - 1 : xOut;
      const xxIn = xIn >= w ? w - 1 : xIn;
      if (xxOut !== xxIn) {
        const oIdx = (row + xxOut) * 4;
        const iIdx = (row + xxIn) * 4;
        const aO = data[oIdx + 3];
        if (aO) {
          const lO = 0.2126 * data[oIdx] + 0.7152 * data[oIdx + 1] + 0.0722 * data[oIdx + 2];
          sumP -= Math.round((lO * aO) / 255);
          sumA -= aO;
        }
        const aI = data[iIdx + 3];
        if (aI) {
          const lI = 0.2126 * data[iIdx] + 0.7152 * data[iIdx + 1] + 0.0722 * data[iIdx + 2];
          sumP += Math.round((lI * aI) / 255);
          sumA += aI;
        }
      }
    }
  }
  // Vertical box mean; ratio of premultiplied mean to alpha mean = weighted
  // luminance. All-transparent window falls back to the pixel's own lum.
  const colP = new Int32Array(w);
  const colA = new Int32Array(w);
  for (let k = -radius; k <= radius; k += 1) {
    const yy = k < 0 ? 0 : k >= h ? h - 1 : k;
    const row = yy * w;
    for (let x = 0; x < w; x += 1) {
      colP[x] += tmpP[row + x];
      colA[x] += tmpA[row + x];
    }
  }
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const idx = row + x;
      if (colA[x] > 0) {
        out[idx] = clamp01(Math.round((colP[x] / colA[x]) * 255) / 255) * 255;
      } else {
        const di = idx * 4;
        const lum = 0.2126 * data[di] + 0.7152 * data[di + 1] + 0.0722 * data[di + 2];
        out[idx] = Math.round(lum);
      }
    }
    const yOut = y - radius;
    const yIn = y + radius + 1;
    const yyOut = yOut < 0 ? 0 : yOut >= h ? h - 1 : yOut;
    const yyIn = yIn >= h ? h - 1 : yIn;
    if (yyOut !== yyIn) {
      const oRow = yyOut * w;
      const iRow = yyIn * w;
      for (let x = 0; x < w; x += 1) {
        colP[x] += tmpP[iRow + x] - tmpP[oRow + x];
        colA[x] += tmpA[iRow + x] - tmpA[oRow + x];
      }
    }
  }
  // Add luminance delta to RGB, scaled by pixel alpha (alpha untouched).
  for (let i = 0; i < n; i += 1) {
    const di = i * 4;
    const a = data[di + 3];
    if (!a) continue;
    const lum = 0.2126 * data[di] + 0.7152 * data[di + 1] + 0.0722 * data[di + 2];
    const blur = out[i];
    if (Math.abs(lum - blur) <= 1) continue;
    const delta = (lum - blur) * strength * (a / 255);
    if (!delta) continue;
    data[di] = data[di] + delta;
    data[di + 1] = data[di + 1] + delta;
    data[di + 2] = data[di + 2] + delta;
  }
}

export function applyAdjustImageData(imageData, params) {
  if (!imageData || !imageData.data) return imageData;
  const data = imageData.data;
  const w = imageData.width | 0;
  const h = imageData.height | 0;
  if (!(w > 0) || !(h > 0)) return imageData;
  const p = normalizeAdjust(params);
  const hasTempTint = p.temp !== 0 || p.tint !== 0;
  const hasExposure = p.exposure !== 0;
  const hasBrightness = p.brightness !== 0;
  const hasShadowHigh = p.shadows !== 0 || p.highlights !== 0;
  const hasContrast = p.contrast !== 0;
  const hasSaturation = p.saturation !== 0;
  const hasVibrance = p.vibrance !== 0;
  const hasFade = p.fade !== 0;
  const hasColor =
    hasTempTint ||
    hasExposure ||
    hasBrightness ||
    hasShadowHigh ||
    hasContrast ||
    hasSaturation ||
    hasVibrance ||
    hasFade;
  const hasDetail = p.clarity !== 0 || p.sharpness !== 0;
  if (!hasColor && !hasDetail) return imageData;

  if (hasColor) {
    const rGain = (1 + 0.0025 * p.temp) * (1 + 0.0008 * p.tint);
    const gGain = (1 + 0.0005 * p.temp) * (1 - 0.0022 * p.tint);
    const bGain = (1 - 0.0025 * p.temp) * (1 + 0.0008 * p.tint);
    const expF = Math.pow(2, p.exposure / 100);
    const brOff = (p.brightness / 100) * 0.25;
    const kS = (p.shadows / 100) * 0.35;
    const kH = (p.highlights / 100) * 0.35;
    const contrastF = p.contrast >= 0 ? 1 + (p.contrast / 100) * 1.5 : 1 + (p.contrast / 100) * 0.7;
    const satF = 1 + p.saturation / 100;
    const vibK = p.vibrance / 100;
    const fadeF = p.fade / 100;
    const fadeOff = fadeF * 0.18;
    const fadeSlope = 1 - fadeF * 0.35;
    const fadeDen = 1 + fadeF * 0.1;
    const fadeAdd = fadeF * 0.1;
    const n = w * h;
    for (let i = 0; i < n; i += 1) {
      const di = i * 4;
      if (data[di + 3] === 0) continue;
      let r = data[di] / 255;
      let g = data[di + 1] / 255;
      let b = data[di + 2] / 255;
      if (hasTempTint) {
        r = clamp01(r * rGain);
        g = clamp01(g * gGain);
        b = clamp01(b * bGain);
      }
      if (hasExposure) {
        r = clamp01(r * expF);
        g = clamp01(g * expF);
        b = clamp01(b * expF);
      }
      if (hasBrightness) {
        r = clamp01(r + brOff);
        g = clamp01(g + brOff);
        b = clamp01(b + brOff);
      }
      if (hasShadowHigh) {
        const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (p.shadows !== 0) {
          const wS = (1 - L) * (1 - L);
          if (kS >= 0) {
            const aS = kS * wS;
            r += aS * (1 - r);
            g += aS * (1 - g);
            b += aS * (1 - b);
          } else {
            const fS = 1 + kS * wS;
            r *= fS;
            g *= fS;
            b *= fS;
          }
        }
        if (p.highlights !== 0) {
          const wH = L * L;
          if (kH >= 0) {
            const aH = kH * wH;
            r += aH * (1 - r);
            g += aH * (1 - g);
            b += aH * (1 - b);
          } else {
            const fH = 1 + kH * wH;
            r *= fH;
            g *= fH;
            b *= fH;
          }
        }
        r = clamp01(r);
        g = clamp01(g);
        b = clamp01(b);
      }
      if (hasContrast) {
        r = clamp01((r - 0.5) * contrastF + 0.5);
        g = clamp01((g - 0.5) * contrastF + 0.5);
        b = clamp01((b - 0.5) * contrastF + 0.5);
      }
      if (hasSaturation) {
        const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = clamp01(L + (r - L) * satF);
        g = clamp01(L + (g - L) * satF);
        b = clamp01(L + (b - L) * satF);
      }
      if (hasVibrance) {
        const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const max = r > g ? (r > b ? r : b) : g > b ? g : b;
        const min = r < g ? (r < b ? r : b) : g < b ? g : b;
        const sat = max > 0 ? (max - min) / max : 0;
        const fV = 1 + vibK * (1 - sat);
        r = clamp01(L + (r - L) * fV);
        g = clamp01(L + (g - L) * fV);
        b = clamp01(L + (b - L) * fV);
      }
      if (hasFade) {
        if (fadeF > 0) {
          r = clamp01(r * fadeSlope + fadeOff);
          g = clamp01(g * fadeSlope + fadeOff);
          b = clamp01(b * fadeSlope + fadeOff);
        } else {
          r = clamp01((r + fadeAdd) / fadeDen);
          g = clamp01((g + fadeAdd) / fadeDen);
          b = clamp01((b + fadeAdd) / fadeDen);
        }
      }
      data[di] = r * 255;
      data[di + 1] = g * 255;
      data[di + 2] = b * 255;
    }
  }

  if (hasDetail) {
    const n = w * h;
    const tmpP = new Uint16Array(n);
    const tmpA = new Uint16Array(n);
    const out = new Uint8Array(n);
    if (p.clarity !== 0) {
      const rc = Math.max(2, Math.min(64, Math.round(Math.min(w, h) * 0.015)));
      applyDetailPass(data, w, h, rc, (p.clarity / 100) * 0.8, tmpP, tmpA, out);
    }
    if (p.sharpness !== 0) {
      const rs = Math.max(1, Math.min(4, Math.round(Math.min(w, h) / 800)));
      applyDetailPass(data, w, h, rs, (p.sharpness / 100) * 1.2, tmpP, tmpA, out);
    }
  }
  return imageData;
}

export const ADJUST_PRESETS = Object.freeze([
  Object.freeze({
    name: '统一冷暖',
    params: Object.freeze({
      temp: 12,
      tint: 2,
      exposure: 5,
      contrast: 8,
      highlights: -10,
      shadows: 12,
      saturation: 8,
      vibrance: 15,
    }),
  }),
  Object.freeze({
    name: '电影青橙',
    params: Object.freeze({
      temp: 18,
      tint: -8,
      contrast: 28,
      highlights: -18,
      shadows: -12,
      saturation: 18,
      vibrance: 22,
      clarity: 15,
      vignette: 25,
      fade: 12,
    }),
  }),
  Object.freeze({
    name: '奶油柔光',
    params: Object.freeze({
      exposure: 14,
      brightness: 10,
      contrast: -22,
      highlights: -25,
      shadows: 28,
      saturation: -8,
      vibrance: 10,
      temp: 14,
      clarity: -18,
      sharpness: -10,
      fade: 28,
    }),
  }),
  Object.freeze({
    name: '高对比冲击',
    params: Object.freeze({
      exposure: 6,
      contrast: 42,
      highlights: 18,
      shadows: -28,
      saturation: 26,
      vibrance: 20,
      clarity: 34,
      sharpness: 28,
      vignette: 18,
    }),
  }),
  Object.freeze({
    name: '复古胶片',
    params: Object.freeze({
      temp: 20,
      tint: 8,
      contrast: -12,
      highlights: -20,
      shadows: 18,
      saturation: -26,
      clarity: -8,
      vignette: 32,
      fade: 42,
    }),
  }),
  Object.freeze({
    name: '清透人像',
    params: Object.freeze({
      exposure: 12,
      brightness: 8,
      contrast: -10,
      highlights: -16,
      shadows: 22,
      saturation: -6,
      vibrance: 18,
      temp: -6,
      tint: 4,
      clarity: -14,
      sharpness: 12,
    }),
  }),
  Object.freeze({
    name: '暗角氛围',
    params: Object.freeze({
      exposure: -8,
      contrast: 18,
      shadows: -18,
      saturation: 10,
      clarity: 12,
      vignette: 58,
    }),
  }),
  Object.freeze({
    name: '黑白',
    params: Object.freeze({
      contrast: 24,
      highlights: 8,
      shadows: -10,
      saturation: -100,
      clarity: 20,
      vignette: 16,
    }),
  }),
]);
