<!--
 * @Author: 秦少卫
 * @Date: 2022-09-03 19:16:55
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-10-07 17:20:43
 * @Description: 图层面板
-->

<template>
  <div class="box">
    <template v-if="list.length">
      <Divider plain orientation="left">{{ $t('layers') }}</Divider>
      <div class="layer-box">
        <div
          v-for="item in list"
          @click="select(item.id, $event)"
          :key="item.id"
          :class="{
            active: isSelect(item),
            'drag-over-top': dragOverId === item.id && dragPos === 'top',
            'drag-over-bottom': dragOverId === item.id && dragPos === 'bottom',
            dragging: dragId === item.id,
          }"
          draggable="true"
          @dragstart="onLayerDragStart($event, item)"
          @dragover.prevent="onLayerDragOver($event, item)"
          @dragleave="dragOverId = null"
          @dragend="
            dragId = null;
            dragOverId = null;
          "
          @drop="onLayerDrop($event, item)"
        >
          <Row class="ellipsis">
            <Col span="16">
              <Tooltip :content="item.name || item.text || item.type" placement="left">
                <img v-if="item.thumb" :src="item.thumb" class="layer-thumb" />
                <span
                  v-else
                  :class="{
                    active: isSelect(item),
                    'drag-over-top': dragOverId === item.id && dragPos === 'top',
                    'drag-over-bottom': dragOverId === item.id && dragPos === 'bottom',
                    dragging: dragId === item.id,
                  }"
                  v-html="iconType(item.type)"
                ></span>
                |
                <span @dblclick.stop="rename(item)">{{ textType(item.type, item) }}</span>
                <span
                  v-if="item.hasFx"
                  class="fx-badge fx-badge-btn"
                  title="点击展开/收起效果列表"
                  @click.stop="toggleFxExpand(item)"
                >
                  fx
                  <Icon :type="expandedFxId === item.id ? 'ios-arrow-down' : 'ios-arrow-forward'" />
                </span>
                <span v-if="item.clipping" class="fx-badge" title="剪贴蒙版">剪贴</span>
                <img
                  v-if="item.maskThumb"
                  :src="item.maskThumb"
                  class="mask-thumb"
                  :title="item.maskOn ? '图层蒙版（启用）' : '图层蒙版（已停用）'"
                />
                <span v-if="item.hasMask" class="fx-badge" :class="{ 'fx-off': !item.maskOn }">
                  蒙版
                </span>
                <span v-if="item.smart" class="fx-badge" title="智能对象（双击编辑子对象）">
                  智能
                </span>
              </Tooltip>
            </Col>
            <Col span="2">
              <Button
                long
                :icon="item.visible === false ? 'md-eye-off' : 'md-eye'"
                type="text"
                @click.stop="toggleVisible(item)"
              ></Button>
            </Col>
            <Col span="2">
              <Button
                long
                :icon="
                  item.lockMode === 'all'
                    ? 'md-lock'
                    : item.lockMode === 'position'
                    ? 'md-pin'
                    : 'md-unlock'
                "
                type="text"
                :title="
                  item.lockMode === 'all'
                    ? '全部锁定（点击解锁）'
                    : item.lockMode === 'position'
                    ? '位置锁定（点击全部锁定）'
                    : '未锁定（点击位置锁定）'
                "
                @click.stop="doLock(item)"
              ></Button>
            </Col>
          </Row>
          <div
            v-if="item.hasFx && expandedFxId === item.id"
            class="fx-expand"
            @click.stop
            @mousedown.stop
            @dblclick.stop
          >
            <label v-for="e in item.fxList" :key="e.id" class="fx-expand-row">
              <input type="checkbox" :checked="e.enabled" @change="toggleFx(item, e, $event)" />
              <span :class="{ 'fx-off': !e.enabled }">{{ fxLabel(e.type) }}</span>
            </label>
          </div>
        </div>
      </div>
      <div v-if="editingSmart" class="smart-edit-bar">
        正在编辑智能对象子对象
        <Button size="small" @click="exitSmartEdit">退出（Esc）</Button>
      </div>
      <!-- 层级调整按钮 -->
      <div class="btn-box">
        <div class="btn-group-label">层级</div>
        <ButtonGroup size="small">
          <Button title="上移一层" @click="up"><span v-html="btnIconType('up')"></span></Button>
          <Button title="下移一层" @click="down"><span v-html="btnIconType('down')"></span></Button>
          <Button title="置顶" @click="upTop"><span v-html="btnIconType('upTop')"></span></Button>
          <Button title="置底" @click="downTop">
            <span v-html="btnIconType('downTop')"></span>
          </Button>
          <Button @click="groupLayers">编组</Button>
          <Button @click="unGroupLayers">解组</Button>
        </ButtonGroup>
        <template v-if="isOne">
          <div class="btn-group-label">编辑</div>
          <ButtonGroup size="small">
            <Button @click="duplicateLayer">复制</Button>
            <Button @click="isolateLayer">隔离</Button>
            <Button @click="showAllLayers">全显</Button>
          </ButtonGroup>
          <div class="btn-group-label">样式</div>
          <ButtonGroup size="small">
            <Button @click="copyLayerStyle">复制样式</Button>
            <Button v-if="showStylePaste" @click="pasteLayerStyle">粘贴样式</Button>
            <Button @click="clearLayerStyle">清除样式</Button>
          </ButtonGroup>
          <div class="btn-group-label">蒙版 / 智能</div>
          <ButtonGroup size="small">
            <Button v-if="showClipBtn" @click="toggleClip">{{ clipLabel }}</Button>
            <Button
              v-if="showMaskBtn"
              :title="selMask ? '删除当前蒙版' : '为当前图层添加蒙版'"
              @click="toggleLayerMask"
            >
              {{ maskLabel }}
            </Button>
            <Button
              v-if="showMaskBtn"
              :disabled="!selMask"
              :title="selMask ? '' : '当前图层没有蒙版'"
              @click="invertMask"
            >
              蒙版反相
            </Button>
          </ButtonGroup>
          <ButtonGroup size="small">
            <Button @click="addAdjustment">调整图层</Button>
            <Button :disabled="!canSmart" :title="canSmart ? '' : smartTip" @click="toSmartObject">
              转智能对象
            </Button>
            <Button @click="replaceSmart">替换内容</Button>
          </ButtonGroup>
          <div class="btn-danger-row">
            <Button size="small" type="error" ghost @click="deleteLayer">删除图层</Button>
          </div>
        </template>
      </div>
      <div v-if="selMask" class="fx-expand ui-section">
        <div class="ui-section-title">图层蒙版</div>
        <label class="fx-expand-row">
          <input
            type="checkbox"
            :checked="selMask.enabled"
            @change="setMask('enabled', $event.target.checked)"
          />
          <span>图层蒙版启用</span>
        </label>
        <div class="fx-expand-row">
          <Button size="small" :type="brushOn ? 'primary' : 'default'" @click="toggleBrush">
            {{ brushOn ? '退出笔刷' : '蒙版笔刷' }}
          </Button>
          <Button size="small" @click="brushMode = brushMode === 'erase' ? 'paint' : 'erase'">
            {{ brushMode === 'erase' ? '橡皮' : '涂抹' }}
          </Button>
          <Button
            size="small"
            type="error"
            ghost
            :disabled="!hasBrush"
            :title="hasBrush ? '' : '当前蒙版没有笔刷笔迹'"
            @click="clearBrush"
          >
            清除笔刷
          </Button>
        </div>
        <div class="fx-expand-row brush-hint">Shift 直线 · Alt 临时橡皮</div>
        <label class="fx-expand-row">
          笔刷大小
          <input type="range" min="5" max="200" v-model.number="brushSize" />
          <span
            class="scrub-num"
            @click.prevent.stop
            @mousedown="startScrub($event, (v) => (brushSize = v), 5, 200, 0.333)"
            @dblclick="editScrub($event, (v) => (brushSize = v), 5, 200)"
          >
            {{ brushSize }}
          </span>
        </label>
        <label class="fx-expand-row">
          硬度
          <input type="range" min="0" max="100" v-model.number="brushHard" />
          <span
            class="scrub-num"
            @click.prevent.stop
            @mousedown="startScrub($event, (v) => (brushHard = v), 0, 100, 0.25)"
            @dblclick="editScrub($event, (v) => (brushHard = v), 0, 100)"
          >
            {{ brushHard }}
          </span>
        </label>
        <label class="fx-expand-row">
          羽化
          <input
            type="range"
            min="0"
            max="30"
            :value="selMask.feather || 0"
            @input="setMask('feather', +$event.target.value)"
          />
          <span
            class="scrub-num"
            @click.prevent.stop
            @mousedown="startScrub($event, (v) => setMask('feather', v), 0, 30, 0.333)"
            @dblclick="editScrub($event, (v) => setMask('feather', v), 0, 30)"
          >
            {{ selMask.feather || 0 }}
          </span>
        </label>
      </div>
      <div v-if="selFilters" class="fx-expand ui-section">
        <div class="ui-section-title">滤镜</div>
        <label v-for="f in filterDefs" :key="f.k" class="fx-expand-row">
          {{ f.label }}
          <input
            type="range"
            min="0"
            :max="f.max"
            :value="selFilters[f.k] || 0"
            @input="setFilter(f.k, +$event.target.value)"
          />
          <span
            class="scrub-num"
            @click.prevent.stop
            @mousedown="startScrub($event, (v) => setFilter(f.k, v), 0, f.max, 0.25)"
            @dblclick="editScrub($event, (v) => setFilter(f.k, v), 0, f.max)"
          >
            {{ selFilters[f.k] || 0 }}
          </span>
        </label>
        <div class="fx-expand-row">
          <Button size="small" @click="resetFilters">滤镜复位</Button>
        </div>
        <label class="fx-expand-row">
          边框颜色
          <input
            type="color"
            :value="selFilters.borderColor || '#ffffff'"
            @input="setFilter('borderColor', $event.target.value)"
          />
          发光颜色
          <input
            type="color"
            :value="selFilters.glowColor || '#ffe45c'"
            @input="setFilter('glowColor', $event.target.value)"
          />
        </label>
      </div>
      <div v-if="selAdj" class="fx-expand ui-section">
        <div class="ui-section-title">调整图层</div>
        <label class="fx-expand-row">
          作用范围
          <select :value="selAdj.scope || 'all'" @change="setAdj('scope', $event.target.value)">
            <option value="all">下方全部</option>
            <option value="one">仅下一层</option>
          </select>
          <Button size="small" @click="resetAdj">复位</Button>
        </label>
        <label v-for="k in ['brightness', 'contrast', 'saturation']" :key="k" class="fx-expand-row">
          {{ { brightness: '亮度', contrast: '对比度', saturation: '饱和度' }[k] }}
          <input
            type="range"
            min="-100"
            max="100"
            :value="selAdj[k] || 0"
            @input="setAdj(k, +$event.target.value)"
          />
          <span
            class="scrub-num"
            @click.prevent.stop
            @mousedown="startScrub($event, (v) => setAdj(k, v), -100, 100, 0.25)"
            @dblclick="editScrub($event, (v) => setAdj(k, v), -100, 100)"
          >
            {{ selAdj[k] || 0 }}
          </span>
        </label>
      </div>
    </template>
    <template v-else>
      <p class="empty-text">暂无图层</p>
    </template>
    <!-- 图层重命名：Modal 弹窗替代 window.prompt（语义不变：取消不改，空名可存） -->
    <Modal
      v-model="renameModal"
      title="图层名称"
      ok-text="保存"
      cancel-text="取消"
      @on-ok="confirmRename"
    >
      <Input v-model="renameName" autofocus placeholder="请输入图层名称" @on-enter="enterRename" />
    </Modal>
  </div>
