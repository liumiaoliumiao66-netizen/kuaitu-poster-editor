export const cloneTree = (t) => JSON.parse(JSON.stringify(t));

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finiteOr = (v, fallback) => (Number.isFinite(v) ? v : fallback);

// 校验版式树（localStorage 恢复的旧/坏数据不能让 computeCells 崩或越界）
export function isValidTree(tree, depth = 0) {
  if (!tree || typeof tree !== 'object' || depth > 8) return false;
  if (tree.leaf) return true;
  if (tree.diag) {
    return (
      (tree.diag === 'h' || tree.diag === 'v') && Number.isFinite(tree.r) && Number.isFinite(tree.s)
    );
  }
  return (
    (tree.d === 'h' || tree.d === 'v') &&
    Number.isFinite(tree.r) &&
    (tree.skew === undefined || Number.isFinite(tree.skew)) &&
    isValidTree(tree.a, depth + 1) &&
    isValidTree(tree.b, depth + 1)
  );
}

// 多边形裁剪到矩形内（斜切偏移后不冲出父区域，斜边保持平行、间隙均匀）
function clipPolygonToRect(pts, x, y, w, h) {
  const planes = [(p) => p[0] - x, (p) => x + w - p[0], (p) => p[1] - y, (p) => y + h - p[1]];
  let out = pts;
  for (const val of planes) {
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const cur = out[i];
      const prev = out[(i + out.length - 1) % out.length];
      const vc = val(cur);
      const vp = val(prev);
      if (vc >= 0) {
        if (vp < 0) {
          const t = vp / (vp - vc);
          next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
        }
        next.push(cur);
      } else if (vp >= 0) {
        const t = vp / (vp - vc);
        next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
    }
    out = next;
    if (!out.length) break;
  }
  return out;
}

