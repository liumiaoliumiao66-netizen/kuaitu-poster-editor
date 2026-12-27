// Element type system (本地用户 confirmed matrix, 2026-12-23).
//
// Every canvas object resolves to one kind, and the kind decides which
// effect-stack entries may be ADDED, which preset entrances show, which
// layer-panel sections (filter/mask) show, and which quick-bar controls
// show. Effects already on an object are never removed or hidden by this
// module: an old photo carrying bevel keeps rendering it and the panel
// still lists it as adjustable/deletable; only the "add effect" buttons
// and preset entrances are filtered.
//
// Kinds: text 文字 (editable), title 标题预设 (transparent glyph image,
// or an editable preset object re-added from the title library), image
// 图片 (photo), material 素材 (sticker/label/decoration), frame 图框图
// (collage frame image), shape 形状 (rect/circle/line/path/...: material-
// like slim effects but fill/gradient kept, since a shape's fill IS its
// content), group 组合 (slim silhouette effects, no fill), adjustment
// 调整图层 (own sliders in the layer panel, no effect entrances).
//
// The tag lives in extension.elementKind. `extension` is already in
// ServersPlugin.getExtensionKey(), so the tag rides autosave, templates,
// copy/clone (extension key) and grouping (children keep their objects)
// with no serialization change. New objects are stamped by source at
// creation (material library -> material, imported photo -> image, title
// preset -> title, frame id -> frame, text tool -> text); old objects
// without a tag are inferred by resolveElementKind() and stamped on
// first panel/quick-bar sync via ensureElementKind().
//
// Pure data + pure functions, no vue/fabric/DOM, so the decision table
// can be unit-tested in node (same pattern as fxSpec.js).

export const ELEMENT_KINDS = [
  'text',
  'title',
  'image',
  'material',
  'frame',
  'shape',
  'group',
  'adjustment',
  'globalVignette',
];

export const KIND_LABELS = {
  text: '文字',
  title: '标题预设',
  image: '图片',
  material: '素材',
  frame: '图框图',
  shape: '形状',
  group: '组合',
  adjustment: '调整图层',
  globalVignette: '全局暗角',
};

// Full effect-stack catalogue, panel display order.
export const ALL_EFFECT_TYPES = [
  'stroke',
  'dropShadow',
  'innerShadow',
  'outerGlow',
  'backGlow',
  'innerGlow',
  'bevel',
  'gradientOverlay',
  'patternOverlay',
  'satin',
  'longShadow',
  'extrude3d',
  'gloss',
  'sparkle',
  'edgeFx',
];

// Which effect types may be added per kind. Existing stack entries of
// other types stay visible/adjustable/deletable (see panelEffectList).
export const EFFECT_WHITELIST = {
  // 文字: full stack (bevel/gradient+texture overlay/satin/long shadow/
  // stroke/shadow/inner+outer glow/edgeFx/sparkle/...).
  text: [...ALL_EFFECT_TYPES],
  // 标题预设: same text-class effects on the glyph silhouette.
  title: [...ALL_EFFECT_TYPES],
  // 图片: stroke/shadow/inner+outer glow only (filter/adjust/mask live
  // in the layer panel; no bevel/satin/long shadow/edgeFx/text presets).
  image: ['stroke', 'dropShadow', 'innerShadow', 'outerGlow', 'innerGlow'],
  // 素材: shadow/outer glow/back glow/stroke only (+ opacity/blend).
  // backGlow （外光线） is text/title/material only (本地用户 2026-12-24):
  // photos and frame images do not get it.
  material: ['stroke', 'dropShadow', 'outerGlow', 'backGlow'],
  // 图框图: filter/adjust only, no effect-stack additions at all.
  frame: [],
  // 形状: slim silhouette effects + fill-like overlays; no text-class
  // bevel/satin/long shadow/edgeFx/sparkle/gloss/extrude.
  shape: [
    'stroke',
    'dropShadow',
    'innerShadow',
    'outerGlow',
    'innerGlow',
    'gradientOverlay',
    'patternOverlay',
  ],
  // 组合: silhouette effects only.
  group: ['stroke', 'dropShadow', 'innerShadow', 'outerGlow', 'innerGlow'],
  adjustment: [],
  globalVignette: [],
};

