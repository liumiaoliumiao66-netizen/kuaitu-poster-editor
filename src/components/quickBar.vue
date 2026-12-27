<template>
  <div
    v-if="visible"
    ref="barEl"
    class="quick-bar"
    :class="{ dimmed }"
    :style="{ left: pos.x + 'px', top: pos.y + 'px' }"
    @pointerdown="interacting = true"
    @pointerup="interacting = false"
  >
    <div class="row">
      <button v-if="isText" title="横版/竖版切换" @click="toggleVertical">
        {{ vertical ? '横版' : '竖版' }}
      </button>
      <input
        v-if="isText"
        v-model="fontSearch"
        class="font-search"
        placeholder="搜字体"
        @mousedown.stop
        @keydown.stop
      />
      <select v-if="isText" v-model="fontFamily" class="font-select" @change="applyFont">
        <option v-for="f in displayFonts" :key="f" :value="f">
          {{ favoriteFonts.includes(f) ? '★ ' + f : f }}
        </option>
      </select>
      <button
        v-if="isText"
        class="font-fav"
        :class="{ on: favoriteFonts.includes(fontFamily) }"
        :title="favoriteFonts.includes(fontFamily) ? '取消收藏当前字体' : '收藏当前字体（置顶）'"
        @click="toggleFavorite"
      >
        <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
          <path
            d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.4l-5.8 3-1.1-6.4L.4 9.4l6.5-.9z"
            :fill="favoriteFonts.includes(fontFamily) ? 'currentColor' : 'none'"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button
        v-if="isText"
        title="加粗"
        :class="{ on: bold }"
        style="font-weight: 700; min-width: 28px"
        @click="toggleBold"
      >
        B
      </button>
      <button
        v-if="isText"
        title="斜体"
        :class="{ on: italic }"
        style="font-style: italic; min-width: 28px"
        @click="toggleItalic"
      >
        I
      </button>
      <button
        v-if="isText && localFontsFailed"
        title="本地字体自动读取失败，点击重试"
        @click="loadLocalFonts(false)"
      >
        本地字体
      </button>
      <span
        v-if="isText"
        class="drag-num"
        @mousedown="startDrag($event, 'fontSize', 8, 1000, 0.333)"
        @dblclick.stop="startEdit('fontSize')"
      >
        字号
        <input
          v-if="editingKey === 'fontSize'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('fontSize', 8, 1000)"
          @blur="commitEdit('fontSize', 8, 1000)"
        />
        <b v-else>{{ fontSize }}</b>
      </span>
      <span
        v-if="isText"
        class="drag-num"
        @mousedown="startDrag($event, 'charSpacing', -200, 1000, 0.333, 0)"
        @dblclick.stop="startEdit('charSpacing')"
      >
        字距
        <input
          v-if="editingKey === 'charSpacing'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('charSpacing', -200, 1000)"
          @blur="commitEdit('charSpacing', -200, 1000)"
        />
        <b v-else>{{ charSpacing }}</b>
      </span>
      <span
        v-if="isText"
        class="drag-num"
        @mousedown="startDrag($event, 'lineHeight', 50, 300, 0.25)"
        @dblclick.stop="startEdit('lineHeight')"
      >
        行距
        <input
          v-if="editingKey === 'lineHeight'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('lineHeight', 50, 300)"
          @blur="commitEdit('lineHeight', 50, 300)"
        />
        <b v-else>{{ (lineHeight / 100).toFixed(2) }}</b>
      </span>
    </div>
    <div v-if="quick.size || quick.opacity || quick.angle || canFill" class="row">
      <span
        v-if="quick.size"
        class="drag-num"
        title="实际宽度 px"
        @mousedown="startDrag($event, 'effW', 1, 10000, 0.333, 0)"
        @dblclick.stop="startEdit('effW')"
      >
        宽
        <input
          v-if="editingKey === 'effW'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('effW', 1, 10000)"
          @blur="commitEdit('effW', 1, 10000)"
        />
        <b v-else>{{ effW }}</b>
      </span>
      <span
        v-if="quick.size"
        class="drag-num"
        title="实际高度 px"
        @mousedown="startDrag($event, 'effH', 1, 10000, 0.333, 0)"
        @dblclick.stop="startEdit('effH')"
      >
        高
        <input
          v-if="editingKey === 'effH'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('effH', 1, 10000)"
          @blur="commitEdit('effH', 1, 10000)"
        />
        <b v-else>{{ effH }}</b>
      </span>
      <span
        v-if="quick.size"
        class="drag-num"
        title="相对放入时原始宽度的百分比"
        @mousedown="startDrag($event, 'scalePct', 1, 1000, 0.25)"
        @dblclick.stop="startEdit('scalePct')"
      >
        大小
        <input
          v-if="editingKey === 'scalePct'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('scalePct', 1, 1000)"
          @blur="commitEdit('scalePct', 1, 1000)"
        />
        <b v-else>{{ scalePct }}%</b>
      </span>
      <span
        v-if="quick.opacity"
        class="drag-num"
        @mousedown="startDrag($event, 'opacity', 5, 100, 0.25)"
        @dblclick.stop="startEdit('opacity')"
      >
        透明
        <input
          v-if="editingKey === 'opacity'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('opacity', 5, 100)"
          @blur="commitEdit('opacity', 5, 100)"
        />
        <b v-else>{{ opacity }}</b>
      </span>
      <span
        v-if="quick.angle"
        class="drag-num"
        @mousedown="startDrag($event, 'angle', -180, 180, 0.333)"
        @dblclick.stop="startEdit('angle')"
      >
        旋转
        <input
          v-if="editingKey === 'angle'"
          v-model="editValue"
          class="inline-edit"
          @mousedown.stop
          @keydown.stop
          @keydown.enter="commitEdit('angle', -180, 180)"
          @blur="commitEdit('angle', -180, 180)"
        />
        <b v-else>{{ angle }}°</b>
      </span>
      <label v-if="canFill" title="填充颜色">
        填充
        <input type="color" v-model="fill" @input="applyFill" />
      </label>
      <button v-if="canFill" @click="toggleGradPanel">填充渐变</button>
    </div>
    <div v-if="quick.center || quick.flip || isMulti" class="row qb-icons">
      <button v-if="quick.center" class="qb-icon" title="水平居中" @click="centerPos('centerH')">
        <centerXIcon />
      </button>
      <button v-if="quick.center" class="qb-icon" title="双向居中" @click="centerPos('center')">
        <centerIcon />
      </button>
      <button v-if="quick.center" class="qb-icon" title="垂直居中" @click="centerPos('centerV')">
        <centerYIcon />
      </button>
      <template v-if="!isMulti && quick.flip">
        <span class="qb-sep"></span>
        <button class="qb-icon" title="水平翻转" @click="flipObj('X')"><flipXIcon /></button>
        <button class="qb-icon" title="垂直翻转" @click="flipObj('Y')"><flipYIcon /></button>
      </template>
      <template v-if="isMulti">
        <span class="qb-sep"></span>
        <button class="qb-icon" title="左对齐" @click="alignObj('left')"><leftIcon /></button>
        <button class="qb-icon" title="水平居中对齐" @click="alignObj('xcenter')">
          <centerxIcon />
        </button>
        <button class="qb-icon" title="右对齐" @click="alignObj('right')"><rightIcon /></button>
        <button class="qb-icon" title="顶部对齐" @click="alignObj('top')"><topIcon /></button>
        <button class="qb-icon" title="垂直居中对齐" @click="alignObj('ycenter')">
          <centeryIcon />
        </button>
        <button class="qb-icon" title="底部对齐" @click="alignObj('bottom')">
          <bottomIcon />
        </button>
        <span class="qb-sep"></span>
        <button class="qb-icon" title="水平等距分布" @click="alignObj('xequation')">
          <sxIcon />
        </button>
        <button class="qb-icon" title="垂直等距分布" @click="alignObj('yequation')">
          <syIcon />
        </button>
      </template>
    </div>
    <div class="row">
      <template v-if="quick.layerOps">
        <button title="复制" @click="copyObj">复制</button>
        <button title="上移一层" @click="layerMove(1)">
          <Icon type="md-arrow-up" />
          层
        </button>
        <button title="下移一层" @click="layerMove(-1)">
          <Icon type="md-arrow-down" />
          层
        </button>
      </template>
      <button v-if="quick.download && frameHasImg" title="下载框内图片原图" @click="downloadObj">
        下载原图
      </button>
      <button v-if="modified" title="恢复到选中时的状态" class="reset" @click="resetObj">
        恢复
      </button>
      <span class="qb-sep"></span>
      <button
        v-if="!isFrame || frameHasImg"
        :title="isFrame ? '删图片（图框保留）' : '删除'"
        class="danger"
        @click="delObj"
      >
        {{ isFrame ? '删图片' : '删除' }}
      </button>
    </div>
    <div v-if="gradPanel && canFill" ref="gradPopEl" class="qb-grad-pop" :style="popStyle">
      <div class="qb-fill-panel">
        <div class="qb-fill-head">
          <span class="qb-label">填充（纯色/渐变）</span>
          <button @click="favCurrentFill">收藏渐变</button>
        </div>
        <div class="qb-picker-wrap">
          <color-picker
            v-model:value="fillCss"
            :modes="['渐变', '纯色']"
            @change="fillColorChange"
            @nativePick="fillColorChange"
          ></color-picker>
        </div>
        <div class="qb-fav-row">
          <span>渐变收藏</span>
          <span
            v-for="(f, fi) in gradFavs"
            :key="'full' + fi"
            class="grad-fav"
            :style="{ background: gradCss(f) }"
            @click.stop="applyFavFill(f)"
            @contextmenu.prevent="removeGradFav(fi)"
            title="点击应用，右键删除"
          ></span>
        </div>
      </div>
      <div class="row shadow-row">
        <span class="qb-label">快速渐变</span>
        <span>颜色1</span>
        <input type="color" v-model="grad1" @input="applyGradFill" />
        <span>颜色2</span>
        <input type="color" v-model="grad2" @input="applyGradFill" />
        <select v-model="gradDir" @change="applyGradFill">
          <option value="vertical">从上往下</option>
          <option value="horizontal">从左到右</option>
          <option value="radial">中间扩散</option>
        </select>
        <button @click="favGradFill">收藏渐变</button>
      </div>
    </div>
  </div>
