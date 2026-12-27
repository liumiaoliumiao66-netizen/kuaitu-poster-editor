/*
 * @Author: 秦少卫
 * @Date: 2023-06-20 12:38:37
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-07 11:25:05
 * @Description: 复制插件
 */

import { fabric } from 'fabric';
import { v4 as uuid } from 'uuid';
import { getImgStr } from '../utils/utils';
import type { IEditor, IPluginTempl } from '@kuaitu/core';
import { stampElementKind } from '../../../src/components/effects/elementType.js';

type IPlugin = Pick<CopyPlugin, 'clone'>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

class CopyPlugin implements IPluginTempl {
  static pluginName = 'CopyPlugin';
  static apis = ['clone'];
  hotkeys: string[] = ['ctrl+v', 'ctrl+c'];
  private cache: null | fabric.ActiveSelection | fabric.Object = null;
  // True while the most recent copy action was an internal canvas copy.
  // Replaces the old clipboard-clearing write on Ctrl+C, which
  // wiped the user's system clipboard. Cleared on window blur (user may
  // copy externally in another app) and on copy/cut from an editable
  // field in this window, so external paste still wins in those cases.
  private internalCopy = false;
  private engineMod: any = null;
  private pasteHandler = (e: any) => this.pasteListener(e);
  private blurHandler = () => {
    this.internalCopy = false;
  };
  private copyCutHandler = (e: any) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) {
      this.internalCopy = false;
    }
  };
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    this.initPaste();
    // Preload effect engine so clones get their renderer installed
    // synchronously (same pattern as GroupPlugin).
    import('../../../src/components/effects/engine.js')
      .then((m: any) => {
        this.engineMod = m;
      })
      .catch(() => undefined);
  }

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

  // Single clone path for quickBar copy, layer duplicate, right-click
  // copy and Ctrl+V: fabric copies `extension` by reference, so every
  // cloned node needs a fresh id, a deep-copied extension (effect
  // stack) and its effect renderer reinstalled, otherwise editing the
  // copy rewrites the original and effects render plain.
  private fixClone(root: any) {
    const idMap = new Map<string, string>();
    const walk = (obj: any) => {
      const oldId = obj.id;
      obj.id = uuid();
      if (oldId) idMap.set(oldId, obj.id);
      delete obj.__groupEdit;
      if (obj.extension) {
        try {
          obj.extension = JSON.parse(JSON.stringify(obj.extension));
        } catch (e) {
          obj.extension = { ...obj.extension };
        }
        this.installFx(obj);
      }
      if (obj.getObjects) obj.getObjects().forEach(walk);
    };
    walk(root);
    // Remap clipping base references that point inside the cloned tree;
    // a base outside the tree keeps pointing at the original object
    // (same as the old layer duplicate behaviour).
    const remap = (obj: any) => {
      const clip = obj.extension && obj.extension.clipping;
      if (clip && clip.baseId && idMap.has(clip.baseId)) {
        clip.baseId = idMap.get(clip.baseId);
      }
      if (obj.getObjects) obj.getObjects().forEach(remap);
    };
    remap(root);
  }

  // 多选对象复制
  _copyActiveSelection(activeObject: fabric.Object, grid = 10) {
    const canvas = this.canvas;
    const keys = this.editor.getExtensionKey();
    activeObject?.clone((cloned: fabric.Object) => {
      // 再次进行克隆，处理选择多个对象的情况
      cloned.clone((clonedObj: fabric.ActiveSelection) => {
        canvas.discardActiveObject();
        if (clonedObj.left === undefined || clonedObj.top === undefined) return;
        // 将克隆的画布重新赋值
        clonedObj.canvas = canvas;
        // 设置位置信息
        clonedObj.set({
          left: clonedObj.left + grid,
          top: clonedObj.top + grid,
          evented: true,
          id: uuid(),
        });
        clonedObj.forEachObject((obj: fabric.Object) => {
          this.fixClone(obj);
          canvas.add(obj);
        });
        // 解决不可选择问题
        clonedObj.setCoords();
        canvas.setActiveObject(clonedObj);
        canvas.requestRenderAll();
      });
    }, keys);
  }

  // 单个对象复制
  _copyObject(activeObject: fabric.Object, grid = 10) {
    const canvas = this.canvas;
    const keys = this.editor.getExtensionKey();
    activeObject?.clone((cloned: fabric.Object) => {
      if (cloned.left === undefined || cloned.top === undefined) return;
      canvas.discardActiveObject();
      this.fixClone(cloned);
      // 设置位置信息
      cloned.set({
        left: cloned.left + grid,
        top: cloned.top + grid,
        evented: true,
      });
      canvas.add(cloned);
      canvas.setActiveObject(cloned);
      canvas.requestRenderAll();
    }, keys);
  }

  // 复制元素
  clone(paramsActiveObeject?: fabric.ActiveSelection | fabric.Object, offset = 10) {
    const activeObject = paramsActiveObeject || this.canvas.getActiveObject();
    if (!activeObject) return;
    if (activeObject?.type === 'activeSelection') {
      this._copyActiveSelection(activeObject, offset);
    } else {
      this._copyObject(activeObject, offset);
    }
  }

  // 快捷键扩展回调
  hotkeyEvent(eventName: string, e: KeyboardEvent) {
    if (eventName === 'ctrl+c' && e.type === 'keydown') {
      const activeObject = this.canvas.getActiveObject();
      this.cache = activeObject || null;
      this.internalCopy = !!activeObject;
    }
    if (eventName === 'ctrl+v' && e.type === 'keydown') {
      // 确保clone元素操作的执行晚于pasteListener
      setTimeout(() => {
        if (this.cache) {
          this.clone(this.cache);
        }
      }, 0);
    }
  }

  contextMenu() {
    const activeObject = this.canvas.getActiveObject();
    if (activeObject) {
      return [{ text: '复制', hotkey: 'Ctrl+C', disabled: false, onclick: () => this.clone() }];
    }
  }

  destroy() {
    window.removeEventListener('paste', this.pasteHandler);
    window.removeEventListener('blur', this.blurHandler);
    document.removeEventListener('copy', this.copyCutHandler, true);
    document.removeEventListener('cut', this.copyCutHandler, true);
    this.cache = null;
    this.internalCopy = false;
  }

  initPaste() {
    window.addEventListener('paste', this.pasteHandler);
    window.addEventListener('blur', this.blurHandler);
    document.addEventListener('copy', this.copyCutHandler, true);
    document.addEventListener('cut', this.copyCutHandler, true);
  }

  async pasteListener(event: any) {
    const canvas = this.canvas;
    if (document.activeElement === document.body) {
      event.preventDefault(); // 阻止默认粘贴行为
    } else {
      return;
    }
    // Internal canvas copy is the most recent copy action: keep the
    // cache for the Ctrl+V hotkey clone and ignore whatever older
    // content the system clipboard still holds.
    if (this.internalCopy && this.cache) return;

    const items = (event.clipboardData || event.originalEvent.clipboardData).items;
    const fileAccept = '.pdf,.psd,.cdr,.ai,.svg,.jpg,.jpeg,.png,.webp,.json';
    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (!file) continue;
        const curFileSuffix: string | undefined = file.name.split('.').pop();
        if (!fileAccept.split(',').includes(`.${curFileSuffix}`)) continue;
        if (curFileSuffix === 'svg') {
          const svgFile = await getImgStr(file);
          if (!svgFile) throw new Error('file is undefined');
          fabric.loadSVGFromURL(svgFile as string, (objects, options) => {
            const item = fabric.util.groupSVGElements(objects, {
              ...options,
              name: 'defaultSVG',
              id: uuid(),
            });
            stampElementKind(item, 'material');
            canvas.add(item).centerObject(item).renderAll();
          });
        }
        // if (curFileSuffix === 'json') {
        //   const dataText = await getImageText(file);
        //   const template = JSON.parse(dataText);
        //   addTemplate(template);
        // }
        if (item.type.indexOf('image/') === 0) {
          // 这是一个图片文件
          const imageUrl = URL.createObjectURL(file);
          const imgEl = document.createElement('img');
          imgEl.src = imageUrl;
          // 插入页面
          document.body.appendChild(imgEl);
          imgEl.onload = () => {
            // 创建图片对象
            const imgInstance = new fabric.Image(imgEl, {
              id: uuid(),
              name: '图片1',
              left: 100,
              top: 100,
            });
            // 设置缩放
            stampElementKind(imgInstance, 'image');
            canvas.add(imgInstance);
            canvas.setActiveObject(imgInstance);
            canvas.renderAll();
            // 删除页面中的图片元素
            imgEl.remove();
            URL.revokeObjectURL(imageUrl);
          };
        }
      } else if (item.kind === 'string' && item.type.indexOf('text/plain') === 0) {
        // 文本数据
        item.getAsString((text: any) => {
          // 插入到文本框
          const activeObject = canvas.getActiveObject() as fabric.Textbox;
          // 如果是激活的文字把复制的内容插入到对应光标位置
          if (
            activeObject &&
            (activeObject.type === 'textbox' || activeObject.type === 'i-text') &&
            activeObject.text
          ) {
            const cursorPosition = activeObject.selectionStart;
            const textBeforeCursorPosition = activeObject.text.substring(0, cursorPosition);
            const textAfterCursorPosition = activeObject.text.substring(cursorPosition as number);

            // 更新文本对象的文本
            activeObject.set('text', textBeforeCursorPosition + text + textAfterCursorPosition);

            // 重新设置光标的位置
            activeObject.selectionStart = cursorPosition + text.length;
            activeObject.selectionEnd = cursorPosition + text.length;

            // 重新渲染画布展示更新后的文本
            activeObject.dirty = true;
            canvas.renderAll();
          } else {
            const fabricText = new fabric.IText(text, {
              left: 100,
              top: 100,
              fontSize: 80,
              id: uuid(),
            });
            stampElementKind(fabricText, 'text');
            canvas.add(fabricText);
            canvas.setActiveObject(fabricText);
          }
        });
      }
    }
    // 复制浏览器外的元素时，清空暂存的画布内粘贴元素
    if (items.length) this.cache = null;
  }
}

export default CopyPlugin;
