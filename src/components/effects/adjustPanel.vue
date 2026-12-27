<script>
let adjustClipboard = null;
</script>

<script setup>
import {
  computed,
  inject,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  toRaw,
  watch,
} from 'vue';
import {
  ADJUST_DEFAULTS,
  ADJUST_PRESETS,
  applyAdjustImageData,
  getAdjust,
  isAdjustDefault,
  resetAdjust,
  setAdjust,
} from './adjust.js';
import { setFxScrubbing } from './engine.js';
import { applyAdjustToAll, collectAdjustTargets, unifyAdjustToSource } from './globalAdjust.js';
import { resolveElementKind } from './elementType.js';

const props = defineProps({
  obj: { type: Object, default: null },
});

const canvasEditor = inject('canvasEditor');

const GROUPS = [
  {
    id: 'tone',
    label: '影调',
    keys: [
      { key: 'exposure', label: '曝光' },
      { key: 'brightness', label: '亮度' },
      { key: 'contrast', label: '对比度' },
      { key: 'highlights', label: '高光' },
      { key: 'shadows', label: '阴影' },
    ],
  },
  {
    id: 'color',
    label: '色彩',
    keys: [
      { key: 'saturation', label: '饱和度' },
      { key: 'vibrance', label: '自然饱和' },
      { key: 'temp', label: '色温' },
      { key: 'tint', label: '色调' },
    ],
  },
  {
    id: 'detail',
    label: '细节',
    keys: [
      { key: 'clarity', label: '清晰度' },
      { key: 'sharpness', label: '锐化' },
    ],
  },
  {
    id: 'fx',
    label: '效果',
    keys: [
      { key: 'vignette', label: '暗角' },
      { key: 'fade', label: '褪色' },
    ],
  },
];

const version = ref(0);
const hasClip = ref(false);
const thumbMs = ref(0);
const rootEl = ref(null);
const editingKey = ref(null);
const editValue = ref('');
const unifyStrength = ref(70);
const globalBusy = ref(false);
const globalStatus = ref('');
const targetTick = ref(0);
const strengthEditing = ref(false);
const strengthEditValue = ref('');
const strengthInput = ref(null);
const open = reactive({
  presets: true,
  global: true,
  tone: true,
  color: false,
  detail: false,
  fx: false,
});

let editInputEl = null;
let editCancelled = false;
let rangeKey = null;
let registeredCanvas = null;

const view = computed(() => {
  void version.value;
  return getAdjust(props.obj);
});

const rawObj = () => (props.obj ? toRaw(props.obj) : null);
const sourceKind = computed(() => {
  const src = rawObj();
  return src ? resolveElementKind(src) : null;
});
const showGlobal = computed(() => sourceKind.value === 'image' || sourceKind.value === 'frame');
const allCount = computed(() => {
  void targetTick.value;
  const canvas = canvasEditor && canvasEditor.canvas;
  const source = rawObj();
  if (!canvas || !source || typeof canvas.getObjects !== 'function') return 0;
  return collectAdjustTargets(canvas.getObjects(), source, 'all').length;
});
const frameCount = computed(() => {
  void targetTick.value;
  const canvas = canvasEditor && canvasEditor.canvas;
  const source = rawObj();
  if (!canvas || !source || typeof canvas.getObjects !== 'function') return 0;
  return collectAdjustTargets(canvas.getObjects(), source, 'frames').length;
});

const isEdited = computed(() => {
  void version.value;
  if (!props.obj) return false;
  return !isAdjustDefault(getAdjust(props.obj));
});

function val(key) {
  return view.value[key] || 0;
}

function groupActive(keys) {
  return keys.some((it) => val(it.key) !== 0);
}

function toggle(id) {
  open[id] = !open[id];
}

function clamp(v) {
  const n = Math.round(Number(v) || 0);
  return n < -100 ? -100 : n > 100 ? 100 : n;
}

function render() {
  const c = canvasEditor && canvasEditor.canvas;
  if (c && typeof c.requestRenderAll === 'function') c.requestRenderAll();
}

