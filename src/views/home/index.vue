<!--
 * @Author: 秦少卫
 * @Date: 2024-05-17 15:30:21
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-11-18 10:30:30
 * @Description: file content
-->
<template>
  <div class="home">
    <Layout>
      <!-- 头部区域 -->
      <Top v-if="state.show" :ruler="state.ruler" @update:ruler="rulerSwitch"></Top>
      <Content style="display: flex; height: calc(100vh - 45px); position: relative">
        <!-- 左侧区域 -->
        <Left v-if="state.show"></Left>
        <!-- 画布区域 -->
        <div id="workspace">
          <div class="canvas-box">
            <div class="inside-shadow"></div>
            <canvas id="canvas" :class="state.ruler ? 'design-stage-grid' : ''"></canvas>
            <dragMode v-if="state.show"></dragMode>
            <zoom></zoom>
            <quickBar v-if="state.show"></quickBar>
            <autoSave v-if="state.show"></autoSave>
          </div>
        </div>
        <Right v-if="state.show"></Right>
      </Content>
    </Layout>
    <!-- 右键保存（标题预设/素材/模板）命名弹窗：替代 SavePresetPlugin 的
         window.prompt，样式走全局 Modal 令牌；取消 resolve(null) 不保存 -->
    <Modal
      v-model="saveNameModal.show"
      :title="saveNameModal.title"
      ok-text="保存"
      cancel-text="取消"
      @on-ok="confirmSaveName"
      @on-cancel="cancelSaveName"
    >
      <Input
        v-model="saveNameModal.name"
        autofocus
        placeholder="请输入名称"
        @on-enter="enterSaveName"
      />
    </Modal>
  </div>
</template>

<script name="Home" setup lang="ts">
import Top from './components/top/index.vue';
import Left from './components/left/index.vue';
import Right from './components/right/index.vue';

import zoom from '@/components/zoom.vue';
import quickBar from '@/components/quickBar.vue';
import autoSave from '@/components/autoSave.vue';
import dragMode from '@/components/dragMode.vue';
// 功能组件
import { fabric } from 'fabric';
import { Message } from 'view-ui-plus';
import { attachEffectAutoInstall } from '@/components/effects/engine';
import { stampElementKind } from '@/components/effects/elementType.js';
import { installTitleTemplate } from '@/components/effects/titleTemplate.js';
import { fitPointText } from '@/components/effects/pointText.js';
import { installCycleSelect } from '@/components/cycleSelect';
import { installGlobalVignette } from '@/components/effects/globalVignette.js';
import {
  initCollage,
  applyFrameInteraction,
  clampFrameCenter,
  frameCoverMinScale,
} from '@/components/collage/runtime';

import Editor, {
  IEditor,
  DringPlugin,
  AlignGuidLinePlugin,
  ControlsPlugin,
  CenterAlignPlugin,
  LayerPlugin,
  CopyPlugin,
  SavePresetPlugin,
  MoveHotKeyPlugin,
  DeleteHotKeyPlugin,
  GroupPlugin,
  GroupTextEditorPlugin,
  GroupAlignPlugin,
  WorkspacePlugin,
  HistoryPlugin,
  FlipPlugin,
  RulerPlugin,
  MaterialPlugin,
  WaterMarkPlugin,
  FontPlugin,
  PsdPlugin,
  ResizePlugin,
  LockPlugin,
  AddBaseTypePlugin,
} from '@kuaitu/core';

const APIHOST = import.meta.env.APP_APIHOST;

// 创建编辑器
const canvasEditor = new Editor() as IEditor;

const state = reactive({
  show: false,
  select: null,
  ruler: true,
});

const saveNameModal = reactive({ show: false, title: '保存', name: '' });
let saveNameResolve: ((name: string | null) => void) | null = null;
const onSaveNameRequest = (ev: Event) => {
  const detail = (ev as CustomEvent).detail || {};
  detail.handled = true;
  settleSaveName(null);
  saveNameModal.title = detail.title || '保存';
  saveNameModal.name = detail.defaultName || '';
  saveNameResolve = typeof detail.resolve === 'function' ? detail.resolve : null;
  saveNameModal.show = true;
};
const settleSaveName = (name: string | null) => {
  const resolve = saveNameResolve;
  saveNameResolve = null;
  if (resolve) resolve(name);
};
const confirmSaveName = () => settleSaveName(saveNameModal.name);
const cancelSaveName = () => settleSaveName(null);
const enterSaveName = () => {
  saveNameModal.show = false;
  confirmSaveName();
};
const onSavePresetResult = (ev: Event) => {
  const detail = (ev as CustomEvent).detail || {};
  detail.handled = true;
  if (detail.ok) Message.success(detail.message || '已保存');
  else Message.error(detail.message || '保存失败');
};

