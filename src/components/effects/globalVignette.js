// 全局暗角覆盖层（C2）：一个不拦截交互的顶层 Rect，压在图片/图框之上、
// 标题/文字/素材/形状之下。纯参数函数与 fabric 操作分离，node 可直接测纯函数。
import { resolveElementKind } from './elementType.js';

export const GLOBAL_VIGNETTE_ID = 'global-vignette';
export const GLOBAL_VIGNETTE_NAME = '全局暗角';
export const GLOBAL_VIGNETTE_DEFAULT_STRENGTH = 0;
export const GLOBAL_VIGNETTE_DEFAULT_RANGE = 55;
export const GLOBAL_VIGNETTE_MAX_ALPHA = 0.85;
export const GLOBAL_VIGNETTE_INNER_MIN = 0.15;
export const GLOBAL_VIGNETTE_INNER_MAX = 0.85;

const fabricByCanvas = new WeakMap();

function toFiniteNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

function clampInt(value, fallback) {
  const num = toFiniteNumber(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

export function normalizeVignetteParams(params) {
  const src = params && typeof params === 'object' ? params : {};
  return {
    strength: clampInt(src.strength, GLOBAL_VIGNETTE_DEFAULT_STRENGTH),
    range: clampInt(src.range, GLOBAL_VIGNETTE_DEFAULT_RANGE),
  };
}

// strength 0..100 -> 边缘 alpha 0..0.85
export function strengthToAlpha(strength) {
  const s = clampInt(strength, GLOBAL_VIGNETTE_DEFAULT_STRENGTH);
  return (s / 100) * GLOBAL_VIGNETTE_MAX_ALPHA;
}

// range 0..100 -> 透明中心半径占外半径比例 0.15..0.85
export function rangeToInnerRatio(range) {
  const r = clampInt(range, GLOBAL_VIGNETTE_DEFAULT_RANGE);
  return (
    GLOBAL_VIGNETTE_INNER_MIN + (r / 100) * (GLOBAL_VIGNETTE_INNER_MAX - GLOBAL_VIGNETTE_INNER_MIN)
  );
}

function formatAlpha(alpha) {
  const rounded = Math.round(alpha * 10000) / 10000;
  return rounded === 0 ? '0' : String(rounded);
}

// 同参数同 stops，保证序列化往返外观一致。
export function buildVignetteColorStops(params) {
  const p = normalizeVignetteParams(params);
  const inner = rangeToInnerRatio(p.range);
  const alpha = formatAlpha(strengthToAlpha(p.strength));
  return [
    { offset: 0, color: 'rgba(0,0,0,0)' },
    { offset: inner, color: 'rgba(0,0,0,0)' },
    { offset: 1, color: `rgba(0,0,0,${alpha})` },
  ];
}

// 像素坐标相对对象自身未缩放尺寸；外半径到四角，四角最暗。
export function vignetteGradientCoords(width, height, params) {
  const p = normalizeVignetteParams(params);
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const cx = w / 2;
  const cy = h / 2;
  const outer = Math.hypot(w / 2, h / 2);
  const inner = outer * rangeToInnerRatio(p.range);
  return { x1: cx, y1: cy, r1: inner, x2: cx, y2: cy, r2: outer };
}

export function isGlobalVignetteObject(obj) {
  if (!obj) return false;
  return obj.id === GLOBAL_VIGNETTE_ID || !!(obj.extension && obj.extension.globalVignette);
}

export function getGlobalVignette(canvas) {
  if (!canvas || typeof canvas.getObjects !== 'function') return null;
  return canvas.getObjects().find((obj) => isGlobalVignetteObject(obj)) || null;
}

function rememberFabric(canvas, fabric) {
  if (canvas && fabric && fabric.Gradient) fabricByCanvas.set(canvas, fabric);
}

function getWorkspaceGeometry(canvas) {
  if (!canvas || typeof canvas.getObjects !== 'function') return null;
  const ws = canvas.getObjects().find((obj) => obj && obj.id === 'workspace');
  if (!ws) return null;
  const width = (Number(ws.width) || 0) * (ws.scaleX ?? 1);
  const height = (Number(ws.height) || 0) * (ws.scaleY ?? 1);
  if (!(width > 0) || !(height > 0)) return null;
  return {
    left: Number(ws.left) || 0,
    top: Number(ws.top) || 0,
    width,
    height,
  };
}

function workspaceSignature(canvas) {
  const geom = getWorkspaceGeometry(canvas);
  if (!geom) return '';
  return `${geom.left}|${geom.top}|${geom.width}|${geom.height}`;
}

function applyVignetteGradient(canvas, obj, width, height, params, explicitFabric) {
  const coords = vignetteGradientCoords(width, height, params);
  const colorStops = buildVignetteColorStops(params);
  const fill = obj.fill;
  // 优先原地更新已序列化恢复的 Gradient，避免依赖外部 fabric 引用。
  if (fill && typeof fill === 'object' && Array.isArray(fill.colorStops)) {
    fill.type = 'radial';
    fill.gradientUnits = 'pixels';
    fill.coords = coords;
    fill.colorStops = colorStops;
    fill.offsetX = 0;
    fill.offsetY = 0;
  } else {
    const f = explicitFabric || fabricByCanvas.get(canvas);
    if (f && f.Gradient) {
      obj.set(
        'fill',
        new f.Gradient({
          type: 'radial',
          gradientUnits: 'pixels',
          coords,
          colorStops,
        })
      );
    }
  }
  obj.dirty = true;
}

function applyExtensionParams(obj, params) {
  const ext = obj.extension && typeof obj.extension === 'object' ? obj.extension : {};
  obj.extension = {
    ...ext,
    elementKind: 'globalVignette',
    globalVignette: { strength: params.strength, range: params.range },
  };
}

function insertIndexForOverlay(canvas) {
  const objects = canvas.getObjects();
  let highestRaster = -1;
  objects.forEach((obj, index) => {
    const kind = resolveElementKind(obj);
    if (kind === 'image' || kind === 'frame') highestRaster = index;
  });
  if (highestRaster >= 0) return highestRaster + 1;
  const wsIndex = objects.findIndex((obj) => obj && obj.id === 'workspace');
  return wsIndex >= 0 ? wsIndex + 1 : 0;
}

export function updateGlobalVignette(canvas, params) {
  const overlay = getGlobalVignette(canvas);
  if (!overlay) return null;
  const p = normalizeVignetteParams(params);
  applyExtensionParams(overlay, p);
  applyVignetteGradient(canvas, overlay, overlay.width, overlay.height, p);
  overlay.setCoords?.();
  canvas.requestRenderAll?.();
  return overlay;
}

export function syncGlobalVignetteGeometry(canvas) {
  const overlay = getGlobalVignette(canvas);
  if (!overlay) return false;
  const geom = getWorkspaceGeometry(canvas);
  if (!geom) return false;
  const p = normalizeVignetteParams(overlay.extension && overlay.extension.globalVignette);
  applyExtensionParams(overlay, p);
  overlay.set({
    left: geom.left,
    top: geom.top,
    width: geom.width,
    height: geom.height,
    scaleX: 1,
    scaleY: 1,
    originX: 'left',
    originY: 'top',
  });
  applyVignetteGradient(canvas, overlay, geom.width, geom.height, p);
  overlay.setCoords?.();
  overlay.dirty = true;
  canvas.requestRenderAll?.();
  return true;
}

export function ensureGlobalVignette(canvas, fabric, params) {
  if (!canvas || !fabric) return null;
  rememberFabric(canvas, fabric);
  const p = normalizeVignetteParams(params);
  const existing = getGlobalVignette(canvas);
  if (existing) {
    applyExtensionParams(existing, p);
    syncGlobalVignetteGeometry(canvas);
    return existing;
  }
  const geom = getWorkspaceGeometry(canvas);
  if (!geom) return null;
  const rect = new fabric.Rect({
    left: geom.left,
    top: geom.top,
    width: geom.width,
    height: geom.height,
    id: GLOBAL_VIGNETTE_ID,
    name: GLOBAL_VIGNETTE_NAME,
    selectable: false,
    evented: false,
    hasControls: false,
    hasBorders: false,
    lockMovementX: true,
    lockMovementY: true,
    lockRotation: true,
    lockScalingX: true,
    lockScalingY: true,
    excludeFromExport: false,
    hoverCursor: 'default',
    originX: 'left',
    originY: 'top',
    extension: { elementKind: 'globalVignette', globalVignette: { ...p } },
  });
  applyVignetteGradient(canvas, rect, geom.width, geom.height, p, fabric);
  const index = insertIndexForOverlay(canvas);
  if (typeof canvas.insertAt === 'function') canvas.insertAt(rect, index, false);
  else canvas.add(rect);
  rect.setCoords?.();
  canvas.requestRenderAll?.();
  return rect;
}

export function clearGlobalVignette(canvas) {
  const overlay = getGlobalVignette(canvas);
  if (!overlay) return false;
  canvas.remove(overlay);
  canvas.requestRenderAll?.();
  return true;
}

// 校正覆盖层 z 序：只在它被某张图片/图框压住时上移；若上方已有标题/文字，
// 以标题不被压为优先，最多移到该标题正下方（标题与图片交错时不越过标题）。
function correctOverlayZOrder(canvas) {
  const overlay = getGlobalVignette(canvas);
  if (!overlay) return false;
  const objects = canvas.getObjects();
  const overlayIndex = objects.indexOf(overlay);
  if (overlayIndex < 0) return false;
  let highestRaster = -1;
  objects.forEach((obj, index) => {
    if (obj === overlay) return;
    const kind = resolveElementKind(obj);
    if (kind === 'image' || kind === 'frame') highestRaster = index;
  });
  if (highestRaster < 0 || overlayIndex >= highestRaster) return false;
  let firstTitleAbove = -1;
  for (let i = overlayIndex + 1; i < objects.length; i++) {
    const kind = resolveElementKind(objects[i]);
    if (kind === 'text' || kind === 'title') {
      firstTitleAbove = i;
      break;
    }
  }
  // moveTo(index) 的 index 是移除覆盖层后的目标位置。
  let target = highestRaster;
  if (firstTitleAbove >= 0 && firstTitleAbove <= highestRaster) {
    target = firstTitleAbove - 1;
  }
  const wsIndex = objects.findIndex((obj) => obj && obj.id === 'workspace');
  if (wsIndex >= 0) target = Math.max(target, wsIndex + 1);
  target = Math.max(0, Math.min(target, objects.length - 1));
  overlay.moveTo(target);
  canvas.requestRenderAll?.();
  return true;
}

export function installGlobalVignette(canvas, fabric) {
  if (!canvas) return () => undefined;
  rememberFabric(canvas, fabric);
  let disposed = false;
  let pendingCorrect = null;
  let lastGeomSig = '';

  const scheduleCorrect = () => {
    if (disposed || pendingCorrect) return;
    pendingCorrect = setTimeout(() => {
      pendingCorrect = null;
      if (disposed) return;
      syncGlobalVignetteGeometry(canvas);
      correctOverlayZOrder(canvas);
    }, 0);
  };

  const onObjectAdded = (opt) => {
    const target = opt && opt.target;
    if (target && !isGlobalVignetteObject(target)) {
      const kind = resolveElementKind(target);
      if (kind === 'image' || kind === 'frame') {
        const overlay = getGlobalVignette(canvas);
        if (overlay) {
          const objects = canvas.getObjects();
          const overlayIndex = objects.indexOf(overlay);
          const targetIndex = objects.indexOf(target);
          // 新图在覆盖层之上时移到覆盖层正下方；不顶高覆盖层越过标题。
          if (overlayIndex >= 0 && targetIndex > overlayIndex) {
            target.moveTo(overlayIndex);
            canvas.requestRenderAll?.();
          }
        }
      }
    }
    // 覆盖层自身 added、批量载入/模板恢复：本批次结束后统一 sync + z 序校正。
    scheduleCorrect();
  };

  const onObjectModified = (opt) => {
    const target = opt && opt.target;
    if (target && target.id === 'workspace') {
      syncGlobalVignetteGeometry(canvas);
      lastGeomSig = workspaceSignature(canvas);
      correctOverlayZOrder(canvas);
    }
  };

  const onAfterRender = () => {
    const sig = workspaceSignature(canvas);
    if (sig === lastGeomSig) return;
    lastGeomSig = sig;
    if (getGlobalVignette(canvas)) syncGlobalVignetteGeometry(canvas);
  };

  canvas.on('object:added', onObjectAdded);
  canvas.on('object:modified', onObjectModified);
  canvas.on('after:render', onAfterRender);
  lastGeomSig = workspaceSignature(canvas);

  return () => {
    if (disposed) return;
    disposed = true;
    if (pendingCorrect) {
      clearTimeout(pendingCorrect);
      pendingCorrect = null;
    }
    canvas.off('object:added', onObjectAdded);
    canvas.off('object:modified', onObjectModified);
    canvas.off('after:render', onAfterRender);
  };
}
