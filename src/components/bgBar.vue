<template>
  <div v-if="!isSelect">
    <div class="attr-item-box">
      <!-- <h3>{{ $t('bgSeting.color') }}</h3> -->
      <Divider plain orientation="left">
        <h4>{{ $t('bgSeting.color') }}</h4>
      </Divider>
      <Form :label-width="0">
        <FormItem prop="name">
          <ColorPicker v-model="color" @on-change="setThisColor" alpha />
          <div class="opacity-row">
            <span>画布透明度</span>
            <span
              class="scrub-num"
              @click.prevent.stop
              @mousedown="startScrub($event)"
              @dblclick="editScrub($event)"
            >
              {{ canvasOpacity }}%
            </span>
            <input
              type="range"
              min="0"
              max="100"
              v-model.number="canvasOpacity"
              @input="setCanvasOpacity"
              style="width: 100%"
            />
          </div>
        </FormItem>
      </Form>
      <!-- <Divider plain></Divider> -->
    </div>
    <div class="attr-item-box">
      <!-- <h3>{{ $t('bgSeting.colorMacthing') }}</h3> -->
      <Divider plain orientation="left">
        <h4>{{ $t('bgSeting.colorMacthing') }}</h4>
      </Divider>
      <div class="color-list">
        <template v-for="(item, i) in colorList" :key="item + i">
          <span :style="`background:${item}`" @click="setColor(item)"></span>
        </template>
      </div>
    </div>
    <div class="attr-item-box">
      <Divider plain orientation="left">
        <h4>全局调色</h4>
      </Divider>
      <div class="vignette-desc">全局暗角压图片不压标题；单图暗角在图片调色里</div>
      <div class="opacity-row">
        <span>暗角强度</span>
        <span
          class="scrub-num"
          @click.prevent.stop
          @mousedown="startVignetteScrub($event, 'strength')"
          @dblclick="editVignetteScrub($event, 'strength')"
        >
          {{ vignetteStrength }}%
        </span>
        <input
          type="range"
          min="0"
          max="100"
          v-model.number="vignetteStrength"
          @input="applyVignette"
          @change="commitVignette"
          style="width: 100%"
        />
      </div>
      <div class="opacity-row">
        <span>暗角范围</span>
        <span
          class="scrub-num"
          @click.prevent.stop
          @mousedown="startVignetteScrub($event, 'range')"
          @dblclick="editVignetteScrub($event, 'range')"
        >
          {{ vignetteRange }}%
        </span>
        <input
          type="range"
          min="0"
          max="100"
          v-model.number="vignetteRange"
          @input="applyVignette"
          @change="commitVignette"
          style="width: 100%"
        />
      </div>
      <button type="button" class="vignette-clear" :disabled="!hasVignette" @click="clearVignette">
        清除全局暗角
      </button>
    </div>
  </div>
</template>

<script setup name="BgBar">
import { ref } from 'vue';
import { Message } from 'view-ui-plus';
import useSelect from '@/hooks/select';
import {
  GLOBAL_VIGNETTE_DEFAULT_RANGE,
  clearGlobalVignette,
  ensureGlobalVignette,
  getGlobalVignette,
  normalizeVignetteParams,
  updateGlobalVignette,
} from '@/components/effects/globalVignette.js';
const { isSelect, canvasEditor, fabric } = useSelect();

const canvasOpacity = ref(100);
// 数值拖拽一致性：横拖/双击改透明度，与滑杆同一 setter
const startScrub = (ev) => {
  ev.preventDefault();
  // % mapping (phase2 Q5): 0.25/px (4px=1%), Shift 0.1x fine adjust.
  let lastX = ev.clientX;
  let val = canvasOpacity.value;
  const apply = (e) => {
    val = Math.min(100, Math.max(0, val + (e.clientX - lastX) * 0.25 * (e.shiftKey ? 0.1 : 1)));
    lastX = e.clientX;
    canvasOpacity.value = Math.round(val);
    setCanvasOpacity();
  };
  const mv = (e) => apply(e);
  const up = (e) => {
    window.removeEventListener('mousemove', mv);
    window.removeEventListener('mouseup', up);
    apply(e);
  };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
};
const editScrub = (ev) => {
  const cur = canvasOpacity.value;
  const input = document.createElement('input');
  input.value = cur;
  input.style.width = '56px';
  ev.target.style.display = 'none';
  ev.target.parentElement.insertBefore(input, ev.target.nextSibling);
  input.focus();
  input.select();
  const commit = () => {
    canvasOpacity.value = Math.min(100, Math.max(0, parseFloat(input.value) || cur));
    setCanvasOpacity();
    input.remove();
    ev.target.style.display = '';
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
  });
};
const setCanvasOpacity = () => {
  const ws = canvasEditor.canvas.getObjects().find((o) => o.id === 'workspace');
  if (ws) {
    ws.set('opacity', canvasOpacity.value / 100);
    canvasEditor.canvas.requestRenderAll();
  }
};

