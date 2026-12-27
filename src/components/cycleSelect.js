// Overlap cycle-select (本地用户 2026-12-24): interval-clicking an overlap
// stack cycles the selection down the layer order (top -> ... -> top),
// a fast double-click edits the currently selected layer instead.
//
// Why capture-phase interception: fabric's own mousedown would switch
// the selection to the topmost layer before any canvas 'mouse:down'
// handler runs, so a lower selected layer could never be double-click
// edited or dragged from the overlap. When the active object is one of
// >=2 candidates under the pointer we swallow the press and decide on
// release / movement:
//   - release without drag  -> schedule the cycle after DBL_WINDOW_MS;
//     a second press inside the window cancels it and becomes a
//     double-click edit of the current layer (never a layer change).
//   - drag past threshold   -> cancel, replay a synthetic mousedown to
//     fabric with the other candidates temporarily non-evented, so the
//     current layer drags with fabric's native transform/offset.
//   - double-click replay   -> same trick with synthetic
//     mousedown/mouseup/dblclick, so text editing (fabric enters it on
//     mouseup) / group child editing keep their native handlers.
// First click on a stack (active object not in it) is never intercepted:
// fabric selects the top layer immediately, no delay.
//
// Candidates are real layers only: visible, selectable, evented,
// unlocked. Workspace/guides, collage divider/skew handles and collage
// frames (frame-N, incl. placeholders) never enter the cycle -- a
// material over a frame cycles among materials only, the frame image
// keeps its bare-frame click / layer-panel routes (frame isolation,
// Q6). Adjustment layers are full-canvas and excluded too. Groups are
// one candidate; children are not cycled individually. Hit testing is
// fabric's own _checkTarget with getPointer(e, true), the exact
// findTarget口径 (bbox polygon, per-pixel only where the object opts
// in), no new per-pixel rule.
import { isControlObject, isFrameId, resolveElementKind } from './effects/elementType.js';

const DBL_WINDOW_MS = 350;
const DRAG_THRESHOLD_PX = 4;
const LABEL_MS = 800;

const KIND_CN = {
  text: '文字',
  title: '标题',
  image: '图片',
  material: '素材',
  shape: '形状',
  group: '组合',
};

function isLocked(o) {
  const ext = o.extension || {};
  return (
    !!ext.isLocked ||
    (ext.lockMode && ext.lockMode !== 'none') ||
    (o.lockMovementX && o.lockMovementY)
  );
}

function isCandidate(o) {
  if (!o || o.visible === false || o.selectable === false || o.evented === false) return false;
  if (isControlObject(o) || isFrameId(o.id)) return false;
  const ext = o.extension || {};
  if (ext.adjustment || ext.__tempGroupText) return false;
  if (isLocked(o)) return false;
  return true;
}

function displayName(o) {
  const raw = typeof o.name === 'string' ? o.name.trim() : '';
  const generic = ['defaultSVG', 'svg元素', 'image', 'textbox', 'i-text', 'text', 'group', 'rect'];
  if (raw && !generic.includes(raw)) return raw.length > 12 ? raw.slice(0, 12) + '…' : raw;
  const ext = o.extension || {};
  if (ext.pointText || ext.titlePreset || ext.origin === 'font-style') return '标题';
  return KIND_CN[resolveElementKind(o)] || '素材';
}

