/*
 * @Author: 秦少卫
 * @Date: 2023-06-20 12:57:35
 * @LastEditors: bigFace2019 599069310@qq.com
 * @LastEditTime: 2024-11-03 20:38:33
 * @Description: 删除快捷键
 */

import { fabric } from 'fabric';
import type { IEditor, IPluginTempl } from '@kuaitu/core';

type IPlugin = Pick<DeleteHotKeyPlugin, 'del'>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

class DeleteHotKeyPlugin implements IPluginTempl {
  static pluginName = 'DeleteHotKeyPlugin';
  static apis = ['del'];
  hotkeys: string[] = ['backspace', 'delete'];
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {}

  // 快捷键扩展回调
  hotkeyEvent(eventName: string, e: KeyboardEvent) {
    if (e.type === 'keydown' && (eventName === 'backspace' || eventName === 'delete')) {
      this.del();
    }
  }

  del() {
    const { canvas } = this;
    const activeObject = canvas.getActiveObjects();
    if (activeObject && activeObject.length) {
      let changed = false;
      activeObject.forEach((item: any) => {
        if (/^frame-\d+$/.test(item.id || '')) {
          // 图框：删框内图片回空占位，图框保留（本地用户 2026-12-23）；
          // runtime 经 editor 回调解耦，占位框返回 false 无操作
          const delFrame = (this.editor as any).__kuaituDeleteFrameImage;
          if (delFrame && delFrame(item)) changed = true;
        } else if (!/^(divider|skew)-/.test(item.id || '')) {
          canvas.remove(item);
          changed = true;
        }
      });
      if (changed) {
        canvas.requestRenderAll();
        canvas.discardActiveObject();
      }
    }
  }

  contextMenu() {
    const activeObject = this.canvas.getActiveObject();
    if (activeObject) {
      return [null, { text: '删除', hotkey: 'Delete', disabled: false, onclick: () => this.del() }];
    }
  }

  destroy() {
    console.log('pluginDestroy');
  }
}

export default DeleteHotKeyPlugin;