</template>

<script setup name="Layer">
import { uniqBy } from 'lodash-es';
import { Modal } from 'view-ui-plus';
import { v4 as uuid } from 'uuid';
import {
  FX_PRIO,
  installEffectRenderer,
  cleanClipClone,
  suppressClippingBase,
  restoreClippingBase,
  syncClippingMask,
} from './effects/engine';
import { copyStyle, pasteStyle, clearStyle } from './effects/layerStyle.js';
import {
  capsForKind,
  kindLabel,
  resolveElementKind,
  stampElementKind,
} from './effects/elementType.js';
import { deleteFrameImage, frameHasImage } from './collage/runtime';
import useSelect from '@/hooks/select';
import groupIcon from '@/assets/icon/layer/group.svg?raw';
import textbox from '@/assets/icon/layer/textbox.svg?raw';
import iText from '@/assets/icon/layer/iText.svg?raw';
import imageIcon from '@/assets/icon/layer/image.svg?raw';
import rectIcon from '@/assets/icon/layer/rect.svg?raw';
import circleIcon from '@/assets/icon/layer/circle.svg?raw';
import triangleIcon from '@/assets/icon/layer/triangle.svg?raw';
import polygonIcon from '@/assets/icon/layer/polygon.svg?raw';

import upIcon from '@/assets/icon/layer/up.svg?raw';
import downIcon from '@/assets/icon/layer/down.svg?raw';
import upTopIcon from '@/assets/icon/layer/upTop.svg?raw';
import downTopIcon from '@/assets/icon/layer/downTop.svg?raw';

