/*
 * @Author: 秦少卫
 * @Date: 2023-06-20 12:52:09
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-07-25 17:40:14
 * @Description: 内部插件
 */
import { v4 as uuid } from 'uuid';
import { selectFiles, clipboardText, downFile } from './utils/utils';
import {
  bytesToDataUrl,
  encodeJpegHighest,
  encodePngHighest,
  searchTargetQualityAsync,
} from './imageEncode';
import { saveExportBytes, ExportTarget } from './exportFile';
import { fabric } from 'fabric';
import type { IEditor, IPluginTempl } from '@kuaitu/core';
import { SelectEvent, SelectMode } from './eventType';
// Effect-stack export padding lives in one place (engine.js) so the exported
// bitmap is never smaller than what the engine paints.
import {
  cleanClipClone,
  fxPadFor,
  installEffectRenderer,
  sanitizeCanvasJson,
  suppressClippingBase,
  syncClippingMask,
} from '../../src/components/effects/engine.js';

// --- Export helpers (pure, offline-tested) ---

// Collage placeholder recognition must match runtime.js isPlaceholderSrc:
// only our own generated placeholder (marker comment, or legacy fixed
// caption+colour, or still-loading empty src) is hidden on export. A real
// SVG the user filled into a frame has no marker and must export.
export function isPlaceholderForExport(item: any): boolean {
  const id = item?.id || '';
  if (!id.startsWith('frame-')) return false;
  const src = typeof item.getSrc === 'function' ? item.getSrc() || '' : item.src || '';
  if (!src) return !!item._phKey;
  if (!src.startsWith('data:image/svg')) return false;
  if (src.includes('kuaitu-collage-placeholder')) return true;
  try {
    const decoded = decodeURIComponent(src);
    return decoded.includes('拖图片到这里') && decoded.includes('#3a3f4a');
  } catch (e) {
    void e;
    return false;
  }
}

export function isExportControl(item: any, guideLineClass?: any): boolean {
  if (!item) return false;
  const id = item.id || '';
  const isGuide =
    (guideLineClass && item instanceof guideLineClass) ||
    String(item.type || '').toLowerCase() === 'guideline';
  return !!(
    isGuide ||
    item._collageControl ||
    /^(divider|skew)-/.test(id) ||
    item.__groupTextTemp ||
    item.extension?.__tempGroupText ||
    isPlaceholderForExport(item)
  );
}

// Recursively collect export-hidden objects (group children included).
// Release a temporary export bitmap's backing store immediately instead
// of waiting for GC (phase1 Q10 small reclaim). Only call on canvases the
// caller created and no longer references; idempotent.
export function releaseCanvas(el: HTMLCanvasElement | null | undefined) {
  if (el && el.width) {
    el.width = 0;
    el.height = 0;
  }
}

export function collectExportGuides(objects: any[], guideLineClass?: any): any[] {
  const out: any[] = [];
  const seen = new Set<any>();
  const walk = (objs: any[]) => {
    (objs || []).forEach((o: any) => {
      if (!o || seen.has(o)) return;
      seen.add(o);
      if (isExportControl(o, guideLineClass)) out.push(o);
      if (typeof o.getObjects === 'function') walk(o.getObjects());
    });
  };
  walk(objects);
  return out;
}

// Supersample multiplier + target size. When the 4096/16.7MP cap cuts the
// multiplier below the requested scale, the target shrinks to what was
// actually rendered -- never drawImage-upscale a capped bitmap back up to
// the nominal size (blurry "3x" with no hint).
export function cappedExportPlan(optionW: number, optionH: number, scale: number) {
  let mult = Math.max(scale, Math.min(scale * 2, 4));
  mult = Math.min(mult, 4096 / Math.max(optionW, optionH));
  mult = Math.min(mult, Math.sqrt(16777216 / (optionW * optionH)));
  const capped = mult < scale;
  const effScale = Math.min(scale, mult);
  return {
    mult,
    capped,
    targetW: Math.max(1, Math.round(optionW * effScale)),
    targetH: Math.max(1, Math.round(optionH * effScale)),
  };
}

// Target-KB quality search on one bitmap. Lowest quality still over target
// returns the LOWEST quality flagged overTarget (the old best=render(1)
// initial value returned the highest quality in exactly that case).
export function searchTargetQuality(
  render: (q: number) => { sizeKB: number; quality: number },
  targetKB: number
) {
  const top = render(1);
  if (top.sizeKB <= targetKB) return { ...top, overTarget: false };
  let lo = 0.05;
  let hi = 1;
  let best: any = render(lo);
  if (best.sizeKB > targetKB) return { ...best, overTarget: true };
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    const cur = render(mid);
    if (cur.sizeKB > targetKB) hi = mid;
    else {
      lo = mid;
      best = cur;
    }
  }
  return { ...best, overTarget: false };
}

type IPlugin = Pick<
  ServersPlugin,
  | 'insert'
  | 'loadJSON'
  | 'getJson'
  | 'dragAddItem'
  | 'clipboard'
  | 'clipboardBase64'
  | 'saveJson'
  | 'saveSvg'
  | 'saveImg'
  | 'previewImg'
  | 'saveJpg'
  | 'previewJpg'
  | 'clear'
  | 'preview'
  | 'getSelectMode'
  | 'getExtensionKey'
>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

function transformText(objects: any) {
  if (!objects) return;
  objects.forEach((item: any) => {
    if (item.objects) {
      transformText(item.objects);
    } else {
      item.type === 'text' && (item.type = 'textbox');
    }
  });
}