// Per-kind capabilities beyond the effect whitelist.
//   builtinPresets: 内置特效预设 (textFx BUILTIN_PRESETS, fill+stack)
//   warp/charAdjust: 弯曲文字 / 单字调整 (editable text only)
//   faceBrightness: 字面亮度 row
//   fillOpacity/blend: 图层属性 rows (填充不透明 / 图层混合)
//   userPresets:    saved effect-preset entrance (stack filtered on apply)
//   filters/mask:   layer-panel 滤镜 / 图层蒙版 sections
//   adjust:         单图调色面板 (image/material/frame)
//   clip:           创建剪贴蒙版 entrance
//   quick:          floating quick-bar control groups
export const KIND_CAPS = {
  text: {
    builtinPresets: true,
    warp: true,
    charAdjust: true,
    faceBrightness: true,
    fillOpacity: true,
    blend: true,
    userPresets: true,
    filters: false,
    mask: false,
    clip: true,
    quick: {
      textRow: true,
      fill: true,
      size: true,
      opacity: true,
      angle: true,
      center: true,
      flip: true,
      layerOps: true,
      download: false,
    },
  },
  title: {
    builtinPresets: true,
    warp: false,
    charAdjust: false,
    faceBrightness: true,
    fillOpacity: true,
    blend: true,
    userPresets: true,
    filters: false,
    mask: false,
    clip: true,
    quick: {
      textRow: false,
      fill: false,
      size: true,
      opacity: true,
      angle: true,
      center: true,
      flip: true,
      layerOps: true,
      download: false,
    },
  },
  image: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: false,
    blend: false,
    userPresets: true,
    filters: true,
    adjust: true,
    mask: true,
    clip: true,
    quick: {
      textRow: false,
      fill: false,
      size: true,
      opacity: true,
      angle: true,
      center: true,
      flip: true,
      layerOps: true,
      download: false,
    },
  },
  material: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: true,
    blend: true,
    userPresets: false,
    filters: false,
    adjust: true,
    mask: false,
    clip: false,
    quick: {
      textRow: false,
      fill: false,
      size: true,
      opacity: false,
      angle: true,
      center: true,
      flip: true,
      layerOps: true,
      download: false,
    },
  },
  frame: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: false,
    blend: false,
    userPresets: false,
    filters: true,
    adjust: true,
    mask: false,
    clip: false,
    quick: {
      textRow: false,
      fill: false,
      size: true,
      opacity: false,
      angle: true,
      center: false,
      flip: true,
      layerOps: false,
      download: true,
    },
  },
  shape: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: true,
    blend: true,
    userPresets: true,
    filters: false,
    mask: false,
    clip: true,
    quick: {
      textRow: false,
      fill: true,
      size: true,
      opacity: true,
      angle: true,
      center: true,
      flip: true,
      layerOps: true,
      download: false,
    },
  },
  group: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: true,
    blend: true,
    userPresets: true,
    filters: false,
    mask: false,
    clip: false,
    quick: {
      textRow: false,
      fill: false,
      size: true,
      opacity: true,
      angle: true,
      center: true,
      flip: true,
      layerOps: true,
      download: false,
    },
  },
  adjustment: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: false,
    blend: false,
    userPresets: false,
    filters: false,
    mask: false,
    clip: false,
    quick: {
      textRow: false,
      fill: false,
      size: false,
      opacity: false,
      angle: false,
      center: false,
      flip: false,
      layerOps: true,
      download: false,
    },
  },
  globalVignette: {
    builtinPresets: false,
    warp: false,
    charAdjust: false,
    faceBrightness: false,
    fillOpacity: false,
    blend: false,
    userPresets: false,
    filters: false,
    adjust: false,
    mask: false,
    clip: false,
    quick: {
      textRow: false,
      fill: false,
      size: false,
      opacity: false,
      angle: false,
      center: false,
      flip: false,
      layerOps: false,
      download: false,
    },
  },
};

const TEXT_TYPES = ['text', 'i-text', 'textbox'];
const SHAPE_TYPES = [
  'rect',
  'circle',
  'triangle',
  'polygon',
  'polyline',
  'line',
  'path',
  'ellipse',
  'arrow',
  'thinTailArrow',
];

export const isTextType = (obj) => !!obj && TEXT_TYPES.includes(obj.type);
// Collage frame mark (collage/runtime.js, PC baseline): id frame-N
// (frame-tmp-N only transiently while relayout renumbers slots).
export const isFrameId = (id) => /^frame-(tmp-)?\d+$/.test(String(id || ''));
// Infrastructure that never gets a kind: workspace, guides, collage
// divider/skew handles.
export const isControlObject = (obj) =>
  !obj ||
  obj.id === 'workspace' ||
  obj.type === 'GuideLine' ||
  !!obj.isGuideLine ||
  !!obj._collageControl ||
  /^(divider|skew)-/.test(String(obj.id || ''));