const { canvasEditor, isOne, fabric, mixinState } = useSelect();

const list = ref([]);

// 是否选中元素
const isSelect = (item) => {
  return item.id === mixinState.mSelectId || mixinState.mSelectIds.includes(item.id);
};

// 图层类型图标
const iconType = (type) => {
  const iconType = {
    group: groupIcon,
    textbox: textbox,
    'i-text': iText,
    image: imageIcon,
    rect: rectIcon,
    circle: circleIcon,
    triangle: triangleIcon,
    polygon: polygonIcon,
  };
  const defaultIcon = '';
  return iconType[type] || defaultIcon;
};
const textType = (type, item) => {
  if (item.kind === 'title' || item.kind === 'material' || item.kind === 'frame') {
    return item.name || kindLabel(item.kind);
  }
  if (item.kind === 'adjustment' || item.kind === 'globalVignette') {
    return item.name || kindLabel(item.kind);
  }
  if (type && type.includes('text')) {
    return item.name || item.text;
  }
  const typeText = {
    group: '组合',
    image: '图片',
    rect: '矩形',
    circle: '圆形',
    triangle: '三角形',
    polygon: '多边形',
    path: '路径',
  };
  return typeText[type] || '默认元素';
};
// 选中元素
const select = (id, ev) => {
  const canvas = canvasEditor.canvas;
  const info = canvas.getObjects().find((item) => item.id === id);
  if (!info) return;
  if (ev && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) {
    const actives = canvas.getActiveObjects().filter((o) => o.id !== 'workspace');
    const exists = actives.find((o) => o.id === id);
    const next = exists ? actives.filter((o) => o.id !== id) : [...actives, info];
    canvas.discardActiveObject();
    if (next.length === 1) canvas.setActiveObject(next[0]);
    else if (next.length > 1) canvas.setActiveObject(new fabric.ActiveSelection(next, { canvas }));
  } else {
    canvas.discardActiveObject();
    canvas.setActiveObject(info);
  }
  canvas.requestRenderAll();
};

// 按钮类型
const btnIconType = (type) => {
  const iconType = {
    up: upIcon,
    down: downIcon,
    upTop: upTopIcon,
    downTop: downTopIcon,
  };
  return iconType[type];
};
const up = () => {
  canvasEditor.up();
};
const upTop = () => {
  canvasEditor.toFront();
};
const down = () => {
  canvasEditor.down();
};
const downTop = () => {
  canvasEditor.toBack();
};

const thumbCache = new Map();
const thumbOf = (item) => {
  try {
    if (item.type === 'image' && item.getSrc) {
      const src = item.getSrc() || '';
      if (src.startsWith('data:image/svg')) return '';
      // Downscaled thumbnail (phase5): returning the original dataURL put
      // a full-resolution DOM <img> in the layer panel per photo, keeping
      // its decoded bitmap alive outside the canvas. 88px is all the
      // 44px row (retina) can show.
      const el = item._element || item._originalElement;
      if (!el || !el.naturalWidth) return '';
      const key = `img-${item.id}-${src.length}-${src.slice(0, 48)}-${src.slice(-48)}`;
      if (thumbCache.has(key)) return thumbCache.get(key);
      const scale = 88 / Math.max(el.naturalWidth, el.naturalHeight, 1);
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(el.naturalWidth * scale));
      cv.height = Math.max(1, Math.round(el.naturalHeight * scale));
      cv.getContext('2d').drawImage(el, 0, 0, cv.width, cv.height);
      const url = cv.toDataURL();
      cv.width = 0;
      cv.height = 0;
      if (!url || url.length < 200) return '';
      if (thumbCache.size > 200) thumbCache.clear();
      thumbCache.set(key, url);
      return url;
    }
    const fx = ((item.extension && item.extension.effectStack) || [])
      .map((e) => `${e.type}${e.enabled ? 1 : 0}:${e.color || ''}:${e.width || e.size || ''}`)
      .join(',');
    const key = `${item.id}-${Math.round(item.width)}x${Math.round(item.height)}-${
      item.text || ''
    }-${typeof item.fill === 'string' ? item.fill : ''}-${fx}-${
      item.extension && item.extension.layerMask && item.extension.layerMask.enabled ? 1 : 0
    }`;
    if (thumbCache.has(key)) return thumbCache.get(key);
    const el = item.toCanvasElement({
      multiplier: 88 / Math.max(item.getScaledWidth(), item.getScaledHeight(), 1),
    });
    const url = el.toDataURL();
    if (!url || url.length < 200) return '';
    if (thumbCache.size > 200) thumbCache.clear();
    thumbCache.set(key, url);
    return url;
  } catch (e) {
    return '';
  }
};
const dragId = ref(null);
const dragOverId = ref(null);
const dragPos = ref('top');
const onLayerDragStart = (e, item) => {
  dragId.value = item.id;
  e.dataTransfer.setData('application/x-kuaitu-layer', item.id);
  e.dataTransfer.effectAllowed = 'move';
};
const onLayerDragOver = (e, item) => {
  const rect = e.currentTarget.getBoundingClientRect();
  dragOverId.value = item.id;
  dragPos.value = e.clientY < rect.top + rect.height / 2 ? 'top' : 'bottom';
};
const onLayerDrop = (e, targetItem) => {
  // NB: do not name this dragId -- it shadows the dragId ref above, and
  // dragId.value = null then assigns onto a string and throws after moveTo,
  // leaving the drag highlight stuck and the list unrefreshed.
  const draggedId = e.dataTransfer.getData('application/x-kuaitu-layer') || dragId.value;
  dragId.value = null;
  dragOverId.value = null;
  if (!draggedId || draggedId === targetItem.id) return;
  const canvas = canvasEditor.canvas;
  const objects = canvas.getObjects();
  const dragObj = objects.find((o) => o.id === draggedId);
  const targetObj = objects.find((o) => o.id === targetItem.id);
  if (!dragObj || !targetObj) return;
  let targetIndex = objects.indexOf(targetObj);
  // 面板列表为倒序：指示线在行上方=移到目标之上（层级更高）
  if (dragPos.value === 'top') targetIndex += 1;
  // workspace 永远在最底层，拖拽不能把图层塞到它下面
  targetIndex = Math.max(objects[0] && objects[0].id === 'workspace' ? 1 : 0, targetIndex);
  if (objects.indexOf(dragObj) < targetIndex) targetIndex -= 1;
  dragObj.moveTo(Math.max(0, targetIndex));
  canvas.setActiveObject(dragObj);
  canvas.requestRenderAll();
  getList();
};

