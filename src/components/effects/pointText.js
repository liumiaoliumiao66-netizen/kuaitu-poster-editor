// Point text (PS 点文本) for title presets, 2026-12-24.
//
// Title presets are fabric Textboxes (paragraph text): the box width is
// fixed at design time (760px), deleting chars never shrinks the
// selection box and spaced/overlong text wraps inside it. Point text
// instead derives the box width from the content: width = longest
// manually-broken line, no automatic wrapping, manual Enter lines kept.
//
// Low-risk route (no IText swap): keep the Textbox class and every
// existing system (vertical mode, per-char styles, effect stack, font
// loading, autosave) and only refit the width at well-defined moments.
// The marker lives in extension.pointText, which already rides
// autosave/templates/copy/right-click-save via getExtensionKey(), so a
// point title saved as a new preset stays point text when re-inserted.
// Ordinary text-tool textboxes are never marked and keep wrapping.

export function isPointText(o) {
  return !!o && o.type === 'textbox' && !!(o.extension && o.extension.pointText);
}

export function markPointText(o) {
  if (!o || o.type !== 'textbox') return false;
  if (!o.extension || typeof o.extension !== 'object') o.extension = {};
  o.extension.pointText = true;
  return true;
}

const graphemeSeg =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
function graphemeCount(s) {
  const str = String(s || '');
  return graphemeSeg ? [...graphemeSeg.segment(str)].length : [...str].length;
}

// Vertical titles (extension.vertical, or every manual line is a single
// grapheme) keep the established column width fontSize*1.2; fitting to
// the 1-char content width would squeeze the column.
function isVerticalText(o) {
  if (o.extension && o.extension.vertical) return true;
  const lines = String(o.text || '').split('\n');
  return lines.length > 1 && lines.every((l) => graphemeCount(l) <= 1);
}

// Anchor that must not jump while the box refits, by text alignment:
// left keeps the left edge, center the centre, right the right edge.
function anchorPoint(o) {
  const align = o.textAlign || 'left';
  const x = align === 'right' ? 'right' : align === 'center' ? 'center' : 'left';
  return o.getPointByOrigin(x, 'top');
}

function shiftByCanvasDelta(o, dx, dy) {
  if (!dx && !dy) return;
  if (!o.group) {
    o.left += dx;
    o.top += dy;
    return;
  }
  // left/top are group-local; convert the canvas delta through the
  // inverse linear part of the group's transform matrix.
  const m = o.group.calcTransformMatrix();
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return;
  o.left += (m[3] * dx - m[2] * dy) / det;
  o.top += (-m[1] * dx + m[0] * dy) / det;
}

// Last fitted state, persisted in extension so ratios/anchors survive
// autosave/undo rebuilds. This is load-bearing: by the time a
// text:changed handler runs, fabric has already mutated the geometry
// (auto-expanded width to dynamicMinWidth keeping left fixed, wrapped
// height), so ratios or anchors computed from the current box are
// contaminated. Everything is therefore computed against the last
// stable fitted state, and the stored anchor is only reused when the
// object has not been moved since (left/top unchanged, same align).
function readState(o) {
  const s = o.extension && o.extension._ptState;
  return s && typeof s === 'object' && s.w > 0 ? s : null;
}
function writeState(o) {
  const anchor = anchorPoint(o);
  o.extension._ptState = {
    left: Math.round(o.left * 100) / 100,
    top: Math.round(o.top * 100) / 100,
    w: Math.round(o.width * 100) / 100,
    h: Math.round(o.height * 100) / 100,
    align: o.textAlign || 'left',
    ax: Math.round(anchor.x * 100) / 100,
    ay: Math.round(anchor.y * 100) / 100,
  };
}
function adjustBaseSize(o, state, oldW, oldH) {
  const ext = o.extension || {};
  if (!ext.baseSize || !(ext.baseSize.w > 0)) return;
  const fromW = state ? state.w : oldW;
  const fromH = state ? state.h : oldH;
  if (!(fromW > 0)) return;
  ext.baseSize = {
    w: Math.round(ext.baseSize.w * (o.width / fromW) * 10) / 10,
    h:
      ext.baseSize.h > 0 && fromH > 0
        ? Math.round(ext.baseSize.h * ((o.height || fromH) / fromH) * 10) / 10
        : ext.baseSize.h,
  };
}