// 计算每个图框的矩形/多边形和分割线位置
export function computeCells(tree, x, y, w, h, cells, dividers, path, clips = [], gap = 0) {
  if (!tree || typeof tree !== 'object' || tree.leaf) {
    cells.push({ x, y, w, h, clips });
    return;
  }
  if (tree.diag === 'h' || tree.diag === 'v') {
    // 斜切组合钳制：端点 r±s/2 必须留在父区域内，否则多边形冲出画布
    const s = clamp(finiteOr(tree.s, 0), -0.9, 0.9);
    const rLo = Math.max(0.02, Math.abs(s) / 2 + 0.02);
    const r = clamp(finiteOr(tree.r, 0.5), rLo, 1 - rLo);
    if (tree.diag === 'h') {
      const y1 = y + h * (r - s / 2);
      const y2 = y + h * (r + s / 2);
      // 两格沿斜边法线各退 gap/2，间隙总宽 = gap（此前共边+relayout 内缩 gap/4 只有一半）
      const lineLen = Math.hypot(w, y2 - y1) || 1;
      const nx = (-(y2 - y1) / lineLen) * (gap / 2);
      const ny = (w / lineLen) * (gap / 2);
      cells.push({
        poly: clipPolygonToRect(
          [
            [x, y],
            [x + w, y],
            [x + w - nx, y2 - ny],
            [x - nx, y1 - ny],
          ],
          x,
          y,
          w,
          h
        ),
        x,
        y,
        w,
        h: h * r,
        clips,
      });
      cells.push({
        poly: clipPolygonToRect(
          [
            [x + nx, y1 + ny],
            [x + w + nx, y2 + ny],
            [x + w, y + h],
            [x, y + h],
          ],
          x,
          y,
          w,
          h
        ),
        x,
        y: y + h * r,
        w,
        h: h * (1 - r),
        clips,
      });
      dividers.push({
        path,
        dir: 'h',
        x,
        y: y1,
        w,
        h: 0,
        px: x,
        py: y,
        pw: w,
        ph: h,
        skew: s,
        diag: true,
      });
    } else {
      const x1 = x + w * (r - s / 2);
      const x2 = x + w * (r + s / 2);
      const lineLen = Math.hypot(x2 - x1, h) || 1;
      const nx = (h / lineLen) * (gap / 2);
      const ny = ((x2 - x1) / lineLen) * (gap / 2);
      cells.push({
        poly: clipPolygonToRect(
          [
            [x, y],
            [x2 - nx, y - ny],
            [x1 - nx, y + h - ny],
            [x, y + h],
          ],
          x,
          y,
          w,
          h
        ),
        x,
        y,
        w: w * r,
        h,
        clips,
      });
      cells.push({
        poly: clipPolygonToRect(
          [
            [x2 + nx, y + ny],
            [x + w, y],
            [x + w, y + h],
            [x1 + nx, y + h + ny],
          ],
          x,
          y,
          w,
          h
        ),
        x: x + w * r,
        y,
        w: w * (1 - r),
        h,
        clips,
      });
      dividers.push({
        path,
        dir: 'v',
        x: x1,
        y,
        w: 0,
        h,
        px: x,
        py: y,
        pw: w,
        ph: h,
        skew: s,
        diag: true,
      });
    }
    return;
  }
  if (tree.d !== 'h' && tree.d !== 'v') {
    cells.push({ x, y, w, h, clips });
    return;
  }
  // skew 端点钳制：分割线两端 r 与 r+skew 都必须留在父区域内。
  // 旧钳制 |skew|<=min(r,1-r)*0.8 会截断镜像/旋转后的合法几何
  // （如 r=0.5,skew=0.4 镜像成 r=0.9,skew=-0.4，端点 0.9/0.5 都合法，
  // 旧钳制却把 skew 截到 -0.08 且不可逆），故改端点式。
  const r = clamp(finiteOr(tree.r, 0.5), 0.02, 0.98);
  const skew = clamp(finiteOr(tree.skew, 0), 0.02 - r, 0.98 - r);
  if (tree.d === 'h') {
    const hh = h * r;
    const yL = y + hh;
    const yR = y + h * (r + skew);
    dividers.push({ path, dir: 'h', x, y: y + hh, w, h: 0, px: x, py: y, pw: w, ph: h, skew });
    const lineLen = Math.hypot(w, yR - yL) || 1;
    const nx = (-(yR - yL) / lineLen) * (gap / 2);
    const ny = (w / lineLen) * (gap / 2);
    const lineA = { x1: x - nx, y1: yL - ny, x2: x + w - nx, y2: yR - ny };
    const lineB = { x1: x + nx, y1: yL + ny, x2: x + w + nx, y2: yR + ny };
    computeCells(
      tree.a,
      x,
      y,
      w,
      Math.max(yL, yR) - y,
      cells,
      dividers,
      [...path, 'a'],
      [...clips, { ...lineA, side: -1 }],
      gap
    );
    computeCells(
      tree.b,
      x,
      Math.min(yL, yR),
      w,
      y + h - Math.min(yL, yR),
      cells,
      dividers,
      [...path, 'b'],
      [...clips, { ...lineB, side: 1 }],
      gap
    );
  } else {
    const ww = w * r;
    const xT = x + ww;
    const xB = x + w * (r + skew);
    dividers.push({ path, dir: 'v', x: x + ww, y, w: 0, h, px: x, py: y, pw: w, ph: h, skew });
    const lineLen = Math.hypot(xB - xT, h) || 1;
    const nx = (h / lineLen) * (gap / 2);
    const ny = (-(xB - xT) / lineLen) * (gap / 2);
    const lineA = { x1: xT - nx, y1: y - ny, x2: xB - nx, y2: y + h - ny };
    const lineB = { x1: xT + nx, y1: y + ny, x2: xB + nx, y2: y + h + ny };
    computeCells(
      tree.a,
      x,
      y,
      Math.max(xT, xB) - x,
      h,
      cells,
      dividers,
      [...path, 'a'],
      [...clips, { ...lineA, side: 1 }],
      gap
    );
    computeCells(
      tree.b,
      Math.min(xT, xB),
      y,
      x + w - Math.min(xT, xB),
      h,
      cells,
      dividers,
      [...path, 'b'],
      [...clips, { ...lineB, side: -1 }],
      gap
    );
  }
}

// 矩形按半平面裁切，得到倾斜后的图框多边形
export function clipRectToPolygon(fx, fy, fw, fh, clips) {
  let pts = [
    [fx, fy],
    [fx + fw, fy],
    [fx + fw, fy + fh],
    [fx, fy + fh],
  ];
  for (const c of clips || []) {
    const dx = c.x2 - c.x1;
    const dy = c.y2 - c.y1;
    const val = (p) => (dx * (p[1] - c.y1) - dy * (p[0] - c.x1)) * c.side;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const vc = val(cur);
      const vp = val(prev);
      if (vc >= -0.01) {
        if (vp < -0.01) {
          const t = vp / (vp - vc);
          out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
        }
        out.push(cur);
      } else if (vp >= -0.01) {
        const t = vp / (vp - vc);
        out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
    }
    pts = out;
    if (!pts.length) break;
  }
  return pts;
}

