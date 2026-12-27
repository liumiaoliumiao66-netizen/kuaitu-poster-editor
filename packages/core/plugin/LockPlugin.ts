/*
 * @Author: 秦少卫
 * @Date: 2024-07-04 14:27:05
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-07-22 10:11:29
 * @Description: 锁定文件
 */
import { fabric } from 'fabric';
import { SelectEvent, SelectMode } from '../eventType';
import type { IEditor, IPluginTempl } from '@kuaitu/core';
import lockImg from '../assets/lock.svg?url';
// import lockImg from '../assets/rotateicon.svg?url';
// import unlockImg from '../assets/unlock.svg?url'

type IPlugin = Pick<LockPlugin, 'lock' | 'unLock' | 'lockPosition' | 'lockAll'>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

enum ItypeKey {
  lockMovementX = 'lockMovementX',
  lockMovementY = 'lockMovementY',
  lockRotation = 'lockRotation',
  lockScalingX = 'lockScalingX',
  lockScalingY = 'lockScalingY',
}

enum IControlKey {
  bl = 'bl',
  br = 'br',
  mb = 'mb',
  ml = 'ml',
  mr = 'mr',
  mt = 'mt',
  tl = 'tl',
  tr = 'tr',
  mtr = 'mtr',
  lock = 'lock',
}

