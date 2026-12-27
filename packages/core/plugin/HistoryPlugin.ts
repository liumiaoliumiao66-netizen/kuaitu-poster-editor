/* eslint-disable @typescript-eslint/no-explicit-any */
/*
 * @Author: 秦少卫
 * @Date: 2023-06-20 13:06:31
 * @LastEditors: 秦少卫
 * @LastEditTime: 2025-01-06 17:22:47
 * @Description: 历史记录插件
 */
import { fabric } from 'fabric';
import Editor from '../Editor';

type IEditor = Editor;
type callback = () => void;

// History byte budget (phase5 memory, 2026-12-24): full-JSON snapshots
// duplicated every photo dataURL in every step -- measured 91MB of stack
// for only 6 undo steps on a 4-photo cover. Long data: strings are now
// interned once in a side store and snapshots carry a short placeholder,
// so the budget below covers snapshot chars + interned bytes together and
// a cover's worth of edits fits in the 100-step cap instead of ~6 steps.
// Oldest steps go first; unreferenced interned srcs are collected.
export const HISTORY_MAX_LENGTH = 100;
export const HISTORY_MAX_BYTES = 64 * 1024 * 1024;
const INTERN_MIN_CHARS = 64 * 1024;

export function trimHistoryStack(
  stack: string[],
  currentIndex: number,
  maxLength = HISTORY_MAX_LENGTH,
  maxBytes = HISTORY_MAX_BYTES
): { stack: string[]; currentIndex: number; stackBytes: number } {
  let bytes = stack.reduce((sum, s) => sum + s.length, 0);
  let index = currentIndex;
  const next = stack.slice();
  while ((next.length > maxLength || bytes > maxBytes) && next.length > 1) {
    const removed = next.shift() as string;
    bytes -= removed.length;
    index -= 1;
  }
  index = Math.max(1, Math.min(index, next.length));
  return { stack: next, currentIndex: index, stackBytes: bytes };
}

class HistoryPlugin implements IPluginTempl {
  static pluginName = 'HistoryPlugin';
  static apis = ['undo', 'redo', 'historyUpdate', 'clearAndSaveState', 'saveState'];
  static events = [];

  // 历史记录相关属性 (snapshots stored as JSON strings: comparing for
  // de-duplication is then exact, and later live-object mutation can never
  // rewrite a stored state through a shared reference)
  private stack: string[] = [];
  private currentIndex = 0;
  private stackBytes = 0;
  // Interned long data: strings (photo srcs) referenced by snapshots via
  // `kuaitu-src:<nonce>:<seq>` placeholders. The nonce is per-session so a
  // placeholder can never collide with user text or a foreign snapshot;
  // placeholders exist only inside this plugin's in-memory stack --
  // getJson/autosave/export always see the real src.
  private srcStore = new Map<string, string>();
  private srcIdByValue = new Map<string, string>();
  private srcStoreBytes = 0;
  private srcSeq = 0;
  private srcNonce = Math.random().toString(16).slice(2, 10);
  private maxLength = HISTORY_MAX_LENGTH;
  private isProcessing = false;
  private isLoading = false;
  private loadGen = 0;
  private pendingSave = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private onCanvasChange = (opt: any) => {
    const target = opt?.target;
    // Workspace/guide lines are not user content; their add/remove must not
    // create undo steps (identical-snapshot de-duplication is the backstop).
    if (target && (target.id === 'workspace' || target instanceof fabric.GuideLine)) return;
    this.saveState();
  };
  private onHistoryAppend = () => this.historyUpdate();
  private onBeforeUnload = (e: BeforeUnloadEvent) => {
    const { undoCount } = this.getState();
    if (undoCount > 0) {
      (e || window.event).returnValue = '确认离开';
    }
  };

  hotkeys: string[] = ['ctrl+z', 'ctrl+shift+z', '⌘+z', '⌘+shift+z'];

  constructor(public canvas: fabric.Canvas, public editor: IEditor) {
    this._init();
  }

  private _init() {
    // object:added was missing: adding an element (image/text/template
    // merge) created no undo step, so undo jumped past the addition and
    // removed an earlier edit instead. object:skewing was present instead:
    // it fires continuously during a skew drag and flooded the 100-entry
    // stack with mid-gesture states; fabric fires object:modified once at
    // gesture end, which covers skew/scale/rotate/move uniformly.
    this.canvas.on('object:added', this.onCanvasChange);
    this.canvas.on('object:removed', this.onCanvasChange);
    this.canvas.on('object:modified', this.onCanvasChange);
    this.canvas.on('history:append', this.onHistoryAppend);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    // 初始化状态
    this.saveNow();
  }

