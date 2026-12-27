/*
 * @Author: 秦少卫
 * @Date: 2023-06-27 12:26:41
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-12-24 13:13:06
 * @Description: 画布区域插件
 */

import { fabric } from 'fabric';
import { throttle } from 'lodash-es';
import type { IEditor, IPluginTempl } from '@kuaitu/core';

type IPlugin = Pick<
  WorkspacePlugin,
  | 'big'
  | 'small'
  | 'auto'
  | 'one'
  | 'setSize'
  | 'getWorkspase'
  | 'setWorkspaseBg'
  | 'setCenterFromObject'
  | 'healWorkspace'
>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

class WorkspacePlugin implements IPluginTempl {
  static pluginName = 'WorkspacePlugin';
  static events = ['sizeChange'];
  static apis = [
    'big',
    'small',
    'auto',
    'one',
    'setSize',
    'getWorkspase',
    'setWorkspaseBg',
    'setCenterFromObject',
    'healWorkspace',
  ];
  workspaceEl!: HTMLElement;
  workspace: null | fabric.Rect;
  resizeObserver!: ResizeObserver;
  private zoomSeq = 0;
  private onWheel = (opt: any) => {
    const delta = opt.e.deltaY;
    let zoom = this.canvas.getZoom();
    zoom *= 0.999 ** delta;
    if (zoom > 20) zoom = 20;
    if (zoom < 0.01) zoom = 0.01;
    const center = this.canvas.getCenter();
    this.canvas.zoomToPoint(new fabric.Point(center.left, center.top), zoom);
    opt.e.preventDefault();
    opt.e.stopPropagation();
  };
  option: any;
  zoomRatio: number;
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    this.workspace = null;
    this.init({
      width: 900,
      height: 1200,
    });
    this.zoomRatio = 0.85;
  }

  init(option: { width: number; height: number }) {
    const workspaceEl = document.querySelector('#workspace') as HTMLElement;
    if (!workspaceEl) {
      throw new Error('element #workspace is missing, plz check!');
    }
    this.workspaceEl = workspaceEl;
    this.workspace = null;
    this.option = option;
    this._initBackground();
    this._initWorkspace();
    this._initResizeObserve();
    this._bindWheel();
  }

  _checkerFill() {
    const checker = document.createElement('canvas');
    checker.width = checker.height = 24;
    const cx = checker.getContext('2d') as CanvasRenderingContext2D;
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, 24, 24);
    cx.fillStyle = '#d9d9d9';
    cx.fillRect(0, 0, 12, 12);
    cx.fillRect(12, 12, 12, 12);
    return new fabric.Pattern({ source: checker, repeat: 'repeat' }) as unknown as string;
  }

  // Self-heal after any import/restore/undo: workspace geometry, checker
  // fill, clip region and viewport must be sane or the editor looks broken
  // (fullscreen dark checker, ruler mid-canvas, content clipped small).
  healWorkspace() {
    const workspace: any = this.canvas.getObjects().find((item: any) => item.id === 'workspace');
    if (!workspace) return;
    workspace.set({
      left: 0,
      top: 0,
      scaleX: 1,
      scaleY: 1,
      angle: 0,
      selectable: false,
      hasControls: false,
      evented: false,
      hasBorders: false,
      lockMovementX: false,
      lockMovementY: false,
      lockRotation: false,
      lockScalingX: false,
      lockScalingY: false,
      objectCaching: true,
    });
    if (workspace.extension) delete workspace.extension.isLocked;
    if (!workspace.width || !Number.isFinite(workspace.width) || workspace.width <= 0) {
      workspace.set('width', 900);
    }
    if (!workspace.height || !Number.isFinite(workspace.height) || workspace.height <= 0) {
      workspace.set('height', 1200);
    }
    // Preserve a user-chosen solid background: heal runs after every
    // import/undo, and replacing string fills with the checker silently
    // discarded the background colour on each one. Only a missing fill or
    // a plain-object fill (serialised checker/pattern that fabric did not
    // revive into a live Pattern/Gradient) becomes the checker.
    const fill: any = workspace.fill;
    const isLiveFill =
      typeof fill === 'string' ||
      (fill && (fill.toLive || fill instanceof fabric.Pattern || fill instanceof fabric.Gradient));
    if (!isLiveFill) workspace.set('fill', this._checkerFill());
    workspace.dirty = true;
    this.workspace = workspace;
    this.canvas.clipPath = undefined as any;
    this.auto();
  }

  hookImportAfter() {
    return new Promise((resolve) => {
      const workspace = this.canvas.getObjects().find((item) => item.id === 'workspace');
      if (workspace) {
        if (workspace.width && workspace.height) {
          this.option.width = workspace.width;
          this.option.height = workspace.height;
          this.editor.emit('sizeChange', workspace.width, workspace.height);
        }
        this.healWorkspace();
      }
      resolve('');
    });
  }

  hookSaveAfter() {
    return new Promise((resolve) => {
      this.auto();
      resolve(true);
    });
  }

  // 初始化背景
  _initBackground() {
    this.canvas.backgroundImage = '';
    this.canvas.setWidth(this.workspaceEl.offsetWidth);
    this.canvas.setHeight(this.workspaceEl.offsetHeight);
  }

  // 初始化画布
  _initWorkspace() {
    const { width, height } = this.option;
    const workspace = new fabric.Rect({
      fill: this._checkerFill(),
      width,
      height,
      id: 'workspace',
      strokeWidth: 0,
    });
    workspace.set('selectable', false);
    workspace.set('hasControls', false);
    workspace.hoverCursor = 'default';
    this.canvas.add(workspace);
    this.canvas.renderAll();

    this.workspace = workspace;
    if (this.canvas.clearHistory) {
      this.canvas.clearHistory();
    }
    this.auto();
  }

  // 返回workspace对象
  getWorkspase() {
    return this.canvas.getObjects().find((item) => item.id === 'workspace') as fabric.Rect;
  }

  /**
   * 设置画布中心到指定对象中心点上
   * @param {Object} obj 指定的对象
   */
  setCenterFromObject(obj: fabric.Rect) {
    const { canvas } = this;
    const objCenter = obj.getCenterPoint();
    const viewportTransform = canvas.viewportTransform;
    if (canvas.width === undefined || canvas.height === undefined || !viewportTransform) return;
    viewportTransform[4] = canvas.width / 2 - objCenter.x * viewportTransform[0];
    viewportTransform[5] = canvas.height / 2 - objCenter.y * viewportTransform[3];
    canvas.setViewportTransform(viewportTransform);
    canvas.renderAll();
  }

  // 初始化监听器
  _initResizeObserve() {
    const resizeObserver = new ResizeObserver(
      throttle(() => {
        this.auto();
      }, 50)
    );
    this.resizeObserver = resizeObserver;
    this.resizeObserver.observe(this.workspaceEl);
  }

  setSize(width: number, height: number) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    this._initBackground();
    this.option.width = width;
    this.option.height = height;
    // 重新设置workspace
    this.workspace = this.canvas
      .getObjects()
      .find((item) => item.id === 'workspace') as fabric.Rect;
    if (!this.workspace) return;
    const oldW = (this.workspace.width || width) * (this.workspace.scaleX || 1);
    const oldH = (this.workspace.height || height) * (this.workspace.scaleY || 1);
    // Content follows the canvas: uniform contain scale + centre, for both
    // same-ratio (900x1200 -> 1080x1440) and cross-ratio (3:4 -> 9:16)
    // changes (本地用户 2026-12-23). Never distort, never crop.
    const scale = Math.min(width / oldW, height / oldH);
    const ox = (width - oldW * scale) / 2;
    const oy = (height - oldH * scale) / 2;
    if (Number.isFinite(scale) && scale > 0 && Math.abs(scale - 1) > 1e-9) {
      // Transforming children of an activeSelection in place corrupts its
      // coords; drop the selection first (size change is a layout action).
      this.canvas.discardActiveObject();
      const tx = (x: number) => x * scale + ox;
      const ty = (y: number) => y * scale + oy;
      const scaleClip = (clip: any) => {
        if (!clip || !clip.absolutePositioned) return;
        if (Array.isArray(clip.points) && clip.points.length) {
          clip.points = clip.points.map((pt: any) => ({ x: tx(pt.x), y: ty(pt.y) }));
          // Fabric caches polygon bounds from points; force recompute.
          clip.set({ left: undefined, top: undefined });
          if (clip._setPositionDimensions) clip._setPositionDimensions({});
        } else if (clip.getCenterPoint) {
          const c = clip.getCenterPoint();
          clip.set({
            scaleX: (clip.scaleX || 1) * scale,
            scaleY: (clip.scaleY || 1) * scale,
          });
          clip.setPositionByOrigin(new fabric.Point(tx(c.x), ty(c.y)), 'center', 'center');
        }
        if (clip.clipPath) scaleClip(clip.clipPath);
        clip.dirty = true;
        if (clip.setCoords) clip.setCoords();
      };
      this.canvas.getObjects().forEach((obj: any) => {
        if (obj.id === 'workspace') return;
        const c = obj.getCenterPoint();
        obj.set({
          scaleX: (obj.scaleX || 1) * scale,
          scaleY: (obj.scaleY || 1) * scale,
        });
        obj.setPositionByOrigin(new fabric.Point(tx(c.x), ty(c.y)), 'center', 'center');
        // Collage frame geometry props are canvas-plane pixels.
        // _cellBox/_phBox are the relayout focal reference: scale them too
        // or the next collage relayout reads a stale box and shifts crops.
        ['_cellBox', '_phBox'].forEach((key) => {
          const box = obj[key];
          if (box && Number.isFinite(box.x)) {
            obj[key] = { x: tx(box.x), y: ty(box.y), w: box.w * scale, h: box.h * scale };
          }
        });
        if (Number.isFinite(obj.frameLeft)) {
          obj.set({
            frameLeft: tx(obj.frameLeft),
            frameTop: ty(obj.frameTop),
            frameWidth: obj.frameWidth * scale,
            frameHeight: obj.frameHeight * scale,
          });
        }
        scaleClip(obj.clipPath);
        obj.dirty = true;
        obj.setCoords();
      });
    }
    this.workspace.set({ width, height, left: 0, top: 0, scaleX: 1, scaleY: 1, angle: 0 });
    this.workspace.setCoords();
    this.editor.emit('sizeChange', this.workspace.width, this.workspace.height);
    this.auto();
    this.canvas.requestRenderAll();
    // One history step for the whole resize (deduped by HistoryPlugin).
    const ed: any = this.editor;
    if (ed.saveState) ed.saveState();
  }

  setZoomAuto(scale: number, cb?: (left?: number, top?: number) => void) {
    const { workspaceEl } = this;
    const width = workspaceEl.offsetWidth;
    const height = workspaceEl.offsetHeight;
    if (!width || !height || !Number.isFinite(scale) || scale <= 0) return;
    this.canvas.setWidth(width);
    this.canvas.setHeight(height);
    const center = this.canvas.getCenter();
    this.canvas.setViewportTransform(fabric.iMatrix.concat());
    this.canvas.zoomToPoint(new fabric.Point(center.left, center.top), scale);
    if (!this.workspace) return;
    this.setCenterFromObject(this.workspace);

    // 超出画布不展示. Clone is async: rapid auto()/resize calls could
    // resolve out of order and leave a stale clip region; only the newest
    // zoom may install its clip.
    const seq = ++this.zoomSeq;
    this.workspace.clone((cloned: fabric.Rect) => {
      if (seq !== this.zoomSeq) return;
      this.canvas.clipPath = cloned;
      this.canvas.requestRenderAll();
    });
    if (cb) cb(this.workspace.left, this.workspace.top);
  }

  _getScale() {
    const workspace = this.getWorkspase();
    if (!workspace || !this.workspaceEl.offsetWidth || !this.workspaceEl.offsetHeight) return NaN;
    return fabric.util.findScaleToFit(workspace, {
      width: this.workspaceEl.offsetWidth,
      height: this.workspaceEl.offsetHeight,
    });
  }

  // 放大
  big() {
    let zoomRatio = this.canvas.getZoom();
    zoomRatio = Math.min(20, zoomRatio + 0.05);
    const center = this.canvas.getCenter();
    this.canvas.zoomToPoint(new fabric.Point(center.left, center.top), zoomRatio);
  }

  // 缩小
  small() {
    let zoomRatio = this.canvas.getZoom();
    zoomRatio -= 0.05;
    const center = this.canvas.getCenter();
    this.canvas.zoomToPoint(new fabric.Point(center.left, center.top), Math.max(0.01, zoomRatio));
  }

  // 自动缩放
  auto() {
    const scale = this._getScale();
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.setZoomAuto(scale * this.zoomRatio);
  }

  // 1:1 放大
  one() {
    this.setZoomAuto(1 * this.zoomRatio);
    this.canvas.requestRenderAll();
  }

  setWorkspaseBg(color: string) {
    const workspase: any = this.getWorkspase();
    if (!workspase) return;
    workspase.set('fill', color);
    workspase.dirty = true;
    this.canvas.requestRenderAll();
  }

  _bindWheel() {
    this.canvas.on('mouse:wheel', this.onWheel);
  }

  destroy() {
    this.zoomSeq++;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    // Only our own listener: canvas.off() with no arguments removed every
    // other plugin's canvas handlers too.
    this.canvas.off('mouse:wheel', this.onWheel);
    console.log('pluginDestroy');
  }
}

export default WorkspacePlugin;
