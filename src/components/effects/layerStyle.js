import { fabric } from 'fabric';
import { ensureStack, installEffectRenderer, normalizeEffect } from './engine';
import { ensureElementKind, filterEffectStackForKind } from './elementType.js';

const CLIP_KEY = 'kuaitu-style-clipboard';
const PRESET_KEY = 'kuaitu-effect-presets';
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function deserializeFill(fill) {
  if (!fill || typeof fill === 'string') return fill;
  if (fill.type === 'linear' || fill.type === 'radial' || fill.colorStops) {
    try {
      return new fabric.Gradient(clone(fill));
    } catch (e) {
      return fill;
    }
  }
  return clone(fill);
}
export function captureStyle(obj) {
  if (!obj) return null;
  ensureStack(obj);
  return {
    effectStack: clone(obj.extension.effectStack || []),
    fillOpacity: obj.extension.fillOpacity ?? 1,
    globalCompositeOperation: obj.globalCompositeOperation || 'source-over',
  };
}
export function applyStyle(obj, style) {
  if (!obj || !style) return false;
  obj.extension = obj.extension || {};
  // Preset/style application is an entrance, not existing state: only
  // effect types addable for the element kind come in (a bevel style
  // pasted onto a photo drops the bevel, keeps stroke/shadow/glow).
  // Effects already on the object are untouched until a style is applied.
  const kind = ensureElementKind(obj);
  const incoming = filterEffectStackForKind(clone(style.effectStack || []), kind);
  obj.extension.effectStack = incoming.map((e) => ({
    ...e,
    id: 'fx' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
  }));
  // Objects that already carry the renderer return early from
  // installEffectRenderer, so ensureStack never runs for them: fill in any
  // field a copied/pasted preset is missing here.
  obj.extension.effectStack.forEach(normalizeEffect);
  obj.extension.fillOpacity = style.fillOpacity ?? 1;
  obj.globalCompositeOperation = style.globalCompositeOperation || 'source-over';
  installEffectRenderer(obj);
  obj.__fxCache = null;
  obj.__fxBrokenKey = null;
  obj.dirty = true;
  return true;
}
export function clearStyle(obj) {
  if (!obj) return;
  obj.extension = obj.extension || {};
  obj.extension.effectStack = [];
  obj.extension.fillOpacity = 1;
  obj.globalCompositeOperation = 'source-over';
  obj.__fxCache = null;
  obj.__fxBrokenKey = null;
  obj.dirty = true;
}
export function copyStyle(obj) {
  const style = captureStyle(obj);
  if (style) {
    try {
      localStorage.setItem(CLIP_KEY, JSON.stringify(style));
    } catch (e) {
      void e;
    }
  }
  return style;
}
export function pasteStyle(obj) {
  try {
    const raw = localStorage.getItem(CLIP_KEY);
    if (!raw) return false;
    return applyStyle(obj, JSON.parse(raw));
  } catch (e) {
    return false;
  }
}
export function loadEffectPresets() {
  try {
    const v = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]');
    return Array.isArray(v) ? v.filter((p) => p && p.name && p.style) : [];
  } catch (e) {
    return [];
  }
}
export function saveEffectPreset(name, obj) {
  const style = captureStyle(obj);
  if (!style || !name) return loadEffectPresets();
  const list = loadEffectPresets().filter((p) => p.name !== name);
  list.push({ name, style });
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(list));
  } catch (e) {
    void e; // quota: keep the in-memory list, do not crash the panel
    return loadEffectPresets();
  }
  window.dispatchEvent(new CustomEvent('kuaitu-effect-presets'));
  return list;
}
export function deleteEffectPreset(name) {
  const list = loadEffectPresets().filter((p) => p.name !== name);
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(list));
  } catch (e) {
    void e;
  }
  window.dispatchEvent(new CustomEvent('kuaitu-effect-presets'));
  return list;
}
