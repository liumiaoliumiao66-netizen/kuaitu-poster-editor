<!-- 拼贴：2-6拼预设版式，自适应当前画布，分割线可拖动，间隔/圆角同步调整 -->
<template>
  <div class="collage-panel">
    <div class="transform-row">
      <button
        type="button"
        title="版式左右镜像（图片内容不镜像）"
        @click="transformLayout('flipH')"
      >
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M12 3v18" stroke-dasharray="3 3" />
          <path d="M9 7 4 12l5 5z" fill="currentColor" stroke="none" />
          <path d="m15 7 5 5-5 5z" />
        </svg>
        左右翻转
      </button>
      <button
        type="button"
        title="版式上下镜像（图片内容不镜像）"
        @click="transformLayout('flipV')"
      >
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M3 12h18" stroke-dasharray="3 3" />
          <path d="m7 9 5-5 5 5z" fill="currentColor" stroke="none" />
          <path d="m7 15 5 5 5-5z" />
        </svg>
        上下翻转
      </button>
      <button type="button" title="版式左旋 90° 并重新铺满" @click="transformLayout('rotCCW')">
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M4 10a8 8 0 1 1-1 6" />
          <path d="M3 4v6h6" />
        </svg>
        左旋
      </button>
      <button type="button" title="版式右旋 90° 并重新铺满" @click="transformLayout('rotCW')">
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M20 10a8 8 0 1 0 1 6" />
          <path d="M21 4v6h-6" />
        </svg>
        右旋
      </button>
    </div>
    <div class="count-row">
      <button
        v-for="n in [2, 3, 4, 5, 6]"
        :key="n"
        :class="{ active: count === n, current: currentCount === n }"
        :title="currentCount === n ? '当前拼贴' : ''"
        @click="count = n"
      >
        {{ n }}拼
      </button>
    </div>
    <div class="layout-grid">
      <div
        v-for="(layout, i) in layouts[count]"
        :key="i"
        class="layout-item"
        :class="{ current: isCurrentLayout(i) }"
        :title="layout.name + (isCurrentLayout(i) ? '（当前）' : '')"
        @click="applyLayout(layout)"
      >
        <svg viewBox="0 0 100 133" preserveAspectRatio="none">
          <polygon
            v-for="(cell, j) in layoutThumbs[count][i]"
            :key="j"
            :points="cell"
            fill="currentColor"
            stroke-width="3.5"
          />
        </svg>
      </div>
    </div>
    <p v-if="currentCount" class="current-tip">
      当前：{{ currentCount }}拼{{
        currentName ? ' · ' + currentName : ' · 自定义版式（已调整/翻转，无对应预设）'
      }}
    </p>
    <div class="slider-row">
      <span>间隔</span>
      <input
        type="range"
        min="0"
        max="60"
        step="1"
        v-model.number="gap"
        @input="onGapInput"
        @change="onGapChange"
      />
      <span
        v-if="editing !== 'gap'"
        class="val scrub"
        title="拖动调整，双击输入"
        @pointerdown="startScrub($event, 'gap')"
        @dblclick="startEdit('gap')"
      >
        {{ gap }}
      </span>
      <input
        v-else
        v-focus
        class="val-input"
        type="number"
        min="0"
        max="60"
        step="1"
        v-model="draft"
        @keydown.enter="commitEdit('gap')"
        @keydown.esc="cancelEdit"
        @blur="commitEdit('gap')"
      />
    </div>
    <div class="slider-row">
      <span>圆度</span>
      <input
        type="range"
        min="0"
        max="80"
        step="1"
        v-model.number="radius"
        @input="onRadiusInput"
        @change="onRadiusChange"
      />
      <span
        v-if="editing !== 'radius'"
        class="val scrub"
        title="拖动调整，双击输入"
        @pointerdown="startScrub($event, 'radius')"
        @dblclick="startEdit('radius')"
      >
        {{ radius }}
      </span>
      <input
        v-else
        v-focus
        class="val-input"
        type="number"
        min="0"
        max="80"
        step="1"
        v-model="draft"
        @keydown.enter="commitEdit('radius')"
        @keydown.esc="cancelEdit"
        @blur="commitEdit('radius')"
      />
    </div>
    <div class="slider-row actions-row">
      <button @click="clearCollage">清除拼贴（保留其他编辑）</button>
      <button
        :disabled="gap === 0 && radius === 0"
        title="间隔与圆度同时归零"
        @click="resetGapRadius"
      >
        间隔/圆度归零
      </button>
    </div>
    <p
      class="tip"
      title="点版式应用，切换保留已填图片（多出的暂存，切回恢复）；框内拖动平移，Ctrl+滚轮框内缩放；选中图框点「删图片」或按 Delete 回空框；换画布尺寸自动铺满"
    >
      拖图片到图框填入 · 拖分割杆调大小 · 红点倾斜
    </p>
  </div>
