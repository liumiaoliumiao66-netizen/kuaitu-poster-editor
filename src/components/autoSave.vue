<template>
  <div class="autosave-box">
    <span>{{ status }}</span>
    <button type="button" @click="clearRecovery">清除恢复</button>
  </div>
</template>

<script setup name="AutoSave">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { Modal } from 'view-ui-plus';
import useSelect from '@/hooks/select';
import { createAutoSaveStore, fingerprintCanvas } from './autoSaveStore';
import { clearStash, getStash, isCollageBusy, setStash } from './collage/stash';

const { canvasEditor } = useSelect();
const store = createAutoSaveStore();
const status = ref('自动保存已开启');
let timer = null;
let restoring = false;
let lastHash = '';
let failedHash = '';
let failedAt = 0;
let lastSavedAt = 0;
let saveSeq = 0;
let interacting = false;
let pendingSave = false;
// Dirty gate: content events / history updates mark dirty; after:render
// alone (selection, zoom, export hide/restore) must not pay a full
// getJson()+stringify+hash of a multi-MB canvas. A cheap fingerprint
// (autoSaveStore) is the backstop for panels that mutate props and only
// renderAll without firing object:modified.
let dirty = true;
let lastFingerprint = '';
let retryTimer = null;

const hashOf = (text) => {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return `${text.length}:${hash}`;
};

const hasTransientEdit = () =>
  canvasEditor.canvas
    .getObjects()
    .some(
      (o) =>
        o &&
        (o.isEditing ||
          o.__groupTextTemp ||
          o.extension?.__tempGroupText ||
          (o.getObjects && o.getObjects().some((c) => c && c.__groupTextTemp)))
    );

// Storage is IndexedDB (disk quota) with the legacy localStorage key as
// migration source/fallback: canvas JSON embeds original photos as
// dataURLs and blows the ~5.24M-char localStorage quota on any real
// collage (4 photos x 1MB = 5.33M base64 chars).
const currentFingerprint = () => {
  try {
    return fingerprintCanvas(
      canvasEditor.canvas.getObjects(),
      getStash(),
      canvasEditor.canvas.backgroundColor || ''
    );
  } catch (e) {
    void e;
    return '';
  }
};

const saveNow = async (options = {}) => {
  if (restoring || !canvasEditor?.canvas) return;
  // No-change gate: skip serialization entirely when nothing changed
  // since the last successful save. A failed save (failedHash) still
  // retries on beforeunload syncBackup.
  const fingerprint = currentFingerprint();
  if (fingerprint && fingerprint === lastFingerprint && !failedHash) {
    dirty = false;
    return;
  }
  if (!dirty && !options.syncBackup && fingerprint && lastFingerprint) return;
  // Mid group-text-edit the canvas holds a temp copy + hidden original;
  // persisting that state makes refresh restore a duplicate with the real
  // child hidden forever. Defer until editing exits (object:removed on
  // temp removal re-triggers scheduleSave).
  if (hasTransientEdit() || isCollageBusy()) {
    scheduleSave();
    return;
  }
  let record;
  let hash;
  let sizeMb;
  try {
    const json = canvasEditor.getJson();
    // Collage overflow stash (serialised frame images) rides this record:
    // IndexedDB has disk quota, localStorage does not. Hash covers it so a
    // stash-only change still saves.
    const collageStash = getStash();
    const text = JSON.stringify(json) + JSON.stringify(collageStash);
    hash = hashOf(text);
    sizeMb = (text.length / 1048576).toFixed(1);
    if (hash === lastHash) {
      dirty = false;
      lastFingerprint = fingerprint;
      return;
    }
    // A failed save retries after a pause (transient storage errors), not
    // on every render; changed content always retries immediately.
    if (hash === failedHash && Date.now() - failedAt < 15000 && !options.syncBackup) return;
    // Monotonic savedAt: same-millisecond saves and clock steps must not
    // make load() pick a stale record over a newer one.
    lastSavedAt = Math.max(Date.now(), lastSavedAt + 1);
    record = { savedAt: lastSavedAt, json, collageStash };
  } catch (e) {
    void e;
    status.value = '自动保存失败：画布数据序列化异常';
    return;
  }
  const seq = ++saveSeq;
  // beforeunload: the async IDB write may not finish, so leave a sync
  // localStorage backup first when the canvas is small enough to fit.
  if (options.syncBackup) store.saveSyncBackup(record);
  try {
    await store.save(record);
    lastHash = hash;
    failedHash = '';
    dirty = false;
    lastFingerprint = fingerprint;
    if (seq === saveSeq) {
      const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      status.value = `已自动保存 ${time}（${sizeMb}MB）`;
    }
  } catch (e) {
    failedHash = hash;
    failedAt = Date.now();
    // Retry once after the pause instead of re-serializing on every
    // render; new edits mark dirty and retry immediately regardless.
    dirty = false;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      dirty = true;
      scheduleSave();
    }, 15000);
    if (seq === saveSeq) {
      const quota = e && (e.name === 'QuotaExceededError' || e.code === 22);
      status.value = quota
        ? `自动保存失败：浏览器存储空间不足（画布数据 ${sizeMb}MB）`
        : `自动保存失败：${(e && e.message) || '存储不可用'}（画布数据 ${sizeMb}MB）`;
    }
  }
};