// 圆角多边形采样点（用 Polygon 裁剪，避免 Path 坐标偏移）
export function roundedPolygonPoints(pts, r) {
  const n = pts.length;
  if (!r || n < 3) return pts;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i + n - 1) % n];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const v1 = [prev[0] - cur[0], prev[1] - cur[1]];
    const v2 = [next[0] - cur[0], next[1] - cur[1]];
    const l1 = Math.hypot(v1[0], v1[1]) || 1;
    const l2 = Math.hypot(v2[0], v2[1]) || 1;
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const p1 = [cur[0] + (v1[0] / l1) * rr, cur[1] + (v1[1] / l1) * rr];
    const p2 = [cur[0] + (v2[0] / l2) * rr, cur[1] + (v2[1] / l2) * rr];
    out.push(p1);
    for (let k = 1; k < 6; k++) {
      const t = k / 6;
      const mt = 1 - t;
      out.push([
        mt * mt * p1[0] + 2 * mt * t * cur[0] + t * t * p2[0],
        mt * mt * p1[1] + 2 * mt * t * cur[1] + t * t * p2[1],
      ]);
    }
    out.push(p2);
  }
  return out;
}

export function thumbCells(layout) {
  if (!layout || !isValidTree(layout.tree)) return [];
  const cells = [];
  computeCells(cloneTree(layout.tree), 2, 2, 96, 129, cells, [], []);
  return cells.map((c) =>
    c.poly
      ? c.poly.map((p) => `${p[0]},${p[1]}`).join(' ')
      : `${c.x},${c.y} ${c.x + c.w},${c.y} ${c.x + c.w},${c.y + c.h} ${c.x},${c.y + c.h}`
  );
}

// ---- 版式整体变换：镜像/旋转分割树，图片内容不镜像不旋转 ----
// 返回 { tree, order }，order[新叶序] = 旧叶序，调用方按 order 把旧图框
// 对象重命名到新位置，relayout 再按相对构图 cover 填满。
// 分割线端点语义：d='h' 左端 y=r、右端 y=r+skew；d='v' 顶端 x=r、
// 底端 x=r+skew；diag='h' 左端 y=r-s/2、右端 y=r+s/2；diag='v' 顶端
// x=r-s/2、底端 x=r+s/2（均为父区域比例）。
export function countLeaves(tree) {
  if (!tree || typeof tree !== 'object' || tree.leaf) return 1;
  if (tree.diag) return 2;
  return countLeaves(tree.a) + countLeaves(tree.b);
}

function xformNode(node, op) {
  if (!node || typeof node !== 'object' || node.leaf) {
    return { tree: { leaf: 1 }, order: [0] };
  }
  if (node.diag === 'h' || node.diag === 'v') {
    const r = finiteOr(node.r, 0.5);
    const s = finiteOr(node.s, 0);
    let diag = node.diag;
    let nr = r;
    let swap = false;
    if (op === 'flipH') {
      if (diag === 'v') {
        nr = 1 - r;
        swap = true;
      }
    } else if (op === 'flipV') {
      if (diag === 'h') {
        nr = 1 - r;
        swap = true;
      }
    } else if (op === 'rotCW') {
      diag = diag === 'h' ? 'v' : 'h';
      if (node.diag === 'h') {
        nr = 1 - r;
        swap = true;
      }
    }
    return {
      tree: { diag, r: nr, s: s === 0 ? 0 : -s },
      order: swap ? [1, 0] : [0, 1],
    };
  }
  const r = finiteOr(node.r, 0.5);
  const skew = finiteOr(node.skew, 0);
  const na = countLeaves(node.a);
  const A = xformNode(node.a, op);
  const B = xformNode(node.b, op);
  let d = node.d;
  let nr = r;
  let swap = false;
  if (op === 'flipH') {
    if (d === 'v') {
      nr = 1 - r;
      swap = true;
    } else {
      nr = r + skew;
    }
  } else if (op === 'flipV') {
    if (d === 'h') {
      nr = 1 - r;
      swap = true;
    } else {
      nr = r + skew;
    }
  } else if (op === 'rotCW') {
    if (d === 'h') {
      d = 'v';
      nr = 1 - r;
      swap = true;
    } else {
      d = 'h';
      nr = r + skew;
    }
  }
  const tree = {
    d,
    r: nr,
    a: swap ? B.tree : A.tree,
    b: swap ? A.tree : B.tree,
  };
  const nskew = skew === 0 ? 0 : -skew;
  if (nskew !== 0 || node.skew !== undefined) tree.skew = nskew;
  const order = swap
    ? [...B.order.map((i) => i + na), ...A.order]
    : [...A.order, ...B.order.map((i) => i + na)];
  return { tree, order };
}

export function transformTree(tree, op) {
  if (!isValidTree(tree)) return null;
  if (op === 'rotCCW') {
    // 左旋 = 右旋三次，order 逐次复合，保证与右旋严格互逆
    let cur = { tree: cloneTree(tree), order: null };
    const n = countLeaves(tree);
    let order = Array.from({ length: n }, (_, i) => i);
    for (let k = 0; k < 3; k++) {
      const step = xformNode(cur.tree, 'rotCW');
      order = step.order.map((mid) => order[mid]);
      cur = step;
    }
    return { tree: cur.tree, order };
  }
  if (op !== 'flipH' && op !== 'flipV' && op !== 'rotCW') return null;
  return xformNode(cloneTree(tree), op);
}

