import { fabric } from 'fabric';
import { ref } from 'vue';
import { getStash, setStash, clearStash, setCollageBusy } from './stash';

export const count = ref(3);
export const gap = ref(0);
export const radius = ref(0);
// 版式树变更版本号：state.tree 是普通对象（拖分割线原地改节点），
// 面板高亮靠此 ref 感知 apply/翻转旋转/清除/拖动定版/恢复后的变化
export const layoutVersion = ref(0);
let canvasEditor = null;

// 版式树：{d:'h'|'v', r:比例, a, b} 横向/纵向分割；{leaf:1} 图框；{diag:'h'|'v', r, s:斜度}
import {
  cloneTree,
  computeCells,
  clipRectToPolygon,
  countLeaves,
  isValidTree,
  roundedPolygonPoints,
  transformTree,
  rotatedCoverScale,
  clampCoverCenter,
  rectPoints,
  clampSliderValue,
} from './geometry';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const PLACEHOLDER_MARK = 'kuaitu-collage-placeholder';
const DOT_R = 11;
const handleCache = new Map();

// 图框不可选中、无蓝线无控制点（本地用户 2026-12-23）：selectable=false 使
// fabric 不进选中变换/框选，evented 保留命中，框内图片平移由
// home/index.vue 手动拖动实现；点击时程序化 setActiveObject 供悬浮栏/
// 效果栈/右键菜单使用，但不显示任何选中边线。
export function applyFrameInteraction(frame) {
  if (!frame) return frame;
  frame.set({
    selectable: false,
    evented: true,
    hasBorders: false,
    hasControls: false,
    lockRotation: true,
    hoverCursor: 'move',
  });
  return frame;
}