</template>

<script setup name="Collage">
import useSelect from '@/hooks/select';
import { computed, onActivated, onMounted, ref } from 'vue';
import { layouts } from './collage/layouts';
import { countLeaves, findMatchingLayout, thumbCells } from './collage/geometry';
import {
  applyLayout,
  clearCollage,
  count,
  gap,
  initCollage,
  layoutVersion,
  onGapChange,
  onGapInput,
  onRadiusChange,
  onRadiusInput,
  radius,
  resetGapRadius,
  setGapValue,
  setRadiusValue,
  state,
  syncOnActivate,
  transformLayout,
} from './collage/runtime';

const { canvasEditor } = useSelect();
initCollage(canvasEditor);

// 缩略图只算一次，模板渲染不再反复 computeCells
const layoutThumbs = {};
Object.entries(layouts).forEach(([n, list]) => {
  layoutThumbs[n] = list.map((layout) => thumbCells(layout));
});

// 当前版式高亮：按版式树与预设几何等同判定（layoutVersion 触发
// 重算）。切换版式/翻转旋转后自动同步；翻转或拖动后不等同任一
// 预设时 currentMatch 为 null，不高亮并显示「自定义版式」。
const currentMatch = computed(() => {
  void layoutVersion.value;
  return findMatchingLayout(state.tree, layouts);
});
const currentCount = computed(() => {
  void layoutVersion.value;
  return state.tree ? countLeaves(state.tree) : 0;
});
const currentName = computed(() => (currentMatch.value ? currentMatch.value.name : ''));
const isCurrentLayout = (i) => {
  const m = currentMatch.value;
  return !!m && m.count === count.value && m.index === i;
};

// 面板打开/恢复存档后浏览拼数对齐当前拼贴（PC runtime 亦有同义
// syncCountFromTree，此处重复赋值无副作用）
function syncPanel() {
  syncOnActivate();
  if (state.tree) count.value = countLeaves(state.tree);
}
onMounted(syncPanel);
onActivated(syncPanel);

// 间隔/圆度数值：拖动 scrub（px 类 0.333/px，3px=1px，Shift 0.1 倍
// 微调，与全局映射一致）+ 双击输入，钳制与滑杆一致（runtime setter
// 内取整钳制），松手/确认定版
const editing = ref('');
const draft = ref('');
const fieldRefs = { gap, radius };
const fieldSetters = { gap: setGapValue, radius: setRadiusValue };
const vFocus = {
  mounted: (el) => {
    el.focus();
    el.select();
  },
};
function startScrub(ev, field) {
  if (editing.value) return;
  ev.preventDefault();
  const startX = ev.clientX;
  let lastX = ev.clientX;
  let val = fieldRefs[field].value;
  let moved = false;
  const mv = (e) => {
    if (!moved && Math.abs(e.clientX - startX) > 2) moved = true;
    if (!moved) {
      lastX = e.clientX;
      return;
    }
    val += (e.clientX - lastX) * 0.333 * (e.shiftKey ? 0.1 : 1);
    lastX = e.clientX;
    fieldSetters[field](val);
  };
  const up = () => {
    window.removeEventListener('mousemove', mv);
    window.removeEventListener('mouseup', up);
    if (moved) fieldSetters[field](fieldRefs[field].value, true);
  };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
}
function startEdit(field) {
  editing.value = field;
  draft.value = String(fieldRefs[field].value);
}
function commitEdit(field) {
  if (editing.value !== field) return;
  editing.value = '';
  const v = parseFloat(draft.value);
  if (Number.isFinite(v)) fieldSetters[field](v, true);
}
function cancelEdit() {
  editing.value = '';
}
</script>

