<!--
 * @Author: 秦少卫
 * @Date: 2024-06-11 16:17:17
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-12 15:43:54
 * @Description: 列表组件
-->

<template>
  <div class="material-type" ref="listRef" :class="{ saving }">
    <div
      class="item"
      v-for="(item, index) in materialTypeList"
      :key="item.id"
      :data-type-id="item.id"
      :class="{ dragging: draggingId === item.id }"
    >
      <div class="top">
        <button
          v-if="sortableTypes"
          type="button"
          class="cat-btn drag-handle"
          title="拖动排序"
          aria-label="拖动排序"
          @pointerdown="onHandleDown($event, item, index)"
          @click.stop.prevent
        >
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <circle cx="9" cy="6" r="1.7" fill="currentColor" />
            <circle cx="15" cy="6" r="1.7" fill="currentColor" />
            <circle cx="9" cy="12" r="1.7" fill="currentColor" />
            <circle cx="15" cy="12" r="1.7" fill="currentColor" />
            <circle cx="9" cy="18" r="1.7" fill="currentColor" />
            <circle cx="15" cy="18" r="1.7" fill="currentColor" />
          </svg>
        </button>
        <h3>{{ item.name }}</h3>
        <button
          v-if="sortableTypes"
          type="button"
          class="cat-btn pin-btn"
          :class="{ active: item.pinned }"
          :title="item.pinned ? '取消置顶' : '置顶分类'"
          :aria-label="item.pinned ? '取消置顶' : '置顶分类'"
          @click.stop="togglePin(item)"
        >
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path
              d="M15.5 3.5v4.6l2.7 2.7v1.7h-5.2v6l-1.5 2-1.5-2v-6H4.8v-1.7l2.7-2.7V3.5h8z"
              :fill="item.pinned ? 'currentColor' : 'none'"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <Button type="text" size="small" @click="emit('selectType', item.id)">查看更多</Button>
      </div>
      <div class="img-box" :class="{ wide }">
        <div class="img-item" v-for="info in item.list" :key="info.id">
          <span
            v-if="collection"
            class="del-btn"
            :title="'删除' + itemLabel"
            @click.stop="deleteItem(info)"
          >
            <Icon type="md-trash" />
          </span>
          <Image
            lazy
            :src="info.src"
            @click="(e) => emit('click', { info, e })"
            @dragend="(e) => emit('dragend', { info, e })"
            fit="contain"
            width="100%"
            height="100%"
            :alt="info.name"
          />
        </div>
      </div>
      <div
        v-if="
          sortableTypes &&
          item.pinned &&
          index < materialTypeList.length - 1 &&
          !materialTypeList[index + 1].pinned
        "
        class="pin-divider"
      >
        <span>置顶</span>
      </div>
    </div>
    <div v-if="draggingId !== null" class="insert-line" :style="{ top: insertTop + 'px' }"></div>
  </div>
</template>

<script name="ImportJson" setup>
const baseURL = import.meta.env.APP_APIHOST;

import { Modal, Message } from 'view-ui-plus';
const emit = defineEmits(['click', 'dragend', 'selectType']);

const props = defineProps({
  typeApi: {
    type: Function,
  },
  typeListApi: {
    type: Function,
  },
  typeKey: {
    type: String,
  },
  collection: {
    type: String,
    default: '',
  },
  // 词汇统一：标题预设 / 素材（删除文案按面板区分，不再笼统「预设」）
  itemLabel: {
    type: String,
    default: '素材',
  },
  // 宽预览（标题预设）：预览图多为 320x80/320x110 横图，
  // 4 列小卡里字形只有约 42px 宽看不清；宽卡 2 列放大到约 108px
  wide: {
    type: Boolean,
    default: false,
  },
  formatData: {
    type: Function,
  },
  // 分类拖动排序+置顶（四期 Q11）：opt-in，仅标题预设面板开启；
  // 素材面板不传，行为与原来完全一致。顺序存本地库，禁止 localStorage。
  sortableTypes: {
    type: Boolean,
    default: false,
  },
  typeOrderApi: {
    type: Function,
    default: null,
  },
  // 每分类默认拉取条数：opt-in，默认 8 保持素材面板「每分类 8 条 + 查看更多」行为不变；
  // 标题面板传大值，一分类全部展示、滚动查看
  pageSize: {
    type: Number,
    default: 8,
  },
});

