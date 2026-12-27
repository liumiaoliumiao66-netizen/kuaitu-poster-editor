/*
 * @Author: 秦少卫
 * @Date: 2023-06-22 16:11:40
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-07-25 16:49:18
 * @Description: 组内文字编辑
 */

import { fabric } from 'fabric';
import { isGroup } from '../utils/utils';
import { v4 as uuid } from 'uuid';
import { pick } from 'lodash-es';
import type { IEditor, IPluginTempl } from '@kuaitu/core';

const cloneJson = (v: any) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// toObject() serialises a gradient/pattern fill to a plain object. Writing
// that plain object back with set('fill', ...) never converts it to a
// fabric.Gradient (only the constructor's _initGradient does), so the next
// render assigns a plain object to ctx.fillStyle, the assignment is ignored
// and the text paints with the default black fill (2026-12-22 group edit).
const reviveFill = (fill: any, fallback?: any) => {
  if (!fill || typeof fill === 'string' || fill.toLive) return fill;
  if (fill.colorStops) return new fabric.Gradient(cloneJson(fill));
  // A serialised pattern's source is a dataURL string; fabric.Pattern loads
  // it async and rendering before the image arrives can throw inside
  // createPattern, which leaves the canvas ctx transformed and compounds
  // into a fan/trail on every following frame (2026-12-22). A plain-object
  // source (canvas element JSON-cloned to {}) throws the same way. Only a
  // live pattern (handled above via toLive) is safe to write back; anything
  // else keeps the child's original fill.
  if (fill.source) return fallback !== undefined ? fallback : fill;
  return fill;
};