// 模板自适应当前画布：画布大小以用户设置为准，模板内容等比缩放居中填入，不改变画布大小
function adaptTemplateToCanvas(temp: any, canvasW: number, canvasH: number) {
  if (!temp.objects || !canvasW || !canvasH) return;
  const ws = temp.objects.find((item: any) => item.id === 'workspace');
  if (!ws || !ws.width || !ws.height) return;
  // Template workspace may itself be scaled; its rendered size is what the
  // content was laid out against.
  const wsW = ws.width * (ws.scaleX || 1);
  const wsH = ws.height * (ws.scaleY || 1);
  if (!Number.isFinite(wsW) || !Number.isFinite(wsH) || wsW <= 0 || wsH <= 0) return;
  const scale = Math.min(canvasW / wsW, canvasH / wsH);
  const offsetX = (canvasW - wsW * scale) / 2;
  const offsetY = (canvasH - wsH * scale) / 2;
  const scaleClip = (clip: any) => {
    if (!clip) return;
    if (clip.absolutePositioned) {
      clip.left = (clip.left || 0) * scale + offsetX;
      clip.top = (clip.top || 0) * scale + offsetY;
      clip.scaleX = (clip.scaleX || 1) * scale;
      clip.scaleY = (clip.scaleY || 1) * scale;
    }
    scaleClip(clip.clipPath);
  };
  const scaleObject = (item: any) => {
    item.left = (item.left || 0) * scale + offsetX;
    item.top = (item.top || 0) * scale + offsetY;
    item.scaleX = (item.scaleX || 1) * scale;
    item.scaleY = (item.scaleY || 1) * scale;
    ['frameLeft', 'frameWidth'].forEach((key) => {
      if (typeof item[key] === 'number')
        item[key] = item[key] * scale + (key === 'frameLeft' ? offsetX : 0);
    });
    ['frameTop', 'frameHeight'].forEach((key) => {
      if (typeof item[key] === 'number')
        item[key] = item[key] * scale + (key === 'frameTop' ? offsetY : 0);
    });
    if (item.shadow) {
      item.shadow.blur = (item.shadow.blur || 0) * scale;
      item.shadow.offsetX = (item.shadow.offsetX || 0) * scale;
      item.shadow.offsetY = (item.shadow.offsetY || 0) * scale;
    }
    scaleClip(item.clipPath);
    // Do NOT recurse into group children: child left/top are group-local
    // and the group's own scaleX/scaleY already scales them (and their
    // offsets) when rendered. Scaling children too applied the template
    // factor twice and added the canvas offset in local coordinates,
    // which blew grouped titles apart on every template load.
  };
  temp.objects.forEach((item: any) => {
    if (item.id !== 'workspace') scaleObject(item);
  });
  ws.left = 0;
  ws.top = 0;
  ws.width = canvasW;
  ws.height = canvasH;
  ws.scaleX = 1;
  ws.scaleY = 1;
}

// Parse + validate canvas JSON. Returns a deep-cloned plain object (the
// caller's object is never mutated, so re-loading the same template object
// cannot adapt/scale it a second time) or null for malformed input:
// unparseable text, non-object root, missing/non-array `objects`, or
// entries without a fabric type are dropped instead of crashing loadJSON
// mid-flight with the spinner callback never firing.
function parseCanvasJson(input: string | object): any | null {
  try {
    const temp =
      typeof input === 'string' ? JSON.parse(input) : JSON.parse(JSON.stringify(input ?? null));
    if (!temp || typeof temp !== 'object' || Array.isArray(temp)) return null;
    if (!Array.isArray(temp.objects)) return null;
    temp.objects = temp.objects.filter(
      (o: any) => o && typeof o === 'object' && typeof o.type === 'string'
    );
    return temp;
  } catch (e) {
    void e;
    return null;
  }
}