function saveState() {
  if (canvasEditor && typeof canvasEditor.saveState === 'function') canvasEditor.saveState();
}

function setScrub(on) {
  const o = props.obj;
  if (!o) return;
  setFxScrubbing(o, on);
}

function writeParam(key, value, commit) {
  const o = props.obj;
  if (!o) return;
  setAdjust(o, { [key]: clamp(value) });
  version.value++;
  render();
  if (commit) saveState();
}

function applyPreset(preset) {
  const o = props.obj;
  if (!o) return;
  setAdjust(o, { ...ADJUST_DEFAULTS, ...preset.params });
  version.value++;
  render();
  saveState();
}

function resetAll() {
  const o = props.obj;
  if (!o || !isEdited.value) return;
  resetAdjust(o);
  version.value++;
  render();
  saveState();
}

function resetOne(key) {
  if (!props.obj) return;
  if (val(key) === 0) return;
  writeParam(key, 0, true);
}

function copyAdjust() {
  const o = props.obj;
  if (!o) return;
  adjustClipboard = { ...getAdjust(o) };
  hasClip.value = true;
}

function pasteAdjust() {
  const o = props.obj;
  if (!o || !adjustClipboard) return;
  setAdjust(o, { ...ADJUST_DEFAULTS, ...adjustClipboard });
  version.value++;
  render();
  saveState();
}

function clampStrength(v) {
  const n = Math.round(Number(v) || 0);
  return n < 0 ? 0 : n > 100 ? 100 : n;
}

const handleCanvasObjects = () => {
  targetTick.value += 1;
};

function unbindCanvasEvents() {
  if (registeredCanvas && typeof registeredCanvas.off === 'function') {
    registeredCanvas.off('object:added', handleCanvasObjects);
    registeredCanvas.off('object:removed', handleCanvasObjects);
  }
  registeredCanvas = null;
}

function bindCanvasEvents() {
  const canvas = canvasEditor && canvasEditor.canvas;
  if (!canvas || typeof canvas.on !== 'function') return;
  if (registeredCanvas === canvas) return;
  unbindCanvasEvents();
  registeredCanvas = canvas;
  canvas.on('object:added', handleCanvasObjects);
  canvas.on('object:removed', handleCanvasObjects);
  targetTick.value += 1;
}

function applyAll(mode) {
  if (globalBusy.value) return;
  const count = mode === 'frames' ? frameCount.value : allCount.value;
  if (count === 0) return;
  const canvas = canvasEditor && canvasEditor.canvas;
  const o = rawObj();
  if (!canvas || !o) return;
  globalBusy.value = true;
  try {
    const n = applyAdjustToAll(canvas, o, mode);
    if (n > 0) {
      version.value++;
      render();
      saveState();
    }
    globalStatus.value = n > 0 ? `已应用到 ${n} 张` : '无可应用图片';
  } catch (e) {
    globalStatus.value = '应用失败';
  } finally {
    globalBusy.value = false;
  }
}

function unifyAll() {
  if (globalBusy.value) return;
  const canvas = canvasEditor && canvasEditor.canvas;
  const o = rawObj();
  if (!canvas || !o) return;
  globalBusy.value = true;
  try {
    const res = unifyAdjustToSource(canvas, o, unifyStrength.value);
    if (res.changed > 0) {
      version.value++;
      render();
      saveState();
    }
    if (res.total === 0) {
      globalStatus.value = '无可统一图片';
    } else if (unifyStrength.value === 0 || res.changed === 0) {
      globalStatus.value = `未改变（强度 ${unifyStrength.value}）`;
    } else {
      globalStatus.value =
        `已统一 ${res.changed} 张` + (res.skipped > 0 ? `，跳过 ${res.skipped} 张` : '');
    }
  } catch (e) {
    globalStatus.value = '统一失败';
  } finally {
    globalBusy.value = false;
  }
}

