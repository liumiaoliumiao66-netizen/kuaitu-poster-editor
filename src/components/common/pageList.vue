<!--
 * @Author: 秦少卫
 * @Date: 2024-06-11 16:34:23
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-12 15:41:52
 * @Description: 分页组件
-->

<template>
  <!-- 列表 -->
  <div class="page-list-box" style="height: calc(100vh - 100px)" :id="props.DOMId">
    <Scroll
      :key="props.DOMId"
      v-if="showScroll"
      :on-reach-bottom="nextPage"
      :height="scrollHeight"
      :distance-to-edge="[-1, -1]"
    >
      <div class="img-box" :class="{ wide }" v-if="pageData.length">
        <!-- 列表 -->
        <div class="img-item" v-for="info in pageData" :key="info.id">
          <span
            v-if="collection"
            class="del-btn"
            :title="'删除' + itemLabel"
            @click.stop="deleteItem(info)"
          >
            <Icon type="md-trash" />
          </span>
          <Tooltip :content="info.name" placement="top">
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
          </Tooltip>
        </div>
      </div>
      <Spin size="large" fix :show="pageLoading"></Spin>
      <Divider plain v-if="isDownBottom">{{ pageData.length ? '已经到底了' : '暂无内容' }}</Divider>
    </Scroll>
  </div>
</template>

<script name="ImportJson" setup>
import usePageList from '@/hooks/usePageList';
import { Modal, Message } from 'view-ui-plus';
const baseURL = import.meta.env.APP_APIHOST;

const emit = defineEmits(['back', 'click', 'dragend']);

const props = defineProps({
  pageListApi: {
    type: Function,
  },
  filters: {
    type: Object,
  },
  DOMId: {
    type: String,
    default: '',
  },
  formatData: {
    type: Function,
  },
  collection: {
    type: String,
    default: '',
  },
  itemLabel: {
    type: String,
    default: '素材',
  },
  // 宽预览（标题预设）：同 typeList，2 列宽卡放大横图字形
  wide: {
    type: Boolean,
    default: false,
  },
});

const sort = [];

// 通用分页
const {
  pageData,
  showScroll,
  scrollHeight,
  isDownBottom,
  pageLoading,
  startPage,
  startGetList,
  nextPage,
} = usePageList({
  el: '#' + props.DOMId,
  apiClient: props.pageListApi,
  filters: props.filters,
  sort,
  fields: [],
  formatData: props.formatData,
});

onMounted(async () => {
  startPage();
});

defineExpose({
  startGetList,
  startPage,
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
      startGetList();
    },
  });
}
</script>
<style scoped lang="less">
.page-list-box {
  margin-top: @kt-s3;
}
:deep(.ivu-scroll-container) {
  div.ivu-scroll-loader:first-child {
    height: 0;
  }
}
:deep(.ivu-divider-horizontal) {
  &.ivu-divider-with-text-center {
    margin-bottom: 0;
  }
}
:deep(.ivu-tooltip-rel) {
  display: block;
  position: relative;
  width: 100%;
  height: 100%;
}

:deep(.ivu-tooltip) {
  display: block;
  height: 100%;
  width: 100%;
}

.img-box {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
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
    aspect-ratio: 1 / 1;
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