</template>

<script setup name="QuickBar">
import useSelect from '@/hooks/select';
import { fabric } from 'fabric';
import { Message } from 'view-ui-plus';
import { gradFavs, addGradFav, removeGradFav, gradCss, syncColors } from './effects/gradFavs.js';
import colorPicker from './color-picker';
import { capsForKind, ensureElementKind } from './effects/elementType.js';
import { fitPointText, isPointText } from './effects/pointText.js';
import {
  frameCoverMinScale,
  rotateFrameImage,
  deleteFrameImage,
  frameHasImage,
  setFrameCoverZoom,
  snapshotFrameState,
  restoreFrameState,
} from './collage/runtime';
import centerIcon from '@/assets/icon/centerAlign/center.svg';
import centerXIcon from '@/assets/icon/centerAlign/centerX.svg';
import centerYIcon from '@/assets/icon/centerAlign/centerY.svg';
import flipXIcon from '@/assets/icon/flip/x.svg';
import flipYIcon from '@/assets/icon/flip/y.svg';
import leftIcon from '@/assets/icon/left.svg';
import rightIcon from '@/assets/icon/right.svg';
import topIcon from '@/assets/icon/top.svg';
import bottomIcon from '@/assets/icon/bottom.svg';
import centerxIcon from '@/assets/icon/centerx.svg';
import centeryIcon from '@/assets/icon/centery.svg';
import sxIcon from '@/assets/icon/sx.svg';
import syIcon from '@/assets/icon/sy.svg';

const { canvasEditor } = useSelect();
const visible = ref(false);
const interacting = ref(false);
// While the user works in the right effect-stack panel the floating bar
// fades out so it stops covering the effect preview (本地用户 2026-12-23);
// its own popovers (fill gradient / shadow) keep it solid.
const barEl = ref(null);
const barH = ref(138);
const barW = ref(460);
const panelHover = ref(false);
const panelFocus = ref(false);
const panelDrag = ref(false);
let barRO = null;
function watchBarHeight() {
  if (barRO || typeof ResizeObserver === 'undefined') return;
  barRO = new ResizeObserver(() => {
    // Popover expansion must not move the bar (position freeze); only
    // the plain bar height feeds the 16px gap above the element.
    if (gradPanel.value || shadowPanel.value) return;
    const h = barEl.value && barEl.value.offsetHeight;
    if (h) barH.value = h;
    const w = barEl.value && barEl.value.offsetWidth;
    if (w) barW.value = w;
  });
}
const inFxPanel = (t) =>
  !!(t && t.closest && t.closest('.fx-panel') && !(barEl.value && barEl.value.contains(t)));
const onDocPointerOver = (ev) => {
  panelHover.value = inFxPanel(ev.target);
};
const onDocPointerDown = (ev) => {
  if (inFxPanel(ev.target)) panelDrag.value = true;
};
const onDocPointerUp = () => {
  panelDrag.value = false;
  // Release may land outside the bar (scrub drag): without this the
  // freeze flag stuck true and the bar stopped following the element.
  interacting.value = false;
};
const onDocFocusIn = (ev) => {
  panelFocus.value = inFxPanel(ev.target);
};
const onDocFocusOut = (ev) => {
  if (!inFxPanel(ev.relatedTarget)) panelFocus.value = false;
};
const onDocLeave = () => {
  panelHover.value = false;
  panelDrag.value = false;
  interacting.value = false;
};
const pos = reactive({ x: 0, y: 0 });
const isText = ref(false);
const isFrame = ref(false);
// Element kind (elementType.js) drives which control groups show;
// multi-selection has no single kind and keeps the align controls.
const kind = ref(null);
const quick = computed(() => {
  const caps = capsForKind(kind.value);
  if (caps) return caps.quick;
  return {
    textRow: false,
    fill: false,
    size: true,
    opacity: true,
    angle: true,
    center: true,
    flip: false,
    layerOps: true,
    download: false,
  };
});
const frameHasImg = ref(false);
const isMulti = ref(false);
const fillCss = ref('#ffffffff');
const canFill = ref(false);
const vertical = ref(false);
const fontSize = ref(60);
const charSpacing = ref(0);
const lineHeight = ref(108);
const fontFamily = ref('');
const bold = ref(false);
const italic = ref(false);
const fontList = ref([]);
const localFontsLoaded = ref(false);
const localFontsFailed = ref(false);
const fontSearch = ref('');
// Legacy keys from the 2026-12-20 implementation: keep them so
// favorites/recent saved before the regression survive the restore.
function readFontStore(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch (e) {
    return [];
  }
}
const favoriteFonts = ref(readFontStore('kuaitu-favorite-fonts'));
const recentFonts = ref(readFontStore('kuaitu-recent-fonts'));
const displayFonts = computed(() => {
  const kw = fontSearch.value.trim().toLowerCase();
  // Favorites/recent may name fonts not (yet) in fontList; keep them
  // selectable instead of silently dropping the user's collection.
  const all = [...new Set([...favoriteFonts.value, ...recentFonts.value, ...fontList.value])];
  const list = kw ? all.filter((f) => f.toLowerCase().includes(kw)) : all;
  const rank = (f) => {
    const fi = favoriteFonts.value.indexOf(f);
    if (fi >= 0) return fi;
    const ri = recentFonts.value.indexOf(f);
    if (ri >= 0) return 1000 + ri;
    return 2000 + all.indexOf(f);
  };
  return [...list].sort((a, b) => rank(a) - rank(b));
});
function toggleFavorite() {
  const f = fontFamily.value;
  if (!f) return;
  favoriteFonts.value = favoriteFonts.value.includes(f)
    ? favoriteFonts.value.filter((x) => x !== f)
    : [f, ...favoriteFonts.value];
  localStorage.setItem('kuaitu-favorite-fonts', JSON.stringify(favoriteFonts.value));
}
const scalePct = ref(100);
const effW = ref(0);
const effH = ref(0);
const opacity = ref(100);
const angle = ref(0);
const fill = ref('#ffffff');
const stroke = ref('#000000');
const strokeWidth = ref(0);
const shadowOn = ref(false);
const shadowPanel = ref(false);
const gradPanel = ref(false);
const gradPopEl = ref(null);
const popStyle = reactive({ left: '0px', top: '0px' });
// Expanding the fill panel grows the bar downwards over the element;
// reposition after the toggle so updatePos can lift/flip the bar and
// keep the material fully visible while adjusting (本地用户 2026-12-23).
function toggleGradPanel() {
  gradPanel.value = !gradPanel.value;
  nextTick(updatePos);
}
const dimmed = computed(
  () =>
    (panelHover.value || panelFocus.value || panelDrag.value) &&
    !gradPanel.value &&
    !shadowPanel.value
);
const grad1 = ref('#ffffff');
const grad2 = ref('#ffb700');
const gradDir = ref('vertical');
const shadowColor = ref('#000000');
const shadowX = ref(0);
const shadowY = ref(6);
const shadowBlur = ref(16);
const modified = ref(false);
const editingKey = ref('');
const editValue = ref('');
function startEdit(key) {
  editingKey.value = key;
  editValue.value = String(refs[key].value);
  nextTick(() => {
    const el = document.querySelector('.drag-num input');
    if (el) {
      el.focus();
      el.select();
    }
  });
}
function commitEdit(key, min, max) {
  // Enter commits and clears editingKey; the following blur must not
  // commit the same edit a second time.
  if (editingKey.value !== key) return;
  const v = Number(editValue.value);
  if (!Number.isNaN(v)) {
    refs[key].value = Math.max(min, Math.min(max, v));
    appliers[key]();
  }
  editingKey.value = '';
}
let multiBase = null;
let snapshot = null;
let snapshotFrame = null;
let snapshotId = null;
let snapshotObj = null;
let snapshotGroup = null;