const scheduleSave = () => {
  if (restoring) return;
  // Dragging fires after:render every frame; resetting a timer + later
  // getJson()/hash during the gesture steals frame time (2026-12-22 perf).
  // Pause until mouse up, then save once.
  if (interacting) {
    pendingSave = true;
    return;
  }
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    saveNow();
  }, 1000);
};
const markDirty = (opt) => {
  const target = opt?.target;
  if (target && (target.id === 'workspace' || target.type === 'GuideLine')) return;
  dirty = true;
  scheduleSave();
};
// after:render fires for selection/zoom/export too; it only schedules
// the (fingerprint-gated) check, never a blind serialization.
const onAfterRender = () => scheduleSave();
const onMouseDown = () => {
  interacting = true;
};
const onMouseUp = () => {
  interacting = false;
  if (pendingSave) {
    pendingSave = false;
    scheduleSave();
  }
};
const onBeforeUnload = () => {
  saveNow({ syncBackup: true });
};

const restore = async () => {
  // HMR remount (update pushed while editing): the canvas already holds
  // live content, possibly newer than any saved record because the old
  // localStorage save was failing. Never restore over it; persist the
  // current canvas into the new store instead.
  const live = canvasEditor.canvas
    ?.getObjects()
    .filter((item) => item.id !== 'workspace' && item.type !== 'GuideLine');
  if (live && live.length) {
    status.value = '自动保存已切换大容量存储，正在保存当前画布…';
    // HMR remount reset the stash singleton; reload it from the record
    // before saveNow overwrites the record with an empty stash.
    if (!getStash().length) {
      try {
        const loaded = await store.load();
        setStash(loaded?.record?.collageStash || []);
      } catch (e) {
        void e;
      }
    }
    saveNow();
    return;
  }
  restoring = true;
  let loaded = null;
  try {
    loaded = await store.load();
  } catch (e) {
    void e;
  }
  const saved = loaded?.record || null;
  if (saved) lastSavedAt = Math.max(lastSavedAt, saved.savedAt);
  setStash(saved?.collageStash || []);
  const objects = saved?.json?.objects || [];
  const content = objects.filter((item) => item.id !== 'workspace');
  if (!content.length) {
    restoring = false;
    return;
  }
  const workspace = objects.find((item) => item.id === 'workspace');
  status.value = '正在恢复上次画布…';
  if (workspace?.width && workspace?.height && canvasEditor.setSize) {
    canvasEditor.setSize(workspace.width, workspace.height);
  }
  const restoreGuard = setTimeout(() => {
    restoring = false;
    status.value = '恢复超时：画布已自愈，可继续编辑或清除恢复';
    if (canvasEditor.healWorkspace) canvasEditor.healWorkspace();
    else if (canvasEditor.auto) canvasEditor.auto();
    canvasEditor.canvas?.requestRenderAll();
  }, 8000);
  canvasEditor.loadJSON(JSON.stringify(saved.json), () => {
    clearTimeout(restoreGuard);
    restoring = false;
    lastHash = '';
    lastFingerprint = '';
    dirty = true;
    status.value = '已恢复上次画布';
    if (canvasEditor.healWorkspace) canvasEditor.healWorkspace();
    scheduleSave();
  });
};

