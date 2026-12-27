// Panel control spec for the effect stack (phase 2). Pure data + pure
// functions, no vue and no DOM, so the ranges can be unit-tested in node.
// The panel renders every numeric row from FX_SPEC by type instead of probing
// `e.someField !== undefined`, which used to cross-wire parameters (satin grew
// an altitude row, longShadow had no angle row, scrub limits were truncated).
export const BLENDS = [
  ['source-over', '正常'],
  ['multiply', '正片叠底'],
  ['screen', '滤色'],
  ['overlay', '叠加'],
  ['soft-light', '柔光'],
  ['hard-light', '强光'],
  ['darken', '变暗'],
  ['lighten', '变亮'],
  ['difference', '差值'],
];
// k: effect field, l: label, min/max/step: slider + scrub limits, u: unit,
// mul: display multiplier (ratio fields are stored 0..1 and shown as %),
// dir: row gets the rotating SVG dial.
export const FX_SPEC = {
  stroke: [{ k: 'width', l: '粗细', min: 0, max: 40, step: 0.5, u: 'px' }],
  dropShadow: [
    { k: 'distance', l: '距离', min: 0, max: 60, step: 0.5, u: 'px' },
    { k: 'angle', l: '角度', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'blur', l: '模糊', min: 0, max: 60, step: 0.5, u: 'px' },
  ],
  innerShadow: [
    { k: 'distance', l: '距离', min: 0, max: 60, step: 0.5, u: 'px' },
    { k: 'angle', l: '角度', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'blur', l: '模糊', min: 0, max: 60, step: 0.5, u: 'px' },
  ],
  outerGlow: [{ k: 'size', l: '大小', min: 0, max: 80, step: 0.5, u: 'px' }],
  backGlow: [
    { k: 'size', l: '扩散', min: 0, max: 120, step: 0.5, u: 'px' },
    { k: 'blur', l: '柔和', min: 0, max: 120, step: 0.5, u: 'px' },
  ],
  innerGlow: [{ k: 'size', l: '大小', min: 0, max: 80, step: 0.5, u: 'px' }],
  bevel: [
    { k: 'size', l: '大小', min: 1, max: 40, step: 0.5, u: 'px' },
    { k: 'depth', l: '深度', min: 0.2, max: 5, step: 0.1, u: '' },
    { k: 'angle', l: '角度', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'altitude', l: '高度', min: 0, max: 90, step: 0.5, u: '°' },
    { k: 'highlightOpacity', l: '高光不透明', min: 0, max: 100, step: 1, u: '%', mul: 100 },
    { k: 'shadowOpacity', l: '阴影不透明', min: 0, max: 100, step: 1, u: '%', mul: 100 },
  ],
  gradientOverlay: [],
  patternOverlay: [
    { k: 'scale', l: '缩放', min: 10, max: 800, step: 1, u: '%', mul: 100 },
    { k: 'offsetX', l: '横移', min: -300, max: 300, step: 1, u: 'px' },
    { k: 'offsetY', l: '纵移', min: -300, max: 300, step: 1, u: 'px' },
  ],
  satin: [
    { k: 'distance', l: '距离', min: 0, max: 60, step: 0.5, u: 'px' },
    { k: 'angle', l: '角度', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'size', l: '大小', min: 0, max: 60, step: 0.5, u: 'px' },
  ],
  longShadow: [
    { k: 'length', l: '长度', min: 0, max: 300, step: 0.5, u: 'px' },
    { k: 'angle', l: '角度', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'fade', l: '衰减', min: 0, max: 100, step: 1, u: '%', mul: 100 },
  ],
};
// Built-in gradient presets: current field set only (dir/spread/angle/stops).
// Pure vertical/horizontal presets use dir without angle so the engine keeps
// len = h/w * spread instead of stretching on its max(w,h) angle branch; only
// diagonal presets set angle (0-360, 90 = left-to-right, 180 = top-to-bottom).
export const GRADIENT_PRESETS = [
  {
    name: '暖阳',
    dir: 'vertical',
    angle: 135,
    spread: 1,
    stops: ['#ffe45c', '#ff8c00'],
  },
  {
    name: '霓虹',
    dir: 'vertical',
    angle: 45,
    spread: 1,
    stops: ['#ff2d95', '#7c3aed', '#00d4ff'],
  },
  {
    name: '冰蓝',
    dir: 'vertical',
    spread: 1,
    stops: ['#e0f7ff', '#4facfe', '#0057ff'],
  },
  {
    name: '青柠',
    dir: 'vertical',
    angle: 120,
    spread: 1,
    stops: ['#d9f99d', '#22c55e', '#065f46'],
  },
  {
    name: '暮色',
    dir: 'vertical',
    spread: 1,
    stops: ['#1e1b4b', '#7c3aed', '#f472b6'],
  },
  {
    name: '三色金',
    dir: 'horizontal',
    spread: 1,
    stops: ['#fff1a8', '#ffb800', '#7a3e00'],
  },
  {
    name: '径向光',
    dir: 'radial',
    spread: 1,
    stops: ['#fff7cc', '#ff6a00'],
  },
];
// bevel has its own highlight/shadow colours, patternOverlay has none and
// gradientOverlay's colour editor lives inside the gradient block instead.
export const hasColorRow = (t) =>
  t !== 'bevel' && t !== 'patternOverlay' && t !== 'gradientOverlay';
// satin's engine path ignores gradients and patternOverlay has no colour.
export const hasGradBtn = (t) => t !== 'satin' && t !== 'patternOverlay';
export const hasDir = (t) => (FX_SPEC[t] || []).some((p) => p.dir);
// Display value: ratio fields (mul) are shown as rounded integers, px/deg keep
// two decimals so half steps survive.
export function dispVal(e, p) {
  const mul = p.mul || 1;
  const raw = (e[p.k] === undefined ? 0 : e[p.k]) * mul;
  return mul === 1 ? Math.round(raw * 100) / 100 : Math.round(raw);
}
export function setVal(e, p, v) {
  e[p.k] = Number(v) / (p.mul || 1);
}