const refs = {
  effW,
  effH,
  fontSize,
  charSpacing,
  lineHeight,
  scalePct,
  opacity,
  angle,
  strokeWidth,
  shadowX,
  shadowY,
  shadowBlur,
};
const appliers = {
  effW: () => applyEffSize('w'),
  effH: () => applyEffSize('h'),
  fontSize: () => applyFontSize(),
  charSpacing: () => applyTextSpacing(),
  lineHeight: () => applyTextSpacing(),
  scalePct: () => applyScale(),
  opacity: () => applyOpacity(),
  angle: () => applyAngle(),
  strokeWidth: () => applyStroke(),
  shadowX: () => applyShadow(),
  shadowY: () => applyShadow(),
  shadowBlur: () => applyShadow(),
};

// Scrub mapping (phase2 Q5, absolute -- not stacked on the old halving):
// % values 0.25/px (4px = 1%), px and degree values 0.333/px (3px = 1),
// Shift = 0.1x fine adjust. Incremental accumulation so toggling Shift
// mid-drag never jumps, and the accumulator itself is clamped so
// reversing out of a limit responds immediately (no sticky overshoot).
function startDrag(e, key, min, max, rate, decimals = 1) {
  e.preventDefault();
  interacting.value = true;
  let lastX = e.clientX;
  let val = refs[key].value;
  const move = (ev) => {
    const dx = ev.clientX - lastX;
    lastX = ev.clientX;
    val = Math.max(min, Math.min(max, val + dx * rate * (ev.shiftKey ? 0.1 : 1)));
    const f = 10 ** decimals;
    refs[key].value = Math.round(val * f) / f;
    appliers[key]();
  };
  const up = () => {
    interacting.value = false;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    updatePos();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

const active = () => canvasEditor.canvas.getActiveObject();
const render = () => canvasEditor.canvas.requestRenderAll();
const markModified = () => (modified.value = true);

function colorOf(value, fallback) {
  if (typeof value === 'string' && value.startsWith('#')) return value.slice(0, 7);
  if (typeof value === 'string') {
    const m = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (m) {
      return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    }
  }
  if (value && value.colorStops && value.colorStops.length) {
    const mid = value.colorStops[Math.floor(value.colorStops.length / 2)];
    if (mid.color && mid.color.startsWith('#')) return mid.color.slice(0, 7);
  }
  return fallback;
}

const builtinFonts = [
  '思源黑体特粗',
  '思源宋体特粗',
  '得意黑',
  '站酷庆科黄油体',
  '马善政毛笔体',
  '志芒星手写体',
  '龙藏体',
  '刘建毛草',
  '站酷快乐体',
  '微软雅黑',
  '宋体',
  '黑体',
  '楷体',
  '仿宋',
  '隶书',
  '幼圆',
  '华文行楷',
  '华文隶书',
];

const systemFontFiles = ref({});
async function loadLocalFonts(auto = false) {
  try {
    const res = await fetch(`${import.meta.env.APP_APIHOST}/api/system-fonts`);
    const json = await res.json();
    const files = json.data || [];
    const names = [];
    for (const f of files) {
      const name = f.replace(/\.(ttf|otf|ttc)$/i, '');
      systemFontFiles.value[name] = f;
      names.push(name);
    }
    fontList.value = [...new Set([fontFamily.value, ...builtinFonts, ...names].filter(Boolean))];
    localFontsLoaded.value = true;
    localFontsFailed.value = false;
    if (!auto) Message.success(`已读取本地字体文件 ${files.length} 个`);
  } catch (e) {
    localFontsFailed.value = true;
    if (!auto) Message.warning('本地字体读取失败，请确认本地库服务在运行');
  }
}

// --- Single source of truth for size (phase2 Q3/Q4) ---
// Toolbar W/H/%/fontSize are always derived from the object itself:
// effW = |width*scaleX| * parentScale, % = effW / extension.baseSize.w
// (baseSize = effective size when first placed/seen, persisted in
// extension). Text corner-scaling is baked back into real fontSize so
// the displayed font size is the glyph size (PS/Canva behaviour).
function parentScale(o) {
  let x = 1;
  let y = 1;
  for (let g = o.group; g; g = g.group) {
    x *= Math.abs(g.scaleX || 1);
    y *= Math.abs(g.scaleY || 1);
  }
  return { x, y };
}
function effSize(o) {
  const p = parentScale(o);
  return {
    w: Math.abs((o.width || 0) * (o.scaleX || 1)) * p.x,
    h: Math.abs((o.height || 0) * (o.scaleY || 1)) * p.y,
  };
}
function ensureBaseSize(o) {
  if (!o || o.type === 'activeSelection' || o.id === 'workspace') return null;
  if (o.extension && o.extension.__tempGroupText) return null;
  const ext = o.extension || (o.extension = {});
  const b = ext.baseSize;
  if (b && b.w > 0 && b.h > 0) return b;
  const e = effSize(o);
  if (!(e.w > 0 && e.h > 0)) return null;
  // Legacy object with no record: first-seen effective size is the 100%
  // baseline (never misreport an already-scaled old object).
  ext.baseSize = { w: Math.round(e.w * 10) / 10, h: Math.round(e.h * 10) / 10 };
  return ext.baseSize;
}
function normAngle(a) {
  // Display -180..180 (fabric may report 303 after a rotate drag).
  let v = Math.round(a || 0) % 360;
  if (v > 180) v -= 360;
  if (v < -180) v += 360;
  return v;
}
function syncSizeRefs(o) {
  if (!o) return;
  const e = effSize(o);
  effW.value = Math.round(e.w);
  effH.value = Math.round(e.h);
  if (o.type === 'activeSelection' && !multiBase) multiBase = { w: e.w, h: e.h };
  const base = o.type === 'activeSelection' ? multiBase : ensureBaseSize(o);
  if (base && base.w > 0) scalePct.value = Math.round((e.w / base.w) * 1000) / 10;
  if (['textbox', 'i-text', 'text'].includes(o.type)) {
    fontSize.value =
      Math.round((o.fontSize || 60) * Math.abs(o.scaleY || 1) * parentScale(o).y * 10) / 10;
  }
}
function scaleStyles(o, factor) {
  if (!o.styles || !(factor > 0) || factor === 1) return;
  Object.values(o.styles).forEach((line) => {
    if (!line || typeof line !== 'object') return;
    Object.values(line).forEach((st) => {
      if (!st || typeof st !== 'object') return;
      if (st.fontSize) st.fontSize = Math.round(st.fontSize * factor * 100) / 100;
      if (st.deltaY) st.deltaY = Math.round(st.deltaY * factor * 100) / 100;
    });
  });
}
function bakeTextScale(o) {
  if (!o || !['textbox', 'i-text', 'text'].includes(o.type) || o.isEditing) return false;
  if (o.extension && o.extension.__tempGroupText) return false;
  const sx = o.scaleX || 1;
  const sy = o.scaleY || 1;
  if (Math.abs(Math.abs(sx) - 1) < 0.001 && Math.abs(Math.abs(sy) - 1) < 0.001) return false;
  const center = !o.group ? o.getCenterPoint() : null;
  const avg = Math.sqrt(Math.abs(sx * sy)) || 1;
  const ext = o.extension || (o.extension = {});
  // Keep the effect-stack size factor unchanged across the bake: the
  // engine factor is avgScale/fxBaseScale, avgScale goes avg -> 1.
  if (ext.scaleEffects !== false && ext.fxBaseScale > 0) {
    ext.fxBaseScale = ext.fxBaseScale / avg;
  }
  const fontFactor = Math.abs(sy);
  o.fontSize = Math.round((o.fontSize || 60) * fontFactor * 100) / 100;
  scaleStyles(o, fontFactor);
  // Width follows the larger axis so line breaks survive a vertical
  // edge drag (scaleY only) instead of wrapping the title.
  const widthFactor = Math.max(Math.abs(sx), Math.abs(sy));
  if (ext.vertical) {
    o.width = o.fontSize * 1.2;
    if (ext.horizontalWidth) ext.horizontalWidth *= widthFactor;
  } else {
    o.width = (o.width || 100) * widthFactor;
  }
  o.scaleX = sx < 0 ? -1 : 1;
  o.scaleY = sy < 0 ? -1 : 1;
  if (o.initDimensions) o.initDimensions();
  o.setCoords();
  if (center) {
    const c2 = o.getCenterPoint();
    o.left += center.x - c2.x;
    o.top += center.y - c2.y;
    o.setCoords();
  }
  // Point text: the baked width (larger axis) may exceed the content
  // after a non-uniform drag; refit without moving the % baseline, so
  // the percentage reflects the true glyph scale.
  fitPointText(o, { adjustBase: false });
  o.__fxCache = null;
  o.dirty = true;
  return true;
}

function syncFromObject() {
  const o = active();
  if (!o || o.id === 'workspace' || String(o.id || '').startsWith('divider-')) {
    visible.value = false;
    return;
  }
  // Kind first: the reset snapshot below must already carry the
  // elementKind tag, or restoring would lose e.g. material -> image.
  isMulti.value = o.type === 'activeSelection';
  kind.value = isMulti.value ? null : ensureElementKind(o);
  // Legacy/multi-dissolved text may still carry scale: bake on selection
  // so fontSize/W/H/% all read true values. Stamp baseSize before the
  // reset snapshot so restoring keeps the same 100% baseline.
  bakeTextScale(o);
  // Point text refit on selection covers autosave/undo rebuilds and
  // manual width-handle drags (snap back to content, % baseline kept).
  fitPointText(o, { adjustBase: false });
  if (isMulti.value) {
    if (snapshotObj !== o) multiBase = effSize(o);
  } else {
    ensureBaseSize(o);
  }
  // Parent group is part of the baseline: child coordinates are
  // group-relative, so a snapshot taken before grouping (or in another
  // group) would restore at the wrong place.
  if (snapshotObj !== o || snapshotGroup !== (o.group || null)) {
    snapshotObj = o;
    snapshotGroup = o.group || null;
    snapshot = JSON.stringify(
      o.toObject([
        'id',
        'extension',
        'frameLeft',
        'frameTop',
        'frameWidth',
        'frameHeight',
        'clipPath',
      ])
    );
    snapshotId = o.id;
    snapshotFrame = snapshotFrameState(o);
    modified.value = false;
    shadowPanel.value = false;
  }
  // Font row follows the object type, not the kind tag: an editable
  // textbox re-added from the title library is still editable text
  // and keeps font/vertical/spacing controls (本地用户 2026-12-23); only
  // glyph-image title presets have no font row.
  isText.value = ['textbox', 'i-text', 'text'].includes(o.type);
  isFrame.value = kind.value === 'frame';
  frameHasImg.value = frameHasImage(o);
  syncFillCss(o);
  // Fill/gradient only where fill is content: text and shapes.
  canFill.value = !isMulti.value && (isText.value || !!(capsForKind(kind.value) || {}).quick?.fill);
  if (!canFill.value) gradPanel.value = false;
  vertical.value = !!o.extension?.vertical;
  charSpacing.value = Math.round(o.charSpacing || 0);
  lineHeight.value = Math.round((o.lineHeight || 1.08) * 100);
  fontFamily.value = o.fontFamily || '';
  bold.value = o.fontWeight === 'bold' || Number(o.fontWeight) >= 600;
  italic.value = o.fontStyle === 'italic';
  if (isText.value && !fontList.value.length) {
    fontList.value = [...new Set([fontFamily.value, ...builtinFonts].filter(Boolean))];
  }
  syncSizeRefs(o);
  opacity.value = Math.round((o.opacity ?? 1) * 100);
  angle.value = normAngle(o.angle);
  fill.value = colorOf(o.fill, '#ffffff');
  stroke.value = colorOf(o.stroke, '#000000');
  strokeWidth.value = o.strokeWidth || 0;
  shadowOn.value = !!o.shadow;
  if (o.shadow) {
    shadowColor.value = colorOf(o.shadow.color, '#000000');
    shadowX.value = o.shadow.offsetX || 0;
    shadowY.value = o.shadow.offsetY || 0;
    shadowBlur.value = o.shadow.blur || 0;
  }
  updatePos();
  visible.value = true;
  // Measure the real bar height once it is in the DOM (rows vary by
  // element kind), keep it fresh via ResizeObserver, then re-place with
  // the 16px gap. Skipped while interacting so the freeze holds.
  requestAnimationFrame(() => {
    if (!barEl.value) return;
    watchBarHeight();
    if (barRO) barRO.observe(barEl.value);
    if (!gradPanel.value && !shadowPanel.value && barEl.value.offsetHeight) {
      barH.value = barEl.value.offsetHeight;
      if (barEl.value.offsetWidth) barW.value = barEl.value.offsetWidth;
    }
    updatePos();
  });
}

function updatePos() {
  if (interacting.value) return;
  const o = active();
  if (!o) return;
  const canvas = canvasEditor.canvas;
  const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
  const wrap = document.getElementById('workspace');
  const canvasEl = canvas.getElement().parentElement;
  if (!wrap || !canvasEl) return;
  const wrapRect = wrap.getBoundingClientRect();
  const elRect = canvasEl.getBoundingClientRect();
  const center = o.getCenterPoint();
  const halfH = (o.height * (o.scaleY || 1)) / 2;
  const cx = elRect.left - wrapRect.left + center.x * vpt[0] + vpt[4];
  const top = elRect.top - wrapRect.top + (center.y - halfH) * vpt[3] + vpt[5];
  const effH = barH.value;
  const effW = barW.value;
  pos.x = Math.max(4, Math.min(cx - effW / 2, wrap.clientWidth - effW - 4));
  // 16px clear of the element top (本地用户 2026-12-23); barH is measured,
  // not the old hardcoded 154 that assumed one bar height for all kinds.
  // If there is not enough room above, the bar flips below the element.
  const bottom = elRect.top - wrapRect.top + (center.y + halfH) * vpt[3] + vpt[5];
  // Flip-below must clear the bottom rotate handle (phase2 Q8: mtr sits
  // 30px below the box, icon half-height 20px), else the bar covers it
  // and rotation becomes unclickable for elements near the canvas top.
  const belowGap = 64;
  if (top - effH - 16 >= 4) {
    pos.y = top - effH - 16;
  } else if (bottom + belowGap + effH <= wrap.clientHeight - 4) {
    pos.y = bottom + belowGap;
  } else {
    // Neither side fits (huge element / short workspace): keep the bar
    // inside the workspace on the side with more room.
    pos.y =
      top >= wrap.clientHeight - bottom
        ? Math.max(4, top - effH - 16)
        : Math.min(bottom + belowGap, Math.max(4, wrap.clientHeight - effH - 4));
  }
  // Fill popover (本地用户 2026-12-23): absolute, anchored to the workspace
  // corner that overlaps the element least, so adjusting the gradient
  // never covers the material. Recomputed on every follow update; the
  // popover stays corner-anchored while the bar moves.
  if (gradPanel.value && gradPopEl.value) {
    const popW = gradPopEl.value.offsetWidth || 340;
    const popH = gradPopEl.value.offsetHeight || 440;
    const halfW = ((o.width * (o.scaleX || 1)) / 2) * vpt[0];
    const ex0 = cx - halfW;
    const ex1 = cx + halfW;
    const corners = [
      [8, 8],
      [wrap.clientWidth - popW - 8, 8],
      [8, wrap.clientHeight - popH - 8],
      [wrap.clientWidth - popW - 8, wrap.clientHeight - popH - 8],
    ];
    let best = corners[0];
    let bestScore = Infinity;
    corners.forEach(([px, py]) => {
      const ox = Math.max(0, Math.min(px + popW, ex1) - Math.max(px, ex0));
      const oy = Math.max(0, Math.min(py + popH, bottom) - Math.max(py, top));
      const overlap = ox * oy;
      const dist = Math.hypot(px + popW / 2 - cx, py + popH / 2 - (top + bottom) / 2);
      const score = overlap * 1000 - dist;
      if (score < bestScore) {
        bestScore = score;
        best = [px, py];
      }
    });
    popStyle.left = best[0] - pos.x + 'px';
    popStyle.top = best[1] - pos.y + 'px';
  }
}

function resetObj() {
  const o = active();
  if (!o || !snapshot || snapshotObj !== o) return;
  // 图框图片原地恢复：enliven 替换对象会丢运行时字段（_cellPoly/
  // _cellBox/_cellSig/hasBorders），导致漏底且图框不可编辑；语义快照
  // set 回同一对象并按当前 cell 重建几何+cover 重检（本地用户 2026-12-23）
  if (snapshotFrame && restoreFrameState(o, snapshotFrame)) {
    if (canvasEditor.saveState) canvasEditor.saveState();
    snapshotId = null;
    snapshotObj = null;
    snapshotGroup = null;
    snapshot = null;
    snapshotFrame = null;
    modified.value = false;
    syncFromObject();
    render();
    return;
  }
  // Temp group-text copy / multi-selection have no single slot to restore
  // into: replacing them top-level duplicates content and strands the
  // hidden original.
  if (o.type === 'activeSelection' || (o.extension && o.extension.__tempGroupText)) return;
  const data = JSON.parse(snapshot);
  fabric.util.enlivenObjects([data], (objs) => {
    const fresh = objs[0];
    if (!fresh) return;
    const canvas = canvasEditor.canvas;
    fresh.set({ selectable: o.selectable, evented: o.evented, hasControls: o.hasControls });
    const group = o.group || o.__groupEdit;
    if (group && group.getObjects && group.getObjects().includes(o)) {
      // Group child: restore INTO the group at the same index. The old
      // top-level remove/insertAt(-1) left the original child in the group
      // and added a duplicate on the canvas.
      const idx = group.getObjects().indexOf(o);
      group.remove(o);
      group.insertAt(fresh, idx, false);
      fresh.group = group;
      fresh.__groupEdit = group;
      if (group.addWithUpdate) group.addWithUpdate();
      group.dirty = true;
      group.setCoords();
    } else {
      const idx = canvas.getObjects().indexOf(o);
      if (idx < 0) return; // stale selection: never insert a duplicate
      canvas.remove(o);
      canvas.insertAt(fresh, idx, false);
    }
    const prep = (obj) => {
      if (obj.type === 'group') obj.subTargetCheck = true;
      if (obj.getObjects) obj.getObjects().forEach(prep);
    };
    prep(fresh);
    canvas.setActiveObject(fresh);
    import('./effects/engine.js')
      .then((m) => {
        const walk = (obj) => {
          m.installEffectRenderer(obj);
          if (obj.getObjects) obj.getObjects().forEach(walk);
        };
        walk(fresh);
        render();
      })
      .catch(() => undefined);
    if (canvasEditor.saveState) canvasEditor.saveState();
    snapshotId = null;
    snapshotObj = null;
    snapshotGroup = null;
    snapshot = null;
    snapshotFrame = null;
    modified.value = false;
    syncFromObject();
    render();
  });
}

async function applyFont() {
  const o = active();
  if (!o || !isText.value) return;
  try {
    const file = systemFontFiles.value[fontFamily.value];
    if (file) {
      const face = new FontFace(
        fontFamily.value,
        `url(${import.meta.env.APP_APIHOST}/system-fonts/${encodeURIComponent(file)})`
      );
      await face.load();
      document.fonts.add(face);
    }
    await document.fonts.load(`60px "${fontFamily.value}"`);
  } catch (e) {
    void e;
  }
  recentFonts.value = [
    fontFamily.value,
    ...recentFonts.value.filter((x) => x !== fontFamily.value),
  ].slice(0, 20);
  localStorage.setItem('kuaitu-recent-fonts', JSON.stringify(recentFonts.value));
  o.set('fontFamily', fontFamily.value);
  o.initDimensions && o.initDimensions();
  fitPointText(o);
  o.setCoords();
  syncSizeRefs(o);
  markModified();
  render();
}
function toggleBold() {
  const o = active();
  if (!o || !isText.value) return;
  bold.value = !bold.value;
  o.set('fontWeight', bold.value ? 'bold' : 'normal');
  o.initDimensions && o.initDimensions();
  fitPointText(o);
  o.setCoords();
  syncSizeRefs(o);
  markModified();
  render();
}
function toggleItalic() {
  const o = active();
  if (!o || !isText.value) return;
  italic.value = !italic.value;
  o.set('fontStyle', italic.value ? 'italic' : 'normal');
  o.initDimensions && o.initDimensions();
  fitPointText(o);
  o.setCoords();
  syncSizeRefs(o);
  markModified();
  render();
}
function toggleVertical() {
  const o = active();
  if (!o || !isText.value) return;
  const ext = { ...(o.extension || {}) };
  if (!ext.vertical) {
    ext.horizontalText = o.text;
    ext.horizontalWidth = o.width;
    const verticalText = o.text.replace(/\n/g, '').split('').join('\n');
    o.set({
      text: verticalText,
      width: (o.fontSize || 60) * 1.2,
      textAlign: 'center',
    });
    ext.verticalText = verticalText;
    ext.vertical = true;
  } else {
    // Edits made while vertical win over the stored horizontal original.
    const edited = ext.verticalText !== undefined && o.text !== ext.verticalText;
    o.set({
      text: edited ? o.text.replace(/\n/g, '') : ext.horizontalText || o.text.replace(/\n/g, ''),
      width: ext.horizontalWidth || o.width * 4,
    });
    ext.vertical = false;
    delete ext.verticalText;
  }
  o.set('extension', ext);
  vertical.value = ext.vertical;
  o.initDimensions && o.initDimensions();
  // Point text: vertical keeps fontSize*1.2, back to horizontal refits
  // to the longest line instead of the stored paragraph width.
  fitPointText(o);
  o.setCoords();
  syncSizeRefs(o);
  markModified();
  render();
}
function setFontSizeEff(o, targetEff) {
  // fontSize ref is the effective (on-canvas) glyph size; convert to the
  // object's local fontSize through any parent group scale. Width and
  // per-char styles scale by the same ratio so layout/relative sizes hold.
  bakeTextScale(o);
  const targetLocal = targetEff / parentScale(o).y;
  const old = o.fontSize || 60;
  if (!(targetLocal > 0) || !(old > 0)) return;
  const ratio = targetLocal / old;
  o.set('fontSize', Math.round(targetLocal * 100) / 100);
  scaleStyles(o, ratio);
  const ext = o.extension || {};
  if (ext.vertical) {
    o.set('width', o.fontSize * 1.2);
    if (ext.horizontalWidth) ext.horizontalWidth *= ratio;
  } else {
    o.set('width', (o.width || 100) * ratio);
  }
  if (o.initDimensions) o.initDimensions();
  // Point text: width already scaled with the font; refit trims any
  // slack without moving the % baseline (bigger font = bigger %).
  fitPointText(o, { adjustBase: false });
  o.setCoords();
  o.__fxCache = null;
  o.dirty = true;
}
function applyFontSize() {
  const o = active();
  if (o && isText.value) {
    setFontSizeEff(o, fontSize.value);
    syncSizeRefs(o);
    markModified();
    render();
  }
}
function applyEffSize(axis) {
  const o = active();
  if (!o) return;
  const target = axis === 'w' ? effW.value : effH.value;
  if (!(target > 0)) return;
  const p = parentScale(o);
  if (isText.value) {
    // Text W = wrap width (no glyph change), H = glyph size (fontSize
    // and width scale together, layout preserved). Vertical column:
    // width is fontSize*1.2, so W edits fontSize too.
    bakeTextScale(o);
    if (axis === 'w' && !vertical.value && isPointText(o)) {
      // Point text has no wrap width to edit: the W field scales the
      // glyphs proportionally (same as H / vertical W), then refits.
      const cur = effSize(o).w;
      if (cur > 0) setFontSizeEff(o, ((o.fontSize || 60) * p.y * target) / cur);
    } else if (axis === 'w' && !vertical.value) {
      o.set('width', target / p.x / Math.abs(o.scaleX || 1));
      if (o.initDimensions) o.initDimensions();
      o.setCoords();
      o.__fxCache = null;
      o.dirty = true;
    } else if (axis === 'w') {
      setFontSizeEff(o, target / 1.2);
    } else {
      const cur = effSize(o).h;
      if (cur > 0) setFontSizeEff(o, ((o.fontSize || 60) * p.y * target) / cur);
    }
  } else if (frameHasImage(o)) {
    // Frame image: uniform cover scale only, never stretch/distort.
    const cur = effSize(o)[axis];
    if (!(cur > 0)) return;
    let s = Math.abs(o.scaleX || 1) * (target / cur);
    const minScale = frameCoverMinScale(o);
    if (minScale > 0 && s < minScale) s = minScale;
    const ratioY = o.scaleX ? Math.abs((o.scaleY || o.scaleX) / o.scaleX) : 1;
    o.set({
      scaleX: (o.scaleX < 0 ? -1 : 1) * s,
      scaleY: (o.scaleY < 0 ? -1 : 1) * s * ratioY,
    });
    if (minScale > 0) setFrameCoverZoom(o, s / minScale);
    o.setCoords();
  } else {
    // Stretch semantics, same as edge-dragging: only this axis changes,
    // flip sign preserved.
    if (axis === 'w') {
      o.set('scaleX', ((o.scaleX < 0 ? -1 : 1) * target) / ((o.width || 1) * p.x));
    } else {
      o.set('scaleY', ((o.scaleY < 0 ? -1 : 1) * target) / ((o.height || 1) * p.y));
    }
    o.setCoords();
  }
  syncSizeRefs(o);
  markModified();
  render();
}
function applyTextSpacing() {
  const o = active();
  if (o && isText.value) {
    o.set({ charSpacing: charSpacing.value, lineHeight: lineHeight.value / 100 });
    o.initDimensions && o.initDimensions();
    fitPointText(o);
    o.setCoords();
    syncSizeRefs(o);
    markModified();
    render();
  }
}
function applyScale() {
  const o = active();
  if (!o) return;
  const base = o.type === 'activeSelection' ? multiBase : ensureBaseSize(o);
  const cur = effSize(o).w;
  if (!base || !(base.w > 0) || !(cur > 0)) return;
  // % is relative to the original placed width (baseSize), applied as a
  // uniform factor on the current effective size.
  const factor = (base.w * scalePct.value) / 100 / cur;
  let sx = (o.scaleX || 1) * factor;
  let sy = (o.scaleY || 1) * factor;
  // 框内图片缩放下限=当前角度 cover，缩到漏底不允许（本地用户 2026-12-23）
  const minScale = frameCoverMinScale(o);
  if (minScale > 0 && Math.abs(sx) < minScale) {
    const k = minScale / Math.abs(sx);
    sx *= k;
    sy *= k;
  }
  o.set({ scaleX: sx, scaleY: sy });
  if (minScale > 0) setFrameCoverZoom(o, Math.abs(sx) / minScale);
  // Text: bake immediately so fontSize/W/H stay the single truth even
  // while scrubbing the % value.
  bakeTextScale(o);
  o.setCoords();
  syncSizeRefs(o);
  markModified();
  render();
}
function applyOpacity() {
  const o = active();
  if (o) {
    o.set('opacity', opacity.value / 100);
    markModified();
    render();
  }
}
function applyAngle() {
  const o = active();
  if (o) {
    if (frameHasImage(o)) {
      // 框内图片旋转双向等比：角度变大放大、变小等比缩小回去，
      // 始终刚好覆盖不漏画布背景（本地用户 2026-12-23）；相对倍率
      // _coverZoom 为权威，手动放大倍数在旋转中保持
      rotateFrameImage(o, angle.value);
      syncSizeRefs(o);
    } else {
      o.rotate(angle.value);
    }
    o.setCoords();
    markModified();
    render();
  }
}
function applyFill() {
  const o = active();
  if (o) {
    o.set('fill', fill.value);
    syncFillCss(o);
    markModified();
    render();
    syncColors();
  }
}
function applyGradFill() {
  const o = active();
  if (!o) return;
  const w = o.width || 100;
  const h = o.height || 100;
  const coords =
    gradDir.value === 'horizontal'
      ? { x1: 0, y1: 0, x2: w, y2: 0 }
      : gradDir.value === 'radial'
      ? { x1: w / 2, y1: h / 2, x2: w / 2, y2: h / 2, r1: 0, r2: Math.max(w, h) / 2 }
      : { x1: 0, y1: 0, x2: 0, y2: h };
  o.set(
    'fill',
    new fabric.Gradient({
      type: gradDir.value === 'radial' ? 'radial' : 'linear',
      gradientUnits: 'pixels',
      coords,
      colorStops: [
        { offset: 0, color: grad1.value },
        { offset: 1, color: grad2.value },
      ],
    })
  );
  markModified();
  render();
  syncColors();
}
function favGradFill() {
  addGradFav({ dir: gradDir.value, spread: 1, stops: [grad1.value, grad2.value] });
}
function applyFavFill(f) {
  grad1.value = f.stops[0];
  grad2.value = f.stops[1] || f.stops[0];
  gradDir.value = f.dir || 'vertical';
  applyGradFill();
}
function applyStroke() {
  const o = active();
  if (o) {
    if (o.__fxInstalled) {
      // 已装效果渲染器的对象：描边归效果栈管。写 legacy stroke 会让
      // useComposite 永久降级为逐层渲染，所以只改已有的 stroke 效果，
      // 没有则不新建。
      (o.extension?.effectStack || []).forEach((e) => {
        if (e.type === 'stroke') e.color = stroke.value;
      });
      o.__fxCache = null;
      markModified();
      render();
      syncColors();
      return;
    }
    o.set({ stroke: stroke.value, strokeWidth: strokeWidth.value, paintFirst: 'stroke' });
    (o.extension?.effectStack || []).forEach((e) => {
      if (e.type === 'stroke') e.color = stroke.value;
    });
    markModified();
    render();
    syncColors();
  }
}
function applyShadow() {
  const o = active();
  if (!o || !shadowOn.value) return;
  if (o.__fxInstalled) {
    // 已装对象：投影归效果栈管（有 dropShadow 效果才改，不新建）
    const fx = (o.extension?.effectStack || []).find((e) => e.type === 'dropShadow');
    if (fx) {
      fx.color = shadowColor.value;
      fx.blur = shadowBlur.value;
      fx.distance = Math.hypot(shadowX.value || 0, shadowY.value || 0);
      fx.angle = (Math.atan2(shadowY.value || 0, shadowX.value || 0) * 180) / Math.PI;
      o.__fxCache = null;
      markModified();
      render();
      return;
    }
  }
  o.set(
    'shadow',
    new fabric.Shadow({
      color: shadowColor.value,
      blur: shadowBlur.value,
      offsetX: shadowX.value,
      offsetY: shadowY.value,
    })
  );
  markModified();
  render();
}
function toggleShadow() {
  const o = active();
  if (!o) return;
  shadowOn.value = !shadowOn.value;
  if (shadowOn.value) {
    applyShadow();
    return;
  }
  if (o.__fxInstalled) {
    // 已装对象：只有存在 dropShadow 效果时开启才换效果栈，关闭时恢复
    // 该效果开启前的状态（没有 dropShadow 效果时不动效果栈）。
    const fx = (o.extension?.effectStack || []).find((e) => e.type === 'dropShadow');
    if (fx) fx.enabled = false;
    o.__fxCache = null;
  } else {
    o.set('shadow', null);
  }
  markModified();
  render();
}
function centerPos(name) {
  if (canvasEditor.position) canvasEditor.position(name);
  markModified();
  updatePos();
}
function flipObj(type) {
  const o = active();
  if (!o) return;
  o.set(`flip${type}`, !o[`flip${type}`]).setCoords();
  markModified();
  render();
}
function alignObj(name) {
  if (canvasEditor[name]) canvasEditor[name]();
  markModified();
  updatePos();
}
// --- Merged fill: the floating bar fill IS the old right-panel colour
// (本地用户 2026-12-23). Logic ported from attributeColor.vue, including the
// NaN-stop cleaning and the echo guard that stops a solid-colour echo from
// overwriting a gradient fill.
let fillSyncing = false;
function fabricGradientToCss(val, o) {
  if (!val || !Array.isArray(val.colorStops)) return null;
  const rawAngle = o.get('gradientAngle') ?? val.degree ?? 180;
  const angle = Number.isFinite(Number(rawAngle)) ? Number(rawAngle) : 180;
  const stops = val.colorStops.map((item) => `${item.color} ${item.offset * 100}%`);
  return `linear-gradient(${angle}deg, ${stops})`;
}
function cssToFabricGradient(stops, width, height, angle) {
  const rad = -parseInt(angle, 10) * (Math.PI / 180);
  const coords = {
    x1: (Math.round(50 + Math.sin(rad) * 50) / 100) * width || 0,
    y1: (Math.round(50 + Math.cos(rad) * 50) / 100) * height || 0,
    x2: (Math.round(50 + Math.sin(rad + Math.PI) * 50) / 100) * width || 0,
    y2: (Math.round(50 + Math.cos(rad + Math.PI) * 50) / 100) * height || 0,
  };
  return new fabric.Gradient({
    type: 'linear',
    gradientUnits: 'pixels',
    coords,
    colorStops: [...stops],
  });
}
function syncFillCss(o) {
  if (!o || o.id === 'workspace') return;
  fillSyncing = true;
  nextTick(() => {
    fillSyncing = false;
  });
  const f = o.get('fill');
  if (typeof f === 'string' && f) fillCss.value = f;
  else if (f && Array.isArray(f.colorStops)) {
    fillCss.value = fabricGradientToCss(f, o) || fillCss.value;
  }
}
function fillColorChange(value) {
  if (!value || fillSyncing) return;
  const o = active();
  if (!o || o.id === 'workspace') return;
  if (value.mode === '纯色' && o.get('fill') && Array.isArray(o.get('fill').colorStops)) {
    const ws = canvasEditor.canvas.getObjects().find((x) => x.id === 'workspace');
    if (ws && String(ws.fill) === String(value.color)) return;
  }
  if (value.mode === '纯色') {
    o.set('fill', String(value.color).replace('NaN', ''));
  } else if (value.mode === '渐变') {
    const stops = (Array.isArray(value.stops) ? value.stops : [])
      .map((st) => {
        if (!st || typeof st.color !== 'string') return null;
        const color = st.color.replace(/NaN/g, '');
        if (!color) return null;
        const offset = Number.isFinite(Number(st.offset))
          ? Math.max(0, Math.min(1, Number(st.offset)))
          : 0;
        const clean = { offset, color };
        if (st.opacity !== undefined && Number.isFinite(Number(st.opacity))) {
          clean.opacity = Number(st.opacity);
        }
        return clean;
      })
      .filter(Boolean);
    if (stops.length < 2) return;
    const angle = Number.isFinite(Number(value.angle)) ? Number(value.angle) : 180;
    o.set('fill', cssToFabricGradient(stops, o.width, o.height, angle));
    o.set('gradientAngle', angle);
  } else {
    return;
  }
  markModified();
  render();
  syncColors();
}
function favCurrentFill() {
  const o = active();
  const f = o && o.get('fill');
  if (f && f.colorStops) {
    addGradFav({ dir: 'vertical', spread: 1, stops: f.colorStops.map((c) => c.color) });
  }
}
function copyObj() {
  canvasEditor.clone && canvasEditor.clone();
}
function layerMove(dir) {
  const o = active();
  if (!o) return;
  if (dir > 0) o.bringForward();
  else o.sendBackwards();
  render();
}
function downloadObj() {
  const o = active();
  if (!o) return;
  import('./downloadMaterial.js')
    .then((m) => m.downloadMaterial(canvasEditor.canvas, [o]))
    .catch(() => undefined);
}
function delObj() {
  const o = active();
  // 图框：删图片回空占位，图框本身保留可重新拖图（本地用户 2026-12-23）
  if (o && frameHasImage(o)) {
    deleteFrameImage(o);
  } else {
    canvasEditor.del && canvasEditor.del();
  }
  visible.value = false;
}

const onCleared = (e) => {
  // Multi-selection dissolve applies the selection scale to children;
  // bake any deselected text so its fontSize stays true.
  const list = (e && e.deselected) || [];
  list.forEach((o) => {
    bakeTextScale(o);
    fitPointText(o, { adjustBase: false });
  });
  if (list.length) render();
  visible.value = false;
  snapshotId = null;
  snapshotObj = null;
  snapshotGroup = null;
  snapshot = null;
  snapshotFrame = null;
};
const onModified = (e) => {
  // Corner/edge scaling of text ends here: bake scale into real
  // fontSize before resync (history snapshot is coalesced to the next
  // tick, so it records the baked state).
  if (e && e.target) bakeTextScale(e.target);
  // Canvas-handle transforms change scale/opacity/angle behind the bar's
  // back; resync (snapshot identity is unchanged, so the reset baseline
  // and modified flag survive) instead of jumping on the next drag.
  if (active()) syncFromObject();
  else updatePos();
};
// Point-text editing hooks (minimal intrusion point for the cycle
// work: canvas text events here in quickBar, NOT home/index.vue mouse
// selection logic). While typing only grow so text never wraps and
// never shrinks under the cursor; on exit refit fully (delete-half
// shrinks the box). Content change is not scaling: % baseline follows.
const onPointTextChanged = (e) => {
  const o = e && e.target;
  if (!isPointText(o)) return;
  if (fitPointText(o, { growOnly: true })) {
    if (active() === o) syncSizeRefs(o);
    render();
  }
};
const onPointTextExited = (e) => {
  const o = e && e.target;
  if (!isPointText(o)) return;
  if (fitPointText(o)) {
    if (active() === o) syncSizeRefs(o);
    render();
  }
};
const onScaling = () => {
  updatePos();
  const o = active();
  if (o) syncSizeRefs(o);
};
const onRotating = () => {
  updatePos();
  const o = active();
  if (o) angle.value = normAngle(o.angle);
};
onMounted(() => {
  // Local fonts load by default (本地用户 2026-12-23): no click needed;
  // the button only reappears as a retry if the library is down.
  loadLocalFonts(true);
  const canvas = canvasEditor.canvas;
  canvas.on('selection:created', syncFromObject);
  canvas.on('selection:updated', syncFromObject);
  canvas.on('selection:cleared', onCleared);
  canvas.on('object:moving', updatePos);
  canvas.on('object:scaling', onScaling);
  canvas.on('object:rotating', onRotating);
  canvas.on('object:modified', onModified);
  canvas.on('text:changed', onPointTextChanged);
  canvas.on('text:editing:exited', onPointTextExited);
  // Fonts that finish loading after restore/insert change text
  // metrics; refit point titles once with true widths.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      let changed = false;
      canvas.getObjects().forEach((o) => {
        if (fitPointText(o)) changed = true;
      });
      if (changed) {
        const o = active();
        if (o) syncSizeRefs(o);
        render();
      }
    });
  }
  document.addEventListener('pointerover', onDocPointerOver, true);
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('focusin', onDocFocusIn, true);
  document.addEventListener('focusout', onDocFocusOut, true);
  window.addEventListener('pointerup', onDocPointerUp, true);
  window.addEventListener('pointercancel', onDocPointerUp, true);
  window.addEventListener('blur', onDocLeave);
  document.documentElement.addEventListener('pointerleave', onDocLeave);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerover', onDocPointerOver, true);
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  document.removeEventListener('focusin', onDocFocusIn, true);
  document.removeEventListener('focusout', onDocFocusOut, true);
  window.removeEventListener('pointerup', onDocPointerUp, true);
  window.removeEventListener('pointercancel', onDocPointerUp, true);
  window.removeEventListener('blur', onDocLeave);
  document.documentElement.removeEventListener('pointerleave', onDocLeave);
  if (barRO) barRO.disconnect();
  const canvas = canvasEditor.canvas;
  if (!canvas) return;
  canvas.off('selection:created', syncFromObject);
  canvas.off('selection:updated', syncFromObject);
  canvas.off('selection:cleared', onCleared);
  canvas.off('object:moving', updatePos);
  canvas.off('object:scaling', onScaling);
  canvas.off('object:rotating', onRotating);
  canvas.off('object:modified', onModified);
  canvas.off('text:changed', onPointTextChanged);
  canvas.off('text:editing:exited', onPointTextExited);
});
</script>