let clearConfirmOpen = false;
const clearRecovery = () => {
  // Modal is non-blocking (unlike the old window.confirm): ignore repeat
  // clicks while the confirm is undecided so clearing cannot run twice.
  if (clearConfirmOpen) return;
  clearConfirmOpen = true;
  Modal.confirm({
    title: '提示',
    content: '清除自动保存并清空当前画布？',
    okText: '确定',
    cancelText: '取消',
    onOk: () => {
      clearConfirmOpen = false;
      doClearRecovery();
    },
    onCancel: () => {
      clearConfirmOpen = false;
    },
  });
};
const doClearRecovery = async () => {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  pendingSave = false;
  // Deletes both the IndexedDB record and the legacy localStorage key;
  // queued after any in-flight save so cleared data cannot resurrect.
  let clearError = null;
  try {
    await store.clear();
  } catch (e) {
    clearError = e;
  }
  try {
    localStorage.removeItem('kuaitu-collage-tree');
  } catch (e) {
    void e;
  }
  clearStash();
  const canvas = canvasEditor.canvas;
  restoring = true;
  canvas
    .getObjects()
    .filter((item) => item.id !== 'workspace')
    .forEach((item) => canvas.remove(item));
  canvas.discardActiveObject();
  canvas.requestRenderAll();
  restoring = false;
  lastHash = '';
  lastFingerprint = '';
  dirty = true;
  failedHash = '';
  // Persist the emptied canvas over any record clear() failed to delete.
  await saveNow();
  status.value = clearError
    ? '已清空画布，但旧恢复数据删除失败，刷新后请再清除一次'
    : '已清除恢复，画布已清空';
};

onMounted(() => {
  const canvas = canvasEditor.canvas;
  canvas.on('object:added', markDirty);
  canvas.on('object:removed', markDirty);
  canvas.on('object:modified', markDirty);
  canvas.on('path:created', markDirty);
  canvas.on('text:changed', markDirty);
  canvas.on('after:render', onAfterRender);
  // Panels that call saveState() (effects/quick bar/layers) emit this;
  // undo/redo/clear also land here.
  if (canvasEditor.on) canvasEditor.on('historyUpdate', markDirty);
  canvas.on('mouse:down', onMouseDown);
  canvas.on('mouse:up', onMouseUp);
  window.addEventListener('beforeunload', onBeforeUnload);
  restore();
});

onBeforeUnmount(() => {
  const canvas = canvasEditor.canvas;
  if (canvas) {
    canvas.off('object:added', markDirty);
    canvas.off('object:removed', markDirty);
    canvas.off('object:modified', markDirty);
    canvas.off('path:created', markDirty);
    canvas.off('text:changed', markDirty);
    canvas.off('after:render', onAfterRender);
    if (canvasEditor.off) canvasEditor.off('historyUpdate', markDirty);
    canvas.off('mouse:down', onMouseDown);
    canvas.off('mouse:up', onMouseUp);
  }
  window.removeEventListener('beforeunload', onBeforeUnload);
  if (timer) clearTimeout(timer);
  if (retryTimer) clearTimeout(retryTimer);
});
</script>

<style scoped lang="less">
.autosave-box {
  position: absolute;
  left: 10px;
  bottom: 10px;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: @kt-s2;
  padding: @kt-s1 @kt-s2;
  border-radius: @kt-r-btn;
  background: fade(@kt-canvas, 82%);
  color: @kt-text;
  font-size: @kt-fs-label;

  button {
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    background: @kt-surface;
    color: @kt-text;
    cursor: pointer;

    &:hover {
      background: @kt-hover-bg;
    }
  }
}
</style>