let lastTextureWarnAt = 0;
let disposeTitleTemplate: (() => void) | null = null;
const onTextureLoadFailed = () => {
  const now = Date.now();
  if (now - lastTextureWarnAt < 60000) return;
  lastTextureWarnAt = now;
  Message.warning('本地库（localhost:1337）未启动或纹理文件缺失，贴图纹理未加载');
};
onMounted(() => {
  window.addEventListener('kuaitu:save-preset-name-request', onSaveNameRequest);
  window.addEventListener('kuaitu:save-preset-result', onSavePresetResult);
  window.addEventListener('kuaitu:texture-load-failed', onTextureLoadFailed);
  // 初始化fabric
  const canvas = new fabric.Canvas('canvas', {
    fireRightClick: true, // 启用右键，button的数字为3
    stopContextMenu: true, // 禁止默认右键菜单
    controlsAboveOverlay: true, // 超出clipPath后仍然展示控制条
    // imageSmoothingEnabled: false, // 解决文字导出后不清晰问题
    preserveObjectStacking: true, // 当选择画布中的对象时，让对象不在顶层。
  });

  // 初始化编辑器
  canvasEditor.init(canvas);
  canvasEditor
    .use(DringPlugin)
    .use(AlignGuidLinePlugin)
    .use(ControlsPlugin)
    .use(CenterAlignPlugin)
    .use(LayerPlugin)
    .use(CopyPlugin)
    .use(SavePresetPlugin)
    .use(MoveHotKeyPlugin)
    .use(DeleteHotKeyPlugin)
    .use(GroupPlugin)
    .use(GroupTextEditorPlugin)
    .use(GroupAlignPlugin)
    .use(WorkspacePlugin)
    .use(HistoryPlugin)
    .use(FlipPlugin)
    .use(RulerPlugin)
    .use(FontPlugin, {
      repoSrc: APIHOST,
    })
    .use(MaterialPlugin, {
      repoSrc: APIHOST,
    })
    .use(WaterMarkPlugin)
    .use(PsdPlugin)
    .use(ResizePlugin)
    .use(LockPlugin)
    .use(AddBaseTypePlugin);

  // 撤销/重做/导入/复制后重建的对象（loadFromJSON 会造新对象）需要重装
  // 效果渲染器，object:added 钩子覆盖所有 add/insertAt 路径（幂等）。
  attachEffectAutoInstall(canvas);
  // 标题模板跟随：改字后按位置重新套用模板样式，点文本只增不减以稳住光标
  disposeTitleTemplate = installTitleTemplate(canvas as any, {
    onApplied: (o: any) => {
      fitPointText(o, { growOnly: true });
      canvas.requestRenderAll();
    },
  });
  // 拼贴尺寸联动全局注册：换画布尺寸时图框主动铺满，不依赖拼贴面板打开
  initCollage(canvasEditor as any);
  // 重叠素材间隔单击循环选择 / 快速双击编辑当前素材（cycleSelect.js）
  const disposeCycleSelect = installCycleSelect(canvas as any);
  // 全局暗角覆盖层：新图/载入/改尺寸时自动同步几何与 z 序
  const disposeGlobalVignette = installGlobalVignette(canvas as any, fabric);

  // 图框实际可见区域：斜切/倾斜时以 clipPath 多边形为准，矩形命中会串格
  const frameBox = (o: any) => {
    const pts = o.clipPath?.points;
    if (pts && pts.length >= 3) {
      const xs = pts.map((pt: any) => pt.x);
      const ys = pts.map((pt: any) => pt.y);
      const bx = Math.min(...xs);
      const by = Math.min(...ys);
      return { x: bx, y: by, w: Math.max(...xs) - bx, h: Math.max(...ys) - by };
    }
    return {
      x: o.frameLeft ?? o.left ?? 0,
      y: o.frameTop ?? o.top ?? 0,
      w: o.frameWidth ?? o.getScaledWidth(),
      h: o.frameHeight ?? o.getScaledHeight(),
    };
  };
  const pointInFrame = (o: any, pointer: { x: number; y: number }) => {
    const pts = o.clipPath?.points;
    if (pts && pts.length >= 3) {
      // 射线法点在多边形内
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x;
        const yi = pts[i].y;
        const xj = pts[j].x;
        const yj = pts[j].y;
        if (
          yi > pointer.y !== yj > pointer.y &&
          pointer.x < ((xj - xi) * (pointer.y - yi)) / (yj - yi) + xi
        ) {
          inside = !inside;
        }
      }
      return inside;
    }
    const b = frameBox(o);
    return pointer.x >= b.x && pointer.x <= b.x + b.w && pointer.y >= b.y && pointer.y <= b.y + b.h;
  };
  const getFrames = () =>
    canvas.getObjects().filter((o: any) => typeof o.id === 'string' && o.id.startsWith('frame-'));

  // 拼贴模板：拖图片到图片框上自动填入（cover 裁切，不变形）
  const workspaceEl = document.querySelector('#workspace') as HTMLElement;
  const onDragOver = (e: DragEvent) => e.preventDefault();
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const templateId = e.dataTransfer?.getData('application/x-kuaitu-template');
    if (templateId) {
      fetch(`${APIHOST}/api/templs/${templateId}`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((res) => {
          const json = res?.data?.attributes?.json;
          if (!json) throw new Error('模板数据为空');
          (canvasEditor as any).mergeJSON(JSON.stringify(json));
        })
        .catch(() => window.alert('模板加载失败，请重试'));
      return;
    }
    const file = e.dataTransfer?.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const pointer = canvas.getPointer(e as unknown as Event);
    const target: any = getFrames()
      .filter((o: any) => pointInFrame(o, pointer))
      .sort((a: any, b: any) => {
        const ba = frameBox(a);
        const bb = frameBox(b);
        return ba.w * ba.h - bb.w * bb.h;
      })[0];
    if (!target) return;
    const reader = new FileReader();
    reader.onerror = () => window.alert('图片读取失败，请重试');
    reader.onload = () => {
      const url = reader.result as string;
      const img = new Image();
      img.onerror = () => window.alert('图片加载失败，请换一张图片');
      img.onload = () => {
        if (!img.width || !img.height) {
          window.alert('图片尺寸无效，请换一张图片');
          return;
        }
        // 按 clip 多边形 bbox cover，斜切三角区不露底
        const box = frameBox(target);
        const scale = Math.max(box.w / img.width, box.h / img.height);
        target.setSrc(url, () => {
          target.set({
            width: img.width,
            height: img.height,
            scaleX: scale,
            scaleY: scale,
            left: box.x + (box.w - img.width * scale) / 2,
            top: box.y + (box.h - img.height * scale) / 2,
            angle: 0,
            flipX: false,
            flipY: false,
            cropX: 0,
            cropY: 0,
          });
          target.excludeFromExport = false;
          stampElementKind(target, 'frame');
          target._phKey = '';
          target._coverZoom = 1;
          target.setCoords();
          canvas.setActiveObject(target);
          canvas.requestRenderAll();
        });
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };
  if (workspaceEl) {
    workspaceEl.addEventListener('dragover', onDragOver);
    workspaceEl.addEventListener('drop', onDrop);
  }
  // 供 onUnmounted 解绑，避免重挂载后 drop 重复触发
  (canvasEditor as any).__homeDropCleanup = () => {
    if (workspaceEl) {
      workspaceEl.removeEventListener('dragover', onDragOver);
      workspaceEl.removeEventListener('drop', onDrop);
    }
  };

  // 画布边界线（仅屏幕显示，不导出）
  canvas.on('after:render', () => {
    const ws: any = canvas.getObjects().find((o: any) => o.id === 'workspace');
    if (!ws) return;
    const ctx = canvas.getContext();
    const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
    const x = ws.left * vpt[0] + vpt[4];
    const y = ws.top * vpt[3] + vpt[5];
    const w = ws.width * (ws.scaleX || 1) * vpt[0];
    const h = ws.height * (ws.scaleY || 1) * vpt[3];
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  });

  // 图框不可选中（selectable=false，无蓝线无控制点，本地用户 2026-12-23）：
  // 点击图框只程序化激活供悬浮栏/效果栈/右键菜单，拖动手动平移框内
  // 图片（上下左右，cover 钳制不露底）；压在图框上的小素材优先选中，
  // 分割杆/红点命中时不启动平移。Ctrl+滚轮缩放框内图片。
  const clampFramePan = (o: any) => {
    // 真实图片：按旋转后本地系可行区间钳中心（带角度平移也不露底）
    if (frameCoverMinScale(o) > 0) {
      clampFrameCenter(o);
      return;
    }
    // 占位框：钳制范围用 clip bbox（斜切时比 frame 矩形大）
    const box = frameBox(o);
    const w = o.width * o.scaleX;
    const h = o.height * o.scaleY;
    if (w >= box.w) {
      o.left = Math.min(box.x, Math.max(box.x + box.w - w, o.left));
    } else {
      o.left = box.x + (box.w - w) / 2;
    }
    if (h >= box.h) {
      o.top = Math.min(box.y, Math.max(box.y + box.h - h, o.top));
    } else {
      o.top = box.y + (box.h - h) / 2;
    }
    o.setCoords();
  };
  let framePan: any = null;
  canvas.on('mouse:down', (opt: any) => {
    if (opt.e && opt.e.button !== undefined && opt.e.button !== 0) return;
    const pointer = canvas.getPointer(opt.e);
    const hit: any = getFrames().find((o: any) => pointInFrame(o, pointer));
    if (!hit) return;
    const target: any = opt.target;
    const targetId = String(target?.id || '');
    // 分割杆/倾斜红点优先：它们的拖动由 fabric 变换处理
    if (targetId.startsWith('divider-') || targetId.startsWith('skew-')) return;
    // 有素材压住点击点时让素材被选中，不抢。fabric 已命中其他对象
    // （含素材缩放/旋转控制点，指针在 bbox 外）时同样让行，否则手动
    // 平移与素材变换同时启动、图框图片被带动（Q6，本地用户 2026-12-24）。
    if (target && target !== hit && target.id !== 'workspace') return;
    applyFrameInteraction(hit);
    canvas.setActiveObject(hit);
    // 平移期间关框选，避免橡皮筋选框与手动平移同时发生
    canvas.selection = false;
    (canvas as any)._groupSelector = null;
    framePan = {
      frame: hit,
      startX: pointer.x,
      startY: pointer.y,
      left: hit.left,
      top: hit.top,
      moved: false,
    };
    canvas.requestRenderAll();
  });
  canvas.on('mouse:move', (opt: any) => {
    if (!framePan) return;
    // fabric 正在变换其他对象（素材/句柄）时取消手动平移，双保险防串扰。
    const transform = (canvas as any)._currentTransform;
    if (transform && transform.target && transform.target !== framePan.frame) {
      framePan = null;
      canvas.selection = true;
      return;
    }
    const pointer = canvas.getPointer(opt.e);
    const dx = pointer.x - framePan.startX;
    const dy = pointer.y - framePan.startY;
    if (Math.abs(dx) + Math.abs(dy) > 0.5) framePan.moved = true;
    framePan.frame.left = framePan.left + dx;
    framePan.frame.top = framePan.top + dy;
    clampFramePan(framePan.frame);
    canvas.requestRenderAll();
  });
  const endFramePan = () => {
    if (!framePan) return;
    const { frame, moved } = framePan;
    framePan = null;
    canvas.selection = true;
    if (moved) {
      frame.setCoords();
      canvas.fire('object:modified', { target: frame });
      canvas.requestRenderAll();
    }
  };
  canvas.on('mouse:up', endFramePan);
  window.addEventListener('blur', endFramePan);
  // Ctrl+滚轮：缩放框内图片（cover 为下限，放大上限 20 倍 cover），
  // 以图框中心为锚；普通滚轮仍是画布缩放（WorkspacePlugin 处理，
  // 它不看 ctrlKey 时需在此抢先并阻止冒泡到画布缩放由事件顺序决定，
  // 故用捕获阶段 DOM 监听 stopPropagation）。
  const onFrameWheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    const pointer = canvas.getPointer(e as unknown as Event);
    const hit: any = getFrames().find((o: any) => pointInFrame(o, pointer));
    if (!hit || !(hit.width > 0)) return;
    // 素材压在图框上时 Ctrl+滚轮不缩放框内图片（Q6）：按 fabric 命中
    // 顺序，顶层命中不是图框/句柄/workspace 就让行给画布缩放。
    const top: any = (canvas as any).findTarget ? (canvas as any).findTarget(e) : null;
    const topId = String(top?.id || '');
    if (
      top &&
      top !== hit &&
      topId !== 'workspace' &&
      !topId.startsWith('frame-') &&
      !topId.startsWith('divider-') &&
      !topId.startsWith('skew-')
    ) {
      return;
    }
    // 占位框不缩放（拖图替换后才是真实图片）
    if ((hit.getSrc?.() || '').startsWith('data:image/svg')) return;
    e.preventDefault();
    e.stopPropagation();
    const box = frameBox(hit);
    // 下限=当前旋转角下的 cover（带角度不能缩到漏底）
    const cover = frameCoverMinScale(hit) || Math.max(box.w / hit.width, box.h / hit.height);
    const cur = hit.scaleX || cover;
    const cap = Math.max(cover * 20, cur);
    const next = Math.min(cap, Math.max(cover, cur * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
    if (Math.abs(next - cur) < 1e-9) return;
    const center = hit.getCenterPoint();
    const ratioY = cur ? (hit.scaleY || cur) / cur : 1;
    hit.set({ scaleX: next, scaleY: next * ratioY });
    hit._coverZoom = Math.min(100, Math.max(1, next / cover));
    hit.setPositionByOrigin(center, 'center', 'center');
    clampFramePan(hit);
    canvas.setActiveObject(hit);
    canvas.fire('object:modified', { target: hit });
    canvas.requestRenderAll();
  };
  if (workspaceEl)
    workspaceEl.addEventListener('wheel', onFrameWheel, { capture: true, passive: false });
  const prevCleanup = (canvasEditor as any).__homeDropCleanup;
  (canvasEditor as any).__homeDropCleanup = () => {
    disposeCycleSelect();
    disposeGlobalVignette();
    prevCleanup?.();
    window.removeEventListener('blur', endFramePan);
    if (workspaceEl)
      workspaceEl.removeEventListener('wheel', onFrameWheel, { capture: true } as any);
  };
  canvas.on('object:moving', (opt: any) => {
    const o: any = opt.target;
    if (!o || !String(o.id || '').startsWith('frame-') || o.frameWidth === undefined) return;
    clampFramePan(o);
  });

  state.show = true;
  // 默认打开标尺
  if (state.ruler) {
    canvasEditor.rulerEnable();
  }
});

onUnmounted(() => {
  window.removeEventListener('kuaitu:save-preset-name-request', onSaveNameRequest);
  window.removeEventListener('kuaitu:save-preset-result', onSavePresetResult);
  window.removeEventListener('kuaitu:texture-load-failed', onTextureLoadFailed);
  disposeTitleTemplate?.();
  disposeTitleTemplate = null;
  (canvasEditor as any).__homeDropCleanup?.();
  canvasEditor.destory();
});
const rulerSwitch = (val) => {
  if (val) {
    canvasEditor.rulerEnable();
  } else {
    canvasEditor.rulerDisable();
  }
  // 使标尺开关组件失焦，避免响应键盘的空格事件
  (document.activeElement as HTMLElement | null)?.blur?.();
};

provide('fabric', fabric);
provide('canvasEditor', canvasEditor);
// provide('mixinState', mixinState);
</script>

<style lang="less" scoped>
:deep(.ivu-layout-header) {
  --height: @kt-top-h;
  padding: 0 @kt-s3;
  border-bottom: 1px solid @kt-line;
  background: @kt-panel;
  color: @kt-text;
  height: var(--height);
  line-height: var(--height);
  display: flex;
  justify-content: space-between;
}

.home,
.ivu-layout {
  height: 100vh;
}

.icon {
  display: block;
}

.canvas-box {
  position: relative;
}

// 画布内阴影
.inside-shadow {
  position: absolute;
  width: 100%;
  height: 100%;
  box-shadow: inset 0 0 9px 2px fade(@kt-canvas, 12%);
  z-index: 2;
  pointer-events: none;
}

#canvas {
  width: 300px;
  height: 300px;
  margin: 0 auto;
}

#workspace {
  flex: 1;
  width: 100%;
  position: relative;
  background: @kt-canvas;
  overflow: hidden;
}

// 标尺
.switch {
  margin-right: @kt-s2;
}

// 网格背景
.design-stage-grid {
  --offsetX: 0px;
  --offsetY: 0px;
  --size: 16px;
  --color: @kt-surface;
  background-image: linear-gradient(
      45deg,
      var(--color) 25%,
      transparent 0,
      transparent 75%,
      var(--color) 0
    ),
    linear-gradient(45deg, var(--color) 25%, transparent 0, transparent 75%, var(--color) 0);
  background-position: var(--offsetX) var(--offsetY),
    calc(var(--size) + var(--offsetX)) calc(var(--size) + var(--offsetY));
  background-size: calc(var(--size) * 2) calc(var(--size) * 2);
}
</style>