<style scoped lang="less">
.quick-bar {
  position: absolute;
  z-index: 50;
  display: flex;
  flex-direction: column;
  gap: @kt-s2;
  padding: @kt-s2 @kt-s3;
  background: fade(@kt-canvas, 94%);
  color: @kt-text;
  border: 1px solid @kt-line;
  border-radius: @kt-r-panel;
  font-size: @kt-fs-label;
  white-space: nowrap;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
  user-select: none;
  transition: opacity @kt-transition;
  &.dimmed {
    opacity: 0.12;
    pointer-events: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: @kt-s2;
  }
  .qb-sep {
    width: 1px;
    height: 18px;
    background: @kt-line;
    margin: 0 2px;
  }
  .qb-label {
    font-weight: @kt-fw-head;
    color: @kt-num;
  }
  label {
    display: flex;
    align-items: center;
    gap: @kt-s1;
  }
  .inline-edit {
    width: 52px;
    background: @kt-canvas;
    color: @kt-num;
    border: 1px solid @kt-blue;
    border-radius: @kt-r-ctl;
    padding: @kt-s1 @kt-s2;
    font-size: @kt-fs-label;
  }
  .drag-num {
    cursor: ew-resize;
    padding: @kt-s1 @kt-s2;
    border-radius: @kt-r-ctl;
    &:hover {
      background: @kt-surface;
    }
    // 数值框与 effectPanel .scrub 同一语言：黄字 + 灰框 + 右对齐 tabular
    b {
      display: inline-block;
      min-width: 44px;
      box-sizing: border-box;
      text-align: right;
      color: @kt-num;
      background: @kt-line;
      border: 1px solid @kt-line;
      border-radius: @kt-r-ctl;
      padding: @kt-s1 @kt-s2;
      font-weight: @kt-fw-head;
      font-variant-numeric: tabular-nums;
    }
    &:hover b {
      border-color: @kt-muted;
    }
  }
  input[type='color'] {
    width: 26px;
    height: 22px;
    border: none;
    background: none;
    padding: 0;
    cursor: pointer;
  }
  .font-search {
    width: 64px;
    background: @kt-surface;
    color: @kt-text;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    padding: @kt-s1 @kt-s2;
    font-size: @kt-fs-label;
    &:focus-visible {
      outline: none;
      box-shadow: @kt-focus-ring;
    }
  }
  .font-fav {
    display: inline-flex;
    align-items: center;
    &.on {
      background: @kt-surface;
      border-color: @kt-num;
      color: @kt-num;
    }
  }
  .font-select {
    max-width: 130px;
    background: @kt-surface;
    color: @kt-text;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    padding: @kt-s1 @kt-s2;
  }
  button {
    background: @kt-surface;
    color: @kt-text;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    padding: @kt-s1 @kt-s2;
    cursor: pointer;
    transition: background @kt-transition, color @kt-transition, border-color @kt-transition;
    &:hover {
      background: @kt-hover-bg;
    }
    &:active:not(:disabled) {
      transform: translateY(1px);
    }
    &:disabled {
      opacity: @kt-disabled-opacity;
      cursor: not-allowed;
    }
    &:focus-visible {
      outline: none;
      box-shadow: @kt-focus-ring;
    }
    &.on {
      background: @kt-blue;
      border-color: @kt-blue;
    }
    &.danger {
      color: @kt-danger;
      border-color: @kt-danger;
      margin-left: auto;
    }
    &.danger:hover {
      background: @kt-danger;
      color: @kt-canvas;
    }
    &.reset {
      color: @kt-num;
      border-color: @kt-num;
    }
  }
}
.qb-icons {
  gap: @kt-s1;
  .qb-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 26px;
    padding: 0;
    svg {
      width: 16px;
      height: 16px;
      path {
        fill: @kt-text;
      }
    }
    &:hover {
      background: @kt-blue;
      border-color: @kt-blue;
    }
  }
}
.qb-grad-pop {
  position: absolute;
  z-index: 60;
  width: 340px;
  display: flex;
  flex-direction: column;
  gap: @kt-s2;
  padding: @kt-s3;
  background: fade(@kt-canvas, 97%);
  border: 1px solid @kt-line;
  border-radius: @kt-r-panel;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
  white-space: normal;
}
.qb-fill-panel {
  display: flex;
  flex-direction: column;
  gap: @kt-s2;
  white-space: normal;
  .qb-fill-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .qb-picker-wrap {
    background: @kt-text;
    border-radius: @kt-r-btn;
    padding: @kt-s2;
    color: @kt-surface;
  }
  .qb-fav-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: @kt-s1;
  }
}
.grad-fav {
  display: inline-block;
  width: 36px;
  height: 18px;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: pointer;
  vertical-align: middle;
  margin: 2px;
}
</style>