function placeholderSrc(w, h, label) {
  const fs = Math.max(24, Math.min(w, h) / 7);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round(h)}">` +
    `<!--${PLACEHOLDER_MARK}-->` +
    `<rect width="100%" height="100%" fill="#3a3f4a"/>` +
    `<text x="50%" y="47%" font-size="${fs}" fill="#e2e8f0" text-anchor="middle" font-family="sans-serif" font-weight="bold">${label}</text>` +
    `<text x="50%" y="58%" font-size="${
      fs * 0.62
    }" fill="#a0aec0" text-anchor="middle" font-family="sans-serif">拖图片到这里</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// 只认自己生成的占位图：用户拖入的真实 SVG 不能被误判后覆盖/排除导出
function isPlaceholderSrc(src) {
  if (!src || !src.startsWith('data:image/svg')) return false;
  if (src.includes(PLACEHOLDER_MARK)) return true;
  // 旧版本占位图没有标记，按其固定文案+底色识别
  try {
    const decoded = decodeURIComponent(src);
    return decoded.includes('拖图片到这里') && decoded.includes('#3a3f4a');
  } catch (e) {
    void e;
    return false;
  }
}
function isPlaceholderFrame(frame) {
  const src = frame.getSrc ? frame.getSrc() || '' : '';
  if (isPlaceholderSrc(src)) return true;
  // 占位图还在异步加载中（src 为空）也算占位；一旦被真实图片替换 src 非空即失效
  return !src && !!frame._phKey;
}

export const state = { tree: null, gapRaw: null, radiusRaw: null, lastSize: null, busy: false };
// UI 高亮/版式网格与画布树对齐：恢复/应用/激活后按叶数回同步 count，
// 否则刷新恢复 N 拼后面板仍高亮默认 3 拼（审计 A #3）
function syncCountFromTree() {
  if (state.tree) count.value = countLeaves(state.tree);
}
const TREE_KEY = 'kuaitu-collage-tree';
function persistTree() {
  layoutVersion.value += 1;
  try {
    if (state.tree) {
      localStorage.setItem(
        TREE_KEY,
        JSON.stringify({
          tree: state.tree,
          gap: gap.value,
          radius: radius.value,
          gapRaw: state.gapRaw,
          radiusRaw: state.radiusRaw,
        })
      );
    } else {
      localStorage.removeItem(TREE_KEY);
    }
  } catch (e) {
    void e;
  }
}
try {
  const saved = localStorage.getItem(TREE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    // 兼容旧格式（裸 tree）与新格式（{tree,gap,radius}）
    const tree = parsed && parsed.tree ? parsed.tree : parsed;
    if (isValidTree(tree)) {
      state.tree = tree;
      syncCountFromTree();
      if (parsed && parsed.tree) {
        if (Number.isFinite(parsed.gap)) gap.value = clamp(parsed.gap, 0, 60);
        if (Number.isFinite(parsed.radius)) radius.value = clamp(parsed.radius, 0, 80);
        if (Number.isFinite(parsed.gapRaw)) state.gapRaw = Math.max(0, parsed.gapRaw);
        if (Number.isFinite(parsed.radiusRaw)) state.radiusRaw = Math.max(0, parsed.radiusRaw);
      }
    } else {
      localStorage.removeItem(TREE_KEY);
    }
  }
} catch (e) {
  void e;
  try {
    localStorage.removeItem(TREE_KEY);
  } catch (err) {
    void err;
  }
}

function getWorkspace() {
  return canvasEditor?.canvas?.getObjects().find((o) => o.id === 'workspace');
}
function collageObjects() {
  if (!canvasEditor?.canvas) return [];
  return canvasEditor.canvas.getObjects().filter((o) => /^(frame|divider|skew)-/.test(o.id || ''));
}
function removeHandles() {
  handleCache.clear();
  const canvas = canvasEditor.canvas;
  canvas
    .getObjects()
    .filter((o) => /^(divider|skew)-/.test(o.id || ''))
    .forEach((o) => canvas.remove(o));
}
// busy（applyLayout 暂存恢复中）时点清除：排队到 applyLayout 定版后补执行，
// 否则清除后 applyLayout 继续 add 恢复框+setStash，残留图框+stash 复活（审计 A #2）
let pendingClear = false;
export function clearCollage() {
  if (!canvasEditor?.canvas) return false;
  if (state.busy) {
    pendingClear = true;
    return false;
  }
  cancelSliderRelayout();
  const canvas = canvasEditor.canvas;
  handleCache.clear();
  clearStash();
  const active = canvas.getActiveObject();
  collageObjects().forEach((o) => canvas.remove(o));
  state.tree = null;
  persistTree();
  // 只在选中拼贴对象时才取消选择，不误清用户选中的文字/素材
  if (active && /^(frame|divider|skew)-/.test(active.id || '')) {
    canvas.discardActiveObject();
  }
  canvas.requestRenderAll();
  return true;
}

function createFrame(i, cell) {
  const canvas = canvasEditor.canvas;
  const img = new fabric.Image(null, {
    id: `frame-${i + 1}`,
    left: cell.x,
    top: cell.y,
    width: cell.w,
    height: cell.h,
    frameLeft: cell.x,
    frameTop: cell.y,
    frameWidth: cell.w,
    frameHeight: cell.h,
    perPixelTargetFind: true,
    lockRotation: true,
    selectable: false,
    evented: true,
    hasBorders: false,
    hasControls: false,
    hoverCursor: 'move',
  });
  img._phKey = `${i}|${Math.round(cell.w)}x${Math.round(cell.h)}`;
  img._phBox = { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
  img.setSrc(placeholderSrc(cell.w, cell.h, `图片${i + 1}`), () => canvas.requestRenderAll());
  canvas.add(img);
  img.sendToBack();
  return img;
}

// 相对构图：图片中心在旧图框盒中的相对位置 + 相对 cover 的放大倍数。
// relayout 用同一套定义把构图搬到新图框，暂存恢复也按它定位。
function relOf(frame) {
  const box = boxOf(frame, null);
  if (!box || !(box.w > 0) || !(box.h > 0) || !(frame.width > 0)) {
    return { nx: 0.5, ny: 0.5, zoom: 1 };
  }
  const center = frame.getCenterPoint();
  const cover = rotatedCoverScale(
    framePolygon(frame) || rectPoints(box),
    frame.width,
    frame.height,
    frame.angle || 0,
    frame.scaleX ? Math.abs((frame.scaleY || frame.scaleX) / frame.scaleX) : 1
  );
  return {
    nx: clamp((center.x - box.x) / box.w, -0.5, 1.5),
    ny: clamp((center.y - box.y) / box.h, -0.5, 1.5),
    zoom:
      Number.isFinite(frame._coverZoom) && frame._coverZoom >= 1
        ? clamp(frame._coverZoom, 1, 100)
        : cover > 0
        ? clamp((frame.scaleX || 1) / cover, 1, 100)
        : 1,
  };
}

function stashEntryOf(frame, sourceIndex) {
  const keys =
    canvasEditor && canvasEditor.getExtensionKey
      ? canvasEditor.getExtensionKey()
      : ['id', 'extension'];
  const object = JSON.parse(JSON.stringify(frame.toObject(keys)));
  // 几何缓存/clip 是旧版式的，恢复时按新 cell 重建，绝不带过去
  delete object.clipPath;
  delete object.frameLeft;
  delete object.frameTop;
  delete object.frameWidth;
  delete object.frameHeight;
  return { object, rel: relOf(frame), sourceIndex };
}

function enlivenStashEntry(entry) {
  return new Promise((resolve) => {
    try {
      fabric.util.enlivenObjects(
        [JSON.parse(JSON.stringify(entry.object))],
        (objects) => resolve(objects && objects[0] ? objects[0] : null),
        'fabric'
      );
    } catch (e) {
      void e;
      resolve(null);
    }
  });
}

// 切换版式保留内容：现有图框对象按序复用（图片/效果/相对构图原样），
// 跨数量多出的真实图片进暂存、不足时先恢复暂存再补占位；非拼贴素材不动。
export async function applyLayout(layout) {
  const canvas = canvasEditor?.canvas;
  const ws = getWorkspace();
  if (!canvas || !ws || !layout || !isValidTree(layout.tree) || state.busy) return false;
  state.busy = true;
  setCollageBusy(true);
  cancelSliderRelayout();
  try {
    const oldFrames = canvas
      .getObjects()
      .filter((o) => /^frame-\d+$/.test(o.id || ''))
      .sort((a, b) => Number(a.id.slice(6)) - Number(b.id.slice(6)));
    state.tree = cloneTree(layout.tree);
    syncCountFromTree();
    const n = countLeaves(state.tree);
    const gapVal = effectiveGap(ws);
    const cells = [];
    computeCells(
      state.tree,
      gapVal / 2,
      gapVal / 2,
      ws.width - gapVal,
      ws.height - gapVal,
      cells,
      [],
      [],
      [],
      gapVal
    );
    // 多出的真实图片按序暂存（占位框直接丢弃）；新暂存排在旧暂存之前，
    // 6->4->3 后切回 6 时顺序仍是原来的 4,5,6
    const overflow = [];
    oldFrames.slice(n).forEach((frame, k) => {
      if (!isPlaceholderFrame(frame)) overflow.push(stashEntryOf(frame, n + k));
    });
    let stash = [...overflow, ...getStash()].slice(0, 6);
    // 旧句柄全删，relayout 按新 tree 重建（事件/方向随版式变）
    removeHandles();
    oldFrames.slice(n).forEach((o) => canvas.remove(o));
    // 复用图框改 id 到新槽位（先临时 id 防冲突）
    const reused = oldFrames.slice(0, n);
    reused.forEach((frame, i) => frame.set('id', `frame-tmp-${i + 1}`));
    reused.forEach((frame, i) => frame.set('id', `frame-${i + 1}`));
    // 不足的槽位：先恢复暂存图片，再补占位框
    for (let i = reused.length; i < n; i++) {
      const entry = stash[0];
      let restored = null;
      if (entry) {
        restored = await enlivenStashEntry(entry);
        if (restored) stash = stash.slice(1);
        // enliven 失败条目移末尾：不静默丢图，也不阻塞后续槽位的好图
        // 反复重试同一坏条目（每槽位只试一次，无死循环）
        else stash = [...stash.slice(1), entry];
      }
      if (restored) {
        const cell = cells[i];
        restored.set({
          id: `frame-${i + 1}`,
          lockRotation: true,
          perPixelTargetFind: true,
          excludeFromExport: false,
        });
        applyFrameInteraction(restored);
        restored._phKey = '';
        restored._coverZoom = clamp((entry.rel && entry.rel.zoom) || 1, 1, 100);
        // 预置旧盒=新 cell 矩形并按相对构图定位，relayout 只做 clip 重建
        // 与 bbox 微调，不会二次偏移
        restored._cellBox = { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
        if (restored.width > 0 && restored.height > 0) {
          const rel = entry.rel || { nx: 0.5, ny: 0.5, zoom: 1 };
          const scale =
            rotatedCoverScale(
              rectPoints(cell),
              restored.width,
              restored.height,
              restored.angle || 0,
              restored.scaleX ? Math.abs((restored.scaleY || restored.scaleX) / restored.scaleX) : 1
            ) * clamp(rel.zoom || 1, 1, 100);
          restored.set({ scaleX: scale, scaleY: scale });
          restored.setPositionByOrigin(
            new fabric.Point(
              cell.x + clamp(rel.nx ?? 0.5, -0.5, 1.5) * cell.w,
              cell.y + clamp(rel.ny ?? 0.5, -0.5, 1.5) * cell.h
            ),
            'center',
            'center'
          );
        }
        canvas.add(restored);
        restored.sendToBack();
      } else {
        createFrame(i, cells[i]);
      }
    }
    setStash(stash);
    ws.sendToBack();
    persistTree();
    relayout();
    return true;
  } finally {
    state.busy = false;
    setCollageBusy(false);
    canvas.requestRenderAll();
    // busy 期间排队的清除/滑杆定版在定版后补执行（清除优先）
    if (pendingClear) {
      pendingClear = false;
      pendingSliderSettle = false;
      clearCollage();
    } else if (pendingSliderSettle) {
      pendingSliderSettle = false;
      relayout();
    }
  }
}

// 版式整体镜像/旋转：只换图框槽位与形状，图片对象本身不镜像不旋转，
// 相对构图 nx/ny/zoom 原样保留；连续变换可逆（镜像两次/旋转四次还原）
export function transformLayout(op) {
  const canvas = canvasEditor?.canvas;
  const ws = getWorkspace();
  if (!canvas || !ws || !state.tree || state.busy) return false;
  const result = transformTree(state.tree, op);
  if (!result) return false;
  cancelSliderRelayout();
  const frames = canvas
    .getObjects()
    .filter((o) => /^frame-\d+$/.test(o.id || ''))
    .sort((a, b) => Number(a.id.slice(6)) - Number(b.id.slice(6)));
  if (frames.length !== result.order.length) return false;
  // 版式变换只作用于模板整体：快照每张真实图片的方向，relayout 后恢复，
  // 保证 angle/flipX/flipY 绝不被翻转/旋转改写（本地用户 2026-12-23 重申）
  const orientations = frames.map((f) =>
    isPlaceholderFrame(f) ? null : { angle: f.angle || 0, flipX: !!f.flipX, flipY: !!f.flipY }
  );
  state.tree = result.tree;
  removeHandles();
  result.order.forEach((oldIndex, newIndex) => {
    frames[oldIndex].set('id', `frame-tmp-${newIndex + 1}`);
  });
  result.order.forEach((oldIndex, newIndex) => {
    frames[oldIndex].set('id', `frame-${newIndex + 1}`);
  });
  persistTree();
  relayout();
  frames.forEach((f, i) => {
    const o = orientations[i];
    if (!o) return;
    if ((f.angle || 0) !== o.angle || !!f.flipX !== o.flipX || !!f.flipY !== o.flipY) {
      f.set(o);
    }
    ensureFrameCover(f);
    f.setCoords();
  });
  canvas.requestRenderAll();
  return true;
}

function nodeAt(path) {
  let node = state.tree;
  for (const k of path || []) {
    if (!node) return null;
    node = node[k];
  }
  return node || null;
}

// 按当前 node 值同步一对分割线杆+倾斜圆点（不读创建时的旧闭包值）
function syncPair(i) {
  const handle = cachedHandle(`divider-${i}`);
  const dot = cachedHandle(`skew-${i}`);
  if (!handle || !dot) return;
  const d = handle._collageDivider;
  const node = nodeAt(d.path);
  if (!node) return;
  const cur = d.diag ? node.s || 0 : node.skew || 0;
  if (d.dir === 'h') {
    const skewPx = d.ph * cur;
    handle.set({
      left: d.x + d.w / 2,
      top: d.diag ? d.py + node.r * d.ph : d.py + node.r * d.ph + skewPx / 2,
      width: Math.hypot(d.w, skewPx),
      height: 14,
      angle: (Math.atan2(skewPx, d.w) * 180) / Math.PI,
    });
    dot.set({
      left: d.x + d.w - DOT_R,
      top: (d.diag ? d.py + (node.r + cur / 2) * d.ph : d.py + node.r * d.ph + skewPx) - DOT_R,
    });
  } else {
    const skewPx = d.pw * cur;
    handle.set({
      left: d.diag ? d.px + node.r * d.pw : d.px + node.r * d.pw + skewPx / 2,
      top: d.y + d.h / 2,
      width: 14,
      height: Math.hypot(d.h, skewPx),
      angle: -(Math.atan2(skewPx, d.h) * 180) / Math.PI,
    });
    dot.set({
      left: (d.diag ? d.px + (node.r + cur / 2) * d.pw : d.px + node.r * d.pw + skewPx) - DOT_R,
      top: d.y + d.h - DOT_R,
    });
  }
  handle.setCoords();
  dot.setCoords();
}

// 拖动帧率：mousemove 只更新 tree 节点，relayout 用 rAF 合并到每帧至多
// 一次（此前每个 mousemove 全量重排+重建 clipPath+占位 setSrc，拖动卡顿
// 且占位异步加载期间漏出画布背景）。modified 先取消待执行帧再同步定版，
// 顺序不会被迟到的 rAF 覆盖。
let pendingDragRelayout = null;
function scheduleDragRelayout(i) {
  if (pendingDragRelayout !== null) return;
  pendingDragRelayout = requestAnimationFrame(() => {
    pendingDragRelayout = null;
    relayout({ activeIndex: i, dragging: true });
  });
}
function flushDragRelayout() {
  if (pendingDragRelayout !== null) {
    cancelAnimationFrame(pendingDragRelayout);
    pendingDragRelayout = null;
  }
  relayout();
}

function createPair(i, d) {
  const canvas = canvasEditor.canvas;
  // 清掉同 id 的旧对象（JSON 恢复的无事件句柄等）
  canvas
    .getObjects()
    .filter((o) => o.id === `divider-${i}` || o.id === `skew-${i}`)
    .forEach((o) => canvas.remove(o));
  const handle = new fabric.Rect({
    id: `divider-${i}`,
    width: 14,
    height: 14,
    originX: 'center',
    originY: 'center',
    fill: 'rgba(0,190,255,0)',
    stroke: 'rgba(0,190,255,0)',
    strokeWidth: 3,
    hasControls: false,
    hasBorders: false,
    lockMovementX: d.dir === 'h',
    lockMovementY: d.dir === 'v',
    hoverCursor: d.dir === 'v' ? 'ew-resize' : 'ns-resize',
    excludeFromExport: true,
  });
  handle._collageDivider = d;
  handle._collageBound = true;
  handle._collageControl = true;
  const dot = new fabric.Circle({
    id: `skew-${i}`,
    radius: DOT_R,
    fill: '#ff4757',
    stroke: '#ffffff',
    strokeWidth: 2,
    hasControls: false,
    hasBorders: false,
    lockMovementX: d.dir === 'h',
    lockMovementY: d.dir === 'v',
    hoverCursor: d.dir === 'v' ? 'ew-resize' : 'ns-resize',
    excludeFromExport: true,
    opacity: 0.85,
  });
  dot._collageDivider = d;
  dot._collageBound = true;
  dot._collageControl = true;

  handle.on('moving', () => {
    const dd = handle._collageDivider;
    const node = nodeAt(dd.path);
    if (!node) return;
    const c = handle.getCenterPoint();
    if (dd.dir === 'h') {
      if (dd.diag) {
        // 斜切命中钳制：r 钳到端点 r±s/2 不出父区域
        const lo = Math.max(0.12, Math.abs(node.s || 0) / 2 + 0.02);
        node.r = clamp((c.y - dd.py) / dd.ph, lo, 1 - lo);
      } else {
        const skewPx = dd.ph * (node.skew || 0);
        node.r = clamp((c.y - skewPx / 2 - dd.py) / dd.ph, 0.12, 0.88);
        // skew 端点钳制：两端 r 与 r+skew 都留在父区域内（镜像/旋转后的
        // skew 超出旧 min(r,1-r)*0.8 域时拖动不跳变）
        node.skew = clamp(node.skew || 0, 0.02 - node.r, 0.98 - node.r);
      }
    } else if (dd.diag) {
      const lo = Math.max(0.12, Math.abs(node.s || 0) / 2 + 0.02);
      node.r = clamp((c.x - dd.px) / dd.pw, lo, 1 - lo);
    } else {
      const skewPx = dd.pw * (node.skew || 0);
      node.r = clamp((c.x - skewPx / 2 - dd.px) / dd.pw, 0.12, 0.88);
      node.skew = clamp(node.skew || 0, 0.02 - node.r, 0.98 - node.r);
    }
    scheduleDragRelayout(i);
    syncPair(i);
  });
  handle.on('modified', () => flushDragRelayout());
  handle.on('mouseover', () => {
    // 只给淡蓝填充提示，不画蓝线（本地用户 2026-12-23 去不必要的线条）
    handle.set({ fill: 'rgba(0,190,255,0.14)', stroke: 'rgba(0,190,255,0)' });
    dot.set('opacity', 1);
    canvas.requestRenderAll();
  });
  handle.on('mouseout', () => {
    handle.set({ fill: 'rgba(0,190,255,0)', stroke: 'rgba(0,190,255,0)' });
    dot.set('opacity', 0.85);
    canvas.requestRenderAll();
  });
  dot.on('mouseover', () => {
    dot.set('opacity', 1);
    canvas.requestRenderAll();
  });
  dot.on('mouseout', () => {
    dot.set('opacity', 0.85);
    canvas.requestRenderAll();
  });
  dot.on('moving', () => {
    const dd = dot._collageDivider;
    const node = nodeAt(dd.path);
    if (!node) return;
    if (dd.dir === 'h') {
      const endY = clamp(dot.top + DOT_R, dd.py + dd.ph * 0.02, dd.py + dd.ph * 0.98);
      if (dd.diag) {
        // 以当前斜边起点为基准（不用创建时捕获的旧 d.y，拖过分割线后不跳变）
        const y1r = node.r - (node.s || 0) / 2;
        let s = clamp((endY - (dd.py + y1r * dd.ph)) / dd.ph, -0.9, 0.9);
        s = clamp(s, 2 * (0.12 - y1r), 2 * (0.88 - y1r));
        node.s = s;
        node.r = y1r + s / 2;
      } else {
        // endY 已钳在父区域 0.02-0.98，skew 端点天然合法
        node.skew = clamp((endY - (dd.py + node.r * dd.ph)) / dd.ph, 0.02 - node.r, 0.98 - node.r);
      }
    } else {
      const endX = clamp(dot.left + DOT_R, dd.px + dd.pw * 0.02, dd.px + dd.pw * 0.98);
      if (dd.diag) {
        const x1r = node.r - (node.s || 0) / 2;
        let s = clamp((endX - (dd.px + x1r * dd.pw)) / dd.pw, -0.9, 0.9);
        s = clamp(s, 2 * (0.12 - x1r), 2 * (0.88 - x1r));
        node.s = s;
        node.r = x1r + s / 2;
      } else {
        node.skew = clamp((endX - (dd.px + node.r * dd.pw)) / dd.pw, 0.02 - node.r, 0.98 - node.r);
      }
    }
    scheduleDragRelayout(i);
    syncPair(i);
  });
  dot.on('modified', () => flushDragRelayout());
  canvas.add(handle);
  canvas.add(dot);
  handleCache.set(handle.id, handle);
  handleCache.set(dot.id, dot);
  syncPair(i);
}

// 句柄原地同步：relayout 不再销毁重建（保选择/层级/事件），只增删差额。
// 引用缓存避免拖动每帧 getObjects().find 全扫描；用时校验仍在画布上。
function cachedHandle(id) {
  const canvas = canvasEditor.canvas;
  const hit = handleCache.get(id);
  if (hit && canvas.getObjects().includes(hit)) return hit;
  const found = canvas.getObjects().find((o) => o.id === id) || null;
  if (found) handleCache.set(id, found);
  else handleCache.delete(id);
  return found;
}
// 句柄层级：紧贴图框之上、其他素材之下（Q6，本地用户 2026-12-24：素材先于
// 拼贴存在时句柄 canvas.add 在素材之上，抓素材与红点/分割杆重叠处会误拖
// 倾斜/分割，图框图片被带动）。直接 splice _objects 不发事件，避免层级
// 同步污染历史记录/自动保存；已在正确位置或正拖动句柄时不动。
function raiseHandlesAboveFrames() {
  const canvas = canvasEditor.canvas;
  const objs = canvas._objects;
  if (!Array.isArray(objs)) return;
  const isHandle = (o) => /^(divider|skew)-/.test(o.id || '');
  const handles = objs.filter(isHandle);
  if (!handles.length) return;
  const transform = canvas._currentTransform;
  if (transform && transform.target && isHandle(transform.target)) return;
  const isFrameOrWs = (o) => o.id === 'workspace' || String(o.id || '').startsWith('frame-');
  let lastFrame = -1;
  objs.forEach((o, i) => {
    if (isFrameOrWs(o)) lastFrame = i;
  });
  if (lastFrame < 0) return;
  const firstHandle = objs.findIndex(isHandle);
  const contiguous =
    firstHandle === lastFrame + 1 && handles.every((o, k) => objs[firstHandle + k] === o);
  if (contiguous) return;
  const rest = objs.filter((o) => !isHandle(o));
  let insertAt = -1;
  rest.forEach((o, i) => {
    if (isFrameOrWs(o)) insertAt = i;
  });
  rest.splice(insertAt + 1, 0, ...handles);
  canvas._objects = rest;
  canvas.requestRenderAll();
}
function syncDividers(dividers, activeIndex) {
  const canvas = canvasEditor.canvas;
  dividers.forEach((d, i) => {
    const handle = cachedHandle(`divider-${i}`);
    const dot = cachedHandle(`skew-${i}`);
    if (
      handle &&
      dot &&
      handle._collageBound &&
      dot._collageBound &&
      handle._collageDivider &&
      handle._collageDivider.dir === d.dir
    ) {
      handle._collageDivider = d;
      dot._collageDivider = d;
      if (i !== activeIndex) syncPair(i);
    } else {
      createPair(i, d);
    }
  });
  canvas
    .getObjects()
    .filter((o) => {
      const m = /^(?:divider|skew)-(\d+)$/.exec(o.id || '');
      return m && Number(m[1]) >= dividers.length;
    })
    .forEach((o) => canvas.remove(o));
  raiseHandlesAboveFrames();
}

function effectiveGap(ws) {
  const g = Number.isFinite(gap.value) ? gap.value : 0;
  return clamp(g, 0, Math.max(0, Math.min(ws.width, ws.height) - 20));
}
function boxOf(frame, fallback) {
  if (frame._cellBox) return frame._cellBox;
  const pts = frame.clipPath && frame.clipPath.points;
  if (pts && pts.length >= 3) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const bx = Math.min(...xs);
    const by = Math.min(...ys);
    return { x: bx, y: by, w: Math.max(...xs) - bx, h: Math.max(...ys) - by };
  }
  if (Number.isFinite(frame.frameLeft) && frame.frameWidth > 0) {
    return { x: frame.frameLeft, y: frame.frameTop, w: frame.frameWidth, h: frame.frameHeight };
  }
  return fallback;
}

// 图框尖角多边形（cover 计算用）：relayout 存 _cellPoly；旧对象无此字段
// 时退回 clipPath 点（圆角采样为内接多边形略保守不足）或盒矩形，
// 下一次 relayout 即补上尖角多边形。
export function framePolygon(frame) {
  if (frame._cellPoly && frame._cellPoly.length >= 3) return frame._cellPoly;
  const pts = frame.clipPath && frame.clipPath.points;
  if (pts && pts.length >= 3) return pts.map((pt) => [pt.x, pt.y]);
  const box = boxOf(frame, null);
  return box ? rectPoints(box) : null;
}

export function frameHasImage(frame) {
  return isRealFrameImage(frame);
}

function isRealFrameImage(frame) {
  return (
    !!frame &&
    /^frame-\d+$/.test(frame.id || '') &&
    frame.width > 0 &&
    frame.height > 0 &&
    !isPlaceholderFrame(frame)
  );
}

// 当前角度下不漏底的最小 scaleX（Ctrl+滚轮/悬浮栏缩放下限）
export function frameCoverMinScale(frame) {
  if (!isRealFrameImage(frame)) return 0;
  const poly = framePolygon(frame);
  if (!poly) return 0;
  const ratioY = frame.scaleX ? Math.abs((frame.scaleY || frame.scaleX) / frame.scaleX) : 1;
  return rotatedCoverScale(poly, frame.width, frame.height, frame.angle || 0, ratioY);
}

// 相对 cover 倍率（手动放大倍数）：_coverZoom 是单一权威，旋转/relayout
// 只读它算 scale，绝不每帧从当前 scale 反算（连续旋转会漂移）。
// 手动缩放入口（悬浮栏/Ctrl+滚轮/缩放手柄）负责更新它。
export function setFrameCoverZoom(frame, zoom) {
  if (frame && Number.isFinite(zoom)) frame._coverZoom = clamp(zoom, 1, 100);
  return frame ? frame._coverZoom : 1;
}
function coverZoomOf(frame, cover) {
  if (Number.isFinite(frame._coverZoom) && frame._coverZoom >= 1) {
    return clamp(frame._coverZoom, 1, 100);
  }
  const zoom = cover > 0 ? clamp((frame.scaleX || cover) / cover, 1, 100) : 1;
  frame._coverZoom = zoom;
  return zoom;
}

// 旋转/缩放后防漏底。默认只放大不缩小（平移钳制/缩放手柄/relayout 兜底，
// 并同步 _coverZoom 记录手动倍率）；bidirectional 时（旋转入口）scale
// 精确设为 _coverZoom×当前角度 cover：角度变大等比放大、变小等比缩小
// 回去，始终刚好覆盖不漏画布背景（本地用户 2026-12-23 推翻只放大）。
// 中心钳进可行区间。占位图/非拼贴对象不处理。
export function ensureFrameCover(frame, opts = {}) {
  if (!isRealFrameImage(frame)) return false;
  const poly = framePolygon(frame);
  if (!poly) return false;
  const ratioY = frame.scaleX ? Math.abs((frame.scaleY || frame.scaleX) / frame.scaleX) : 1;
  const cover = rotatedCoverScale(poly, frame.width, frame.height, frame.angle || 0, ratioY);
  if (!(cover > 0)) return false;
  const center = frame.getCenterPoint();
  let changed = false;
  if (opts.bidirectional) {
    const target = coverZoomOf(frame, cover) * cover * (1 + 1e-9);
    if (Math.abs((frame.scaleX || 0) - target) > target * 1e-9) {
      frame.set({ scaleX: target, scaleY: target * ratioY });
      frame.setPositionByOrigin(new fabric.Point(center.x, center.y), 'center', 'center');
      changed = true;
    }
  } else if ((frame.scaleX || 0) < cover * (1 - 1e-9)) {
    frame.set({ scaleX: cover, scaleY: cover * ratioY });
    frame.setPositionByOrigin(new fabric.Point(center.x, center.y), 'center', 'center');
    changed = true;
  }
  if (!opts.bidirectional) {
    // 非旋转入口同步手动倍率（缩放手柄改了 scale 在此记录）
    frame._coverZoom = clamp((frame.scaleX || cover) / cover, 1, 100);
  }
  const clamped = clampCoverCenter(
    poly,
    frame.getCenterPoint(),
    frame.width,
    frame.height,
    frame.angle || 0,
    frame.scaleX,
    frame.scaleY
  );
  const cur = frame.getCenterPoint();
  if (Math.abs(clamped.x - cur.x) > 1e-6 || Math.abs(clamped.y - cur.y) > 1e-6) {
    frame.setPositionByOrigin(new fabric.Point(clamped.x, clamped.y), 'center', 'center');
    changed = true;
  }
  if (changed) frame.setCoords();
  return changed;
}

// 框内图片旋转：先在旧角度下定格相对倍率（仅首次/未记录时派生，之后
// _coverZoom 为权威不反算），再旋转并双向等比缩放至刚好覆盖。
export function rotateFrameImage(frame, angle) {
  if (!isRealFrameImage(frame)) return false;
  const coverOld = frameCoverMinScale(frame);
  if (coverOld > 0) coverZoomOf(frame, coverOld);
  frame.rotate(angle);
  const changed = ensureFrameCover(frame, { bidirectional: true });
  frame.setCoords();
  return changed;
}

// 删除框内图片：图框保留并原地回空占位，可重新拖图；显式删除不进版式
// 暂存。占位图/分割杆/红点不可删（返回 false）。完成后 fire
// object:modified 触发历史/自动保存，撤销靠历史快照恢复真实图片。
export function deleteFrameImage(frame) {
  const canvas = canvasEditor?.canvas;
  if (!canvas || !isRealFrameImage(frame)) return false;
  const m = /^frame-(\d+)$/.exec(frame.id || '');
  const idx = m ? Number(m[1]) - 1 : 0;
  const box = boxOf(frame, {
    x: frame.frameLeft || 0,
    y: frame.frameTop || 0,
    w: frame.frameWidth || frame.width,
    h: frame.frameHeight || frame.height,
  });
  frame._coverZoom = 1;
  frame._cellSig = '';
  if (frame.extension) {
    const ext = { ...frame.extension };
    delete ext.effectStack;
    delete ext.filters;
    delete ext.layerMask;
    delete ext.adjustment;
    delete ext.adjust;
    delete ext.clipping;
    frame.set('extension', ext);
  }
  frame.__fxCache = null;
  if (frame.filters && frame.filters.length) {
    frame.filters = [];
    if (frame.applyFilters) frame.applyFilters();
  }
  frame.set({
    angle: 0,
    flipX: false,
    flipY: false,
    cropX: 0,
    cropY: 0,
    opacity: 1,
    excludeFromExport: true,
    visible: false,
  });
  frame._phKey = `${idx}|${Math.round(box.w)}x${Math.round(box.h)}`;
  frame._phBox = { ...box };
  applyFrameInteraction(frame);
  if (canvas.getActiveObject() === frame) canvas.discardActiveObject();
  // 令牌校验：占位加载期间框被恢复/填入真实图（restoreFrameState 递增
  // 同一令牌）时，旧回调不得再 relayout+fire modified 污染历史
  const token = (frame._restoreToken || 0) + 1;
  frame._restoreToken = token;
  frame.setSrc(placeholderSrc(box.w, box.h, `图片${idx + 1}`), () => {
    if (frame._restoreToken !== token || !isPlaceholderFrame(frame)) return;
    if (!canvas.getObjects().includes(frame)) return;
    frame.set({ visible: true });
    relayout({ pruneStale: false });
    frame.setCoords();
    canvas.fire('object:modified', { target: frame });
    canvas.requestRenderAll();
  });
  canvas.requestRenderAll();
  return true;
}

// 悬浮栏「恢复」语义快照：只存图片语义状态（src/角度/翻转/相对构图/
// 相对倍率/效果），不存布局字段与 clipPath——恢复时按当前 cell 重建
// 几何，绝不回写旧布局（旧 enliven 替换对象丢 _cellPoly/_cellBox/
// _cellSig/hasBorders，导致漏底且图框不可编辑，本地用户 2026-12-23）。
export function snapshotFrameState(frame) {
  if (!frame || !/^frame-\d+$/.test(frame.id || '')) return null;
  const rel = relOf(frame);
  frame._coverZoom = rel.zoom;
  return {
    src: frame.getSrc ? frame.getSrc() || '' : '',
    width: frame.width,
    height: frame.height,
    angle: frame.angle || 0,
    flipX: !!frame.flipX,
    flipY: !!frame.flipY,
    opacity: frame.opacity ?? 1,
    cropX: frame.cropX || 0,
    cropY: frame.cropY || 0,
    ratioY: frame.scaleX ? Math.abs((frame.scaleY || frame.scaleX) / frame.scaleX) : 1,
    nx: rel.nx,
    ny: rel.ny,
    zoom: rel.zoom,
    extension: frame.extension ? JSON.parse(JSON.stringify(frame.extension)) : undefined,
  };
}

export function restoreFrameState(frame, snap) {
  const canvas = canvasEditor?.canvas;
  if (!canvas || !frame || !snap) return false;
  const token = (frame._restoreToken || 0) + 1;
  frame._restoreToken = token;
  const apply = () => {
    if (frame._restoreToken !== token) return;
    frame.set({
      width: snap.width,
      height: snap.height,
      angle: snap.angle,
      flipX: snap.flipX,
      flipY: snap.flipY,
      opacity: snap.opacity,
      cropX: snap.cropX,
      cropY: snap.cropY,
      extension: snap.extension ? JSON.parse(JSON.stringify(snap.extension)) : undefined,
      excludeFromExport: false,
    });
    frame.__fxCache = null;
    frame._coverZoom = clamp(snap.zoom || 1, 1, 100);
    frame._phKey = '';
    const box = boxOf(frame, null);
    const cover = frameCoverMinScale(frame);
    if (cover > 0) {
      const scale = frame._coverZoom * cover;
      frame.set({ scaleX: scale, scaleY: scale * (snap.ratioY || 1) });
    }
    if (box) {
      frame.setPositionByOrigin(
        new fabric.Point(box.x + snap.nx * box.w, box.y + snap.ny * box.h),
        'center',
        'center'
      );
    }
    applyFrameInteraction(frame);
    ensureFrameCover(frame, { bidirectional: true });
    frame.dirty = true;
    frame.setCoords();
    canvas.setActiveObject(frame);
    canvas.fire('object:modified', { target: frame });
    canvas.requestRenderAll();
  };
  const curSrc = frame.getSrc ? frame.getSrc() || '' : '';
  if (snap.src && snap.src !== curSrc) {
    frame.setSrc(snap.src, apply);
  } else {
    apply();
  }
  return true;
}

// 手动平移钳制（home 调用）：旋转时按本地系可行区间钳中心，不露底
export function clampFrameCenter(frame) {
  if (!isRealFrameImage(frame)) return;
  ensureFrameCover(frame);
}

export function relayout(opts = {}) {
  const { activeIndex = -1, pruneStale = true, persist = true, dragging = false } = opts;
  const canvas = canvasEditor?.canvas;
  if (!canvas) return false;
  const ws = getWorkspace();
  if (!ws || !state.tree || !(ws.width > 0) || !(ws.height > 0)) return false;
  const gapVal = effectiveGap(ws);
  const g = gapVal / 2;
  const cells = [];
  const dividers = [];
  computeCells(
    state.tree,
    g,
    g,
    ws.width - gapVal,
    ws.height - gapVal,
    cells,
    dividers,
    [],
    [],
    gapVal
  );
  const byId = new Map();
  let frameTotal = 0;
  canvas.getObjects().forEach((o) => {
    if (/^frame-\d+$/.test(o.id || '')) {
      byId.set(o.id, o);
      frameTotal += 1;
    }
  });
  const frames = cells.map((_, i) => byId.get(`frame-${i + 1}`));
  if (frames.some((f) => !f) || frameTotal !== cells.length) {
    // stale tree：图框已被删/模板已换，旧 tree 不能再复活句柄或劫持新图框
    if (pruneStale) {
      removeHandles();
      state.tree = null;
      persistTree();
      canvas.requestRenderAll();
    }
    return false;
  }
  const radiusVal = clamp(Number.isFinite(radius.value) ? radius.value : 0, 0, 80);
  cells.forEach((cell, i) => {
    const frame = frames[i];
    applyFrameInteraction(frame);
    // cell 签名未变跳过 clipPath 重建/重定位：拖一条分割线时只有相邻
    // 图框变化，其余框每帧重建是拖动卡顿主因之一。签名含几何+圆角+
    // 占位状态；手动平移不改 cell，跳过不会重置用户构图。
    const placeholderSig = isPlaceholderFrame(frame);
    const sig = JSON.stringify([
      cell.x,
      cell.y,
      cell.w,
      cell.h,
      cell.clips || null,
      cell.poly || null,
      radiusVal,
      placeholderSig ? frame._phKey || 'ph' : 'img',
      // dragging 只影响占位分支（cover 缩放 vs setSrc 定版）；真实图计入
      // 会让拖动首/末帧全框签名翻转、全量重建 clipPath
      placeholderSig && dragging ? 1 : 0,
      // 角度变了必须重检覆盖（旋转入口已 ensure，这里兜底历史/恢复对象）
      Math.round((frame.angle || 0) * 1000),
    ]);
    if (frame._cellSig === sig && frame.clipPath) return;
    frame._cellSig = sig;
    const fx = cell.x;
    const fy = cell.y;
    const fw = Math.max(10, cell.w);
    const fh = Math.max(10, cell.h);
    // 先捕获旧盒/中心/缩放，relayout 保留用户在框内的平移与缩放，不重置裁剪
    const oldBox = boxOf(frame, { x: fx, y: fy, w: fw, h: fh });
    const oldCenter = frame.getCenterPoint
      ? frame.getCenterPoint()
      : { x: fx + fw / 2, y: fy + fh / 2 };
    const oldScaleX = frame.scaleX || 1;
    const oldScaleY = frame.scaleY || 1;
    const oldPoly = framePolygon(frame);
    frame.set({ frameLeft: fx, frameTop: fy, frameWidth: fw, frameHeight: fh });
    let bbox = { x: fx, y: fy, w: fw, h: fh };
    const clipPts =
      cell.clips && cell.clips.length ? clipRectToPolygon(fx, fy, fw, fh, cell.clips) : null;
    if (clipPts && clipPts.length >= 3) {
      const xs = clipPts.map((p) => p[0]);
      const ys = clipPts.map((p) => p[1]);
      bbox = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
      frame.set({ skewX: 0, skewY: 0 });
      frame.clipPath = new fabric.Polygon(
        roundedPolygonPoints(clipPts, radiusVal).map(([px, py]) => ({ x: px, y: py })),
        { absolutePositioned: true }
      );
    } else if (cell.poly && cell.poly.length >= 3) {
      // diag 间隙已在 geometry 沿法线退满 gap，这里不再内缩（此前内缩 gap/4 只有一半）
      const xs = cell.poly.map((p) => p[0]);
      const ys = cell.poly.map((p) => p[1]);
      bbox = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
      frame.set({ skewX: 0, skewY: 0 });
      frame.clipPath = new fabric.Polygon(
        roundedPolygonPoints(cell.poly, radiusVal).map(([px, py]) => ({ x: px, y: py })),
        { absolutePositioned: true }
      );
    } else {
      frame.set({ skewX: 0, skewY: 0 });
      const r = Math.min(radiusVal, fw / 2, fh / 2);
      if (r > 0) {
        const rectPts = [
          [fx, fy],
          [fx + fw, fy],
          [fx + fw, fy + fh],
          [fx, fy + fh],
        ];
        frame.clipPath = new fabric.Polygon(
          roundedPolygonPoints(rectPts, r).map(([px, py]) => ({ x: px, y: py })),
          { absolutePositioned: true }
        );
      } else {
        frame.clipPath = new fabric.Rect({
          left: fx,
          top: fy,
          width: fw,
          height: fh,
          absolutePositioned: true,
        });
      }
    }
    frame._cellBox = bbox;
    // 尖角多边形供旋转 cover 计算（圆角采样点是内接多边形，会低估漏底）
    frame._cellPoly =
      clipPts && clipPts.length >= 3
        ? clipPts
        : cell.poly && cell.poly.length >= 3
        ? cell.poly
        : rectPoints(bbox);
    const placeholder = isPlaceholderFrame(frame);
    frame.excludeFromExport = placeholder;
    if (placeholder) {
      frame._phBox = { ...bbox };
      if (dragging) {
        // 拖动中不 setSrc 新占位 SVG：异步加载期间图片是旧自然尺寸，
        // 盖不住新盒、底部漏棋盘格（截图2）。改把现有占位图 cover
        // 缩放到新盒（不拉伸文字），定版 relayout 再换精确尺寸标签。
        const m = /\|(\d+)x(\d+)$/.exec(frame._phKey || '');
        const natW = m ? Number(m[1]) : frame.width || bbox.w;
        const natH = m ? Number(m[2]) : frame.height || bbox.h;
        const cover = Math.max(bbox.w / natW, bbox.h / natH);
        frame.set({
          left: bbox.x + (bbox.w - natW * cover) / 2,
          top: bbox.y + (bbox.h - natH * cover) / 2,
          width: natW,
          height: natH,
          scaleX: cover,
          scaleY: cover,
          angle: 0,
          cropX: 0,
          cropY: 0,
          flipX: false,
          flipY: false,
        });
        frame.setCoords();
        return;
      }
      frame.set({
        left: bbox.x,
        top: bbox.y,
        width: bbox.w,
        height: bbox.h,
        scaleX: 1,
        scaleY: 1,
        angle: 0,
        cropX: 0,
        cropY: 0,
        flipX: false,
        flipY: false,
      });
      const key = `${i}|${Math.round(bbox.w)}x${Math.round(bbox.h)}`;
      if (frame._phKey !== key) {
        frame._phKey = key;
        frame.setSrc(placeholderSrc(bbox.w, bbox.h, `图片${i + 1}`), () => {
          // 异步加载完成时按最新盒尺寸落位，旧尺寸的迟到回调不覆盖新布局
          const b = frame._phBox;
          if (b && isPlaceholderFrame(frame)) {
            frame.set({ left: b.x, top: b.y, width: b.w, height: b.h, scaleX: 1, scaleY: 1 });
            frame.setCoords();
          }
          canvas.requestRenderAll();
        });
      }
    } else {
      frame._phKey = '';
      if (frame.width > 0 && frame.height > 0) {
        const ratioY = oldScaleX ? Math.abs(oldScaleY / oldScaleX) : 1;
        // cover 按当前旋转角精确计算：带角度的图片换版式/间隙/尺寸后
        // 仍完全覆盖图框，绝不漏出画布背景（本地用户 2026-12-23）
        const coverOld = rotatedCoverScale(
          oldPoly || rectPoints(oldBox),
          frame.width,
          frame.height,
          frame.angle || 0,
          ratioY
        );
        // 相对倍率以 _coverZoom 为权威（已记录不反算防拖动漂移），
        // 未记录才从旧 scale/旧 cover 派生；下限 1、上限 100
        const zoom =
          Number.isFinite(frame._coverZoom) && frame._coverZoom >= 1
            ? clamp(frame._coverZoom, 1, 100)
            : coverOld > 0
            ? clamp(oldScaleX / coverOld, 1, 100)
            : 1;
        frame._coverZoom = zoom;
        const scale =
          rotatedCoverScale(frame._cellPoly, frame.width, frame.height, frame.angle || 0, ratioY) *
          zoom;
        const nx = oldBox.w > 0 ? clamp((oldCenter.x - oldBox.x) / oldBox.w, -0.5, 1.5) : 0.5;
        const ny = oldBox.h > 0 ? clamp((oldCenter.y - oldBox.y) / oldBox.h, -0.5, 1.5) : 0.5;
        frame.set({ scaleX: scale, scaleY: scale * ratioY });
        const wanted = { x: bbox.x + nx * bbox.w, y: bbox.y + ny * bbox.h };
        const center = clampCoverCenter(
          frame._cellPoly,
          wanted,
          frame.width,
          frame.height,
          frame.angle || 0,
          scale,
          scale * ratioY
        );
        frame.setPositionByOrigin(new fabric.Point(center.x, center.y), 'center', 'center');
      }
    }
    frame.setCoords();
  });
  syncDividers(dividers, activeIndex);
  if (persist && activeIndex < 0) persistTree();
  canvas.requestRenderAll();
  return true;
}

// 面板打开时对齐恢复的画布：句柄事件在 JSON 恢复后丢失，需重绑；
// 占位图框不进 JSON，缺失的按 tree 补回（已有真实图框时才补，零图框不复活旧拼贴）
export function syncOnActivate() {
  syncCountFromTree();
  const canvas = canvasEditor?.canvas;
  const ws = getWorkspace();
  if (!canvas || !ws || !state.tree) return;
  const gapVal = effectiveGap(ws);
  const cells = [];
  computeCells(
    state.tree,
    gapVal / 2,
    gapVal / 2,
    ws.width - gapVal,
    ws.height - gapVal,
    cells,
    [],
    [],
    [],
    gapVal
  );
  const existing = cells.filter((_, i) =>
    canvas.getObjects().some((o) => o.id === `frame-${i + 1}`)
  ).length;
  const frameTotal = canvas.getObjects().filter((o) => /^frame-\d+$/.test(o.id || '')).length;
  if (!existing || frameTotal > cells.length) return;
  if (existing < cells.length) {
    cells.forEach((cell, i) => {
      if (!canvas.getObjects().some((o) => o.id === `frame-${i + 1}`)) {
        createFrame(i, cell);
      }
    });
    ws.sendToBack();
  }
  relayout({ pruneStale: false, persist: false });
}

// 滑杆手动改值同步未钳制基准，换尺寸缩放才不会丢原始间隙/圆角。
// input 高频（60Hz）只 rAF 合并 dragging relayout：占位框 cover 缩放
// 不反复 setSrc、persistTree 不逐帧写 localStorage（审计 A #4）；
// 松手 change 定版（占位 setSrc 精确尺寸+persist），400ms debounce
// 兜底键盘/失焦等不触发 change 的路径。busy 期间定版排队，防半成品
// 帧数不一致时 relayout pruneStale 误清 tree。
let pendingSliderRaf = null;
let pendingSliderTimer = null;
let pendingSliderSettle = false;
function cancelSliderRelayout() {
  if (pendingSliderRaf !== null) cancelAnimationFrame(pendingSliderRaf);
  if (pendingSliderTimer !== null) clearTimeout(pendingSliderTimer);
  pendingSliderRaf = null;
  pendingSliderTimer = null;
}
function settleSliderRelayout() {
  cancelSliderRelayout();
  if (state.busy) {
    pendingSliderSettle = true;
    return;
  }
  relayout();
}
function scheduleSliderRelayout() {
  if (pendingSliderRaf === null) {
    pendingSliderRaf = requestAnimationFrame(() => {
      pendingSliderRaf = null;
      if (!state.busy) relayout({ dragging: true, persist: false });
    });
  }
  if (pendingSliderTimer !== null) clearTimeout(pendingSliderTimer);
  pendingSliderTimer = setTimeout(settleSliderRelayout, 400);
}
export function onGapInput() {
  state.gapRaw = gap.value;
  scheduleSliderRelayout();
}
export function onRadiusInput() {
  state.radiusRaw = radius.value;
  scheduleSliderRelayout();
}
export function onGapChange() {
  state.gapRaw = gap.value;
  settleSliderRelayout();
}
export function onRadiusChange() {
  state.radiusRaw = radius.value;
  settleSliderRelayout();
}

// 画布尺寸变化：拼贴图框主动重新铺满新画布（间隙/圆角按短边比例缩放，
// 未钳制基准保存在 state 里，往返换尺寸不丢值）；非拼贴元素已由
// setSize 等比 contain 处理。帧数与叶数不一致（恢复途中/无拼贴）不动作，
// 绝不在恢复期 prune tree。
function onSizeChange(w, h) {
  const ws = getWorkspace();
  if (!ws || !(w > 0) || !(h > 0)) return;
  const prev = state.lastSize;
  state.lastSize = { w, h };
  if (!state.tree) return;
  // busy 时也先等比缩放间隙/圆角（applyLayout 定版 relayout 用新值铺满），
  // 只跳过 relayout 本身，否则缩放量永久丢失
  if (prev && (prev.w !== w || prev.h !== h)) {
    const factor = Math.min(w, h) / Math.min(prev.w, prev.h);
    if (Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 1e-9) {
      if (state.gapRaw == null) state.gapRaw = gap.value;
      if (state.radiusRaw == null) state.radiusRaw = radius.value;
      state.gapRaw *= factor;
      state.radiusRaw *= factor;
      gap.value = clamp(Math.round(state.gapRaw), 0, 60);
      radius.value = clamp(Math.round(state.radiusRaw), 0, 80);
    }
  }
  if (state.busy) return;
  const frames = canvasEditor.canvas
    .getObjects()
    .filter((o) => /^frame-\d+$/.test(o.id || '')).length;
  if (frames !== countLeaves(state.tree)) return;
  relayout({ pruneStale: false });
}

let sizeListenerEditor = null;
// 全局注册（home 挂载时调用，不依赖拼贴面板打开）：换尺寸主动铺满。
// 面板 setup 也调用，幂等。
export function initCollage(editor) {
  if (!editor) return;
  canvasEditor = editor;
  if (sizeListenerEditor === editor || editor.__kuaituCollageSizeBound) return;
  sizeListenerEditor = editor;
  editor.__kuaituCollageSizeBound = true;
  const ws = getWorkspace();
  if (ws && ws.width > 0 && ws.height > 0) {
    state.lastSize = { w: ws.width, h: ws.height };
  }
  editor.on('sizeChange', onSizeChange);
  // 旋转/缩放兜底：任何入口（手柄/属性面板/快捷键）改了框内图片角度或
  // 缩放，实时检测覆盖并等比例放大到不漏底。ensure 只改 scale/位置，
  // 不触发 rotating/scaling 本身，无递归；程序化 set 不触发这些事件，
  // 悬浮栏入口另有直接调用。
  const guardCover = (opt) => {
    const o = opt && opt.target;
    if (o && /^frame-\d+$/.test(o.id || '') && ensureFrameCover(o)) {
      editor.canvas.requestRenderAll();
    }
  };
  // 旋转入口双向等比（角度变小等比缩小回去）；scaling/modified 只钳
  // 下限并同步 _coverZoom，不反向改用户手动缩放
  const guardRotate = (opt) => {
    const o = opt && opt.target;
    if (o && /^frame-\d+$/.test(o.id || '') && ensureFrameCover(o, { bidirectional: true })) {
      editor.canvas.requestRenderAll();
    }
  };
  editor.canvas.on('object:rotating', guardRotate);
  editor.canvas.on('object:scaling', guardCover);
  editor.canvas.on('object:modified', guardCover);
  // 删除入口解耦：DeleteHotKeyPlugin（packages/core）经 editor 回调删
  // 框内图片转占位，不直接 import src runtime
  editor.__kuaituDeleteFrameImage = deleteFrameImage;
  editor.__kuaituFrameHasImage = frameHasImage;
  // JSON/自动保存恢复的旧图框可能仍 selectable，统一套不可选无边线
  editor.canvas
    .getObjects()
    .filter((o) => /^frame-\d+$/.test(o.id || ''))
    .forEach((o) => applyFrameInteraction(o));
}

// 面板数值拖动 scrub/双击输入/归零：范围与滑杆一致（间隔 0-60、
// 圆度 0-80，取整钳制）。settle=false 走 input 路径（rAF 合并），
// settle=true 走 change 定版（persist），与滑杆同语义。
export function setGapValue(value, settle = false) {
  gap.value = clampSliderValue(value, 0, 60);
  if (settle) onGapChange();
  else onGapInput();
  return gap.value;
}
export function setRadiusValue(value, settle = false) {
  radius.value = clampSliderValue(value, 0, 80);
  if (settle) onRadiusChange();
  else onRadiusInput();
  return radius.value;
}
// 间隔+圆度一键归零：两值先落位再一次定版 relayout，不中间闪一帧
export function resetGapRadius() {
  gap.value = 0;
  radius.value = 0;
  state.radiusRaw = 0;
  onGapChange();
}