export function installCycleSelect(canvas) {
  if (!canvas || !canvas.wrapperEl || !canvas.upperCanvasEl) return () => undefined;
  const wrapper = canvas.wrapperEl;
  let pending = null; // { from, candidates, pointer, timer }
  let press = null; // { x, y, pointer, candidates, active, second, dragging }
  let suppressNativeUntil = 0;
  let labelEl = null;
  let outlineEl = null;
  let labelTimer = 0;
  let fadeTimer = 0;

  const candidatesAt = (pointer) => {
    const objs = canvas.getObjects();
    const out = [];
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if (!isCandidate(o)) continue;
      const hit =
        typeof canvas._checkTarget === 'function'
          ? canvas._checkTarget(pointer, o, pointer)
          : o.containsPoint(pointer);
      if (hit) out.push(o);
    }
    return out;
  };

  const sameOrder = (a, b) => a.length === b.length && a.every((o, i) => o === b[i]);

  const cancelPending = () => {
    if (pending) clearTimeout(pending.timer);
    pending = null;
  };

  const hideLabel = () => {
    clearTimeout(labelTimer);
    clearTimeout(fadeTimer);
    if (labelEl) labelEl.remove();
    if (outlineEl) outlineEl.remove();
    labelEl = null;
    outlineEl = null;
  };

  // PS/Figma-style stack feedback: small dark chip above the selection
  // box ("2/3 · 图片"), blue accent edge, pointer-events none, fades
  // out; existing fabric selection box is the highlight, plus a brief
  // outline echo for unrotated objects (rotated bbox would misalign).
  const showLabel = (obj, index, total) => {
    hideLabel();
    const rect = obj.getBoundingRect();
    const wrapW = wrapper.clientWidth || rect.left + rect.width;
    const wrapH = wrapper.clientHeight || rect.top + rect.height;
    labelEl = document.createElement('div');
    labelEl.className = 'kt-cycle-label';
    labelEl.textContent = index + 1 + '/' + total + ' · ' + displayName(obj);
    labelEl.style.cssText =
      'position:absolute;z-index:60;pointer-events:none;white-space:nowrap;' +
      'background:rgba(24,26,31,0.92);color:#f2f4f8;font-size:12px;line-height:1;' +
      'padding:6px 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.14);' +
      'border-left:3px solid #2d8cf0;box-shadow:0 4px 14px rgba(0,0,0,0.35);' +
      'opacity:0;transition:opacity 160ms ease;font-family:inherit;';
    wrapper.appendChild(labelEl);
    const lw = labelEl.offsetWidth;
    const lh = labelEl.offsetHeight;
    let left = rect.left + rect.width / 2 - lw / 2;
    left = Math.max(6, Math.min(left, Math.max(6, wrapW - lw - 6)));
    // Below the selection (clear of the quick bar that floats above it
    // and of the rotate handle under the bottom edge); fall back above
    // only when there is no room below.
    let top = rect.top + rect.height + 38;
    if (top + lh > wrapH - 6) top = Math.max(6, rect.top - lh - 10);
    labelEl.style.left = left + 'px';
    labelEl.style.top = top + 'px';
    if (!obj.angle || obj.angle % 360 === 0) {
      outlineEl = document.createElement('div');
      outlineEl.className = 'kt-cycle-outline';
      outlineEl.style.cssText =
        'position:absolute;z-index:59;pointer-events:none;border:2px solid #2d8cf0;' +
        'border-radius:2px;opacity:0;transition:opacity 160ms ease;box-sizing:border-box;' +
        'left:' +
        (rect.left - 2) +
        'px;top:' +
        (rect.top - 2) +
        'px;' +
        'width:' +
        (rect.width + 4) +
        'px;height:' +
        (rect.height + 4) +
        'px;';
      wrapper.appendChild(outlineEl);
    }
    requestAnimationFrame(() => {
      if (labelEl) labelEl.style.opacity = '1';
      if (outlineEl) outlineEl.style.opacity = '0.9';
    });
    labelTimer = setTimeout(() => {
      if (labelEl) labelEl.style.opacity = '0';
      if (outlineEl) outlineEl.style.opacity = '0';
      fadeTimer = setTimeout(hideLabel, 200);
    }, LABEL_MS);
  };

  const fireCycle = () => {
    const p = pending;
    pending = null;
    if (!p) return;
    // Revalidate everything that could have changed during the window:
    // deletion (incl. Delete key), lock/hide, drag-away, undo replacing
    // objects, selection moved elsewhere, text editing started.
    if (canvas.getActiveObject() !== p.from) return;
    if (!canvas.getObjects().includes(p.from)) return;
    if (!isCandidate(p.from) || p.from.isEditing) return;
    if (canvas.isDrawingMode || canvas.skipTargetFind || canvas.selection === false) return;
    const now = candidatesAt(p.pointer);
    if (!sameOrder(now, p.candidates) || !now.includes(p.from)) return;
    const idx = now.indexOf(p.from);
    const next = now[(idx + 1) % now.length];
    canvas.setActiveObject(next);
    canvas.requestRenderAll();
    showLabel(next, (idx + 1) % now.length, now.length);
  };

  const scheduleCycle = (from, candidates, pointer) => {
    cancelPending();
    pending = {
      from,
      candidates,
      pointer,
      timer: setTimeout(fireCycle, DBL_WINDOW_MS),
    };
  };

  // Replay native fabric events aimed at the current layer: other
  // candidates are non-evented only for the synchronous dispatch, so
  // findTarget resolves to the active layer (or its control corner).
  const replayToActive = (types, clientX, clientY, others) => {
    const saved = others.map((o) => o.evented);
    others.forEach((o) => {
      o.evented = false;
    });
    try {
      for (const type of types) {
        const ev = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 0,
          buttons: type === 'mousedown' ? 1 : 0,
          detail: types.length > 1 ? 2 : 1,
        });
        ev.__ktCycleSynthetic = true;
        canvas.upperCanvasEl.dispatchEvent(ev);
      }
    } finally {
      others.forEach((o, i) => {
        // Only undo our own temporary false; a handler that deliberately
        // changed evented during dispatch keeps its value.
        if (o.evented === false) o.evented = saved[i];
      });
    }
  };

  const onMouseDownCapture = (e) => {
    if (e.__ktCycleSynthetic) return;
    if (e.target !== canvas.upperCanvasEl) return;
    // A fresh real press ends any previous native click/dblclick
    // suppression, so clicking blank/another stack right after an
    // intercepted click keeps its native click/dblclick.
    suppressNativeUntil = 0;
    press = null;
    const hadPending = pending;
    // Any new press that is not the double-click second press cancels a
    // scheduled cycle: shift/ctrl multi-select, right click, clicking
    // blank / another stack / a control handle all reset (spec 5/6).
    const isPlainLeft = e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!isPlainLeft) {
      cancelPending();
      return;
    }
    if (canvas.isDrawingMode || canvas.skipTargetFind || canvas.selection === false) {
      cancelPending();
      return;
    }
    const active = canvas.getActiveObject();
    if (!active || active.type === 'activeSelection' || active.isEditing) {
      cancelPending();
      return;
    }
    if (!isCandidate(active)) {
      // e.g. a collage frame is programmatically active: clicking a
      // material over it must select the material natively (Q6 path).
      cancelPending();
      return;
    }
    const pointer = canvas.getPointer(e, true);
    // Control handles (scale/rotate/lock) are not canvas clicks.
    if (
      typeof active._findTargetCorner === 'function' &&
      active._findTargetCorner(pointer, false)
    ) {
      cancelPending();
      return;
    }
    const candidates = candidatesAt(pointer);
    if (candidates.length < 2 || !candidates.includes(active)) {
      cancelPending();
      return;
    }
    // Intercept: swallow so fabric cannot jump to the top layer.
    e.preventDefault();
    e.stopPropagation();
    const second = !!(
      hadPending &&
      hadPending.from === active &&
      sameOrder(hadPending.candidates, candidates)
    );
    cancelPending();
    press = {
      x: e.clientX,
      y: e.clientY,
      pointer,
      candidates,
      active,
      second,
      dragging: false,
    };
    suppressNativeUntil = Date.now() + 700;
  };

  const onMouseMoveCapture = (e) => {
    if (!press || press.dragging) return;
    if (!(e.buttons & 1)) {
      // mouseup happened outside the window: drop the stale press
      // instead of replaying a ghost drag on re-entry.
      press = null;
      return;
    }
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return;
    // Dragging the current layer: hand the press back to fabric at the
    // original point so its transform offset is exact; subsequent real
    // moves drive the drag. No cycle is scheduled for this press.
    press.dragging = true;
    const others = press.candidates.filter((o) => o !== press.active);
    replayToActive(['mousedown'], press.x, press.y, others);
    suppressNativeUntil = Date.now() + 700;
  };

  const onMouseUpCapture = (e) => {
    if (!press) return;
    const p = press;
    press = null;
    suppressNativeUntil = Date.now() + 700;
    if (p.dragging) return; // fabric owns the drag; its mouseup follows
    if (e.button !== undefined && e.button !== 0) return;
    // Pair with the swallowed mousedown: fabric/business must not see
    // an unpaired mouse:up for a press they never saw.
    e.preventDefault();
    e.stopPropagation();
    // No long-hold guard: a slow press-release is still a click, and a
    // second press right after release is still a double-click (browser
    // click semantics); only the gap after release decides.
    if (p.second) {
      // Fast double-click: edit the current layer, never cycle. Replay
      // after this mouseup dispatch finishes (native order is up ->
      // dblclick; entering text editing before fabric's mouse:up could
      // let its up-handler disturb the fresh editing state).
      const active = p.active;
      const others = p.candidates.filter((o) => o !== active);
      const { x, y } = p;
      queueMicrotask(() => {
        if (
          !press &&
          canvas.getActiveObject() === active &&
          canvas.getObjects().includes(active) &&
          isCandidate(active) &&
          !active.isEditing &&
          canvas.selection !== false &&
          !canvas.isDrawingMode
        ) {
          // Full native sequence, not just dblclick: fabric IText
          // enters editing in its mouseup handler (__lastSelected),
          // and the following dblclick only selects the word. Group
          // child editing listens to mouse:dblclick. Replaying
          // down/up/dblclick preserves both native paths.
          replayToActive(['mousedown', 'mouseup', 'dblclick'], x, y, others);
        }
      });
    } else {
      scheduleCycle(p.active, p.candidates, p.pointer);
    }
  };

  // The browser still generates click/dblclick for swallowed presses;
  // a native dblclick would findTarget the top layer and edit that.
  const onClickCapture = (e) => {
    if (e.__ktCycleSynthetic) return;
    if (e.target !== canvas.upperCanvasEl) return;
    if (Date.now() <= suppressNativeUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onKeyDown = (e) => {
    if (!pending) return;
    if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Escape') cancelPending();
  };
  const onObjectGone = (opt) => {
    if (pending && opt && pending.candidates.includes(opt.target)) cancelPending();
  };
  const onSelectionCleared = () => cancelPending();
  const onBlur = () => {
    cancelPending();
    if (press && press.dragging) {
      // Finalize a replayed fabric drag whose real mouseup was lost.
      const ev = new MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
        clientX: press.x,
        clientY: press.y,
        button: 0,
        buttons: 0,
      });
      ev.__ktCycleSynthetic = true;
      canvas.upperCanvasEl.dispatchEvent(ev);
    }
    press = null;
  };

  wrapper.addEventListener('mousedown', onMouseDownCapture, true);
  wrapper.addEventListener('click', onClickCapture, true);
  wrapper.addEventListener('dblclick', onClickCapture, true);
  window.addEventListener('mousemove', onMouseMoveCapture, true);
  window.addEventListener('mouseup', onMouseUpCapture, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('blur', onBlur);
  canvas.on('object:removed', onObjectGone);
  canvas.on('object:moving', onObjectGone);
  canvas.on('object:modified', onObjectGone);
  canvas.on('selection:cleared', onSelectionCleared);
  canvas.on('selection:created', onSelectionCleared);
  canvas.on('selection:updated', onSelectionCleared);
  canvas.on('mouse:wheel', onSelectionCleared);

  return () => {
    cancelPending();
    hideLabel();
    wrapper.removeEventListener('mousedown', onMouseDownCapture, true);
    wrapper.removeEventListener('click', onClickCapture, true);
    wrapper.removeEventListener('dblclick', onClickCapture, true);
    window.removeEventListener('mousemove', onMouseMoveCapture, true);
    window.removeEventListener('mouseup', onMouseUpCapture, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', onBlur);
    canvas.off('object:removed', onObjectGone);
    canvas.off('object:moving', onObjectGone);
    canvas.off('object:modified', onObjectGone);
    canvas.off('selection:cleared', onSelectionCleared);
    canvas.off('selection:created', onSelectionCleared);
    canvas.off('selection:updated', onSelectionCleared);
    canvas.off('mouse:wheel', onSelectionCleared);
  };
}