function strengthScrubDown(ev) {
  if (ev.button !== undefined && ev.button !== 0) return;
  ev.preventDefault();
  const el = ev.currentTarget;
  const pid = ev.pointerId;
  try {
    if (el && el.setPointerCapture && pid != null) el.setPointerCapture(pid);
  } catch (e) {
    void e;
  }
  const base = unifyStrength.value;
  let accum = 0;
  let lastX = ev.clientX;
  let cur = base;
  const mv = (e) => {
    accum += (e.clientX - lastX) * (e.shiftKey ? 0.1 : 1);
    lastX = e.clientX;
    const next = clampStrength(base + accum * 0.25);
    if (next !== cur) {
      cur = next;
      unifyStrength.value = next;
    }
  };
  const up = () => {
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    try {
      if (el && el.releasePointerCapture && pid != null && el.hasPointerCapture?.(pid)) {
        el.releasePointerCapture(pid);
      }
    } catch (e) {
      void e;
    }
  };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function startStrengthEdit() {
  strengthEditing.value = true;
  strengthEditValue.value = String(unifyStrength.value);
  nextTick(() => {
    const el = strengthInput.value;
    if (el) {
      el.focus();
      el.select();
    }
  });
}

function commitStrengthEdit() {
  if (!strengthEditing.value) return;
  const cur = unifyStrength.value;
  const n = parseFloat(strengthEditValue.value);
  const next = Number.isFinite(n) ? clampStrength(n) : cur;
  strengthEditing.value = false;
  if (next !== cur) unifyStrength.value = next;
}

function cancelStrengthEdit() {
  strengthEditing.value = false;
}

function bypassOn(ev) {
  const o = props.obj;
  if (!o) return;
  if (ev && ev.preventDefault) ev.preventDefault();
  o.__adjustBypass = true;
  o.__fxCache = null;
  o.__fxCache2 = null;
  render();
}

function bypassOff() {
  const o = props.obj;
  if (!o || !o.__adjustBypass) return;
  o.__adjustBypass = false;
  o.__fxCache = null;
  o.__fxCache2 = null;
  render();
}

function rangeDown(key) {
  if (!props.obj) return;
  rangeKey = key;
  setScrub(true);
}

function rangeInput(key, ev) {
  if (!props.obj) return;
  if (rangeKey !== key) {
    rangeKey = key;
    setScrub(true);
  }
  writeParam(key, Number(ev.target.value), false);
}

function endRange(key) {
  if (rangeKey !== key) return;
  rangeKey = null;
  setScrub(false);
  saveState();
}

function rangeChange(key, ev) {
  writeParam(key, Number(ev.target.value), false);
  endRange(key);
}

function scrubDown(key, ev) {
  if (!props.obj) return;
  if (ev.button !== undefined && ev.button !== 0) return;
  ev.preventDefault();
  const el = ev.currentTarget;
  const pid = ev.pointerId;
  try {
    if (el && el.setPointerCapture && pid != null) el.setPointerCapture(pid);
  } catch (e) {
    void e;
  }
  const base = val(key);
  let accum = 0;
  let lastX = ev.clientX;
  let cur = base;
  let changed = false;
  setScrub(true);
  const mv = (e) => {
    accum += (e.clientX - lastX) * (e.shiftKey ? 0.1 : 1);
    lastX = e.clientX;
    const next = clamp(base + accum * 0.25);
    if (next !== cur) {
      cur = next;
      changed = true;
      writeParam(key, next, false);
    }
  };
  const up = () => {
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    try {
      if (el && el.releasePointerCapture && pid != null && el.hasPointerCapture?.(pid)) {
        el.releasePointerCapture(pid);
      }
    } catch (e) {
      void e;
    }
    setScrub(false);
    if (changed) saveState();
  };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function setEditInput(el) {
  editInputEl = el;
}

function editNum(key) {
  if (!props.obj) return;
  editingKey.value = key;
  editValue.value = String(val(key));
  editCancelled = false;
  nextTick(() => {
    if (editInputEl) {
      editInputEl.focus();
      editInputEl.select();
    }
  });
}

function commitEdit() {
  if (editingKey.value === null || editCancelled) return;
  const key = editingKey.value;
  const cur = val(key);
  const n = parseFloat(editValue.value);
  const next = Number.isFinite(n) ? clamp(n) : cur;
  editingKey.value = null;
  if (next !== cur) writeParam(key, next, true);
}

function cancelEdit() {
  editCancelled = true;
  editingKey.value = null;
}

function thumbSource(o) {
  if (!o) return null;
  const cache = o.__fxCache;
  if (cache) {
    const cw = cache.naturalWidth || cache.width || 0;
    const ch = cache.naturalHeight || cache.height || 0;
    if (cw > 0 && ch > 0) return cache;
  }
  const el = (typeof o.getElement === 'function' ? o.getElement() : null) || o._element;
  if (!el) return null;
  const w = el.naturalWidth || el.videoWidth || el.width || 0;
  const h = el.naturalHeight || el.videoHeight || el.height || 0;
  if (!(w > 0) || !(h > 0)) return null;
  return el;
}

function drawThumbs() {
  const root = rootEl.value;
  if (!root) return;
  const src = thumbSource(props.obj);
  const t0 = performance.now();
  const cells = root.querySelectorAll('.ap-preset[data-preset] canvas');
  cells.forEach((canvas) => {
    const name = canvas.parentElement.getAttribute('data-preset');
    const preset = ADJUST_PRESETS.find((p) => p.name === name);
    const ctx = canvas.getContext('2d');
    if (!ctx || !preset) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    if (!src) {
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    const sw = src.naturalWidth || src.videoWidth || src.width || 0;
    const sh = src.naturalHeight || src.videoHeight || src.height || 0;
    if (!(sw > 0) || !(sh > 0)) {
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    const scale = Math.max(w / sw, h / sh);
    const cw = w / scale;
    const ch = h / scale;
    const sx = (sw - cw) / 2;
    const sy = (sh - ch) / 2;
    const params = { ...ADJUST_DEFAULTS, ...preset.params };
    try {
      ctx.drawImage(src, sx, sy, cw, ch, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      applyAdjustImageData(img, params);
      ctx.putImageData(img, 0, 0);
    } catch (e) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    const vg = params.vignette || 0;
    if (vg !== 0) {
      const alpha = Math.min(0.9, Math.abs(vg) / 100);
      const r = Math.max(w, h) * 0.72;
      const inner = r * 0.35;
      const grad = ctx.createRadialGradient(w / 2, h / 2, inner, w / 2, h / 2, r);
      const col = vg > 0 ? '0,0,0' : '255,255,255';
      grad.addColorStop(0, `rgba(${col},0)`);
      grad.addColorStop(1, `rgba(${col},${alpha})`);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
  });
  thumbMs.value = Math.round((performance.now() - t0) * 100) / 100;
}

watch(
  () => props.obj,
  (o, old) => {
    if (old && old.__adjustBypass) {
      old.__adjustBypass = false;
      old.__fxCache = null;
      old.__fxCache2 = null;
    }
    editingKey.value = null;
    rangeKey = null;
    version.value++;
    targetTick.value++;
    globalStatus.value = '';
    strengthEditing.value = false;
    bindCanvasEvents();
    nextTick(drawThumbs);
  },
  { flush: 'post' }
);

onMounted(() => {
  hasClip.value = !!adjustClipboard;
  bindCanvasEvents();
  nextTick(drawThumbs);
});

onUnmounted(() => {
  unbindCanvasEvents();
});
</script>

<template>
  <div ref="rootEl" class="adjust-panel" :data-thumb-ms="thumbMs">
    <div class="ap-head">
      <span class="ap-title">调色</span>
      <span v-if="isEdited" class="ap-dot" />
      <div class="ap-tools">
        <button
          type="button"
          title="按住对比原图"
          @pointerdown="bypassOn"
          @pointerup="bypassOff"
          @pointerleave="bypassOff"
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
            <circle cx="12" cy="12" r="2.6" />
          </svg>
        </button>
        <button type="button" title="重置" :disabled="!isEdited" @click="resetAll">
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M4 4v5h5" />
            <path d="M4.7 9A8 8 0 1 1 6 17.3" />
          </svg>
        </button>
        <button type="button" title="复制调色" @click="copyAdjust">
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
        </button>
        <button type="button" title="粘贴调色" :disabled="!hasClip" @click="pasteAdjust">
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1Z" />
            <path d="M16 5h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
            <path d="M8 12h8M8 16h5" />
          </svg>
        </button>
      </div>
    </div>

    <div class="ap-group">
      <div class="ap-group-head" @click="toggle('presets')">
        <span>预设</span>
        <svg
          class="ap-arrow"
          :class="{ collapsed: !open.presets }"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
      <div v-show="open.presets" class="ap-group-body">
        <div class="ap-presets">
          <button
            v-for="p in ADJUST_PRESETS"
            :key="p.name"
            type="button"
            class="ap-preset"
            :data-preset="p.name"
            :title="p.name"
            @click="applyPreset(p)"
          >
            <canvas width="96" height="72"></canvas>
            <span class="ap-preset-name">{{ p.name }}</span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="showGlobal" class="ap-group">
      <div class="ap-group-head" @click="toggle('global')">
        <span>全局</span>
        <svg
          class="ap-arrow"
          :class="{ collapsed: !open.global }"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
      <div v-show="open.global" class="ap-group-body">
        <button
          type="button"
          class="ap-global-btn"
          title="含图框图，不含素材/文字"
          :disabled="allCount === 0 || globalBusy"
          @click="applyAll('all')"
        >
          应用到全部图片（{{ allCount }} 张）
        </button>
        <button
          type="button"
          class="ap-global-btn"
          title="只应用到拼贴图框图"
          :disabled="frameCount === 0 || globalBusy"
          @click="applyAll('frames')"
        >
          应用到全部图框（{{ frameCount }} 张）
        </button>
        <div class="ap-row ap-global-strength">
          <span class="ap-label">统一强度</span>
          <input
            class="ap-range"
            type="range"
            min="0"
            max="100"
            step="1"
            v-model.number="unifyStrength"
          />
          <span v-if="strengthEditing" class="ap-num ap-num-editing">
            <input
              ref="strengthInput"
              class="ap-num-input"
              type="text"
              inputmode="numeric"
              :value="strengthEditValue"
              @input="strengthEditValue = $event.target.value"
              @keydown.enter.prevent="commitStrengthEdit"
              @keydown.esc.prevent="cancelStrengthEdit"
              @blur="commitStrengthEdit"
              @pointerdown.stop
              @dblclick.stop
            />
          </span>
          <span
            v-else
            class="ap-num"
            title="拖动调整，双击输入"
            @pointerdown="strengthScrubDown"
            @dblclick="startStrengthEdit"
          >
            {{ unifyStrength }}
          </span>
        </div>
        <button
          type="button"
          class="ap-global-btn"
          title="按曝光/色温/饱和把其他图片拉向当前图"
          :disabled="allCount === 0 || globalBusy"
          @click="unifyAll"
        >
          以此图统一全部
        </button>
        <div class="ap-global-note">不含素材/文字</div>
        <div v-if="globalStatus" class="ap-global-status" aria-live="polite">
          {{ globalStatus }}
        </div>
      </div>
    </div>

    <div v-for="g in GROUPS" :key="g.id" class="ap-group">
      <div class="ap-group-head" @click="toggle(g.id)">
        <span>{{ g.label }}</span>
        <span v-if="groupActive(g.keys)" class="ap-dot" />
        <svg
          class="ap-arrow"
          :class="{ collapsed: !open[g.id] }"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
      <div v-show="open[g.id]" class="ap-group-body">
        <div v-for="it in g.keys" :key="it.key" class="ap-row" :data-adjust-key="it.key">
          <span class="ap-label" title="双击复位" @dblclick="resetOne(it.key)">{{ it.label }}</span>
          <input
            class="ap-range"
            type="range"
            min="-100"
            max="100"
            step="1"
            :value="val(it.key)"
            @pointerdown="rangeDown(it.key)"
            @input="rangeInput(it.key, $event)"
            @change="rangeChange(it.key, $event)"
            @pointerup="endRange(it.key)"
            @pointercancel="endRange(it.key)"
          />
          <span v-if="editingKey === it.key" class="ap-num ap-num-editing">
            <input
              :ref="setEditInput"
              class="ap-num-input"
              type="text"
              inputmode="numeric"
              :value="editValue"
              @input="editValue = $event.target.value"
              @keydown.enter.prevent="commitEdit"
              @keydown.esc.prevent="cancelEdit"
              @blur="commitEdit"
              @pointerdown.stop
              @dblclick.stop
            />
          </span>
          <span
            v-else
            class="ap-num"
            :class="{ on: val(it.key) !== 0 }"
            title="拖动调整，双击输入"
            @pointerdown="scrubDown(it.key, $event)"
            @dblclick="editNum(it.key)"
          >
            {{ val(it.key) }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.adjust-panel {
  color: #d6d6d6;
  font-size: 12px;
  line-height: 1.2;
  user-select: none;
}
.ap-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.ap-title {
  font-size: 12px;
  font-weight: 700;
}
.ap-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #4da3ff;
  flex: none;
}
.ap-tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 2px;
}
.ap-tools button {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #8a8a8a;
  cursor: pointer;
}
.ap-tools button:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.08);
  color: #d6d6d6;
}
.ap-tools button:active:not(:disabled) {
  color: #4da3ff;
}
.ap-tools button:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.ap-group {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.ap-group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  color: #d6d6d6;
}
.ap-group-head:hover {
  color: #ffffff;
}
.ap-arrow {
  margin-left: auto;
  color: #8a8a8a;
  transition: transform 0.12s ease;
}
.ap-arrow.collapsed {
  transform: rotate(-90deg);
}
.ap-group-body {
  padding: 2px 0 8px;
}
.ap-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
}
.ap-label {
  width: 52px;
  flex: none;
  color: #8a8a8a;
  white-space: nowrap;
  cursor: default;
}
.ap-label:hover {
  color: #d6d6d6;
}
.ap-range {
  flex: 1;
  min-width: 0;
  height: 28px;
  margin: 0;
  background: transparent;
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;
}
.ap-range::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.14);
}
.ap-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 10px;
  height: 10px;
  margin-top: -3.5px;
  border: 0;
  border-radius: 50%;
  background: #d6d6d6;
}
.ap-range:hover::-webkit-slider-thumb {
  background: #4da3ff;
}
.ap-range::-moz-range-track {
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.14);
}
.ap-range::-moz-range-thumb {
  width: 10px;
  height: 10px;
  border: 0;
  border-radius: 50%;
  background: #d6d6d6;
}
.ap-range:hover::-moz-range-thumb {
  background: #4da3ff;
}
.ap-num {
  width: 36px;
  flex: none;
  text-align: right;
  color: #8a8a8a;
  font-variant-numeric: tabular-nums;
  cursor: ew-resize;
  white-space: nowrap;
}
.ap-num:hover {
  color: #d6d6d6;
}
.ap-num.on {
  color: #4da3ff;
}
.ap-num-editing {
  cursor: text;
}
.ap-num-input {
  width: 36px;
  padding: 0;
  border: 1px solid #4da3ff;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.06);
  color: #d6d6d6;
  font-size: 12px;
  text-align: right;
  outline: none;
}
.ap-presets {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}
.ap-preset {
  position: relative;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.04);
  cursor: pointer;
  overflow: hidden;
  text-align: center;
}
.ap-preset:hover {
  border-color: #4da3ff;
}
.ap-preset canvas {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 5px 5px 0 0;
  background: #3a3a3a;
}
.ap-preset-name {
  display: block;
  padding: 3px 2px 4px;
  font-size: 10px;
  color: #8a8a8a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ap-preset:hover .ap-preset-name {
  color: #d6d6d6;
}
.ap-global-btn {
  display: block;
  width: 100%;
  height: 28px;
  margin: 0 0 6px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.06);
  color: #d6d6d6;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ap-global-btn:hover:not(:disabled) {
  border-color: #4da3ff;
  color: #ffffff;
}
.ap-global-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.ap-global-note,
.ap-global-status {
  font-size: 10px;
  color: #8a8a8a;
  line-height: 1.4;
  padding: 1px 0;
  word-break: break-word;
}
</style>