const editingSmart = ref(false);
let smartEditGroup = null;
const exitSmartEdit = () => {
  const canvas = canvasEditor.canvas;
  const g = smartEditGroup;
  canvas.discardActiveObject();
  if (g && canvas.getObjects().includes(g)) canvas.setActiveObject(g);
  editingSmart.value = false;
  smartEditGroup = null;
  canvas.requestRenderAll();
  getList();
};
const onSmartEsc = (e) => {
  if (e.key === 'Escape' && editingSmart.value) exitSmartEdit();
};
const maskThumbCache = new Map();
const maskThumbOf = (item) => {
  const mask = item.extension && item.extension.layerMask;
  if (!mask) return '';
  const strokes = mask.brush || [];
  let hash = 0;
  strokes.forEach((st) => {
    hash = (hash * 31 + (st.size || 0) + (st.mode === 'erase' ? 7 : 0)) | 0;
    (st.points || []).forEach((pt) => {
      hash = (Math.imul(hash, 31) + Math.round(pt[0] * 10000)) | 0;
      hash = (Math.imul(hash, 31) + Math.round(pt[1] * 10000)) | 0;
    });
  });
  const key = `${item.id}-${strokes.length}-${hash}-${mask.invert ? 1 : 0}-${mask.enabled ? 1 : 0}`;
  if (maskThumbCache.has(key)) return maskThumbCache.get(key);
  try {
    const c = document.createElement('canvas');
    c.width = 44;
    c.height = 44;
    const x = c.getContext('2d');
    x.fillStyle = mask.invert ? '#000' : '#fff';
    x.fillRect(0, 0, 44, 44);
    strokes.forEach((st) => {
      x.strokeStyle =
        st.mode === 'erase' ? (mask.invert ? '#000' : '#fff') : mask.invert ? '#fff' : '#000';
      x.lineWidth = Math.max(1, ((st.size || 40) / Math.max(1, item.width || 44)) * 44);
      x.lineCap = 'round';
      x.lineJoin = 'round';
      x.beginPath();
      (st.points || []).forEach((p, i) => {
        if (i === 0) x.moveTo(p[0] * 44, p[1] * 44);
        else x.lineTo(p[0] * 44, p[1] * 44);
      });
      x.stroke();
    });
    const url = c.toDataURL();
    if (maskThumbCache.size > 200) maskThumbCache.clear();
    maskThumbCache.set(key, url);
    return url;
  } catch (e) {
    return '';
  }
};
const getList = () => {
  const act = canvasEditor.canvas.getActiveObject();
  const grp = act && (act.__groupEdit || act.group);
  smartEditGroup = grp && grp.extension && grp.extension.smartObject ? grp : null;
  editingSmart.value = !!smartEditGroup;
  // 不改原数组 反转
  list.value = [
    ...canvasEditor.canvas.getObjects().filter((item) => {
      // return item;
      // 过滤掉辅助线
      return !(item instanceof fabric.GuideLine || item.id === 'workspace');
    }),
  ]
    .reverse()
    .map((item) => {
      const { type, id, name, text, selectable } = item;
      return {
        type,
        kind: resolveElementKind(item),
        id,
        name,
        text,
        isLock: !selectable,
        lockMode:
          item.extension?.lockMode ||
          (!selectable ? 'all' : item.lockMovementX ? 'position' : 'none'),
        thumb: thumbOf(item),
        visible: item.visible,
        clipping: !!(item.extension && item.extension.clipping),
        hasMask: !!(item.extension && item.extension.layerMask),
        maskOn: !!(item.extension && item.extension.layerMask && item.extension.layerMask.enabled),
        maskThumb: maskThumbOf(item),
        smart: !!(item.extension && item.extension.smartObject),
        hasFx: !!(
          item.extension &&
          item.extension.effectStack &&
          item.extension.effectStack.length
        ),
        fxList: ((item.extension && item.extension.effectStack) || [])
          // 与效果面板一致：按 FX_PRIO 降序（同类型保持数组原序）
          .slice()
          .sort((a, b) => (FX_PRIO[b.type] || 0) - (FX_PRIO[a.type] || 0))
          .map((e) => ({
            id: e.id,
            type: e.type,
            enabled: !!e.enabled,
          })),
      };
    });
  list.value = uniqBy(unref(list), 'id');
};

const doLock = (item) => {
  const o = findObj(item.id);
  if (!o) return;
  o.extension = o.extension || {};
  const cur =
    o.extension.lockMode || (!o.selectable ? 'all' : o.lockMovementX ? 'position' : 'none');
  const next = cur === 'none' ? 'position' : cur === 'position' ? 'all' : 'none';
  o.extension.lockMode = next;
  o.extension.isLocked = next !== 'none';
  o.lockMovementX = o.lockMovementY = next !== 'none';
  o.lockRotation = o.lockScalingX = o.lockScalingY = next === 'all';
  o.selectable = next !== 'all';
  o.evented = next !== 'all';
  o.hasControls = next !== 'all';
  canvasEditor.canvas.requestRenderAll();
  getList();
};
const groupLayers = () => canvasEditor.group && canvasEditor.group();
const unGroupLayers = () => canvasEditor.unGroup && canvasEditor.unGroup();
const copyLayerStyle = () => {
  const o = canvasEditor.canvas.getActiveObject();
  if (o) copyStyle(o);
};
const pasteLayerStyle = () => {
  const o = canvasEditor.canvas.getActiveObject();
  if (o && pasteStyle(o)) canvasEditor.canvas.requestRenderAll();
};
const clearLayerStyle = () => {
  const o = canvasEditor.canvas.getActiveObject();
  if (o) {
    clearStyle(o);
    canvasEditor.canvas.requestRenderAll();
    getList();
  }
};