<style lang="less" scoped>
.collage-panel {
  padding: @kt-s3;
  color: @kt-text;
}
.transform-row {
  display: flex;
  gap: @kt-s2;
  margin-bottom: @kt-s3;
  button {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: @kt-s1;
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-line;
    background: @kt-surface;
    color: @kt-text;
    border-radius: @kt-r-btn;
    cursor: pointer;
    font-size: @kt-fs-label;
    white-space: nowrap;
    &:hover {
      background: @kt-hover-bg;
    }
  }
}
.count-row {
  display: flex;
  gap: @kt-s2;
  margin-bottom: @kt-s3;
  button {
    flex: 1;
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-line;
    background: @kt-surface;
    color: @kt-text;
    border-radius: @kt-r-btn;
    cursor: pointer;
    &.active {
      background: @kt-blue;
      color: @kt-text;
      border-color: @kt-blue;
    }
    &.current:not(.active) {
      box-shadow: inset 0 0 0 2px @kt-blue;
      color: @kt-blue;
      font-weight: @kt-fw-head;
    }
  }
}
.layout-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: @kt-s2;
}
.layout-item {
  background: @kt-canvas;
  color: @kt-muted;
  border-radius: @kt-r-btn;
  padding: @kt-s1;
  cursor: pointer;
  // 格子填充次字灰、缝线画布灰：相邻格靠深色缝分格，
  // 填充与描边同色会糊成整块灰（2026-12-23 本地用户 截图反馈）
  polygon {
    stroke: @kt-canvas;
    stroke-linejoin: round;
    transition: fill @kt-transition;
  }
  &:hover {
    outline: 2px solid @kt-blue;
  }
  &:hover:not(.current) polygon {
    fill: lighten(@kt-muted, 14%);
  }
  &.current {
    outline: 3px solid @kt-blue;
    outline-offset: -1px;
    polygon {
      fill: @kt-blue;
    }
  }
  svg {
    width: 100%;
    display: block;
  }
}
.current-tip {
  margin-top: @kt-s2;
  font-size: @kt-fs-aux;
  color: @kt-blue;
}
.slider-row {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  margin-top: @kt-s4;
  font-size: @kt-fs-label;
  input {
    flex: 1;
  }
  .val {
    width: 28px;
    text-align: right;
  }
  .val.scrub {
    width: 36px;
    box-sizing: border-box;
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    background: @kt-line;
    color: @kt-num;
    cursor: ew-resize;
    user-select: none;
    font-variant-numeric: tabular-nums;
    &:hover {
      background: @kt-hover-bg;
    }
  }
  .val-input {
    flex: none;
    width: 48px;
    box-sizing: border-box;
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-blue;
    border-radius: @kt-r-ctl;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
}
.actions-row {
  button {
    flex: 1;
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-line;
    background: @kt-surface;
    color: @kt-text;
    border-radius: @kt-r-btn;
    cursor: pointer;
    font-size: @kt-fs-label;
    white-space: nowrap;
    &:hover:not(:disabled) {
      background: @kt-hover-bg;
    }
    &:disabled {
      opacity: @kt-disabled-opacity;
      cursor: default;
    }
  }
}
.tip {
  margin-top: @kt-s3;
  font-size: @kt-fs-aux;
  color: @kt-muted;
  line-height: 1.6;
  cursor: help;
}
</style>