// 素材分类
const materialTypeList = ref([]);
const listRef = ref(null);
const saving = ref(false);
const draggingId = ref(null);
const insertTop = ref(0);

// 不变量：置顶分类在前段成组，组内保持相对顺序（稳定分区）
const partitionPinned = (list) => [
  ...list.filter((i) => i.pinned),
  ...list.filter((i) => !i.pinned),
];

const getMaterialTypesHandler = async () => {
  const res = await props.typeApi();
  const list = res.data.data.map((item) => {
    return {
      name: item.attributes.name,
      id: item.id,
      pinned: !!item.attributes.pinned,
      list: [],
    };
  });
  materialTypeList.value = props.sortableTypes ? partitionPinned(list) : list;
};

const getMaterialsByTypeHandler = async () => {
  let i = 0;
  for (const item of materialTypeList.value) {
    const res = await props.typeListApi({
      populate: {
        img: '*',
      },
      filters: {
        [props.typeKey]: {
          $eq: item.id,
        },
      },
      pagination: {
        page: 1,
        pageSize: props.pageSize,
      },
    });
    materialTypeList.value[i].list = props.formatData(res.data.data);

    i++;
  }
};

onMounted(async () => {
  await getMaterialTypesHandler();
  await getMaterialsByTypeHandler();
});

async function deleteItem(info) {
  if (!props.collection) return;
  Modal.confirm({
    title: '删除确认',
    content: `<p>确定删除该${props.itemLabel}吗？删除后不可恢复。</p>`,
    okText: '删除',
    cancelText: '取消',
    onOk: async () => {
      await fetch(`${baseURL}/api/${props.collection}/${info.id}`, { method: 'DELETE' });
      Message.success('已删除');
      getMaterialsByTypeHandler();
    },
  });
}

// ---------- 分类排序/置顶（四期 Q11） ----------
const snapshotList = () => materialTypeList.value.map((i) => ({ ...i }));

const applyServerOrder = (order) => {
  if (!Array.isArray(order) || order.length !== materialTypeList.value.length) return;
  const byId = new Map(materialTypeList.value.map((i) => [String(i.id), i]));
  const next = [];
  for (const entry of order) {
    const item = byId.get(String(entry.id));
    if (!item) return; // 与本地集合对不上就不动，避免半套顺序
    item.pinned = !!entry.pinned;
    next.push(item);
  }
  materialTypeList.value = partitionPinned(next);
};

// 乐观更新后保存；失败回滚快照并提示，再重拉服务端顺序对齐
// （POST 超时但服务端已写时，以服务端为准，不留永久不一致）
const persistOrder = async (snapshot) => {
  if (!props.typeOrderApi) return;
  saving.value = true;
  try {
    const res = await props.typeOrderApi(
      materialTypeList.value.map((i) => ({ id: i.id, pinned: !!i.pinned }))
    );
    applyServerOrder(res && res.data && res.data.data && res.data.data.order);
  } catch (e) {
    materialTypeList.value = snapshot;
    Message.error('分类顺序保存失败，已恢复原顺序');
    try {
      const res = await props.typeApi();
      applyServerOrder(res.data.data.map((t) => ({ id: t.id, pinned: !!t.attributes.pinned })));
    } catch (err) {
      void err;
    }
  } finally {
    saving.value = false;
  }
};

const sameOrder = (a, b) =>
  a.length === b.length &&
  a.every((item, idx) => item.id === b[idx].id && !!item.pinned === !!b[idx].pinned);

// 置顶=移到置顶组末尾；取消置顶=落到未置顶组顶部（紧挨置顶组下方）。
// 两种情况插入下标都是「其余分类中的置顶数」。
const togglePin = (item) => {
  if (saving.value || draggingId.value !== null) return;
  const snapshot = snapshotList();
  const rest = materialTypeList.value.filter((i) => i.id !== item.id);
  const pinnedRest = rest.filter((i) => i.pinned).length;
  item.pinned = !item.pinned;
  rest.splice(pinnedRest, 0, item);
  materialTypeList.value = rest;
  persistOrder(snapshot);
};

// pointer 自定义拖拽（不用 HTML5 DnD：要 Esc 取消、区域外取消、插入线、自动滚动）
let drag = null;

const findScrollParent = (el) => {
  let node = el && el.parentElement;
  while (node) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
};