let getListTimer = null;
let layerInteracting = false;
const getListThrottled = () => {
  // Rebuilding the layer list + thumbnails during a drag competes with
  // canvas rendering; refresh once on mouse up instead (2026-12-22 perf).
  if (layerInteracting || getListTimer) return;
  getListTimer = setTimeout(() => {
    getListTimer = null;
    getList();
  }, 400);
};
const onLayerMouseDown = () => {
  layerInteracting = true;
};
const onLayerMouseUp = () => {
  layerInteracting = false;
  getListThrottled();
};
onMounted(() => {
  window.addEventListener('keydown', onSmartEsc);
  getList();
  canvasEditor.canvas.on('after:render', getListThrottled);
  canvasEditor.canvas.on('mouse:down', onLayerMouseDown);
  canvasEditor.canvas.on('mouse:up', onLayerMouseUp);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onSmartEsc);
  if (brushOn.value) toggleBrush();
  canvasEditor.canvas.off('after:render', getListThrottled);
  canvasEditor.canvas.off('mouse:down', onLayerMouseDown);
  canvasEditor.canvas.off('mouse:up', onLayerMouseUp);
  if (getListTimer) clearTimeout(getListTimer);
  if (adjTimer) {
    clearTimeout(adjTimer);
    adjTimer = null;
  }
});

const expandedFxId = ref(null);
const fxLabel = (t) =>
  ({
    stroke: '描边',
    dropShadow: '投影',
    innerShadow: '内阴影',
    outerGlow: '外发光',
    innerGlow: '内发光',
    bevel: '浮雕/斜面',
    gradientOverlay: '渐变叠加',
    patternOverlay: '纹理叠加',
    satin: '缎面',
    longShadow: '长阴影/立体',
    extrude3d: '3D挤出',
    gloss: '高光层',
    edgeFx: '破损/消散/飞白',
    sparkle: '星光',
  }[t] || t);
const toggleFxExpand = (item) => {
  expandedFxId.value = expandedFxId.value === item.id ? null : item.id;
};
const toggleFx = (item, fx, ev) => {
  const o = findObj(item.id);
  const e = o && (o.extension?.effectStack || []).find((x) => x.id === fx.id);
  if (!e) return;
  e.enabled = ev.target.checked;
  o.__fxCache = null;
  o.dirty = true;
  canvasEditor.canvas.requestRenderAll();
  getList();
};
const findObj = (id) => canvasEditor.canvas.getObjects().find((o) => o.id === id);
const toggleVisible = (item) => {
  const o = findObj(item.id);
  if (o) {
    o.visible = o.visible === false ? true : false;
    canvasEditor.canvas.requestRenderAll();
    getList();
  }
};
const renameModal = ref(false);
const renameName = ref('');
const renameTargetId = ref('');
const rename = (item) => {
  const o = findObj(item.id);
  if (!o) return;
  renameTargetId.value = item.id;
  renameName.value = o.name || item.text || '';
  renameModal.value = true;
};
const confirmRename = () => {
  renameModal.value = false;
  const o = findObj(renameTargetId.value);
  if (!o) return;
  o.name = renameName.value;
  getList();
};
const enterRename = () => {
  renameModal.value = false;
  confirmRename();
};
const duplicateLayer = () => {
  // Unified clone path (CopyPlugin.clone): fresh ids, deep-copied
  // extension/effect stack and renderer reinstall for every node,
  // same as quickBar copy and Ctrl+V. Offset keeps the layer +20.
  if (!canvasEditor.canvas.getActiveObject()) return;
  canvasEditor.clone && canvasEditor.clone(undefined, 20);
};
const deleteLayer = () => {
  const o = canvasEditor.canvas.getActiveObject();
  if (!o) return;
  // 图框图层：删框内图片回空占位，图框保留（本地用户 2026-12-23）
  if (frameHasImage(o)) {
    deleteFrameImage(o);
  } else if (!/^(frame|divider|skew)-/.test(o.id || '')) {
    canvasEditor.canvas.remove(o);
  }
  canvasEditor.canvas.requestRenderAll();
  getList();
};
const isolateLayer = () => {
  const o = canvasEditor.canvas.getActiveObject();
  if (!o) return;
  canvasEditor.canvas.getObjects().forEach((x) => {
    if (x.id !== 'workspace') x.visible = x === o;
  });
  canvasEditor.canvas.requestRenderAll();
  getList();
};