// ---- 框内图片旋转防漏底：精确最小 cover scale ----
// 图框多边形顶点变换到图片本地坐标系 q=R(-θ)P。图片矩形半宽 a=w*sx/2、
// 半高 b=h*sy/2 时，可行中心区间为 cx∈[maxqx-a, minqx+a]、
// cy∈[maxqy-b, minqy+b]，非空条件即 2a>=rangeX 且 2b>=rangeY，与中心
// 位置无关。故最小等比 scale 由顶点极值范围直接给出，不多放一分。
// points 必须是尖角多边形：圆角采样点是内接多边形，会低估支撑极值漏底。
function rotatedExtents(points, angleDeg) {
  const th = ((angleDeg || 0) * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points || []) {
    const px = Array.isArray(p) ? p[0] : p.x;
    const py = Array.isArray(p) ? p[1] : p.y;
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    const qx = px * c + py * s;
    const qy = -px * s + py * c;
    if (qx < minX) minX = qx;
    if (qx > maxX) maxX = qx;
    if (qy < minY) minY = qy;
    if (qy > maxY) maxY = qy;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, maxX, minY, maxY, c, s };
}

// 最小 scaleX（scaleY=scaleX*ratioY）使旋转后的图片完全覆盖图框多边形
export function rotatedCoverScale(points, w, h, angleDeg, ratioY = 1) {
  if (!(w > 0) || !(h > 0)) return 0;
  const ext = rotatedExtents(points, angleDeg);
  if (!ext) return 0;
  const ry = Number.isFinite(ratioY) && ratioY > 0 ? ratioY : 1;
  return Math.max((ext.maxX - ext.minX) / w, (ext.maxY - ext.minY) / (h * ry));
}

// 把图片中心钳进可行区间（平移不露底）；scale 不足时区间为空，
// 退化为钳到区间中点，调用方应先放大到 rotatedCoverScale。
export function clampCoverCenter(points, center, w, h, angleDeg, scaleX, scaleY) {
  const ext = rotatedExtents(points, angleDeg);
  if (!ext || !center) return center;
  const a = (w * Math.abs(scaleX || 0)) / 2;
  const b = (h * Math.abs(scaleY || 0)) / 2;
  const clampAxis = (v, lo, hi) => (lo <= hi ? clamp(v, lo, hi) : (lo + hi) / 2);
  const cx = clampAxis(center.x * ext.c + center.y * ext.s, ext.maxX - a, ext.minX + a);
  const cy = clampAxis(-center.x * ext.s + center.y * ext.c, ext.maxY - b, ext.minY + b);
  return { x: cx * ext.c - cy * ext.s, y: cx * ext.s + cy * ext.c };
}

export function rectPoints(box) {
  return [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ];
}

// ---- 当前版式识别：面板高亮用。树结构+比例（容差内）与预设完全
// 等同时才算命中；拖过分割线/倾斜、或翻转旋转后不等同任一预设时
// 返回 null，面板不高亮并显示「自定义版式」。skew 缺省按 0。
export function treesEqual(a, b, eps = 1e-6) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a.leaf || b.leaf) return !!(a.leaf && b.leaf);
  if (a.diag || b.diag) {
    return (
      a.diag === b.diag &&
      Math.abs(finiteOr(a.r, NaN) - finiteOr(b.r, NaN)) <= eps &&
      Math.abs(finiteOr(a.s, NaN) - finiteOr(b.s, NaN)) <= eps
    );
  }
  return (
    a.d === b.d &&
    Math.abs(finiteOr(a.r, NaN) - finiteOr(b.r, NaN)) <= eps &&
    Math.abs(finiteOr(a.skew, 0) - finiteOr(b.skew, 0)) <= eps &&
    treesEqual(a.a, b.a, eps) &&
    treesEqual(a.b, b.b, eps)
  );
}

export function findMatchingLayout(tree, layoutsByCount) {
  if (!isValidTree(tree) || !layoutsByCount) return null;
  for (const [n, list] of Object.entries(layoutsByCount)) {
    const index = (list || []).findIndex((layout) => treesEqual(tree, layout.tree));
    if (index >= 0) return { count: Number(n), index, name: list[index].name };
  }
  return null;
}

// 面板间隔/圆度数值钳制（滑杆 step=1，取整后钳到 [min,max]；
// 非有限值退回 min，调用方对非法输入另行保留原值）
export function clampSliderValue(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return clamp(Math.round(n), min, max);
}