// A stored tag is honoured only when it is still compatible with the
// object: a copied frame (fresh uuid id) is a plain image again, a text
// tag on an image (or vice versa) is stale, and a smart-object group
// legitimately carries its child's kind.
function tagCompatible(kind, obj) {
  const type = obj.type || '';
  switch (kind) {
    case 'frame':
      return isFrameId(obj.id);
    case 'text':
      return isTextType(obj) || type === 'group';
    case 'title':
      return isTextType(obj) || type === 'image' || type === 'group';
    case 'image':
    case 'material':
      // Raster kinds only on raster/smart-object objects; a stale tag
      // on a shape/group/adjustment layer must not stick.
      return type === 'image' || type === 'group';
    case 'shape':
      return SHAPE_TYPES.includes(type) || type === 'group';
    case 'group':
      return type === 'group' || type === 'activeSelection';
    case 'adjustment':
      return !!(obj.extension && obj.extension.adjustment);
    case 'globalVignette':
      return obj.id === 'global-vignette' || !!(obj.extension && obj.extension.globalVignette);
    default:
      return false;
  }
}

// Resolve the kind of a live object or a serialized plain object.
// Returns null for workspace/guides/controls/multi-selection.
export function resolveElementKind(obj) {
  if (isControlObject(obj)) return null;
  if (obj.type === 'activeSelection') return null;
  // Global vignette identity is structural (id or extension tag) and wins
  // over any stale raster/shape tag.
  if (obj.id === 'global-vignette' || (obj.extension && obj.extension.globalVignette)) {
    return 'globalVignette';
  }
  // Frame identity is structural (id + clip geometry owned by the
  // collage runtime) and wins over any stale tag.
  if (obj.type === 'image' && isFrameId(obj.id)) return 'frame';
  // Editable text is always kind text, even when re-added from the
  // title-preset library and stamped 'title' (fontStyle.vue): the
  // stamp hid font/vertical/spacing/fill in the quick bar and warp/
  // charAdjust in the effect panel (本地用户 2026-12-23). 'title' remains
  // for transparent glyph images / groups only.
  if (isTextType(obj)) return 'text';
  const ext = obj.extension && typeof obj.extension === 'object' ? obj.extension : null;
  // Adjustment layers are structural too: a stale raster tag on one
  // must not reclassify it.
  if (ext && ext.adjustment) return 'adjustment';
  const tag = ext && ext.elementKind;
  if (tag && ELEMENT_KINDS.includes(tag) && tagCompatible(tag, obj)) return tag;
  // Inference for old/untagged objects.
  if (isTextType(obj)) return 'text';
  if (obj.type === 'image') {
    // Title-preset origin is only decidable when a source marked it;
    // a bare transparent glyph image is indistinguishable from a
    // sticker, so it defaults to image (re-adding it from the title
    // library stamps it title; right-click only swaps image/material).
    if (ext && (ext.titlePreset || ext.origin === 'font-style')) return 'title';
    return 'image';
  }
  if (SHAPE_TYPES.includes(obj.type)) return 'shape';
  if (obj.type === 'group') {
    // Imported SVG decorations arrive as groups named by the importer.
    if (obj.name === 'defaultSVG' || obj.name === 'svg元素') return 'material';
    return 'group';
  }
  // Unknown decoration-like object: slim material treatment.
  return 'material';
}

export const kindLabel = (kind) => KIND_LABELS[kind] || '';
export const capsForKind = (kind) => KIND_CAPS[kind] || null;
export const allowedEffectTypes = (kind) => [...(EFFECT_WHITELIST[kind] || [])];
export const isEffectAllowed = (kind, type) => (EFFECT_WHITELIST[kind] || []).includes(type);

// Existing stack entries are always listed (adjustable/deletable), even
// when their type is not addable for the kind any more.
export const panelEffectList = (stack) => [...(stack || [])];
// Preset/style application is an entrance: keep only addable types.
export const filterEffectStackForKind = (stack, kind) =>
  (stack || []).filter((e) => e && isEffectAllowed(kind, e.type));

// Stamp by source at creation time. Replaces the extension object
// (shallow copy) instead of mutating it: fabric clone() can share the
// extension reference, and retagging a copy must not retag the original.
export function stampElementKind(obj, kind) {
  if (!obj || !ELEMENT_KINDS.includes(kind)) return null;
  const ext = obj.extension && typeof obj.extension === 'object' ? { ...obj.extension } : {};
  ext.elementKind = kind;
  obj.extension = ext;
  return kind;
}

// Resolve + persist the tag so the next autosave/template/copy carries
// it. No-op for controls/multi-selection. Returns the kind.
export function ensureElementKind(obj) {
  const kind = resolveElementKind(obj);
  if (!kind) return null;
  if (!obj.extension || obj.extension.elementKind !== kind) stampElementKind(obj, kind);
  return kind;
}

// Manual correction is image <-> material only (right-click menu).
// Returns the target kind to offer, or null when not convertible.
export function convertTargetKind(obj) {
  if (!obj || obj.type !== 'image' || isFrameId(obj.id)) return null;
  const kind = resolveElementKind(obj);
  if (kind === 'image') return 'material';
  if (kind === 'material') return 'image';
  return null;
}

export function setElementKind(obj, kind) {
  if (convertTargetKind(obj) !== kind) return false;
  stampElementKind(obj, kind);
  return true;
}