const clipLabel = computed(() => {
  const o = canvasEditor.canvas.getActiveObject();
  return o && o.extension && o.extension.clipping ? '释放剪贴' : '剪贴蒙版';
});
const toggleClip = () => {
  const canvas = canvasEditor.canvas;
  const o = canvas.getActiveObject();
  if (!o) return;
  if (o.extension && o.extension.clipping) {
    const base = canvas.getObjects().find((x) => x.id === o.extension.clipping.baseId);
    restoreClippingBase(base, o);
    o.clipPath = undefined;
    o.dirty = true;
    delete o.extension.clipping;
    canvas.requestRenderAll();
    getList();
    return;
  }
  const objs = canvas.getObjects().filter((x) => x.id !== 'workspace');
  const idx = objs.indexOf(o);
  const below = objs[idx - 1];
  if (!below) {
    Modal.warning({ title: '提示', content: '下层没有图层，无法创建剪贴蒙版' });
    return;
  }
  below.clone((c) => {
    o.clipPath = cleanClipClone(c);
    suppressClippingBase(below);
    o.dirty = true;
    o.extension = o.extension || {};
    o.extension.clipping = { baseId: below.id };
    syncClippingMask(o, below);
    canvas.requestRenderAll();
    getList();
  }, canvasEditor.getExtensionKey());
};
const activeObj = () => canvasEditor.canvas.getActiveObject();
const selMask = computed(() => {
  const o = activeObj();
  return o && o.extension && o.extension.layerMask ? o.extension.layerMask : null;
});
const selAdj = computed(() => {
  const o = activeObj();
  return o && o.extension && o.extension.adjustment ? o.extension.adjustment : null;
});
const maskLabel = computed(() => (selMask.value ? '删除蒙版' : '添加蒙版'));
const selKind = computed(() => resolveElementKind(activeObj()));
const selCaps = computed(() => capsForKind(selKind.value));
const showClipBtn = computed(() => !!(activeObj()?.extension?.clipping || selCaps.value?.clip));
const showMaskBtn = computed(() => !!(selMask.value || selCaps.value?.mask));
const showStylePaste = computed(() => !!selCaps.value?.userPresets);
const hasBrush = computed(
  () => !!(selMask.value && selMask.value.brush && selMask.value.brush.length)
);
// 转智能对象会重建 Group，含剪贴（clipPath）的对象在组内坐标失效 → 禁用
const canSmart = computed(() => {
  const o = activeObj();
  if (!o) return false;
  if (selKind.value === 'frame' || selKind.value === 'adjustment') return false;
  if (o.extension && o.extension.smartObject) return false;
  if (o.type === 'group' || o.type === 'activeSelection') return false;
  if (o.clipPath || (o.extension && o.extension.clipping)) return false;
  if (o.extension && o.extension.adjustment) return false;
  return true;
});
const smartTip = computed(() => {
  const o = activeObj();
  if (!o) return '请先选中图层';
  if (selKind.value === 'frame') return '图框图不能转智能对象';
  if (selKind.value === 'adjustment') return '调整图层不能转智能对象';
  if (o.extension && o.extension.smartObject) return '该图层已经是智能对象';
  if (o.type === 'group' || o.type === 'activeSelection') return '组合对象不能转智能对象';
  if (o.clipPath || (o.extension && o.extension.clipping)) return '含剪贴蒙版的对象不能转智能对象';
  if (o.extension && o.extension.adjustment) return '调整图层不能转智能对象';
  return '';
});
const refreshObj = (o) => {
  if (!o) return;
  o.__fxCache = null;
  o.dirty = true;
  installEffectRenderer(o);
  canvasEditor.canvas.requestRenderAll();
  getList();
};
const toggleLayerMask = () => {
  const o = activeObj();
  if (!o) return;
  o.extension = o.extension || {};
  if (o.extension.layerMask) delete o.extension.layerMask;
  else o.extension.layerMask = { enabled: true, invert: false, feather: 0 };
  refreshObj(o);
};
const invertMask = () => {
  const o = activeObj();
  if (!o || !o.extension || !o.extension.layerMask) return;
  o.extension.layerMask.invert = !o.extension.layerMask.invert;
  refreshObj(o);
};
const setMask = (k, v) => {
  const o = activeObj();
  if (!o || !o.extension || !o.extension.layerMask) return;
  o.extension.layerMask[k] = v;
  refreshObj(o);
};
const addAdjustment = () => {
  const canvas = canvasEditor.canvas;
  const ws = canvas.getObjects().find((x) => x.id === 'workspace');
  const rect = new fabric.Rect({
    left: ws ? ws.left : 0,
    top: ws ? ws.top : 0,
    width: ws ? ws.width : 720,
    height: ws ? ws.height : 960,
    fill: 'rgba(0,0,0,0.01)',
    id: uuid(),
    name: '调整图层',
  });
  rect.extension = {
    adjustment: { brightness: 0, contrast: 0, saturation: 0 },
    elementKind: 'adjustment',
  };
  installEffectRenderer(rect);
  canvas.add(rect);
  canvas.setActiveObject(rect);
  canvas.requestRenderAll();
  getList();
};
let adjTimer = null;
const setAdj = (k, v) => {
  const o = activeObj();
  if (!o || !o.extension || !o.extension.adjustment) return;
  o.extension.adjustment[k] = v;
  o.dirty = true;
  canvasEditor.canvas.requestRenderAll();
  // 拖动滑杆连续触发，防抖后再入历史
  if (adjTimer) clearTimeout(adjTimer);
  adjTimer = setTimeout(() => {
    adjTimer = null;
    if (!canvasEditor?.canvas) return;
    if (typeof canvasEditor.saveState === 'function') canvasEditor.saveState();
  }, 300);
};
const toSmartObject = () => {
  const canvas = canvasEditor.canvas;
  const o = activeObj();
  if (!o) return;
  if (o.extension && o.extension.smartObject) return;
  // 含剪贴蒙版的对象入组后 clipPath 的绝对坐标会失效，直接拒绝
  if (o.clipPath || (o.extension && o.extension.clipping)) {
    Modal.warning({ title: '提示', content: '含剪贴蒙版的对象不能转智能对象，请先释放剪贴蒙版' });
    return;
  }
  if (o.extension && o.extension.adjustment) {
    Modal.warning({ title: '提示', content: '调整图层不能转智能对象' });
    return;
  }
  const ext = o.extension ? JSON.parse(JSON.stringify(o.extension)) : {};
  const z = canvas.getObjects().indexOf(o);
  // Effects move to the group; keeping them on the child too rendered
  // them twice (group silhouette already includes child rendering).
  if (o.extension) {
    delete o.extension.effectStack;
    delete o.extension.filters;
    delete o.extension.layerMask;
  }
  o.__fxCache = null;
  canvas.remove(o);
  const g = new fabric.Group([o], { id: uuid(), name: '智能对象', subTargetCheck: true });
  g.extension = {
    ...ext,
    smartObject: true,
    elementKind: ext.elementKind || resolveElementKind(o),
  };
  installEffectRenderer(g);
  canvas.add(g);
  if (z >= 0) canvas.moveTo(g, z);
  canvas.setActiveObject(g);
  canvas.requestRenderAll();
  getList();
};
const replaceSmart = () => {
  const canvas = canvasEditor.canvas;
  const o = activeObj();
  if (!o || !o.extension || !o.extension.smartObject) {
    Modal.warning({ title: '提示', content: '请先选中智能对象' });
    return;
  }
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () =>
      fabric.Image.fromURL(reader.result, (img) => {
        const kids = o.getObjects ? o.getObjects() : [];
        // 只缩不放：取组内可缩放宽高的等比最小比例，并居中
        const w = o.getScaledWidth ? o.getScaledWidth() : o.width || 200;
        const h = o.getScaledHeight ? o.getScaledHeight() : o.height || 200;
        const iw = img.width || 1;
        const ih = img.height || 1;
        const scale = Math.min(w / iw, h / ih, 1);
        img.scale(scale);
        img.set({
          left: -img.getScaledWidth() / 2,
          top: -img.getScaledHeight() / 2,
          id: uuid(),
        });
        img.setCoords();
        stampElementKind(img, 'image');
        kids.forEach((k) => o.removeWithUpdate(k));
        o.addWithUpdate(img);
        o.setCoords();
        o.__fxCache = null;
        o.dirty = true;
        canvas.requestRenderAll();
        getList();
      });
    reader.readAsDataURL(f);
  };
  inp.click();
};
const brushOn = ref(false);
const brushMode = ref('paint');
const brushSize = ref(60);
const brushHard = ref(80);
let brushTarget = null;
let brushStroke = null;
const brushPoint = (opt) => {
  const canvas = canvasEditor.canvas;
  const p = canvas.getPointer(opt.e);
  const m = fabric.util.invertTransform(brushTarget.calcTransformMatrix());
  const local = fabric.util.transformPoint(new fabric.Point(p.x, p.y), m);
  return [local.x / brushTarget.width + 0.5, local.y / brushTarget.height + 0.5];
};
const BRUSH_MAX_POINTS = 4000;
const capBrushPoints = (mask) => {
  if (!mask || !mask.brush) return;
  let total = mask.brush.reduce((s, st) => s + (st.points || []).length, 0);
  while (total > BRUSH_MAX_POINTS) {
    mask.brush.forEach((st) => {
      if (st.points && st.points.length > 2) {
        st.points = st.points.filter((_, i) => i % 2 === 0 || i === st.points.length - 1);
      }
    });
    const next = mask.brush.reduce((s, st) => s + (st.points || []).length, 0);
    if (next >= total) break;
    total = next;
  }
};
const brushDown = (opt) => {
  if (!brushTarget) return;
  brushStroke = {
    mode: opt.e && opt.e.altKey ? 'erase' : brushMode.value,
    size: brushSize.value,
    hardness: brushHard.value / 100,
    points: [brushPoint(opt)],
  };
  brushTarget.extension.layerMask.brush.push(brushStroke);
  refreshObj(brushTarget);
};
const brushMove = (opt) => {
  if (!brushStroke || !brushTarget) return;
  let pt = brushPoint(opt);
  if (opt.e && opt.e.shiftKey && brushStroke.points.length) {
    const start = brushStroke.points[0];
    // Shift: lock to dominant axis from stroke start (straight line)
    if (Math.abs(pt[0] - start[0]) >= Math.abs(pt[1] - start[1])) pt = [pt[0], start[1]];
    else pt = [start[0], pt[1]];
    if (brushStroke.points.length > 1) {
      brushStroke.points[brushStroke.points.length - 1] = pt;
      brushTarget.__fxCache = null;
      brushTarget.dirty = true;
      canvasEditor.canvas.requestRenderAll();
      return;
    }
  }
  const last = brushStroke.points[brushStroke.points.length - 1];
  const step = Math.max(0.004, brushSize.value / 4 / Math.max(1, brushTarget.width));
  if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) < step) return;
  brushStroke.points.push(pt);
  // 每步重建缓存太重：按时间节流刷新（约 80ms 一次），松手时再强制一次
  const now = performance.now();
  if (now - lastBrushPaint < 80) return;
  lastBrushPaint = now;
  brushTarget.__fxCache = null;
  brushTarget.dirty = true;
  canvasEditor.canvas.requestRenderAll();
};
const brushUp = () => {
  if (brushStroke && brushTarget) {
    capBrushPoints(brushTarget.extension.layerMask);
    brushTarget.__fxCache = null;
    brushTarget.dirty = true;
    canvasEditor.canvas.requestRenderAll();
  }
  brushStroke = null;
};
let lastBrushPaint = 0;
let brushPrev = null;
const toggleBrush = () => {
  const canvas = canvasEditor.canvas;
  if (brushOn.value) {
    brushOn.value = false;
    canvas.off('mouse:down', brushDown);
    canvas.off('mouse:move', brushMove);
    canvas.off('mouse:up', brushUp);
    canvas.selection = true;
    if (brushTarget) {
      // 恢复进入笔刷前的可选/可交互状态（锁定图层不被破坏）
      if (brushPrev) {
        brushTarget.selectable = brushPrev.selectable;
        brushTarget.evented = brushPrev.evented;
      }
      canvas.setActiveObject(brushTarget);
    }
    brushPrev = null;
    brushTarget = null;
    canvas.defaultCursor = 'default';
    canvas.requestRenderAll();
    return;
  }
  const o = activeObj();
  if (!o || !o.extension || !o.extension.layerMask) return;
  o.extension.layerMask.enabled = true;
  o.extension.layerMask.brush = o.extension.layerMask.brush || [];
  brushPrev = { selectable: o.selectable, evented: o.evented };
  brushTarget = o;
  brushOn.value = true;
  lastBrushPaint = 0;
  canvas.selection = false;
  o.selectable = false;
  o.evented = false;
  canvas.discardActiveObject();
  canvas.defaultCursor = 'crosshair';
  canvas.on('mouse:down', brushDown);
  canvas.on('mouse:move', brushMove);
  canvas.on('mouse:up', brushUp);
  canvas.requestRenderAll();
};
const clearBrush = () => {
  const o = activeObj() || brushTarget;
  if (!o || !o.extension || !o.extension.layerMask) return;
  o.extension.layerMask.brush = [];
  refreshObj(o);
};
// 数值拖拽一致性（unslop 遍7）：与 effectPanel scrub 同一交互——
// 横拖改值（0.5/px）、双击输入；setter/范围与对应滑杆完全一致。
const startScrub = (ev, setter, min, max, rate = 0.25) => {
  ev.preventDefault();
  // Absolute mapping (phase2 Q5): caller passes per-px rate by unit
  // (% 0.25, px 0.333); Shift = 0.1x fine adjust, incremental so
  // toggling Shift mid-drag never jumps.
  let lastX = ev.clientX;
  let val = parseFloat(ev.target.textContent) || 0;
  const apply = (e) => {
    val = Math.min(max, Math.max(min, val + (e.clientX - lastX) * rate * (e.shiftKey ? 0.1 : 1)));
    lastX = e.clientX;
    setter(Math.round(val));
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
const editScrub = (ev, setter, min, max) => {
  const cur = parseFloat(ev.target.textContent) || 0;
  const input = document.createElement('input');
  input.value = cur;
  input.style.width = '56px';
  ev.target.style.display = 'none';
  ev.target.parentElement.insertBefore(input, ev.target.nextSibling);
  input.focus();
  input.select();
  const commit = () => {
    setter(Math.min(max, Math.max(min, parseFloat(input.value) || cur)));
    input.remove();
    ev.target.style.display = '';
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
  });
};
const FILTER_DEFS = [
  { k: 'sharpness', label: '清晰度', max: 100 },
  { k: 'blur', label: '模糊', max: 30 },
  { k: 'mosaic', label: '马赛克', max: 40 },
  { k: 'glow', label: '发光', max: 60 },
  { k: 'border', label: '边框', max: 40 },
  { k: 'vignette', label: '晕影', max: 100 },
];
const filterDefs = computed(() => {
  const o = activeObj();
  const hide = !!(o && capsForKind(resolveElementKind(o))?.adjust);
  return hide ? FILTER_DEFS.filter((f) => f.k !== 'sharpness' && f.k !== 'vignette') : FILTER_DEFS;
});
const selFilters = computed(() => {
  const o = activeObj();
  if (!o || o.id === 'workspace') return null;
  const existing = (o.extension && o.extension.filters) || null;
  const hasExisting =
    existing && Object.values(existing).some((v) => typeof v === 'number' && v > 0);
  // 滤镜 section: image/frame only; an old object of another kind that
  // already carries filters keeps the section so they stay adjustable.
  if (!capsForKind(resolveElementKind(o))?.filters && !hasExisting) return null;
  return existing || {};
});
const setFilter = (k, v) => {
  const o = activeObj();
  if (!o) return;
  o.extension = o.extension || {};
  o.extension.filters = o.extension.filters || {};
  o.extension.filters[k] = v;
  refreshObj(o);
};
const resetFilters = () => {
  const o = activeObj();
  if (!o || !o.extension) return;
  delete o.extension.filters;
  refreshObj(o);
};
const resetAdj = () => {
  const o = activeObj();
  if (!o || !o.extension || !o.extension.adjustment) return;
  const scope = o.extension.adjustment.scope || 'all';
  o.extension.adjustment = { brightness: 0, contrast: 0, saturation: 0, scope };
  o.dirty = true;
  canvasEditor.canvas.requestRenderAll();
  getList();
};
const showAllLayers = () => {
  canvasEditor.canvas.getObjects().forEach((x) => {
    if (x.id !== 'workspace' && !(x instanceof fabric.GuideLine)) x.visible = true;
  });
  canvasEditor.canvas.requestRenderAll();
  getList();
};
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->
<style scoped lang="less">
:deep(.ivu-tooltip-inner) {
  white-space: normal;
}

:deep(.ivu-tooltip) {
  display: block;
}

// :deep(.ivu-tooltip-rel) {
//   display: block;
// }
.box {
  width: 100%;
}
.layer-box {
  height: calc(100vh - 170px);
  overflow-y: auto;
  margin: 0 @kt-s3 @kt-s2;
  .ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  & > div {
    padding: 0 @kt-s3;
    margin: 0 0 @kt-s1;
    background: @kt-surface;
    color: @kt-text;
    border-radius: @kt-r-btn;
    font-size: @kt-fs-title;
    line-height: 44px;
    transition: background @kt-transition;
    &:hover {
      background: @kt-hover-bg;
    }
    &.active {
      color: @kt-text;
      background: @kt-selected-bg;
      box-shadow: inset 3px 0 0 @kt-blue;
      font-weight: @kt-fw-head;
    }
  }
}
.mask-thumb {
  width: 22px;
  height: 22px;
  object-fit: contain;
  vertical-align: middle;
  border: 1px solid @kt-line;
  border-radius: 2px;
  margin-left: 4px;
}
.smart-edit-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: @kt-surface;
  color: @kt-num;
  font-size: @kt-fs-label;
  padding: @kt-s1 @kt-s2;
  border-radius: @kt-r-ctl;
  margin: 0 @kt-s3 @kt-s2;
}
.brush-hint {
  font-size: @kt-fs-aux;
  color: @kt-muted;
}
.layer-thumb {
  width: 44px;
  height: 44px;
  object-fit: contain;
  vertical-align: middle;
  background: @kt-canvas;
  border-radius: @kt-r-ctl;
}
.btn-box {
  margin: 0 @kt-s3 @kt-s3;
  width: auto;
  padding: @kt-s2;
  background: @kt-surface;
  border-radius: @kt-r-panel;
  .ivu-btn-group {
    display: flex;
    gap: @kt-s1;
    margin-bottom: @kt-s2;
  }
  .ivu-btn-group > .ivu-btn {
    flex: 1;
    padding: 0;
  }
}
.btn-group-label {
  font-size: @kt-fs-aux;
  font-weight: @kt-fw-head;
  color: @kt-muted;
  margin: @kt-s2 0 @kt-s1;
  &:first-child {
    margin-top: 0;
  }
}
.btn-danger-row {
  margin-top: @kt-s3;
  border-top: 1px solid @kt-line;
  text-align: right;
}
.ui-section {
  margin: 0 @kt-s3 @kt-s2;
}
.ui-section-title {
  font-size: @kt-fs-label;
  font-weight: @kt-fw-head;
  color: @kt-text;
  margin-bottom: @kt-s1;
}
svg {
  vertical-align: text-top;
}
:deep(.ivu-divider-plain) {
  &.ivu-divider-with-text-left {
    font-size: @kt-fs-head;
    font-weight: @kt-fw-head;
    color: @kt-text;
  }
}
.empty-text {
  width: 100%;
  text-align: center;
  padding: @kt-s3;
  color: @kt-muted;
}
.layer-box > div.dragging {
  opacity: 0.45;
}
.layer-box > div.drag-over-top {
  box-shadow: inset 0 3px 0 @kt-blue;
}
.layer-box > div.drag-over-bottom {
  box-shadow: inset 0 -3px 0 @kt-blue;
}
.fx-badge {
  background: @kt-blue;
  color: @kt-text;
  border-radius: @kt-r-badge;
  padding: @kt-s1 @kt-s2;
  font-size: @kt-fs-aux;
  margin-left: @kt-s1;
}
.fx-badge-btn {
  cursor: pointer;
  user-select: none;
}
.fx-expand {
  animation: kt-fade-in @kt-transition;
  background: @kt-panel;
  border-radius: @kt-r-ctl;
  padding: @kt-s1 @kt-s2;
  margin: 0 0 @kt-s1 @kt-s4;
  line-height: 26px;
}
.fx-expand-row {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  color: @kt-text;
  font-size: @kt-fs-label;
  cursor: pointer;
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
.fx-expand-row input[type='range'] {
  flex: 1;
  min-width: 0;
}
.fx-expand-row .fx-off {
  color: @kt-muted;
  text-decoration: line-through;
}
</style>

<style lang="less">
span {
  svg {
    vertical-align: middle;
  }
  &.active {
    svg.icon {
      fill: @kt-blue;
    }
  }
}
.fx-badge {
  background: @kt-blue;
  color: @kt-text;
  border-radius: @kt-r-badge;
  padding: @kt-s1 @kt-s2;
  font-size: @kt-fs-aux;
  margin-left: @kt-s1;
}
</style>