const vignetteStrength = ref(0);
const vignetteRange = ref(GLOBAL_VIGNETTE_DEFAULT_RANGE);
const hasVignette = ref(false);
let vignetteCanvas = null;

const syncVignetteFromCanvas = () => {
  const canvas = vignetteCanvas || canvasEditor?.canvas;
  if (!canvas) return;
  const overlay = getGlobalVignette(canvas);
  hasVignette.value = !!overlay;
  if (overlay) {
    const p = normalizeVignetteParams(overlay.extension && overlay.extension.globalVignette);
    vignetteStrength.value = p.strength;
    vignetteRange.value = p.range;
  } else {
    vignetteStrength.value = 0;
    vignetteRange.value = GLOBAL_VIGNETTE_DEFAULT_RANGE;
  }
};

const applyVignette = () => {
  const canvas = vignetteCanvas || canvasEditor?.canvas;
  if (!canvas) return;
  const p = normalizeVignetteParams({
    strength: vignetteStrength.value,
    range: vignetteRange.value,
  });
  vignetteStrength.value = p.strength;
  vignetteRange.value = p.range;
  const overlay = getGlobalVignette(canvas);
  // strength 回 0 时保留已有覆盖层（alpha 0，图层仍可见可清除），
  // 避免拖动经过 0 时反复创建/删除对象、污染历史。
  if (!overlay && p.strength <= 0) return;
  if (overlay) updateGlobalVignette(canvas, p);
  else ensureGlobalVignette(canvas, fabric, p);
  hasVignette.value = true;
};

const commitVignette = () => {
  const canvas = vignetteCanvas || canvasEditor?.canvas;
  if (!canvas || !getGlobalVignette(canvas)) return;
  if (typeof canvasEditor.saveState === 'function') canvasEditor.saveState();
};

const scrubVignetteValue = (kind) =>
  kind === 'strength' ? vignetteStrength.value : vignetteRange.value;

const setVignetteScrubValue = (kind, value) => {
  const next = Math.min(100, Math.max(0, Math.round(value)));
  if (kind === 'strength') vignetteStrength.value = next;
  else vignetteRange.value = next;
  applyVignette();
};

const startVignetteScrub = (ev, kind) => {
  ev.preventDefault();
  // 与画布透明度同规范：0.25/px，Shift 0.1x 精调。
  let lastX = ev.clientX;
  let val = scrubVignetteValue(kind);
  let changed = false;
  const apply = (e) => {
    val = Math.min(100, Math.max(0, val + (e.clientX - lastX) * 0.25 * (e.shiftKey ? 0.1 : 1)));
    lastX = e.clientX;
    const next = Math.round(val);
    if (next !== scrubVignetteValue(kind)) changed = true;
    setVignetteScrubValue(kind, next);
  };
  const mv = (e) => apply(e);
  const up = (e) => {
    window.removeEventListener('mousemove', mv);
    window.removeEventListener('mouseup', up);
    apply(e);
    if (changed) commitVignette();
  };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
};

const editVignetteScrub = (ev, kind) => {
  const cur = scrubVignetteValue(kind);
  const input = document.createElement('input');
  input.value = cur;
  input.style.width = '56px';
  ev.target.style.display = 'none';
  ev.target.parentElement.insertBefore(input, ev.target.nextSibling);
  input.focus();
  input.select();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const parsed = parseFloat(input.value);
    const next = Number.isFinite(parsed) ? Math.min(100, Math.max(0, Math.round(parsed))) : cur;
    setVignetteScrubValue(kind, next);
    commitVignette();
    input.remove();
    ev.target.style.display = '';
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
  });
};

