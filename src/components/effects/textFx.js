// Built-in short-drama title presets: fill gradient + effect stack, one click.
// Colours follow 本地用户's division: gold on dark = ancient, red = conflict,
// pink-white = sweet romance, silver/blue = suspense.
const grad = (stops) => ({
  type: 'linear',
  gradientUnits: 'percentage',
  coords: { x1: 0, y1: 0, x2: 0, y2: 1 },
  colorStops: stops.map((color, i) => ({ offset: i / (stops.length - 1), color })),
});
const fx = (type, o) => ({ type, enabled: true, opacity: 1, blendMode: 'source-over', ...o });
const stack = (outer, inner, shadow, glow) => [
  fx('stroke', { color: outer, width: 10, position: 'outside' }),
  fx('stroke', { color: inner, width: 4, position: 'outside' }),
  fx('dropShadow', { color: shadow, angle: 45, distance: 8, blur: 8, spread: 0 }),
  ...(glow ? [fx('outerGlow', { color: glow, size: 18, spread: 0 })] : []),
];
export const BUILTIN_PRESETS = [
  {
    name: '金属烫金',
    fill: grad(['#fff3c4', '#f5c542', '#8a5a00']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'hotGoldPhoto', pattern: '', scale: 1.2, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 42, angle: -18, soft: 65, opacity: 0.5 }),
      fx('stroke', { color: '#2a1800', width: 10, position: 'outside' }),
      fx('stroke', { color: '#ffe9a8', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
    ],
  },
  {
    // User-supplied gold-foil photo sticker (2026-12-22), served by the
    // local library since 2026-12-23, referenced by kind only.
    name: '金箔标题',
    fill: grad(['#fff3c4', '#e8b64c', '#8a5a00']),
    effectStack: [
      fx('patternOverlay', {
        textureKind: 'goldPhoto',
        pattern: '',
        scale: 1.6,
        offsetX: -80,
        offsetY: -240,
        opacity: 1,
      }),
      fx('gloss', { color: '#ffffff', size: 42, angle: -18, soft: 65, opacity: 0.55 }),
      fx('stroke', { color: '#2a1800', width: 10, position: 'outside' }),
      fx('stroke', { color: '#ffe9a8', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
    ],
  },
  {
    name: '血红冲击',
    fill: grad(['#ffb3ab', '#e60012', '#6e0008']),
    effectStack: stack('#1a0000', '#ff5a4d', 'rgba(0,0,0,0.7)', '#e60012'),
  },
  {
    name: '粉白甜宠',
    fill: grad(['#ffffff', '#ffc7dd', '#ff7eb6']),
    effectStack: stack('#a4133c', '#ffffff', 'rgba(164,19,60,0.45)', null),
  },
  {
    name: '青蓝流光',
    fill: grad(['#e0fbff', '#38bdf8', '#075985']),
    effectStack: stack('#082f49', '#bae6fd', 'rgba(0,0,0,0.6)', '#38bdf8'),
  },
  {
    name: '紫粉魅惑',
    fill: grad(['#ffe4f7', '#e879f9', '#701a75']),
    effectStack: stack('#2e1065', '#f5d0fe', 'rgba(0,0,0,0.6)', '#d946ef'),
  },
  {
    name: '火焰流光',
    fill: grad(['#fff7ae', '#ff7a00', '#c40000']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'firePhoto', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 38, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#2a0500', width: 10, position: 'outside' }),
      fx('stroke', { color: '#ffb347', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(80,0,0,0.75)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#ff5500', size: 20, spread: 0 }),
    ],
  },
  {
    name: '银白悬疑',
    fill: grad(['#ffffff', '#cbd5e1', '#475569']),
    effectStack: stack('#0f172a', '#f8fafc', 'rgba(0,0,0,0.7)', '#94a3b8'),
  },
  {
    name: '星月流光',
    fill: grad(['#ffffff', '#a5d8ff', '#1d4ed8']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp00', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#0b1e4b', width: 10, position: 'outside' }),
      fx('stroke', { color: '#cfe8ff', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#38bdf8', size: 18, spread: 0 }),
    ],
  },
  {
    name: '冰蓝火焰',
    fill: grad(['#ffffff', '#7dd3fc', '#0369a1']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp01', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#082f49', width: 10, position: 'outside' }),
      fx('stroke', { color: '#bae6fd', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#0ea5e9', size: 18, spread: 0 }),
    ],
  },
  {
    name: '星云紫光',
    fill: grad(['#ffffff', '#c4b5fd', '#6d28d9']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp02', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#2e1065', width: 10, position: 'outside' }),
      fx('stroke', { color: '#e9d5ff', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#a855f7', size: 18, spread: 0 }),
    ],
  },
  {
    name: '金色光斑',
    fill: grad(['#fffbe6', '#fde68a', '#b45309']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp03', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#3a2400', width: 10, position: 'outside' }),
      fx('stroke', { color: '#fff3c4', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#f59e0b', size: 18, spread: 0 }),
    ],
  },
  {
    name: '彩虹羽光',
    fill: grad(['#ffffff', '#fbcfe8', '#38bdf8']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp12', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#334155', width: 10, position: 'outside' }),
      fx('stroke', { color: '#ffffff', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#f472b6', size: 18, spread: 0 }),
    ],
  },
  {
    name: '紫色流纹',
    fill: grad(['#f5d0fe', '#a855f7', '#3b0764']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp14', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#1e0533', width: 10, position: 'outside' }),
      fx('stroke', { color: '#e9d5ff', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#9333ea', size: 18, spread: 0 }),
    ],
  },
  {
    name: '炫彩星芒',
    fill: grad(['#ffffff', '#fde68a', '#f472b6']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp15', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#3b0764', width: 10, position: 'outside' }),
      fx('stroke', { color: '#fff3c4', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#e879f9', size: 18, spread: 0 }),
    ],
  },
  {
    name: '蓝色彗星',
    fill: grad(['#ffffff', '#93c5fd', '#1e40af']),
    effectStack: [
      fx('patternOverlay', { textureKind: 'cp16', pattern: '', scale: 1.4, opacity: 1 }),
      fx('gloss', { color: '#ffffff', size: 40, angle: -18, soft: 60, opacity: 0.45 }),
      fx('stroke', { color: '#0b1e4b', width: 10, position: 'outside' }),
      fx('stroke', { color: '#dbeafe', width: 4, position: 'outside' }),
      fx('dropShadow', { color: 'rgba(0,0,0,0.65)', angle: 45, distance: 8, blur: 8, spread: 0 }),
      fx('outerGlow', { color: '#60a5fa', size: 18, spread: 0 }),
    ],
  },
];

// Procedural texture library: kinds rendered by engine.textureTile, stored
// as textureKind only (no dataURL in autosave).
export const TEXTURE_PRESETS = [
  { kind: 'goldPhoto', name: '金箔贴图' },
  { kind: 'firePhoto', name: '火焰贴图' },
  { kind: 'hotGoldPhoto', name: '烫金贴图' },
  { kind: 'file:frost-ice', name: '霜冰裂纹' },
  { kind: 'file:champagne-silk', name: '香槟丝绸' },
  { kind: 'file:antique-gold', name: '哑光古金' },
  { kind: 'file:red-lacquer', name: '红漆金痕' },
  { kind: 'file:gold-brush', name: '金色刷痕' },
  { kind: 'file:pink-pigment', name: '粉色颜料' },
  { kind: 'ice', name: '冰晶' },
  { kind: 'tangjin', name: '烫金' },
  { kind: 'glow', name: '辉光' },
  { kind: 'cp00', name: '星月流光' },
  { kind: 'cp01', name: '冰蓝火焰' },
  { kind: 'cp02', name: '星云紫光' },
  { kind: 'cp03', name: '星空辉光' },
  { kind: 'cp04', name: '金色光斑' },
  { kind: 'cp05', name: '塑料褶皱' },
  { kind: 'cp06', name: '金色放射' },
  { kind: 'cp07', name: '星光魔法' },
  { kind: 'cp08', name: '蓝色速度' },
  { kind: 'cp09', name: '白色闪电' },
  { kind: 'cp10', name: '青金流光' },
  { kind: 'cp11', name: '紫色闪电' },
  { kind: 'cp12', name: '彩虹羽光' },
  { kind: 'cp13', name: '彩色放射' },
  { kind: 'cp14', name: '紫色流纹' },
  { kind: 'cp15', name: '炫彩星芒' },
  { kind: 'cp16', name: '蓝色彗星' },
];
