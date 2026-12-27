// Right-click "下载素材" (本地用户 2026-12-23): a single image downloads its
// original file; text/title/group/multi/other elements download as a
// transparent-background PNG of their bounding box (effects included).
import { fxPadFor } from './effects/engine.js';
import { isEditedExtension } from './effects/adjust.js';
import { encodePngHighest } from '../../packages/core/imageEncode';
import { saveExportBytes } from '../../packages/core/exportFile';

const MIME_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
};

export function sanitizeName(name, fallback = '素材') {
  const clean = String(name || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return clean || fallback;
}

export function extFromSrc(src) {
  if (!src || typeof src !== 'string') return 'png';
  const data = src.match(/^data:([^;,]+)/);
  if (data) return MIME_EXT[data[1].toLowerCase()] || 'png';
  const path = src.split(/[?#]/)[0];
  const m = path.match(/\.([a-z0-9]{2,5})$/i);
  if (m) {
    const ext = m[1].toLowerCase();
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  return 'png';
}

export function imageSrcOf(obj) {
  if (!obj) return '';
  if (typeof obj.getSrc === 'function') return obj.getSrc() || '';
  return obj.src || obj._originalElement?.src || '';
}

// An image carrying edits (effect stack / filters / mask / clip / crop /
// transform / adjust) must render to PNG; only a truly unedited image
// downloads its original bytes (zero re-encode loss).
export function isEditedImage(obj) {
  if (!obj) return true;
  return isEditedExtension(obj.extension || {}, obj);
}

// Pure decision, unit-tested offline: what file will be downloaded.
export function planDownload(objs) {
  // 功能控件（分割杆/倾斜红点）不是素材，永不下载
  const list = (objs || []).filter(
    (o) => o && o.id !== 'workspace' && !o._collageControl && !/^(divider|skew)-/.test(o.id || '')
  );
  if (!list.length) return null;
  if (list.length === 1 && list[0].type === 'image' && !isEditedImage(list[0])) {
    const src = imageSrcOf(list[0]);
    if (src) {
      return {
        kind: 'original',
        src,
        filename: `${sanitizeName(list[0].name || list[0].id, '图片')}.${extFromSrc(src)}`,
      };
    }
  }
  const base =
    list.length === 1
      ? sanitizeName(list[0].name || list[0].id, '元素')
      : `多选元素${list.length}个`;
  return { kind: 'png', filename: `${base}.png` };
}

// Export pad from the effect stack (same source of truth as ServersPlugin
// expand mode): fixed 100px clipped big glow/long-shadow materials. The
// 100px floor keeps the previous framing for effect-free elements.
export function computeMaterialPad(objs, padFn = fxPadFor) {
  let pad = 100;
  const seen = new Set();
  const walk = (list, cumScale) => {
    (list || []).forEach((o) => {
      if (!o || seen.has(o)) return;
      seen.add(o);
      try {
        pad = Math.max(pad, Math.ceil((padFn(o) || 0) * cumScale));
      } catch (e) {
        void e;
      }
      if (typeof o.getObjects === 'function') {
        const s = Math.max(Math.abs(o.scaleX || 1), Math.abs(o.scaleY || 1));
        walk(o.getObjects(), cumScale * s);
      }
    });
  };
  (objs || []).forEach((o) => {
    // Ancestor group scale applies to a grouped child's effect reach.
    let cum = 1;
    let g = o && o.group;
    while (g) {
      cum *= Math.max(Math.abs(g.scaleX || 1), Math.abs(g.scaleY || 1));
      g = g.group;
    }
    walk([o], cum);
  });
  return pad;
}

// Multiplier capped like the main export pipeline (4096 long side /
// ~16.7MP): multiplier 2 on a huge element allocated an unbounded
// offscreen canvas and could OOM/blank.
export function cappedMultiplier(width, height, want = 2) {
  if (!(width > 0) || !(height > 0)) throw new Error('素材尺寸无效');
  return Math.min(want, 4096 / Math.max(width, height), Math.sqrt(16777216 / (width * height)));
}

// Visible set for the PNG render: targets + their descendants + ancestors.
// Everything else (including siblings inside a target's group, which the
// old top-level-only toggle leaked into the download) is hidden.
export function collectDownloadVisible(allObjects, targets) {
  const targetSet = new Set(targets || []);
  const visible = new Set();
  targetSet.forEach((o) => {
    let g = o;
    while (g) {
      visible.add(g);
      g = g.group;
    }
    const walked = new Set();
    const addDesc = (obj) => {
      if (!obj || walked.has(obj)) return;
      walked.add(obj);
      visible.add(obj);
      if (typeof obj.getObjects === 'function') obj.getObjects().forEach(addDesc);
    };
    addDesc(o);
  });
  // Functional controls / workspace never download, even as descendants.
  const isControl = (o) =>
    !o ||
    o.id === 'workspace' ||
    o._collageControl ||
    /^(divider|skew)-/.test(o.id || '') ||
    String(o.type || '').toLowerCase() === 'guideline';
  const all = [];
  const seen = new Set();
  const walkAll = (list) => {
    (list || []).forEach((o) => {
      if (!o || seen.has(o)) return;
      seen.add(o);
      all.push(o);
      if (typeof o.getObjects === 'function') walkAll(o.getObjects());
    });
  };
  walkAll(allObjects);
  all.forEach((o) => {
    if (isControl(o)) visible.delete(o);
  });
  return { visible, all };
}

function triggerDownload(href, filename) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadOriginal(plan) {
  try {
    // fetch -> bytes so cross-origin local-library images (localhost:1337)
    // and large dataURLs both save with the right filename, into the
    // chosen export folder via the local library service.
    const blob = await (await fetch(plan.src)).blob();
    const ext = MIME_EXT[(blob.type || '').toLowerCase()];
    const filename = ext ? plan.filename.replace(/\.[^.]+$/, '.' + ext) : plan.filename;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return await saveExportBytes(bytes, blob.type || 'application/octet-stream', filename);
  } catch (e) {
    void e;
    triggerDownload(plan.src, plan.filename);
    return { filename: plan.filename, fallback: true, fallbackReason: '原图读取失败' };
  }
}

async function downloadPng(canvas, objs, plan) {
  let box = null;
  objs.forEach((o) => {
    const r = o.getBoundingRect(true, true);
    if (!box) box = { ...r };
    else {
      const x2 = Math.max(box.left + box.width, r.left + r.width);
      const y2 = Math.max(box.top + box.height, r.top + r.height);
      box.left = Math.min(box.left, r.left);
      box.top = Math.min(box.top, r.top);
      box.width = x2 - box.left;
      box.height = y2 - box.top;
    }
  });
  if (!box || !(box.width > 0) || !(box.height > 0)) {
    throw new Error('素材尺寸无效，无法下载');
  }
  const pad = computeMaterialPad(objs); // effect overflow room, not fixed 100
  const { visible, all } = collectDownloadVisible(canvas.getObjects(), objs);
  const savedVisible = all.map((o) => o.visible);
  const savedVpt = canvas.viewportTransform ? [...canvas.viewportTransform] : null;
  const savedClip = canvas.clipPath;
  const savedBg = canvas.backgroundColor;
  const touchGroups = () =>
    all.forEach((o) => {
      if (typeof o.getObjects === 'function') o.dirty = true;
    });
  try {
    all.forEach((o) => {
      o.visible = visible.has(o);
    });
    touchGroups(); // group caches must not replay pre-hide pixels
    canvas.backgroundColor = '';
    canvas.clipPath = null;
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    const width = box.width + pad * 2;
    const height = box.height + pad * 2;
    const el = canvas.toCanvasElement(cappedMultiplier(width, height, 4), {
      left: box.left - pad,
      top: box.top - pad,
      width,
      height,
    });
    const bytes = await encodePngHighest(el);
    el.width = 0;
    el.height = 0;
    if (!bytes || bytes.length < 32) {
      throw new Error('素材图片编码失败（元素过大或内存不足）');
    }
    return await saveExportBytes(bytes, 'image/png', plan.filename);
  } finally {
    all.forEach((o, i) => {
      o.visible = savedVisible[i];
    });
    touchGroups();
    canvas.backgroundColor = savedBg;
    canvas.clipPath = savedClip;
    if (savedVpt) canvas.setViewportTransform(savedVpt);
    canvas.requestRenderAll();
  }
}

export async function downloadMaterial(canvas, objs) {
  const plan = planDownload(objs);
  if (!plan || !canvas) return null;
  let save;
  if (plan.kind === 'original') save = await downloadOriginal(plan);
  else
    save = await downloadPng(
      canvas,
      objs.filter(
        (o) =>
          o && o.id !== 'workspace' && !o._collageControl && !/^(divider|skew)-/.test(o.id || '')
      ),
      plan
    );
  try {
    const { Message } = await import('view-ui-plus');
    if (save?.fallback) {
      Message.warning(
        `本地库写入失败（${save.fallbackReason || '服务不可用'}），已改浏览器下载：${
          save.filename
        }`,
        { duration: 6 }
      );
    } else if (save?.path) {
      Message.success(`已保存到 ${save.path}${save.renamed ? '（同名已自动加序号）' : ''}`, {
        duration: 6,
      });
    }
  } catch (e) {
    void e;
  }
  return { ...plan, save };
}