  destroy() {
    this.loadGen++;
    this.cancelPendingSave();
    this.stack = [];
    this.srcStore.clear();
    this.srcIdByValue.clear();
    this.srcStoreBytes = 0;
    this.canvas.off('object:added', this.onCanvasChange);
    this.canvas.off('object:removed', this.onCanvasChange);
    this.canvas.off('object:modified', this.onCanvasChange);
    this.canvas.off('history:append', this.onHistoryAppend);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
  }

  // 获取当前状态. getJson() deep-clones, so dehydrating in place cannot
  // mutate live objects or their extension data.
  private getCurrentState(): string {
    const json = this.editor.getJson();
    this.dehydrate(json);
    return JSON.stringify(json);
  }

  private internValue(value: string): string {
    let id = this.srcIdByValue.get(value);
    if (!id) {
      id = `kuaitu-src:${this.srcNonce}:${++this.srcSeq}`;
      this.srcIdByValue.set(value, id);
      this.srcStore.set(id, value);
      this.srcStoreBytes += value.length;
    }
    return id;
  }

  private dehydrate(node: any, seen = new WeakSet()): void {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const v = node[i];
        if (typeof v === 'string' && v.length > INTERN_MIN_CHARS && v.startsWith('data:')) {
          node[i] = this.internValue(v);
        } else {
          this.dehydrate(v, seen);
        }
      }
      return;
    }
    Object.keys(node).forEach((k) => {
      const v = node[k];
      if (typeof v === 'string' && v.length > INTERN_MIN_CHARS && v.startsWith('data:')) {
        node[k] = this.internValue(v);
      } else {
        this.dehydrate(v, seen);
      }
    });
  }

  // Returns false when a placeholder has no interned value (corrupt or
  // foreign snapshot): the caller must not load a half-hydrated state.
  private hydrate(node: any, seen = new WeakSet()): boolean {
    if (!node || typeof node !== 'object' || seen.has(node)) return true;
    seen.add(node);
    const prefix = `kuaitu-src:${this.srcNonce}:`;
    let ok = true;
    const visit = (holder: any, key: string | number) => {
      const v = holder[key];
      if (typeof v === 'string' && v.startsWith(prefix)) {
        const real = this.srcStore.get(v);
        if (real === undefined) ok = false;
        else holder[key] = real;
      } else if (!this.hydrate(v, seen)) {
        ok = false;
      }
    };
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) visit(node, i);
    } else {
      Object.keys(node).forEach((k) => visit(node, k));
    }
    return ok;
  }

  // Drop interned srcs no retained snapshot references (after trim, redo
  // truncation or clear). Snapshots are small once dehydrated, so scanning
  // them for placeholders is cheap.
  private gcSrcStore() {
    if (!this.srcStore.size) return;
    const referenced = new Set<string>();
    const re = new RegExp(`kuaitu-src:${this.srcNonce}:\\d+`, 'g');
    this.stack.forEach((state) => {
      const hits = state.match(re);
      if (hits) hits.forEach((h) => referenced.add(h));
    });
    if (referenced.size === this.srcStore.size) return;
    this.srcStore.forEach((value, id) => {
      if (!referenced.has(id)) {
        this.srcStore.delete(id);
        this.srcIdByValue.delete(value);
        this.srcStoreBytes -= value.length;
      }
    });
  }

  private hasTransientEdit() {
    // Never snapshot mid group-text-edit (temp copy + hidden original);
    // undo would restore that poisoned state. Temp removal on exit fires
    // object:removed, and GroupTextEditorPlugin also calls saveState()
    // explicitly after exit; de-duplication collapses the pair.
    return this.canvas
      .getObjects()
      .some(
        (o: any) =>
          o &&
          (o.isEditing ||
            o.__groupTextTemp ||
            o.extension?.__tempGroupText ||
            (o.getObjects && o.getObjects().some((c: any) => c && c.__groupTextTemp)))
      );
  }

  // 保存状态: coalesced. Batch operations (delete N objects, merge a
  // template, clear canvas, loadFromJSON inserting every object) fire
  // object:added/removed once per object synchronously; snapshotting each
  // one made undo restore objects one at a time and evicted real history.
  // All events in the same tick collapse into one snapshot of the final
  // state. Manual saveState() calls from panels go through the same path,
  // so add-then-saveState and modified-then-saveState cannot double-record.
  saveState() {
    if (this.isProcessing || this.pendingSave) return;
    this.pendingSave = true;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.pendingSave = false;
      this.saveNow();
    }, 0);
  }

  private cancelPendingSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.pendingSave = false;
  }

  // Flush a coalesced snapshot before undo/redo so a just-finished batch
  // edit is the state undo steps back from, not a stale earlier one.
  private flushPendingSave() {
    if (!this.pendingSave) return;
    this.cancelPendingSave();
    this.saveNow();
  }

  private saveNow() {
    if (this.isProcessing || this.hasTransientEdit()) return;
    let state: string;
    try {
      state = this.getCurrentState();
    } catch (e) {
      console.error('[kuaitu] 历史快照失败', e);
      return;
    }
    // 清除当前索引后的记录 (a new edit invalidates the redo branch even
    // when the resulting state happens to equal the current one)
    const truncated = this.stack.splice(this.currentIndex);
    this.stackBytes -= truncated.reduce((sum, s) => sum + s.length, 0);
    if (truncated.length) this.gcSrcStore();
    // De-duplicate: duplicate events for one edit (object:removed +
    // explicit saveState on group-text exit, object:added + manual
    // saveState after add) must not create a no-op undo step.
    if (this.stack[this.currentIndex - 1] === state) {
      this.historyUpdate();
      return;
    }
    this.stack.push(state);
    this.stackBytes += state.length;
    this.currentIndex++;
    // 维护最大长度 + 总字节上限 (snapshot chars + interned src bytes;
    // oldest first; a single oversized state is kept alone so the current
    // canvas always has a snapshot)
    while (
      (this.stack.length > this.maxLength ||
        this.stackBytes + this.srcStoreBytes > HISTORY_MAX_BYTES) &&
      this.stack.length > 1
    ) {
      const removed = this.stack.shift() as string;
      this.stackBytes -= removed.length;
      this.currentIndex -= 1;
      this.gcSrcStore();
    }
    this.currentIndex = Math.max(1, Math.min(this.currentIndex, this.stack.length));
    this.historyUpdate();
  }

  // 加载状态. Returns false without touching anything when the snapshot is
  // unreadable or another physical loadFromJSON is in flight, so callers
  // only move currentIndex for a load that really started.
  private _loadState(state: string, eventName: string, callback?: callback): boolean {
    const editorAny: any = this.editor as any;
    if (editorAny.__fabricLoadBusy) return false;
    let parsedState: any;
    try {
      parsedState = JSON.parse(state);
    } catch (e) {
      console.error('[kuaitu] 历史状态损坏，已跳过', e);
      return false;
    }
    if (!parsedState || !Array.isArray(parsedState.objects)) return false;
    // Restore interned photo srcs before anything reads the state; a
    // missing entry means the snapshot is unreadable -- skip it whole
    // rather than loading placeholder srcs onto the canvas.
    if (!this.hydrate(parsedState)) {
      console.error('[kuaitu] 历史状态缺少图片数据，已跳过');
      return false;
    }
    // Strip any transient group-text-edit state from older snapshots.
    const temps = parsedState.objects.filter(
      (o: any) => o?.extension?.__tempGroupText || o?.groupCopyed !== undefined
    );
    if (temps.length) {
      const hiddenIds = new Set(temps.map((o: any) => o.extension?.__tempForId).filter(Boolean));
      parsedState.objects = parsedState.objects.filter((o: any) => !temps.includes(o));
      const walk = (objs: any[]) =>
        (objs || []).forEach((o: any) => {
          if (o?.visible === false && (hiddenIds.has(o.id) || !hiddenIds.size) && o.objects) {
            o.objects.forEach((c: any) => {
              if (c && c.visible === false) c.visible = true;
            });
          }
          if (o?.visible === false && hiddenIds.has(o.id)) o.visible = true;
          if (o?.objects) walk(o.objects);
        });
      walk(parsedState.objects);
    }
    delete parsedState.viewportTransform;
    delete parsedState.clipPath;
    delete parsedState.backgroundImage;
    delete parsedState.overlayImage;
    const workspace = parsedState.objects?.find((item: any) => item.id === 'workspace');
    if (workspace) {
      workspace.evented = false;
      workspace.selectable = false;
      workspace.hasControls = false;
      workspace.left = 0;
      workspace.top = 0;
      workspace.scaleX = 1;
      workspace.scaleY = 1;
      // Keep a solid-colour background exactly as recorded. A serialised
      // checker pattern arrives as a plain object; healWorkspace turns
      // that back into the live checker (it no longer overwrites strings).
      if (workspace.extension) delete workspace.extension.isLocked;
      workspace.lockMovementX = false;
      workspace.lockMovementY = false;
      workspace.lockRotation = false;
      workspace.lockScalingX = false;
      workspace.lockScalingY = false;
    }
    const jsonStr = JSON.stringify(parsedState);
    const gen = ++this.loadGen;
    this.isLoading = true;
    this.isProcessing = true;
    editorAny.__fabricLoadBusy = true;
    let loadDone = false;
    const finish = () => {
      if (loadDone) return;
      loadDone = true;
      editorAny.__fabricLoadBusy = false;
      const queue: Array<() => void> = editorAny.__fabricLoadQueue || [];
      const next = queue.shift();
      if (next) next();
      this.isProcessing = false;
      this.isLoading = false;
      // A clear/import superseded this load while it was in flight: the
      // canvas was still physically replaced, but firing history events or
      // the callback now would corrupt the newer state.
      if (gen !== this.loadGen) return;
      const ws: any = this.editor as any;
      if (ws.healWorkspace) ws.healWorkspace();
      // loadFromJSON creates fresh objects without the effect renderer;
      // object:added auto-install covers adds, render once healed.
      this.canvas.renderAll();
      this.canvas.fire(eventName);
      callback?.();
    };
    // No fake timeout completion: the old 8s guard unlocked history and
    // fired the event while fabric was still enlivening, so edits made in
    // the gap were snapshotted and then silently overwritten when the load
    // landed, and a second undo could overlap the first. If enliven truly
    // hangs, history stays locked (canvas remains editable) rather than
    // corrupting the stack.
    try {
      this.canvas.loadFromJSON(jsonStr, finish);
    } catch (e) {
      console.error('[kuaitu] 历史状态加载失败', e);
      finish();
      return false;
    }
    return true;
  }

  // 获取历史记录状态
  private getState() {
    return {
      undoCount: Math.max(0, this.currentIndex - 1),
      redoCount: Math.max(0, this.stack.length - this.currentIndex),
    };
  }

  // 清空历史记录
  private clear() {
    this.loadGen++;
    this.cancelPendingSave();
    this.stack = [];
    this.currentIndex = 0;
    this.stackBytes = 0;
    this.saveNow();
    this.gcSrcStore();
  }

  // 公开方法
  historyUpdate() {
    const { undoCount, redoCount } = this.getState();
    this.editor.emit('historyUpdate', undoCount, redoCount);
  }

  hookImportAfter() {
    this.clear();
    this.historyUpdate();
    return Promise.resolve();
  }

  undo() {
    if (this.isLoading) return;
    this.flushPendingSave();
    if (this.currentIndex <= 1) return;
    const state = this.stack[this.currentIndex - 2];
    if (!state) return;
    // Move the index only once the load really started; a busy/corrupt
    // load must not consume an undo step.
    if (this._loadState(state, 'history:undo')) {
      this.currentIndex--;
      this.historyUpdate();
    }
  }

  redo() {
    if (this.isLoading) return;
    this.flushPendingSave();
    if (this.currentIndex >= this.stack.length) return;
    const state = this.stack[this.currentIndex];
    if (!state) return;
    if (this._loadState(state, 'history:redo')) {
      this.currentIndex++;
      this.historyUpdate();
    }
  }

  hotkeyEvent(eventName: string, e: KeyboardEvent) {
    if (e.type === 'keydown') {
      switch (eventName) {
        case 'ctrl+z':
        case '⌘+z':
          this.undo();
          break;
        case 'ctrl+shift+z':
        case '⌘+shift+z':
          this.redo();
          break;
      }
    }
  }

  clearAndSaveState() {
    this.loadGen++;
    this.cancelPendingSave();
    const state = this.getCurrentState();
    this.stack = [state];
    this.currentIndex = 1;
    this.stackBytes = state.length;
    this.gcSrcStore();
    this.historyUpdate();
  }
}

export default HistoryPlugin;