export default class LockPlugin implements IPluginTempl {
  static pluginName = 'LockPlugin';
  static apis = ['lock', 'unLock', 'lockPosition', 'lockAll'];
  private onSelectionChange = () => this.renderCornerByActiveObj();
  private origGroupSelectedObjects: any = null;
  private origHandleGrouping: any = null;
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    this.init();
  }

  init() {
    const imgEl = document.createElement('img');
    imgEl.src = lockImg;
    const that = this;
    function renderIcon(
      ctx: CanvasRenderingContext2D,
      left: number,
      top: number,
      styleOverride: any,
      fabricObject: fabric.Object
    ) {
      const iconWith = 25;
      ctx.save();
      ctx.translate(left, top);
      const angle = fabricObject.angle as number;
      ctx.rotate(fabric.util.degreesToRadians(angle));
      ctx.drawImage(imgEl, -iconWith / 2, -iconWith / 2, iconWith, iconWith);
      ctx.restore();
    }

    function unLockObject(eventData: any, transform: any): boolean {
      that.unLock();
      return true;
    }

    fabric.Object.prototype.controls.lock = new fabric.Control({
      x: 0.5,
      y: 0.5,
      offsetY: 0,
      cursorStyle: 'pointer',
      mouseUpHandler: unLockObject,
      render: renderIcon,
    });

    fabric.Textbox.prototype.controls.lock = new fabric.Control({
      x: 0.5,
      y: 0.5,
      offsetY: 0,
      cursorStyle: 'pointer',
      mouseUpHandler: unLockObject,
      render: renderIcon,
    });
    this.canvas.on('selection:created', this.onSelectionChange);
    this.canvas.on('selection:updated', this.onSelectionChange);

    // 鼠标框选不能多选锁定元素 (prototype overrides are restored in
    // destroy; stacking a new editor must not keep the old closure alive)
    this.origGroupSelectedObjects = (fabric.Canvas.prototype as any)._groupSelectedObjects;
    this.origHandleGrouping = (fabric.Canvas.prototype as any)._handleGrouping;
    (fabric.Canvas.prototype as any)._groupSelectedObjects = function (e: any) {
      const group = this._collectObjects(e);
      let aGroup;

      for (let i = group.length - 1; i >= 0; i--) {
        if (group[i].lockMovementX || group[i].id === 'workspace') {
          group.splice(i, 1);
        }
      }

      // do not create group for 1 element only
      if (group.length === 1) {
        this.setActiveObject(group[0], e);
      } else if (group.length > 1) {
        aGroup = new fabric.ActiveSelection(group.reverse(), {
          canvas: this,
        });
        this.setActiveObject(aGroup, e);
      }
    };

    // shift+左键点选不能多选锁定元素
    (fabric.Canvas.prototype as any)._handleGrouping = function (e: any, target: fabric.Object) {
      const activeObject = this._activeObject;
      if (!activeObject || !target) return;
      // avoid multi select when shift click on a corner
      if (activeObject.__corner) {
        return;
      }

      if (target.lockMovementX || target.id === 'workspace') return;
      if (activeObject.lockMovementX) return;

      if (target === activeObject) {
        // if it's a group, find target again, using activeGroup objects
        target = this.findTarget(e, true);
        // if even object is not found or we are on activeObjectCorner, bail out
        if (!target || !target.selectable) {
          return;
        }
        if (target.lockMovementX) return;
      }
      if (activeObject && activeObject.type === 'activeSelection') {
        this._updateActiveSelection(target, e);
      } else {
        this._createActiveSelection(target, e);
      }
    };
  }

  controlCornersVisible(obj: fabric.Object) {
    const isLocked = obj.lockMovementX;
    Object.values(IControlKey).forEach((key: IControlKey) => {
      if (key === IControlKey.lock) {
        obj.setControlVisible(key, isLocked);
      } else {
        obj.setControlVisible(key, !isLocked);
      }
    });
  }

  renderCornerByActiveObj() {
    const actives = this.canvas
      .getActiveObjects()
      .filter((item) => !(item instanceof fabric.GuideLine));
    if (actives && actives.length === 1) {
      const active = actives[0];
      this.controlCornersVisible(active);
    } else if (actives && actives.length > 1) {
      const active = this.canvas.getActiveObject();
      if (active) {
        this.controlCornersVisible(active);
      }
    }
  }

  private isLockable(obj: any) {
    // The workspace (and guide lines) must never be locked/unlocked: the
    // old hookImportAfter matched the workspace's selectable=false +
    // hasControls=false, selected it and stamped extension.isLocked on it,
    // so panels edited the canvas region and the lock persisted in saves.
    return !!obj && obj.id !== 'workspace' && !(obj instanceof fabric.GuideLine);
  }

  hookImportAfter() {
    // Restore lock state in place, without selecting anything. Selecting
    // each locked object (old behaviour) left the last one active after
    // every import and turned lockAll objects back into selectable ones.
    this.canvas.forEachObject((obj: any) => {
      if (!this.isLockable(obj)) return;
      const mode = obj.extension?.lockMode;
      const legacyLocked = obj.hasControls === false && obj.selectable === false;
      if (mode === 'position') {
        obj.extension.isLocked = true;
        obj.lockMovementX = obj.lockMovementY = true;
        obj.lockRotation = obj.lockScalingX = obj.lockScalingY = false;
        obj.selectable = true;
        obj.evented = true;
        obj.hasControls = true;
      } else if (mode === 'all' || obj.extension?.isLocked || legacyLocked) {
        obj.extension = obj.extension || {};
        obj.extension.isLocked = true;
        Object.values(ItypeKey).forEach((key: ItypeKey) => {
          obj[key] = true;
        });
        if (mode === 'all' || legacyLocked) {
          obj.selectable = false;
          obj.evented = false;
          obj.hasControls = false;
        }
      }
    });
    return Promise.resolve();
  }

  private activeLockables(): any[] {
    // Apply to every selected object, not the ActiveSelection wrapper:
    // locking the wrapper left children unlocked once deselected.
    return this.canvas.getActiveObjects().filter((o: any) => this.isLockable(o));
  }

  lock() {
    const targets = this.activeLockables();
    if (!targets.length) return;
    targets.forEach((obj: any) => {
      obj.extension = obj.extension || {};
      obj.extension.isLocked = true;
      if (!obj.extension.lockMode || obj.extension.lockMode === 'none') {
        obj.extension.lockMode = 'lock';
      }
      Object.values(ItypeKey).forEach((key: ItypeKey) => {
        obj[key] = true;
      });
      this.controlCornersVisible(obj);
    });
    const activeObject = this.canvas.getActiveObject() as fabric.Object;
    if (activeObject) this.controlCornersVisible(activeObject);
    this.canvas.renderAll();
    this.editor.emit(targets.length > 1 ? SelectEvent.MULTI : SelectEvent.ONE, targets);
  }

  unLock() {
    const targets = this.activeLockables();
    if (!targets.length) return;
    targets.forEach((obj: any) => {
      obj.hasControls = true;
      obj.selectable = true;
      obj.evented = true;
      if (obj.extension) {
        obj.extension.isLocked = false;
        obj.extension.lockMode = 'none';
      }
      Object.values(ItypeKey).forEach((key: ItypeKey) => {
        obj[key] = false;
      });
      this.controlCornersVisible(obj);
    });
    const activeObject = this.canvas.getActiveObject() as fabric.Object;
    if (activeObject) this.controlCornersVisible(activeObject);
    this.canvas.renderAll();
    this.editor.emit(targets.length > 1 ? SelectEvent.MULTI : SelectEvent.ONE, targets);
  }

  lockPosition() {
    const targets = this.activeLockables();
    if (!targets.length) return;
    targets.forEach((o: any) => {
      o.extension = o.extension || {};
      o.extension.lockMode = 'position';
      o.extension.isLocked = true;
      o.lockMovementX = o.lockMovementY = true;
      o.lockRotation = o.lockScalingX = o.lockScalingY = false;
      o.selectable = true;
      o.evented = true;
      o.hasControls = true;
    });
    this.canvas.renderAll();
  }
  lockAll() {
    const targets = this.activeLockables();
    if (!targets.length) return;
    targets.forEach((o: any) => {
      o.extension = o.extension || {};
      o.extension.lockMode = 'all';
      o.extension.isLocked = true;
      Object.values(ItypeKey).forEach((key: ItypeKey) => {
        o[key] = true;
      });
      o.selectable = false;
      o.evented = false;
      o.hasControls = false;
    });
    this.canvas.discardActiveObject();
    this.canvas.renderAll();
  }
  contextMenu() {
    const selectedMode = this.editor.getSelectMode();
    const activeObject = this.canvas.getActiveObject();
    if (selectedMode === SelectMode.ONE && activeObject && this.isLockable(activeObject)) {
      if ((activeObject as any).extension?.lockMode === 'all' || !activeObject.selectable) {
        return [{ text: '解锁', hotkey: '', onclick: () => this.unLock() }];
      }
      return [
        { text: '位置锁定', hotkey: '', onclick: () => this.lockPosition() },
        { text: '全部锁定', hotkey: '', onclick: () => this.lockAll() },
      ];
    }
  }

  destroy() {
    this.canvas.off('selection:created', this.onSelectionChange);
    this.canvas.off('selection:updated', this.onSelectionChange);
    if (this.origGroupSelectedObjects) {
      (fabric.Canvas.prototype as any)._groupSelectedObjects = this.origGroupSelectedObjects;
    }
    if (this.origHandleGrouping) {
      (fabric.Canvas.prototype as any)._handleGrouping = this.origHandleGrouping;
    }
    delete (fabric.Object.prototype.controls as any).lock;
    delete (fabric.Textbox.prototype.controls as any).lock;
    console.log('pluginDestroy');
  }
}
