import { fabric } from 'fabric';
import type { IEditor } from '@kuaitu/core';
import {
  capsForKind,
  convertTargetKind,
  resolveElementKind,
  setElementKind,
} from '../../../src/components/effects/elementType.js';
import { TITLE_PRESET_VERSION } from '../../../src/components/effects/titlePresetVersion.js';
import { stampTitleTemplate } from '../../../src/components/effects/titleTemplate.js';

// Smart right-click save: text/title -> title preset, small image -> material,
// multiple objects -> template (本地用户 2026-12-21).
class SavePresetPlugin {
  static pluginName = 'SavePresetPlugin';
  canvas: fabric.Canvas;
  editor: IEditor;
  constructor(canvas: fabric.Canvas, editor: IEditor) {
    this.canvas = canvas;
    this.editor = editor;
  }
  // Naming goes through the editor Modal (home/index.vue) instead of
  // window.prompt; cancel/empty resolves null/'' and aborts, same as
  // the old prompt semantics. No listener -> abort, never prompt.
  askSaveName(kind: string): Promise<string | null> {
    const title =
      kind === 'templs' ? '保存为模板' : kind === 'materials' ? '保存为素材' : '保存为标题预设';
    const defaultName =
      kind === 'templs' ? '我的模板' : kind === 'materials' ? '我的素材' : '我的标题预设';
    return new Promise((resolve) => {
      const detail: any = { title, defaultName, resolve, handled: false };
      window.dispatchEvent(new CustomEvent('kuaitu:save-preset-name-request', { detail }));
      if (!detail.handled) resolve(null);
    });
  }
  reportSaveResult(ok: boolean, message: string) {
    const detail: any = { ok, message, handled: false };
    window.dispatchEvent(new CustomEvent('kuaitu:save-preset-result', { detail }));
    if (!detail.handled) window.alert(message);
  }
  async save(kind: string, objects: fabric.Object[]) {
    const name = await this.askSaveName(kind);
    if (!name) return;
    const keys = this.editor.getExtensionKey ? this.editor.getExtensionKey() : ['id', 'extension'];
    const json =
      kind === 'templs'
        ? this.canvas.toJSON(keys)
        : { version: '5.3.0', objects: objects.map((o) => o.toObject(keys)) };
    // 功能控件（分割杆/倾斜红点/占位框）不进模板 JSON、不进缩略图：
    // 它们是操作按钮不是素材（本地用户 2026-12-23 红点被导出）。
    const isControl = (o: any) =>
      o._collageControl ||
      /^(divider|skew)-/.test(o.id || '') ||
      (String(o.id || '').startsWith('frame-') &&
        typeof o.getSrc === 'function' &&
        (o.getSrc() || '').startsWith('data:image/svg'));
    if (json && Array.isArray(json.objects)) {
      json.objects = json.objects.filter((o: any) => !/^(divider|skew)-/.test(o.id || ''));
    }
    const guides = this.canvas.getObjects().filter(isControl);
    const savedVisible = guides.map((o: any) => o.visible);
    guides.forEach((o: any) => o.set('visible', false));
    let img: string;
    try {
      img = this.canvas.toDataURL({ format: 'png', multiplier: 0.25 });
    } finally {
      guides.forEach((o: any, i: number) => o.set('visible', savedVisible[i]));
      this.canvas.requestRenderAll();
    }
    const body: any = { name, json, img };
    if (kind === 'font-styles') body.version = TITLE_PRESET_VERSION;
    try {
      const r = await fetch(
        ((import.meta as any).env?.APP_APIHOST || 'http://localhost:1337') + '/api/' + kind,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      );
      if (r.ok) window.dispatchEvent(new CustomEvent('kuaitu-preset-saved', { detail: kind }));
      this.reportSaveResult(r.ok, r.ok ? '已保存到左侧列表' : '保存失败：本地库未支持保存接口');
    } catch (e) {
      this.reportSaveResult(false, '保存失败：本地库未运行');
    }
  }
  contextMenu() {
    const objs = this.canvas.getActiveObjects().filter((o) => o.id !== 'workspace');
    if (!objs.length) return;
    const items: { text: string; disabled: boolean; onclick: () => void }[] = [];
    const kind = objs.length === 1 ? resolveElementKind(objs[0]) : null;
    if (objs.length > 1 || objs[0].type === 'activeSelection') {
      items.push({ text: '保存为模板', disabled: false, onclick: () => this.save('templs', objs) });
    } else if (kind === 'text' || kind === 'title') {
      items.push({
        text: '保存为标题预设',
        disabled: false,
        onclick: () => this.save('font-styles', objs),
      });
      items.push({
        text: '保存为标题模板',
        disabled: false,
        onclick: () => {
          if (!stampTitleTemplate(objs[0])) {
            this.reportSaveResult(false, '标题为空，无法保存为标题模板');
            return;
          }
          this.canvas.fire('selection:updated', { selected: objs } as any);
          this.canvas.requestRenderAll();
          if (typeof (this.editor as any).saveState === 'function') {
            (this.editor as any).saveState();
          }
          this.save('font-styles', objs);
        },
      });
    } else if (objs[0].type === 'group') {
      items.push({ text: '保存为模板', disabled: false, onclick: () => this.save('templs', objs) });
    } else if (kind === 'material') {
      items.push({
        text: '保存为素材',
        disabled: false,
        onclick: () => this.save('materials', objs),
      });
    } else if (objs[0].type === 'image') {
      const small = (objs[0].width || 0) * (objs[0].scaleX || 1) < 500;
      items.push({
        text: small ? '保存为素材' : '保存为模板',
        disabled: false,
        onclick: () => this.save(small ? 'materials' : 'templs', objs),
      });
    } else {
      items.push({
        text: '保存为素材',
        disabled: false,
        onclick: () => this.save('materials', objs),
      });
    }
    if (objs.length === 1) {
      const target = convertTargetKind(objs[0]);
      if (target) {
        items.push({
          text: target === 'material' ? '设为素材' : '设为图片',
          disabled: false,
          onclick: () => {
            if (!setElementKind(objs[0], target)) return;
            // Panels/quick bar sync off selection events; refire so the
            // new kind's controls replace the old ones immediately.
            this.canvas.fire('selection:updated', { selected: [objs[0]] } as any);
            this.canvas.requestRenderAll();
            if (typeof (this.editor as any).saveState === 'function') {
              (this.editor as any).saveState();
            }
          },
        });
      }
    }
    items.push({
      text: '下载素材',
      disabled: false,
      onclick: () => {
        import('../../../src/components/downloadMaterial.js')
          .then((m: any) => m.downloadMaterial(this.canvas, objs))
          .catch(() => undefined);
      },
    });
    if (objs.length === 1) {
      const o: any = objs[0];
      if (o.extension && o.extension.clipping) {
        items.push({
          text: '释放剪贴蒙版',
          disabled: false,
          onclick: () => {
            const base: any = this.canvas
              .getObjects()
              .find((x: any) => x.id === o.extension.clipping.baseId);
            import('../../../src/components/effects/engine.js')
              .then((m: any) => m.restoreClippingBase(base))
              .catch(() => undefined);
            o.clipPath = undefined;
            o.dirty = true;
            delete o.extension.clipping;
            this.canvas.requestRenderAll();
          },
        });
      } else if (capsForKind(resolveElementKind(o))?.clip) {
        items.push({
          text: '创建剪贴蒙版',
          disabled: false,
          onclick: () => {
            const all = this.canvas.getObjects().filter((x: any) => x.id !== 'workspace');
            const below: any = all[all.indexOf(o) - 1];
            if (!below) {
              this.reportSaveResult(false, '下层没有图层，无法创建剪贴蒙版');
              return;
            }
            below.clone(
              (c: any) => {
                import('../../../src/components/effects/engine.js')
                  .then((m: any) => {
                    o.clipPath = m.cleanClipClone(c);
                    m.suppressClippingBase(below);
                    o.dirty = true;
                    this.canvas.requestRenderAll();
                  })
                  .catch(() => undefined);
                o.extension = o.extension || {};
                o.extension.clipping = { baseId: below.id };
                this.canvas.requestRenderAll();
              },
              this.editor.getExtensionKey ? this.editor.getExtensionKey() : ['id', 'extension']
            );
          },
        });
      }
    }
    if (objs.length === 1) {
      const load = () => import('../../../src/components/effects/layerStyle.js') as any;
      items.push({
        text: '复制图层样式',
        disabled: false,
        onclick: () => load().then((m: any) => m.copyStyle(objs[0])),
      });
      if (capsForKind(resolveElementKind(objs[0]))?.userPresets) {
        items.push({
          text: '粘贴图层样式',
          disabled: false,
          onclick: () =>
            load().then((m: any) => {
              if (m.pasteStyle(objs[0])) this.canvas.requestRenderAll();
            }),
        });
      }
      items.push({
        text: '清除图层样式',
        disabled: false,
        onclick: () =>
          load().then((m: any) => {
            m.clearStyle(objs[0]);
            this.canvas.requestRenderAll();
          }),
      });
    }
    return items;
  }
  destroy() {
    console.log('pluginDestroy');
  }
}
export default SavePresetPlugin;