const computeInsertSlot = (clientY) => {
  const els = listRef.value ? [...listRef.value.querySelectorAll('.item')] : [];
  let slot = els.length;
  for (let k = 0; k < els.length; k++) {
    const rect = els[k].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      slot = k;
      break;
    }
  }
  if (els.length) {
    insertTop.value =
      slot < els.length
        ? els[slot].offsetTop - 1
        : els[els.length - 1].offsetTop + els[els.length - 1].offsetHeight - 1;
  }
  return slot;
};

const startDragVisual = () => {
  const container = listRef.value;
  const rect = container.getBoundingClientRect();
  const ghost = document.createElement('div');
  ghost.textContent = drag.item.name + (drag.item.pinned ? ' · 置顶' : '');
  ghost.style.cssText = [
    'position:fixed',
    'z-index:9999',
    'pointer-events:none',
    `left:${rect.left + 12}px`,
    `width:${rect.width - 24}px`,
    'padding:6px 12px',
    'background:#2e2e2e',
    'border:1px solid #2d8cf0',
    'border-radius:6px',
    'color:#e8e8e8',
    'font-size:13px',
    'font-weight:600',
    'box-shadow:0 6px 18px rgba(0,0,0,.45)',
    'opacity:.94',
  ].join(';');
  document.body.appendChild(ghost);
  drag.ghost = ghost;
  drag.scrollParent = findScrollParent(container);
  document.body.style.userSelect = 'none';
  document.body.style.cursor = 'grabbing';
  draggingId.value = drag.item.id;
  const tick = () => {
    if (!drag || !drag.active) return;
    const sp = drag.scrollParent;
    if (sp) {
      const r = sp.getBoundingClientRect();
      if (drag.lastY < r.top + 48) sp.scrollTop -= Math.max(2, (r.top + 48 - drag.lastY) / 4);
      else if (drag.lastY > r.bottom - 48)
        sp.scrollTop += Math.max(2, (drag.lastY - (r.bottom - 48)) / 4);
    }
    drag.slot = computeInsertSlot(drag.lastY);
    drag.raf = requestAnimationFrame(tick);
  };
  drag.raf = requestAnimationFrame(tick);
};

const cleanupDrag = () => {
  if (!drag) return;
  if (drag.raf) cancelAnimationFrame(drag.raf);
  if (drag.ghost) drag.ghost.remove();
  document.body.style.userSelect = '';
  document.body.style.cursor = '';
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragUp);
  window.removeEventListener('pointercancel', onDragCancel);
  window.removeEventListener('keydown', onDragKey, true);
  draggingId.value = null;
  drag = null;
};

const onDragMove = (e) => {
  if (!drag) return;
  drag.lastY = e.clientY;
  drag.lastX = e.clientX;
  if (!drag.active) {
    if (Math.abs(e.clientY - drag.startY) < 4) return;
    drag.active = true;
    startDragVisual();
  }
  if (drag.ghost) drag.ghost.style.top = `${e.clientY - drag.grabOffsetY}px`;
  drag.slot = computeInsertSlot(e.clientY);
};

const onDragKey = (e) => {
  if (e.key === 'Escape' && drag) {
    e.preventDefault();
    e.stopPropagation();
    cleanupDrag(); // Esc 取消：顺序不变
  }
};

const onDragCancel = () => cleanupDrag();