// Refit the box width to the content. Returns true when anything moved.
// opts.growOnly: while editing, only grow (never wrap, never shrink
// under the cursor); the shrink happens on editing exit.
// opts.adjustBase: extension.baseSize is the 100% baseline for the
// toolbar percentage. Content/metric changes (typing, font family,
// spacing, per-char size, vertical toggle) are not scaling, so the
// baseline follows the fitted-size ratio and the percentage stays put.
// Glyph scaling (font size, corner-drag bake) and pure geometry
// corrections (width-handle snap-back, selection refit) pass
// adjustBase:false so the percentage tracks the true glyph scale.
// opts.fresh: preset insertion; ignore any state saved into the preset.
export function fitPointText(o, opts) {
  const options = opts || {};
  if (!isPointText(o) || !o.initDimensions || o._pointFitting) return false;
  if (o.isEditing && !options.growOnly) return false;
  o._pointFitting = true;
  try {
    return fitPointTextInner(o, options);
  } finally {
    o._pointFitting = false;
  }
}

function fitPointTextInner(o, options) {
  if (options.fresh && o.extension) delete o.extension._ptState;
  const state = readState(o);
  const oldW = o.width || 0;
  const oldH = o.height || 0;
  o.setCoords();
  const align = o.textAlign || 'left';
  const anchorBefore =
    state &&
    !o.group &&
    state.align === align &&
    Math.abs(o.left - state.left) <= 1 &&
    Math.abs(o.top - state.top) <= 1
      ? { x: state.ax, y: state.ay }
      : anchorPoint(o);
  let target;
  if (isVerticalText(o)) {
    target = (o.fontSize || 60) * 1.2;
  } else {
    // Measure unwrapped: at a huge width calcTextWidth() is the longest
    // manual line, including charSpacing and per-char font sizes.
    o.width = 100000;
    o.initDimensions();
    const content = o.calcTextWidth ? o.calcTextWidth() : 0;
    o.width = oldW;
    // +1px so the fitted width never re-wraps on float equality; an
    // empty title keeps a small grabbable box.
    target = content > 0 ? content + 1 : Math.max(10, (o.fontSize || 60) * 0.5);
  }
  if (options.growOnly && target <= (state ? state.w : oldW) + 0.5) {
    // Shrink deferred to editing exit; restore dimensions at the
    // current width (the measure pass rewrote _textLines) and keep
    // the stored state untouched for the exit fit.
    o.initDimensions();
    o.setCoords();
    return false;
  }
  let changed = false;
  if (Math.abs(target - oldW) >= 0.5) {
    o.width = Math.round(target * 100) / 100;
    changed = true;
  }
  o.initDimensions();
  o.setCoords();
  // Anchor correction also runs when the width was already changed by
  // the caller (vertical toggle, font-size scale) and target matches.
  const anchorAfter = anchorPoint(o);
  const dx = anchorBefore.x - anchorAfter.x;
  const dy = anchorBefore.y - anchorAfter.y;
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
    shiftByCanvasDelta(o, dx, dy);
    o.setCoords();
    changed = true;
  }
  if (options.adjustBase !== false) adjustBaseSize(o, state, oldW, oldH);
  writeState(o);
  if (changed) {
    // Grow-while-typing moved the box; keep the hidden editing
    // textarea (and therefore the caret) glued to the text.
    if (o.isEditing && o.updateTextareaPosition) o.updateTextareaPosition();
    o.__fxCache = null;
    o.dirty = true;
  }
  return changed;
}