class ServersPlugin implements IPluginTempl {
  public selectedMode: SelectMode;
  static pluginName = 'ServersPlugin';
  static apis = [
    'insert',
    'loadJSON',
    'mergeJSON',
    'getJson',
    'dragAddItem',
    'clipboard',
    'clipboardBase64',
    'saveJson',
    'saveSvg',
    'saveImg',
    'previewImg',
    'saveJpg',
    'previewJpg',
    'saveBatch',
    'clear',
    'preview',
    'getSelectMode',
    'getExtensionKey',
  ];
  static events = [SelectMode.ONE, SelectMode.MULTI, SelectEvent.CANCEL];
  // Monotonic canvas-operation sequence: only the newest loadJSON/mergeJSON
  // may touch the canvas or report completion. Callbacks of a superseded
  // load are carried over to the newest operation instead of firing early
  // (autosave would mark itself restored and re-save the old canvas).
  private loadSeq = 0;
  private pendingCallbacks: Array<() => void> = [];
  private queuedLoadStart: (() => void) | null = null;
  private drainQueuedLoad = () => {
    const next = this.queuedLoadStart;
    this.queuedLoadStart = null;
    if (next) next();
  };
  private onSelectionChange = () => this._emitSelectEvent();
  // public hotkeys: string[] = ['left', 'right', 'down', 'up'];
  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    this.selectedMode = SelectMode.EMPTY;
    this._initSelectEvent();
  }

  private _initSelectEvent() {
    this.canvas.on('selection:created', this.onSelectionChange);
    this.canvas.on('selection:updated', this.onSelectionChange);
    this.canvas.on('selection:cleared', this.onSelectionChange);
  }

  private drainPendingCallbacks() {
    const callbacks = this.pendingCallbacks.splice(0);
    callbacks.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        void e;
      }
    });
  }

  private _emitSelectEvent() {
    if (!this.canvas) {
      throw TypeError('还未初始化');
    }

    const actives = this.canvas
      .getActiveObjects()
      .filter((item) => !(item instanceof fabric.GuideLine)); // 过滤掉辅助线
    if (actives && actives.length === 1) {
      this.selectedMode = SelectMode.ONE;
      this.editor.emit(SelectEvent.ONE, actives);
    } else if (actives && actives.length > 1) {
      this.selectedMode = SelectMode.MULTI;
      this.editor.emit(SelectEvent.MULTI, actives);
    } else {
      this.editor.emit(SelectEvent.CANCEL);
    }
  }

  getSelectMode() {
    return String(this.selectedMode);
  }

  insert(callback?: () => void) {
    selectFiles({ accept: '.json' })
      .then((files) => {
        if (files && files.length > 0) {
          const file = files[0];
          const reader = new FileReader();
          reader.readAsText(file, 'UTF-8');
          reader.onload = () => {
            this.loadJSON(reader.result as string, callback);
          };
          reader.onerror = () => {
            console.error('[kuaitu] 读取 JSON 文件失败');
            callback && callback();
          };
        } else if (callback) {
          callback();
        }
      })
      .catch(() => {
        callback && callback();
      });
  }

  // 设置path属性 (group children included: a path text inside a group was
  // silently left path-less because only top-level objects were searched)
  renderITextPath(textPaths: Record<'id' | 'path', any>[], seq?: number) {
    const findById = (objs: any[], id: string): any => {
      for (const o of objs) {
        if (o.id === id) return o;
        if (o.getObjects) {
          const hit = findById(o.getObjects(), id);
          if (hit) return hit;
        }
      }
      return null;
    };
    textPaths.forEach((item) => {
      const object = findById(this.canvas.getObjects(), item.id);
      if (object) {
        fabric.Path.fromObject(item.path, (e) => {
          if (seq !== undefined && seq !== this.loadSeq) return;
          object.set('path', e);
          object.dirty = true;
          this.canvas.requestRenderAll();
        });
      }
    });
  }

  // Prepare parsed template objects in place: unique ids at every depth
  // (duplicate ids break layer/clipping lookups), lock flags from
  // extension.isLocked at every depth, collect i-text paths.
  private prepareObjects(
    objects: any[],
    textPaths: Record<'id' | 'path', any>[],
    seenIds: Set<string>
  ) {
    objects.forEach((item: any) => {
      if (!item.id || seenIds.has(item.id)) item.id = uuid();
      seenIds.add(item.id);
      if (item.type === 'i-text' && item.path) {
        textPaths.push({ id: item.id, path: item.path });
        item.path = null;
      }
      if (item.extension?.isLocked && item.id !== 'workspace') {
        item.lockMovementX = true;
        item.lockMovementY = true;
        item.lockRotation = true;
        item.lockScalingX = true;
        item.lockScalingY = true;
      }
      if (Array.isArray(item.objects)) {
        item.objects = item.objects.filter(
          (o: any) => o && typeof o === 'object' && typeof o.type === 'string'
        );
        this.prepareObjects(item.objects, textPaths, seenIds);
      }
    });
  }

  async loadJSON(jsonFile: string | object, callback?: () => void) {
    const seq = ++this.loadSeq;
    if (callback) this.pendingCallbacks.push(callback);
    const isCurrent = () => seq === this.loadSeq;
    const fail = (err: any) => {
      if (!isCurrent()) return;
      console.error('[kuaitu] loadJSON 失败，画布未变更', err);
      this.editor.emit('loadJsonError', err);
      this.drainPendingCallbacks();
    };
    const temp = parseCanvasJson(jsonFile);
    if (!temp) {
      fail(new Error('invalid canvas JSON'));
      return;
    }
    try {
      // Poisoned snapshot defence: a mid-edit autosave/history state carries
      // the temp text copy plus visible=false on the real group child.
      // Strip the temp, unhide the child, or refresh makes it permanent.
      sanitizeCanvasJson(temp);
      // Exactly one workspace: duplicates make heal/export pick arbitrarily;
      // a missing one leaves the editor without a canvas region at all, so
      // synthesise it from the current workspace (canvas size never changes).
      const currentWorkspace: any = this.canvas
        .getObjects()
        .find((item: any) => item.id === 'workspace');
      let workspaceSeen = false;
      temp.objects = temp.objects.filter((item: any) => {
        if (item.id !== 'workspace') return true;
        if (workspaceSeen) return false;
        workspaceSeen = true;
        return true;
      });
      if (!workspaceSeen) {
        const synth = currentWorkspace
          ? JSON.parse(JSON.stringify(currentWorkspace.toObject(this.getExtensionKey())))
          : { type: 'rect', width: 900, height: 1200 };
        synth.id = 'workspace';
        synth.left = 0;
        synth.top = 0;
        synth.scaleX = 1;
        synth.scaleY = 1;
        synth.selectable = false;
        synth.evented = false;
        synth.hasControls = false;
        temp.objects.unshift(synth);
      }
      // The workspace itself must never arrive locked (older snapshots got
      // extension.isLocked stamped on it by LockPlugin.hookImportAfter).
      const wsItem = temp.objects.find((item: any) => item.id === 'workspace');
      if (wsItem) {
        wsItem.lockMovementX = false;
        wsItem.lockMovementY = false;
        wsItem.lockRotation = false;
        wsItem.lockScalingX = false;
        wsItem.lockScalingY = false;
        if (wsItem.extension) delete wsItem.extension.isLocked;
      }
      // 模板自适应当前画布大小，不改变用户设置的画布尺寸
      if (currentWorkspace) {
        adaptTemplateToCanvas(
          temp,
          currentWorkspace.width * (currentWorkspace.scaleX || 1),
          currentWorkspace.height * (currentWorkspace.scaleY || 1)
        );
      }
      const textPaths: Record<'id' | 'path', any>[] = [];
      this.prepareObjects(temp.objects, textPaths, new Set<string>());
      const tempTransform = await this._transform(temp);
      if (!isCurrent()) return; // superseded; callbacks carried to newest op
      const jsonStr = JSON.stringify(tempTransform);
      let beforeDone = false;
      const startLoadNow = () => {
        if (!isCurrent()) {
          this.drainQueuedLoad();
          return;
        }
        const editorAny: any = this.editor as any;
        editorAny.__fabricLoadBusy = true;
        try {
          this.canvas.loadFromJSON(jsonStr, () => {
            editorAny.__fabricLoadBusy = false;
            const queue: Array<() => void> = editorAny.__fabricLoadQueue || [];
            const next = queue.shift();
            if (next) next();
            if (!isCurrent()) return;
            // Install synchronously and recursively (group children included,
            // clipping-only objects included): the old async import left the
            // first frames after load/undo/autosave-restore unguarded and
            // effect-less, which is exactly when the fan/black titles showed.
            const walk = (objs: any[]) =>
              objs.forEach((o: any) => {
                installEffectRenderer(o);
                if (o.getObjects) walk(o.getObjects());
              });
            walk(this.canvas.getObjects());
            this.canvas.getObjects().forEach((o: any) => {
              if (o.extension?.clipping?.baseId && !o.clipPath) {
                const base: any = this.canvas
                  .getObjects()
                  .find((x: any) => x.id === o.extension.clipping.baseId);
                if (base)
                  base.clone((c: any) => {
                    if (!isCurrent() || !this.canvas.getObjects().includes(o)) return;
                    o.clipPath = cleanClipClone(c);
                    suppressClippingBase(base);
                    syncClippingMask(o, base);
                    o.dirty = true;
                    this.canvas.requestRenderAll();
                  }, this.editor.getExtensionKey());
              }
            });
            this.canvas.requestRenderAll();
            this.renderITextPath(textPaths, seq);
            this.canvas.renderAll();
            // No fake completion: finish only when hookImportAfter really
            // resolves (history clear / lock restore / workspace heal).
            // The old 3s/10s guards reported success early, so autosave
            // re-saved the pre-load canvas over the recovery snapshot.
            let afterDone = false;
            const finishLoad = () => {
              if (afterDone || !isCurrent()) return;
              afterDone = true;
              this.editor?.updateDrawStatus &&
                typeof this.editor.updateDrawStatus === 'function' &&
                this.editor.updateDrawStatus(!!temp['overlayImage']);
              const ws: any = this.editor as any;
              if (ws.healWorkspace) ws.healWorkspace();
              this.canvas.renderAll();
              this.drainPendingCallbacks();
              this.editor.emit('loadJson');
            };
            this.editor.hooksEntity.hookImportAfter.callAsync(jsonStr, (err: any) => {
              if (err) console.error('[kuaitu] hookImportAfter 失败', err);
              finishLoad();
            });
          });
        } catch (e) {
          editorAny.__fabricLoadBusy = false;
          const queue: Array<() => void> = editorAny.__fabricLoadQueue || [];
          const next = queue.shift();
          if (next) next();
          fail(e);
        }
      };
      const startLoad = () => {
        if (beforeDone || !isCurrent()) return;
        beforeDone = true;
        const editorAny: any = this.editor as any;
        // fabric loadFromJSON replaces the canvas inside its async enliven,
        // before our callback: two overlapping loads can finish in either
        // order and the stale one would win the canvas. Serialise the
        // physical load (shared with HistoryPlugin undo/redo); only the
        // newest queued load actually runs.
        if (editorAny.__fabricLoadBusy) {
          this.queuedLoadStart = startLoadNow;
          const queue: Array<() => void> =
            editorAny.__fabricLoadQueue || (editorAny.__fabricLoadQueue = []);
          if (!queue.includes(this.drainQueuedLoad)) queue.push(this.drainQueuedLoad);
          return;
        }
        startLoadNow();
      };
      // 加载前钩子 (a hung font hook must not block restore forever; the
      // font hook itself is already capped, this is only a backstop and
      // startLoad is once-only + seq-guarded)
      setTimeout(startLoad, 4000);
      this.editor.hooksEntity.hookImportBefore.callAsync(jsonStr, (err: any) => {
        if (err) console.error('[kuaitu] hookImportBefore 失败', err);
        startLoad();
      });
    } catch (e) {
      fail(e);
    }
  }

  // Merge-import a template JSON into the current canvas without clearing
  // existing objects (template drag-in / importTmpl). Objects get fresh ids
  // at every depth (except workspace, which is skipped so canvas size never
  // changes; id references such as clipping.baseId are remapped) and are
  // marked origin='template'; collage frames/manual edits are kept.
  async mergeJSON(jsonFile: string | object, callback?: () => void) {
    const seq = ++this.loadSeq;
    const isCurrent = () => seq === this.loadSeq;
    const temp = parseCanvasJson(jsonFile);
    if (!temp) {
      console.error('[kuaitu] mergeJSON 失败：JSON 无效，画布未变更');
      this.editor.emit('loadJsonError', new Error('invalid canvas JSON'));
      callback && callback();
      this.drainPendingCallbacks();
      return;
    }
    try {
      const currentWorkspace: any = this.canvas
        .getObjects()
        .find((item: any) => item.id === 'workspace');
      if (currentWorkspace) {
        adaptTemplateToCanvas(
          temp,
          currentWorkspace.width * (currentWorkspace.scaleX || 1),
          currentWorkspace.height * (currentWorkspace.scaleY || 1)
        );
      }
      sanitizeCanvasJson(temp);
      const objs = temp.objects.filter((o: any) => o.id !== 'workspace');
      const idMap = new Map<string, string>();
      const assignIds = (list: any[]) =>
        list.forEach((o: any) => {
          const fresh = uuid();
          if (o.id) idMap.set(o.id, fresh);
          o.id = fresh;
          if (Array.isArray(o.objects)) assignIds(o.objects);
        });
      assignIds(objs);
      const remapRefs = (list: any[]) =>
        list.forEach((o: any) => {
          const clip = o.extension?.clipping;
          if (clip?.baseId && idMap.has(clip.baseId)) clip.baseId = idMap.get(clip.baseId);
          if (Array.isArray(o.objects)) remapRefs(o.objects);
        });
      remapRefs(objs);
      objs.forEach((o: any) => {
        o.extension = { ...(o.extension || {}), origin: 'template' };
      });
      const transformed = await this._transform({ ...temp, objects: objs });
      if (!isCurrent()) {
        // Superseded by a newer load/merge: adding now would drop template
        // objects onto a canvas the user already replaced. Unblock the
        // caller's spinner; carried load callbacks belong to the newest op.
        callback && callback();
        return;
      }
      const enliven = (fabric as any).util.enlivenObjects;
      enliven(
        transformed.objects,
        (enlivened: any[]) => {
          if (!isCurrent()) {
            callback && callback();
            return;
          }
          const editorAny: any = this.editor as any;
          const addAll = () => {
            if (!isCurrent()) {
              callback && callback();
              return;
            }
            const walk = (list: any[]) =>
              list.forEach((o: any) => {
                installEffectRenderer(o);
                if (o.getObjects) walk(o.getObjects());
              });
            walk(enlivened);
            enlivened.forEach((o: any) => this.canvas.add(o));
            this.canvas.requestRenderAll();
            callback && callback();
            this.drainPendingCallbacks();
            this.editor.emit('loadJson');
          };
          // A physical loadFromJSON in flight would wipe these objects when
          // it lands; wait for it (merge is the newest op, so it wins last).
          if (editorAny.__fabricLoadBusy) {
            const queue: Array<() => void> =
              editorAny.__fabricLoadQueue || (editorAny.__fabricLoadQueue = []);
            queue.push(addAll);
          } else {
            addAll();
          }
        },
        '',
        (o: any, f: any) => {
          if (o && f) {
            f.id = o.id;
            f.extension = o.extension;
          }
        }
      );
    } catch (e) {
      console.error('[kuaitu] mergeJSON 失败，画布未变更', e);
      if (isCurrent()) {
        callback && callback();
        this.drainPendingCallbacks();
      }
    }
  }

  async _transform(json: any) {
    await this.promiseCallAsync(json);
    if (json.objects) {
      const all = json.objects.map((item: any) => {
        return this._transform(item);
      });
      await Promise.all(all);
    }
    return json;
  }

  promiseCallAsync(item: any) {
    return new Promise((resolve) => {
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        resolve(item);
      };
      // A hung transform hook (barcode/QR image load) must not hang the
      // whole import before it even starts.
      setTimeout(settle, 5000);
      this.editor.hooksEntity.hookTransform.callAsync(item, (err: any) => {
        if (err) console.error('[kuaitu] hookTransform 失败', err);
        settle();
      });
    });
  }

  getJson() {
    const keys = this.getExtensionKey();
    // Deep-clone: fabric copies `extension` by reference, so history
    // snapshots shared live effect stacks and later edits rewrote them.
    // Sanitize: never persist temp group-text copies / hidden originals.
    const json = JSON.parse(JSON.stringify(this.canvas.toJSON(keys)));
    sanitizeCanvasJson(json);
    return json;
  }

  getExtensionKey() {
    return [
      'id',
      'gradientAngle',
      'selectable',
      'hasControls',
      'linkData',
      'editable',
      'extensionType',
      'extension',
      'verticalAlign',
      'roundValue',
      'frameLeft',
      'frameTop',
      'frameWidth',
      'frameHeight',
    ];
  }

  /**
   * @description: 拖拽添加到画布
   * @param {Event} event
   * @param {Object} item
   */
  dragAddItem(item: fabric.Object, event?: DragEvent) {
    if (event) {
      const { left, top } = this.canvas.getSelectionElement().getBoundingClientRect();
      if (event.x < left || event.y < top || item.width === undefined) return;

      const point = {
        x: event.x - left,
        y: event.y - top,
      };
      const pointerVpt = this.canvas.restorePointerVpt(point);
      item.left = pointerVpt.x - item.width / 2;
      item.top = pointerVpt.y - (item.height || 0) / 2;
    }
    const { width } = this._getSaveOption();
    if (width && item.width) item.scaleToWidth(width / 2);
    this.canvas.add(item);
    this.canvas.setActiveObject(item);

    !event && this.editor.position('center');
    this.canvas.requestRenderAll();
  }

  clipboard() {
    const jsonStr = this.getJson();
    return clipboardText(JSON.stringify(jsonStr, null, '\t'));
  }

  async clipboardBase64() {
    const dataUrl = await this.preview();
    return clipboardText(dataUrl);
  }

  async saveJson() {
    const dataUrl = this.getJson();
    // 把文本text转为textgroup，让导入可以编辑
    await transformText(dataUrl.objects);
    const fileStr = `data:text/json;charset=utf-8,${encodeURIComponent(
      JSON.stringify(dataUrl, null, '\t')
    )}`;
    downFile(fileStr, 'json');
  }

  saveSvg() {
    // Effect stack is raster-only; vector SVG export would silently drop
    // stroke/shadow/glow. Confirm explicitly instead of silent loss.
    // 三期字段（蒙版 / 调整层 / 滤镜 / 智能对象）同样是栅格效果。
    const allObjects: any[] = [];
    const collectAll = (objs: any[]) =>
      (objs || []).forEach((o: any) => {
        if (!o || allObjects.includes(o)) return;
        allObjects.push(o);
        if (typeof o.getObjects === 'function') collectAll(o.getObjects());
      });
    collectAll(this.canvas.getObjects());
    const hasFx = allObjects.some((o: any) => {
      const ext = o.extension || {};
      const hasStack = (ext.effectStack || []).some((e: any) => e.enabled);
      const hasMask = !!(ext.layerMask && ext.layerMask.enabled);
      const hasAdj = !!ext.adjustment;
      const hasAdjust =
        !!ext.adjust &&
        Object.values(ext.adjust).some((v: any) => Number.isFinite(Number(v)) && Number(v) !== 0);
      const f = ext.filters || {};
      const hasFilter = ['sharpness', 'blur', 'mosaic', 'glow', 'border', 'vignette'].some(
        (k: string) => Number(f[k]) > 0
      );
      const hasSmart = !!ext.smartObject;
      return hasStack || hasMask || hasAdj || hasAdjust || hasFilter || hasSmart;
    });
    if (
      hasFx &&
      !window.confirm(
        '画布含效果栈（描边/阴影/发光/浮雕/渐变/纹理/缎面/长阴影）、图层蒙版、调整图层、调色、滤镜或智能对象，导出 SVG 无法保留这些效果。\n确定：继续导出 SVG（无效果）\n取消：改用 PNG/JPG 导出保留效果'
      )
    ) {
      return;
    }
    this.editor.hooksEntity.hookSaveBefore.callAsync('', () => {
      const { fontOption, svgOption } = this._getSaveSvgOption();
      fabric.fontPaths = {
        ...fontOption,
      };
      const restoreGuides = this._hideGuidesForExport();
      let dataUrl: string;
      try {
        dataUrl = this.canvas.toSVG(svgOption);
      } finally {
        restoreGuides();
        this.canvas.requestRenderAll();
      }
      const fileStr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(dataUrl)}`;
      this.editor.hooksEntity.hookSaveAfter.callAsync(fileStr, () => {
        downFile(fileStr, 'svg');
      });
    });
  }

  // 导出时隐藏一切功能性控件（拼贴分割杆、倾斜红点、未填图占位框），
  // 导出后按原 visible 恢复。红点 skew- 此前漏在清单外被导进图片
  // （本地用户 2026-12-23）；toDataURL/toCanvasElement 不遵守
  // excludeFromExport，必须手动隐藏。PNG/JPG/预览/批量/SVG 共用此清单。
  _hideGuidesForExport() {
    // Recursive: GuideLine (JPG/batch paths never run hookSaveBefore, so
    // RulerPlugin.hideGuideline does not protect them), collage controls,
    // temp group-text and placeholders, including inside groups.
    const guides = collectExportGuides(this.canvas.getObjects(), (fabric as any).GuideLine);
    const saved = guides.map((item: any) => item.visible);
    const touchAncestors = (item: any) => {
      let g = item.group;
      while (g) {
        g.dirty = true; // group cache must not replay pre-hide pixels
        g = g.group;
      }
    };
    guides.forEach((item: any) => {
      item.set('visible', false);
      touchAncestors(item);
    });
    return () =>
      guides.forEach((item: any, i: number) => {
        item.set('visible', saved[i]);
        touchAncestors(item);
      });
  }

  // Render the export bitmap once, supersampled, then shrink it to the
  // target size with high-quality smoothing. The old path encoded
  // canvas.toDataURL at multiplier 1: large photos were downscaled in one
  // low-quality drawImage step inside fabric and text/effect edges aliased
  // at final size, so a 1MB PNG looked softer than a 270KB PhotoScape JPG
  // (which resamples properly). Rendering at 2x the output size and
  // shrinking stepwise is the resample PhotoScape/PS do. The 1x effect
  // composite cache is stretched by the supersample and shrunk back, so
  // mask/filter titles are no worse; vector text and photos get sharper.
  _exportCanvas(expand = false, scale = 1) {
    const option = this._getSaveOption(expand);
    // Cap the supersampled bitmap: long side <= 4096, area <= ~16.7MP, so
    // 3x export of a big canvas cannot OOM or silently blank in toDataURL.
    // If the cap cuts below the requested scale, the output target shrinks
    // with it (cappedExportPlan) instead of upscaling the capped bitmap.
    const plan = cappedExportPlan(option.width, option.height, scale);
    const mult = plan.mult;
    let targetW = plan.targetW;
    let targetH = plan.targetH;
    const restoreGuides = this._hideGuidesForExport();
    const vpt = this.canvas.viewportTransform;
    const clipPath = (this.canvas as any).clipPath;
    let raw: HTMLCanvasElement;
    try {
      this.canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
      // The display clip (workspace clone) must not decide the export
      // region: the cropping rect does. Leaving it on cut expand-mode
      // effects and, with the old expand-by-default pad, exported the
      // editor background ring around the canvas.
      (this.canvas as any).clipPath = undefined;
      raw = (this.canvas as any).toCanvasElement(mult, option);
    } finally {
      (this.canvas as any).clipPath = clipPath;
      this.canvas.setViewportTransform(vpt as any);
      restoreGuides();
      this.canvas.requestRenderAll();
    }
    // Final target never exceeds the actually rendered bitmap.
    targetW = Math.min(targetW, raw.width);
    targetH = Math.min(targetH, raw.height);
    // Stepwise halving: one big shrink step aliases even with
    // imageSmoothingQuality='high' (and Safari ignores the quality flag).
    let cur: HTMLCanvasElement = raw;
    while (cur.width > targetW * 2 || cur.height > targetH * 2) {
      const step = document.createElement('canvas');
      step.width = Math.max(targetW, Math.floor(cur.width / 2));
      step.height = Math.max(targetH, Math.floor(cur.height / 2));
      const sx = step.getContext('2d') as CanvasRenderingContext2D;
      sx.imageSmoothingEnabled = true;
      sx.imageSmoothingQuality = 'high';
      sx.drawImage(cur, 0, 0, step.width, step.height);
      releaseCanvas(cur);
      cur = step;
    }
    if (cur.width === targetW && cur.height === targetH) {
      (cur as any).__exportCapped = plan.capped;
      return cur;
    }
    const out = document.createElement('canvas');
    out.width = targetW;
    out.height = targetH;
    const ox = out.getContext('2d') as CanvasRenderingContext2D;
    ox.imageSmoothingEnabled = true;
    ox.imageSmoothingQuality = 'high';
    ox.drawImage(cur, 0, 0, targetW, targetH);
    releaseCanvas(cur);
    (out as any).__exportCapped = plan.capped;
    return out;
  }

  async _encodeExport(canvasEl: HTMLCanvasElement, format: string, quality = 1) {
    let el = canvasEl;
    if (format === 'jpeg') {
      // JPEG has no alpha: transparent pixels encode black unless the
      // bitmap is composited onto white first.
      el = document.createElement('canvas');
      el.width = canvasEl.width;
      el.height = canvasEl.height;
      const x = el.getContext('2d') as CanvasRenderingContext2D;
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, el.width, el.height);
      x.drawImage(canvasEl, 0, 0);
    }
    // JPG: mozjpeg WASM 4:4:4 (no chroma subsampling) at every quality,
    // default 100 -- Photoshop-grade; canvas fallback is flagged, not
    // silent. PNG: lossless + sRGB ICC. See imageEncode.ts.
    let bytes: Uint8Array;
    let encoder = 'png';
    let fallback = false;
    try {
      if (format === 'jpeg') {
        const r = await encodeJpegHighest(el, quality);
        bytes = r.bytes;
        encoder = r.encoder;
        fallback = r.fallback;
      } else {
        bytes = await encodePngHighest(el);
      }
    } finally {
      // White-background copy is ours; the caller's bitmap is released by
      // the caller (previewJpg/previewImg/saveBatch), never here.
      if (el !== canvasEl) releaseCanvas(el);
    }
    if (!bytes || bytes.length < 32) {
      throw new Error('图片编码失败（画布过大或内存不足）');
    }
    return {
      dataUrl: bytesToDataUrl(bytes, format === 'jpeg' ? 'image/jpeg' : 'image/png'),
      bytes,
      encoder,
      fallback,
      sizeKB: Math.round(bytes.length / 1024),
      quality,
      width: el.width,
      height: el.height,
      capped: !!(canvasEl as any).__exportCapped,
    };
  }

  async previewJpg(quality = 1, targetKB = 0, expand = false, scale = 1) {
    const bitmap = this._exportCanvas(expand, scale);
    try {
      const render = (q: number) => this._encodeExport(bitmap, 'jpeg', q);
      if (!targetKB) return { ...(await render(quality)), overTarget: false };
      // Binary-search quality on the SAME bitmap: re-rendering the canvas
      // per probe (old code) cost a full fabric render 9 times per preview.
      return await searchTargetQualityAsync(render, targetKB);
    } finally {
      releaseCanvas(bitmap);
    }
  }
  async saveJpg(quality = 1, targetKB = 0, expand = false, scale = 1, target?: ExportTarget) {
    const res = await this.previewJpg(quality, targetKB, expand, scale);
    const save = await saveExportBytes(
      res.bytes,
      'image/jpeg',
      target?.filename || `${uuid()}.jpg`,
      target
    );
    return { ...res, save };
  }

  async previewImg(scale = 1) {
    const bitmap = this._exportCanvas(false, scale);
    try {
      return await this._encodeExport(bitmap, 'png', 1);
    } finally {
      releaseCanvas(bitmap);
    }
  }

  // Batch export common cover sizes as PNG (same supersampled pipeline).
  async saveBatch(target?: ExportTarget) {
    const sizes = [720, 1080, 540, 360];
    const workspace = this.canvas.getObjects().find((i: any) => i.id === 'workspace') as any;
    if (!workspace) return [];
    const prefix = (target?.filename || 'cover').replace(/\.png$/i, '');
    const results: any[] = [];
    for (const w of sizes) {
      let bitmap: HTMLCanvasElement | null = null;
      try {
        bitmap = this._exportCanvas(false, w / workspace.width);
        const bitmapW = bitmap.width;
        const bitmapH = bitmap.height;
        const enc = await this._encodeExport(bitmap, 'png', 1);
        const save = await saveExportBytes(
          enc.bytes,
          'image/png',
          `${prefix}-${bitmapW}x${bitmapH}.png`,
          target
        );
        results.push(save);
      } catch (e: any) {
        throw new Error(`宽度 ${w} 导出失败：${e?.message || e || '未知错误'}`);
      } finally {
        releaseCanvas(bitmap);
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    return results;
  }

  // PNG export is always exactly the canvas size (times the chosen
  // multiplier): nothing outside the workspace, no effect pad, no editor
  // background ring. Expand remains a JPG-dialog choice only.
  saveImg(scale = 1, target?: ExportTarget): Promise<any> {
    // Reject on failure so the UI never reports a success that produced
    // no file (the old catch swallowed the error and save.vue toasted
    // "PNG 已导出" regardless).
    return new Promise<any>((resolve, reject) => {
      this.editor.hooksEntity.hookSaveBefore.callAsync('', async () => {
        let enc: any;
        try {
          enc = await this.previewImg(scale);
        } catch (e) {
          reject(e);
          return;
        }
        this.editor.hooksEntity.hookSaveAfter.callAsync(enc.dataUrl, async () => {
          try {
            const save = await saveExportBytes(
              enc.bytes,
              'image/png',
              target?.filename || `${uuid()}.png`,
              target
            );
            resolve({ ...enc, save });
          } catch (e) {
            reject(e);
          }
        });
      });
    });
  }

  preview() {
    return new Promise<string>((resolve, reject) => {
      this.editor.hooksEntity.hookSaveBefore.callAsync('', async () => {
        let dataUrl: string;
        try {
          dataUrl = (await this.previewImg(1)).dataUrl;
        } catch (e) {
          reject(e);
          return;
        }
        this.editor.hooksEntity.hookSaveAfter.callAsync(dataUrl, () => {
          resolve(dataUrl);
        });
      });
    });
  }

  _getSaveSvgOption() {
    const workspace = this.canvas.getObjects().find((item) => item.id === 'workspace');
    const fontFamilies: string[] = [];
    const collectFonts = (objs: any[]) =>
      (objs || []).forEach((item: any) => {
        if (!item) return;
        const type = String(item.type || '').toLowerCase();
        if ((type === 'textbox' || type === 'text' || type === 'i-text') && item.fontFamily) {
          String(item.fontFamily)
            .split(',')
            .map((f: string) => f.trim())
            .filter(Boolean)
            .forEach((f: string) => fontFamilies.push(f));
        }
        if (typeof item.getObjects === 'function') collectFonts(item.getObjects());
      });
    collectFonts(this.canvas.getObjects());
    let fontFamilyArry = fontFamilies;
    fontFamilyArry = Array.from(new Set(fontFamilyArry));

    const fontList = this.editor.getPlugin('FontPlugin')?.cacheList || [];

    const fontEntry: Record<string, any> = {};
    for (const font of fontFamilyArry) {
      const item = fontList.find((item) => item.name === font);
      if (item && item.file) fontEntry[font] = item.file;
    }

    const { left, top, width, height } = (workspace || {
      left: 0,
      top: 0,
      width: this.canvas.width || 900,
      height: this.canvas.height || 1200,
    }) as fabric.Object;
    return {
      fontOption: fontEntry,
      svgOption: {
        width,
        height,
        viewBox: {
          x: left,
          y: top,
          width,
          height,
        },
      },
    };
  }

  _getSaveOption(expand = false) {
    const workspace = this.canvas
      .getObjects()
      .find((item: fabric.Object) => item.id === 'workspace');
    const { left, top, width, height } = (workspace || {
      left: 0,
      top: 0,
      width: this.canvas.width || 900,
      height: this.canvas.height || 1200,
    }) as fabric.Object;
    let pad = 0;
    if (expand) {
      // Effect layers paint outside the object box; pad must cover the widest
      // one, group children included. Only JPG expand mode asks for this:
      // PNG/preview/drag sizing must stay exactly the canvas (the old
      // expand-by-default exported the background ring around the canvas).
      const walk = (objs: any[]) =>
        objs.forEach((o: any) => {
          pad = Math.max(pad, fxPadFor(o));
          if (o.getObjects) walk(o.getObjects());
        });
      walk(this.canvas.getObjects());
    }
    const option = {
      name: 'New Image',
      format: 'png',
      quality: 1,
      width: (width as number) + pad * 2,
      height: (height as number) + pad * 2,
      left: (left as number) - pad,
      top: (top as number) - pad,
    };
    return option;
  }

  clear() {
    this.canvas.discardActiveObject();
    // Snapshot the object list first; removing while iterating the live
    // array can skip objects. History coalesces the per-object
    // object:removed events into a single undo step.
    this.canvas
      .getObjects()
      .filter((obj) => obj.id !== 'workspace')
      .forEach((obj) => this.canvas.remove(obj));
    this.editor?.setWorkspaseBg('#fff');
    this.canvas.renderAll();
  }

  destroy() {
    this.loadSeq++; // invalidate any in-flight load/merge completion
    this.queuedLoadStart = null;
    this.pendingCallbacks = [];
    this.canvas.off('selection:created', this.onSelectionChange);
    this.canvas.off('selection:updated', this.onSelectionChange);
    this.canvas.off('selection:cleared', this.onSelectionChange);
    console.log('pluginDestroy');
  }
}

export default ServersPlugin;