const onDragUp = (e) => {
  if (!drag) return;
  const wasActive = drag.active;
  const { item, index, slot } = drag;
  // 在面板可见区域外松开 = 取消，不改顺序
  const boundsEl = drag.scrollParent || listRef.value;
  const bounds = boundsEl ? boundsEl.getBoundingClientRect() : null;
  const outside =
    bounds &&
    (e.clientX < bounds.left - 4 ||
      e.clientX > bounds.right + 4 ||
      e.clientY < bounds.top - 4 ||
      e.clientY > bounds.bottom + 4);
  const pointerY = e.clientY;
  const divider = listRef.value ? listRef.value.querySelector('.pin-divider') : null;
  const dividerMid = divider
    ? divider.getBoundingClientRect().top + divider.offsetHeight / 2
    : null;
  cleanupDrag();
  if (!wasActive || outside || slot === null || slot === undefined) return;

  const snapshot = snapshotList();
  const rest = materialTypeList.value.filter((i) => i.id !== item.id);
  // slot 是全列表插入位，换算到移除被拖项后的下标
  const insertAt = slot > index ? slot - 1 : slot;
  const pinnedRest = rest.filter((i) => i.pinned).length;
  let pinned;
  if (insertAt < pinnedRest) pinned = true;
  else if (insertAt > pinnedRest) pinned = false;
  else if (dividerMid !== null) {
    // 正好落在分隔线槽位：指针在分隔线上方=进置顶组末尾，下方=未置顶组顶部
    // （含唯一置顶项被拖走、其余置顶数为 0 的情况）
    pinned = pointerY < dividerMid;
  } else {
    pinned = !!item.pinned; // 无置顶/全置顶时拖动不改变置顶状态，用置顶按钮
  }
  item.pinned = pinned;
  rest.splice(insertAt, 0, item);
  const next = partitionPinned(rest);
  if (sameOrder(next, snapshot)) return;
  materialTypeList.value = next;
  persistOrder(snapshot);
};

const onHandleDown = (e, item, index) => {
  if (saving.value || drag) return;
  if (e.button !== undefined && e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const header = e.currentTarget.closest('.top');
  drag = {
    item,
    index,
    startY: e.clientY,
    lastY: e.clientY,
    lastX: e.clientX,
    grabOffsetY: header ? e.clientY - header.getBoundingClientRect().top : 14,
    active: false,
    slot: null,
    ghost: null,
    raf: 0,
    scrollParent: null,
  };
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragUp);
  window.addEventListener('pointercancel', onDragCancel);
  window.addEventListener('keydown', onDragKey, true);
};

onBeforeUnmount(() => cleanupDrag());
</script>
<style scoped lang="less">
.material-type {
  position: relative;
  &.saving .cat-btn {
    pointer-events: none;
    opacity: @kt-disabled-opacity;
  }
}
.item {
  &.dragging {
    opacity: 0.35;
  }
  .top {
    display: flex;
    width: 100%;
    justify-content: space-between;
    align-items: center;
    gap: @kt-s1;
    padding: @kt-s2 @kt-s3;
    color: @kt-text;
    h3 {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: @kt-fs-head;
      font-weight: @kt-fw-head;
    }
  }
}
.cat-btn {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: @kt-r-ctl;
  color: @kt-muted;
  transition: background @kt-transition, color @kt-transition;
  &:hover {
    background: @kt-hover-bg;
    color: @kt-text;
  }
  &:focus-visible {
    outline: none;
    box-shadow: @kt-focus-ring;
  }
}
.drag-handle {
  cursor: grab;
  touch-action: none;
  margin-left: -6px;
  &:active {
    cursor: grabbing;
  }
}
.pin-btn {
  cursor: pointer;
  &.active {
    color: @kt-blue;
  }
}
.pin-divider {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  margin: 0 @kt-s3 @kt-s2;
  color: @kt-muted;
  font-size: @kt-fs-aux;
  &::before,
  &::after {
    content: '';
    flex: 1;
    height: 1px;
    background: @kt-line;
  }
}
.insert-line {
  position: absolute;
  left: @kt-s3;
  right: @kt-s3;
  height: 2px;
  border-radius: 2px;
  background: @kt-blue;
  z-index: 5;
  pointer-events: none;
}

.img-box {
  background: @kt-surface;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: @kt-grid-gap;
  padding: @kt-s2;
  background: @kt-surface;
  border-radius: @kt-r-panel;
  margin: 0 @kt-s3 @kt-s3;
  .del-btn {
    position: absolute;
    top: 2px;
    right: 2px;
    z-index: 2;
    width: 20px;
    height: 20px;
    line-height: 20px;
    text-align: center;
    border-radius: @kt-r-badge;
    background: @kt-danger;
    color: @kt-canvas;
    cursor: pointer;
    opacity: 0;
  }
  .img-item:hover .del-btn {
    opacity: 1;
  }
  .img-item {
    position: relative;
    aspect-ratio: 6 / 7;
    border-radius: @kt-r-btn;
    padding: @kt-s1 @kt-s2;
    cursor: pointer;
    &:hover {
      background: @kt-hover-bg;
    }
  }
  &.wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    .img-item {
      aspect-ratio: 5 / 2;
      padding: @kt-s2;
    }
  }
}
</style>