const clearVignette = () => {
  const canvas = vignetteCanvas || canvasEditor?.canvas;
  if (!canvas) return;
  const removed = clearGlobalVignette(canvas);
  if (!removed) return;
  syncVignetteFromCanvas();
  if (typeof canvasEditor.saveState === 'function') canvasEditor.saveState();
  Message.success('已清除全局暗角');
};

const handleVignetteChange = () => {
  syncVignetteFromCanvas();
};

const colorList = ref([
  '#5F2B63',
  '#B23554',
  '#F27E56',
  '#FCE766',
  '#86DCCD',
  '#E7FDCB',
  '#FFDC84',
  '#F57677',
  '#5FC2C7',
  '#98DFE5',
  '#C2EFF3',
  '#DDFDFD',
  '#9EE9D3',
  '#2FC6C8',
  '#2D7A9D',
  '#48466d',
  '#61c0bf',
  '#bbded6',
  '#fae3d9',
  '#ffb6b9',
  '#ffaaa5',
  '#ffd3b6',
  '#dcedc1',
  '#a8e6cf',
]);

const color = ref('rgba(255, 255, 255, 1)');
// 背景颜色设置
const setThisColor = () => {
  setColor(color.value);
};
// 背景颜色设置
function setColor(c) {
  const workspace = canvasEditor.canvas.getObjects().find((item) => item.id === 'workspace');
  workspace.set('fill', c);
  canvasEditor.canvas.renderAll();
  color.value = c;
}

// 加载模板时回显颜色值
const handleChangeColor = () => {
  const workspace = canvasEditor.canvas.getObjects().find((item) => item.id === 'workspace');
  color.value = workspace.fill;
};

onMounted(() => {
  canvasEditor.on('loadJson', handleChangeColor);
  canvasEditor.on('loadJson', handleVignetteChange);
  vignetteCanvas = canvasEditor.canvas;
  if (vignetteCanvas) {
    vignetteCanvas.on('object:added', handleVignetteChange);
    vignetteCanvas.on('object:removed', handleVignetteChange);
    vignetteCanvas.on('object:modified', handleVignetteChange);
  }
  syncVignetteFromCanvas();
});

onUnmounted(() => {
  canvasEditor.off('loadJson', handleChangeColor);
  canvasEditor.off('loadJson', handleVignetteChange);
  if (vignetteCanvas) {
    vignetteCanvas.off('object:added', handleVignetteChange);
    vignetteCanvas.off('object:removed', handleVignetteChange);
    vignetteCanvas.off('object:modified', handleVignetteChange);
  }
  vignetteCanvas = null;
});
</script>

<style scoped lang="less">
:deep(.ivu-form-item) {
  margin-bottom: 0;
  .ivu-color-picker {
    display: unset;
  }
}
.opacity-row {
  margin-top: @kt-s3;
  color: @kt-text;
  font-size: @kt-fs-label;
  display: flex;
  align-items: center;
  gap: @kt-s2;
  flex-wrap: wrap;
  input[type='range'] {
    flex: 1 1 100%;
  }
  .scrub-num {
    min-width: 44px;
    box-sizing: border-box;
    text-align: right;
    color: @kt-num;
    background: @kt-line;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    padding: @kt-s1 @kt-s2;
    cursor: ew-resize;
    user-select: none;
    font-variant-numeric: tabular-nums;
    &:hover {
      border-color: @kt-muted;
    }
  }
}
.vignette-desc {
  margin-bottom: @kt-s2;
  color: @kt-muted;
  font-size: 11px;
  line-height: 1.4;
}
.vignette-clear {
  margin-top: @kt-s2;
  height: 28px;
  padding: 0 @kt-s2;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  background: @kt-surface;
  color: @kt-text;
  font-size: @kt-fs-label;
  cursor: pointer;
  &:hover:not(:disabled) {
    border-color: @kt-blue;
  }
  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}
.color-list {
  gap: @kt-s1;
  span {
    transition: transform @kt-transition, border-color @kt-transition;
    &:hover {
      border-color: @kt-blue;
      transform: scale(1.08);
    }
  }
  display: flex;
  flex-wrap: wrap;
  span {
    height: 30px;
    width: 30px;
    border-radius: @kt-r-badge;
    border: 3px solid @kt-line;
    vertical-align: middle;
    cursor: pointer;
  }
}
</style>
