/*
 * @Author: 秦少卫
 * @Date: 2023-06-20 13:21:10
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-04-10 23:26:13
 * @Description: 组合拆分组合插件
 */

import { fabric } from 'fabric';
import { isGroup, isActiveSelection } from '../utils/utils';
import { v4 as uuid } from 'uuid';
import type { IEditor, IPluginTempl } from '@kuaitu/core';

type IPlugin = Pick<GroupPlugin, 'unGroup' | 'group'>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

class GroupPlugin implements IPluginTempl {
  static pluginName = 'GroupPlugin';
  static apis = ['unGroup', 'group'];
  // Engine module preloaded once so dblclick can install the effect
  // renderer synchronously; the old dynamic-import-per-dblclick left the
  // child/temp rendering plain (black silhouette) until the chunk arrived.
  private engineMod: any = null;
  private installFx(obj: any) {
    if (this.engineMod) {
      this.engineMod.installEffectRenderer(obj);
      return;
    }
    import('../../../src/components/effects/engine.js')
      .then((m: any) => {
        this.engineMod = m;
        m.installEffectRenderer(obj);
        this.canvas.requestRenderAll();
      })
      .catch(() => undefined);
  }
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    import('../../../src/components/effects/engine.js')
      .then((m: any) => {
        this.engineMod = m;
      })
      .catch(() => undefined);
    // 框选多选 + 组内编辑：双击组可选中子对象
    this.canvas.selection = true;
    // fabric checks subTargetCheck on the GROUP object, not the canvas:
    // _searchPossibleTargets only fills subTargets when
    // target.subTargetCheck && target instanceof fabric.Group.
    // Setting it on canvas (old code) left opt.subTargets empty, so
    // double-click group edit silently did nothing for groups made by
    // toGroup() / loaded from JSON (default subTargetCheck=false).
    const enableSubTargets = (obj: any) => {
      if (obj && obj.type === 'group') {
        obj.subTargetCheck = true;
        (obj.getObjects ? obj.getObjects() : []).forEach(enableSubTargets);
      }
    };
    this.canvas.getObjects().forEach(enableSubTargets);
    this.canvas.on('object:added', (opt: any) => enableSubTargets(opt.target));
    this.canvas.on('mouse:dblclick', (opt: any) => {
      const target = opt.target;
      if (target && target.type === 'group') {
        enableSubTargets(target);
        let child = opt.subTargets && opt.subTargets[0];
        if (!child) {
          // Fallback hit-test in case subTargets was not populated
          // (e.g. group restored before object:added hook ran).
          const pointer = this.canvas.getPointer(opt.e);
          const local = fabric.util.transformPoint(
            pointer,
            fabric.util.invertTransform(target.calcTransformMatrix())
          );
          const children = target.getObjects ? target.getObjects() : [];
          for (let i = children.length - 1; i >= 0; i--) {
            const c = children[i];
            if (c.visible !== false && c.containsPoint && c.containsPoint(local)) {
              child = c;
              break;
            }
          }
        }
        if (!child) return;
        // Single dblclick owner: text children belong to
        // GroupTextEditorPlugin (temp-copy editing). Selecting the child
        // here first fired panel/quickBar sync on the child, then the text
        // plugin hid it and selected the temp copy -- two owners, stale
        // snapshots, black flash. Non-text children are selected here.
        if (['i-text', 'text', 'textbox'].includes(child.type)) return;
        child.set({ selectable: true, evented: true });
        (child as any).__groupEdit = target;
        // 组内子对象的控制框依赖包围盒缓存，切换活动对象前必须刷新
        child.setCoords();
        child.dirty = true;
        this.installFx(child);
        this.canvas.setActiveObject(child);
        this.canvas.requestRenderAll();
      }
    });
    // Sync child edits back to group bounds, keep on exit
    const syncGroup = (opt: any) => {
      const child = opt.target;
      const group = child && (child as any).__groupEdit;
      if (!group) return;
      // Stale mark (group was ungrouped/replaced): never sync a detached
      // group, it would rewrite the child's coordinates.
      if (child.group !== group) {
        delete (child as any).__groupEdit;
        return;
      }
      child.setCoords();
      if (typeof group.addWithUpdate === 'function') group.addWithUpdate();
      group.setCoords();
      group.dirty = true;
      this.canvas.requestRenderAll();
    };
    this.canvas.on('object:modified', syncGroup);
    this.canvas.on('object:moving', syncGroup);
    this.canvas.on('object:scaling', syncGroup);
    this.canvas.on('object:rotating', syncGroup);
  }

  // 拆分组
  unGroup() {
    const activeObject = this.canvas.getActiveObject() as fabric.Group;
    if (!activeObject || !isGroup(activeObject)) return;
    const children = activeObject.getObjects();
    // Clear group-edit marks pointing at this group (nested groups keep
    // their own marks), otherwise moving a former child later syncs the
    // detached group and pollutes its coordinates.
    const clearMark = (obj: any) => {
      if (obj.__groupEdit === activeObject) delete obj.__groupEdit;
      if (obj.getObjects) obj.getObjects().forEach(clearMark);
    };
    children.forEach(clearMark);
    activeObject.toActiveSelection();
    // Keep original ids (clipping baseId references) and effect renderers.
    children.forEach((child: any) => {
      child.objectCaching = false;
      child.dirty = true;
    });
    children.forEach((child: any) => this.installFx(child));
    this.canvas.requestRenderAll();
    this.canvas.discardActiveObject().renderAll();
  }

  group() {
    const activeObj = this.canvas.getActiveObject() as fabric.ActiveSelection;
    if (!activeObj || !isActiveSelection(activeObj)) return;
    activeObj.getObjects().forEach((child: any) => delete child.__groupEdit);
    // Do NOT clone the group: cloning rebuilds children via enliven, losing
    // the installed effect renderer (render override is not serializable)
    // and re-enabling cache clipping, so effects vanish after grouping.
    // toGroup() keeps the original child objects, extension and renderers.
    const group = activeObj.toGroup() as fabric.Group;
    (group as any).subTargetCheck = true;
    group.set('id', uuid());
    (group as any).objectCaching = false;
    group.getObjects().forEach((child: any) => {
      child.objectCaching = false;
      child.dirty = true;
    });
    group.getObjects().forEach((child: any) => this.installFx(child));
    (group as any).dirty = true;
    this.canvas.requestRenderAll();
    this.canvas.setActiveObject(group);
    this.canvas.requestRenderAll();
  }

  contextMenu() {
    const activeObject = this.canvas.getActiveObject();

    if (isActiveSelection(activeObject)) {
      return [{ text: '组合', hotkey: 'Ctrl+G', disabled: false, onclick: () => this.group() }];
    }

    if (isGroup(activeObject)) {
      return [
        {
          text: '拆分组合',
          hotkey: 'Ctrl+Shift+G',
          disabled: false,
          onclick: () => this.unGroup(),
        },
      ];
    }
  }
  destroy() {
    console.log('pluginDestroy');
  }
}

export default GroupPlugin;