class GroupTextEditorPlugin implements IPluginTempl {
  static pluginName = 'GroupTextEditorPlugin';
  isDown = false;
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
        obj.dirty = true;
        this.canvas.requestRenderAll();
      })
      .catch(() => undefined);
  }
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    // Preload so the temp copy gets its effect renderer synchronously on
    // dblclick instead of flashing as a plain black silhouette.
    import('../../../src/components/effects/engine.js')
      .then((m: any) => {
        this.engineMod = m;
      })
      .catch(() => undefined);
    this._init();
  }

  private onMouseDown = (opt: any) => {
    this.isDown = true;
    // 重置选中controls
    if (
      opt.target &&
      opt.target.id !== 'workspace' &&
      opt.target.selectable !== false &&
      !opt.target.lockMovementX &&
      !opt.target.lockMovementY &&
      !opt.target.lockRotation &&
      !opt.target.lockScalingX &&
      !opt.target.lockScalingY
    ) {
      opt.target.hasControls = true;
    }
  };
  private onMouseUp = () => {
    this.isDown = false;
  };
  private onDblClick = (opt: any) => {
    if (isGroup(opt.target)) {
      const selectedObject = this._getGroupObj(opt) as fabric.IText;
      if (!selectedObject) return;
      selectedObject.selectable = true;
      selectedObject.evented = true;
      if (this.isText(selectedObject)) {
        // 由于组内的元素，双击以后会导致controls偏移，因此隐藏他
        // (only the text temp-copy path; hiding controls for a plain
        // material child left it selected with no handles to edit with)
        if (selectedObject.hasControls) {
          selectedObject.hasControls = false;
        }
        this._bedingTextEditingEvent(selectedObject, opt.target);
        return;
      }
      this.canvas.setActiveObject(selectedObject);
      this.canvas.renderAll();
    }
  };

  // 组内文本输入
  _init() {
    this.canvas.on('mouse:down', this.onMouseDown);
    this.canvas.on('mouse:up', this.onMouseUp);
    this.canvas.on('mouse:dblclick', this.onDblClick);
  }

  _getGroupObj(opt: fabric.IEvent<MouseEvent>) {
    const pointer = this.canvas.getPointer(opt.e, true);
    if (!isGroup(opt.target)) return false;
    const clickObj = this.canvas._searchPossibleTargets(opt.target._objects, pointer);
    return clickObj;
  }

  // 通过组合重新组装来编辑文字，可能会耗性能。
  _bedingTextEditingEvent(textObject: fabric.IText, groupObj: fabric.Group) {
    // A second double-click while the temp copy is already editing must not
    // spawn another temp copy over the hidden original.
    if ((textObject as any).__groupTextTemp) return;
    const textObjectJSON = textObject.toObject(['extension', 'id']);
    // toObject serialises clipPath/path to plain objects. Feeding those to
    // the Textbox constructor leaves tempText.clipPath as a plain object,
    // and fabric's render then throws (clipPath.shouldCache is not a
    // function) after transforming the live ctx -- every following frame
    // compounds that transform into a checkerboard fan (2026-12-22).
    // Strip them from the JSON and reattach the live references instead.
    const liveClipPath = (textObject as any).clipPath;
    const livePath = (textObject as any).path;
    delete textObjectJSON.clipPath;
    delete textObjectJSON.path;

    const groupMatrix: number[] = groupObj.calcTransformMatrix();
    const decomposed = fabric.util.qrDecompose(groupMatrix);
    const groupScale = Math.sqrt(Math.abs(decomposed.scaleX * decomposed.scaleY)) || 1;

    const a: number = groupMatrix[0];
    const b: number = groupMatrix[1];
    const c: number = groupMatrix[2];
    const d: number = groupMatrix[3];
    const e: number = groupMatrix[4];
    const f: number = groupMatrix[5];

    const newX = a * (textObject.left ?? 0) + c * (textObject.top ?? 0) + e;
    const newY = b * (textObject.left ?? 0) + d * (textObject.top ?? 0) + f;

    const tempText = new (textObject.constructor as typeof fabric.IText)(textObject.text ?? '', {
      ...textObjectJSON,
      // The temp copy must carry the effect stack: without extension it
      // renders fill only, so a black-fill title whose gold stroke/shadow
      // live in the stack turned into a plain black silhouette on
      // double-click (2026-12-22). Deep-clone so panel edits on the temp
      // copy can be written back explicitly on exit.
      extension: {
        ...cloneJson((textObject as any).extension),
        // Transient marker: autosave/history/getJson must never persist
        // the temp copy or the hidden original it stands in for.
        __tempGroupText: true,
        __tempForId: (textObject as any).id,
      },
      scaleX: textObjectJSON.scaleX * decomposed.scaleX,
      scaleY: textObjectJSON.scaleY * decomposed.scaleY,
      angle: (textObject.angle ?? 0) + decomposed.angle,
      textAlign: textObject.textAlign,
      left: newX,
      top: newY,
      styles: cloneJson(textObject.styles),
    });
    // Belt and braces with the marker: fabric canvas serialisation skips
    // excludeFromExport objects entirely.
    (tempText as any).excludeFromExport = true;
    if (liveClipPath) (tempText as any).clipPath = liveClipPath;
    if (livePath) (tempText as any).path = livePath;
    tempText.id = uuid();
    (textObject as any).__groupTextTemp = tempText;
    // Serialisable marker so a snapshot taken mid-edit can be sanitised
    // back (unhide this child) even though the temp copy itself is
    // excluded from serialisation.
    (textObject as any).extension = {
      ...((textObject as any).extension || {}),
      __hiddenForTemp: true,
    };
    textObject.visible = false;
    groupObj.addWithUpdate();
    tempText.visible = true;
    tempText.selectable = true;
    tempText.hasControls = false;
    tempText.editable = true;
    this.canvas.add(tempText);
    this.installFx(tempText);
    this.canvas.setActiveObject(tempText);
    tempText.enterEditing();
    tempText.selectAll();

    let exited = false;
    // If the temp copy is removed without editing:exited (clear canvas,
    // undo load, delete key), the real child would stay hidden forever.
    const onTempRemoved = (opt: any) => {
      if (opt?.target !== tempText || exited) return;
      this.canvas.off('object:removed', onTempRemoved);
      textObject.visible = true;
      if ((textObject as any).extension) delete (textObject as any).extension.__hiddenForTemp;
      delete (textObject as any).__groupTextTemp;
      if (this.canvas.getObjects().includes(groupObj as any)) groupObj.addWithUpdate();
      this.canvas.requestRenderAll();
    };
    this.canvas.on('object:removed', onTempRemoved);
    const onEditingExited = () => {
      exited = true;
      tempText.off('editing:exited', onEditingExited);
      this.canvas.off('object:removed', onTempRemoved);
      const attrs = tempText.toObject();
      const picked = pick(attrs, [
        'fontSize',
        'fontStyle',
        'fontWeight',
        'fontFamily',
        'lineHeight',
        'charSpacing',
        'textAlign',
        'backgroundColor',
        'underline',
        'linethrough',
        'overline',
      ]) as any;
      // Fill must go back as a live fabric.Gradient/Pattern, never as the
      // plain serialised object (see reviveFill: plain object = black fill
      // on the next cache rebuild).
      picked.fill = reviveFill(tempText.fill, textObject.fill);
      picked.stroke = reviveFill(tempText.stroke, textObject.stroke);
      picked.strokeWidth = tempText.strokeWidth;
      picked.styles = cloneJson(tempText.styles);
      textObject.set({
        ...picked,
        text: tempText.text,
        visible: true,
      });
      // Write panel edits made on the temp copy (effect stack, fill
      // opacity, mask, filters) back to the real child. fxBaseScale was
      // captured in child-scale units, while the temp copy renders at
      // child x group scale: keep the child's own baseline so effect
      // sizes do not jump after exit.
      const tempExt = cloneJson((tempText as any).extension);
      if (tempExt) {
        delete tempExt.__tempGroupText;
        delete tempExt.__tempForId;
        const childExt = (textObject as any).extension || {};
        if (childExt.fxBaseScale) tempExt.fxBaseScale = childExt.fxBaseScale;
        else if (tempExt.fxBaseScale) tempExt.fxBaseScale = tempExt.fxBaseScale / groupScale;
        (textObject as any).extension = tempExt;
      }
      if ((textObject as any).extension) {
        delete (textObject as any).extension.__hiddenForTemp;
      }
      (textObject as any).__fxCache = null;
      textObject.dirty = true;
      delete (textObject as any).__groupTextTemp;
      const groupOnCanvas = this.canvas.getObjects().includes(groupObj as any);
      if (groupOnCanvas) groupObj.addWithUpdate();
      tempText.visible = false;
      this.canvas.remove(tempText);
      if (!groupOnCanvas) {
        // Group was deleted/cleared mid-edit: writing back is done above,
        // but selecting a detached child would resurrect it in panels.
        this.canvas.requestRenderAll();
        return;
      }
      // Stay on the edited child (group-edit), not back on the whole group.
      textObject.selectable = true;
      textObject.evented = true;
      textObject.hasControls = true;
      (textObject as any).__groupEdit = groupObj;
      textObject.setCoords();
      this.installFx(textObject);
      this.canvas.setActiveObject(textObject);
      this.canvas.requestRenderAll();
      // Enter history explicitly: relying on object:removed of the temp
      // copy alone missed exits where that snapshot was suppressed as
      // transient, so the text edit could not be undone. History
      // de-duplicates if both fire for the same final state.
      const editorAny: any = this.editor as any;
      if (typeof editorAny.saveState === 'function') editorAny.saveState();
    };
    tempText.on('editing:exited', onEditingExited);
  }

  isText(obj: fabric.Object) {
    return obj.type && ['i-text', 'text', 'textbox'].includes(obj.type);
  }

  destroy() {
    this.canvas.off('mouse:down', this.onMouseDown);
    this.canvas.off('mouse:up', this.onMouseUp);
    this.canvas.off('mouse:dblclick', this.onDblClick);
    console.log('pluginDestroy');
  }
}

export default GroupTextEditorPlugin;
