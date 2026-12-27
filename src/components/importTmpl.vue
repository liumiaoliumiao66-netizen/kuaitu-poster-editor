<!--
 * @Author: 秦少卫
 * @Date: 2022-09-03 19:16:55
 * @LastEditors: 秦少卫
 * @LastEditTime: 2025-03-18 19:01:39
 * @Description: 导入模板
-->

<template>
  <div>
    <!-- 搜索组件 -->
    <div class="search-box kt-panel-head">
      <Select
        class="select"
        v-model="typeValue"
        @on-change="changeSelectType"
        :disabled="pageLoading"
      >
        <Option v-for="item in typeList" :value="item.value" :key="item.value">
          {{ item.label }}
        </Option>
      </Select>
      <Input
        class="input"
        :placeholder="`在${typeText}中搜索`"
        v-model="searchKeyWord"
        search
        :disabled="pageLoading"
        @on-search="startGetList"
      />
    </div>
    <!-- 列表 -->
    <div style="height: calc(100vh - 108px)" id="myTemplBox">
      <Scroll
        key="mysscroll"
        v-if="showScroll"
        :on-reach-bottom="nextPage"
        :height="scrollHeight"
        :distance-to-edge="[-1, -1]"
      >
        <!-- 列表 -->
        <div class="list-box">
          <Tooltip :content="info.name" v-for="info in pageData" :key="info.id" placement="top">
            <div
              class="tmpl-img-box"
              draggable="true"
              @dragstart="onDragStart($event, info)"
              @click="getTempData(info)"
            >
              <span class="del-btn" title="删除模板" @click.stop="deleteTemplate(info)">
                <Icon type="md-trash" />
              </span>
              <Image lazy :src="info.previewSrc" fit="contain" height="100%" :alt="info.name" />
            </div>
          </Tooltip>
        </div>
        <Spin size="large" fix :show="pageLoading"></Spin>

        <Divider plain v-if="isDownBottm">已经到底了</Divider>
      </Scroll>
    </div>
  </div>
</template>

<script setup name="ImportTmpl">
import useSelect from '@/hooks/select';
import usePageList from '@/hooks/pageList';
import { Spin, Modal, Message } from 'view-ui-plus';
import { debounce } from 'lodash-es';

import { useI18n } from 'vue-i18n';
import { useRouter, useRoute } from 'vue-router';
const router = useRouter();
const route = useRoute();
const { t } = useI18n();
const { canvasEditor } = useSelect();

const {
  startPage,
  typeValue,
  typeText,
  typeList,
  pageLoading,
  pageData,
  searchKeyWord,
  isDownBottm,
  startGetList,
  nextPage,
  showScroll,
  scrollHeight,
  getInfo,
} = usePageList({
  typeUrl: 'templ-types',
  listUrl: 'templs',
  searchTypeKey: 'templ_type',
  searchWordKey: 'name',
  pageSize: 10,
  scrollElement: '#myTemplBox',
  fields: ['name'],
});

// 默认分类 20（本地库的模板分类）；服务端没有该分类时回退到「全部」，
// 否则下拉空白且列表被过滤成空
typeValue.value = 20;
watch(typeList, (list) => {
  if (typeValue.value === 20 && list.length > 1 && !list.some((item) => item.value === 20)) {
    typeValue.value = '';
    startGetList();
  }
});

// 拖拽模板到画布
const onDragStart = (e, info) => {
  if (!e.dataTransfer) return;
  e.dataTransfer.setData('application/x-kuaitu-template', String(info.id));
  e.dataTransfer.effectAllowed = 'copy';
};

onMounted(() => {
  startPage();
  getTemplInfo();
});

const escapeHtml = (str) =>
  String(str ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

// 获取模板数据
let loadingTemp = false;
const getTempData = async (info) => {
  if (loadingTemp) return;
  loadingTemp = true;
  Spin.show({
    render: (h) => h('div', t('alert.loading_data')),
  });
  try {
    const infoRes = await getInfo(info.id);
    const json = infoRes?.data?.data?.attributes?.json;
    if (!json) throw new Error('模板数据为空');
    if (route.query.admin) {
      router.replace('/?tempId=' + info.id + '&admin=true');
    } else {
      router.replace('/?tempId=' + info.id);
    }
    // mergeJSON 回调关 Spin；同步抛错走 catch 关，避免遮罩永挂
    canvasEditor.mergeJSON(JSON.stringify(json), () => Spin.hide());
  } catch (error) {
    Spin.hide();
    Message.error('模板加载失败，请重试');
  } finally {
    loadingTemp = false;
  }
};

const getTemplInfo = async () => {
  const tempId = Array.isArray(route.query.tempId) ? route.query.tempId[0] : route.query.tempId;
  if (!tempId) return;
  try {
    const infoRes = await getInfo(tempId);
    const json = infoRes?.data?.data?.attributes?.json;
    if (!json) return;
    canvasEditor.loadJSON(JSON.stringify(json), () => Spin.hide());
  } catch (error) {
    console.log(error);
  }
};

const deleteTemplate = (info) => {
  Modal.confirm({
    title: '删除确认',
    // 模板名转义后再进 HTML，防名称里的标签注入
    content: `<p>确定删除模板「${escapeHtml(info.name)}」吗？删除后不可恢复。</p>`,
    okText: '删除',
    cancelText: '取消',
    onOk: async () => {
      try {
        const host = import.meta.env.APP_APIHOST || 'http://localhost:1337';
        const res = await fetch(`${host}/api/templs/${info.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        Message.success('模板已删除');
        startGetList();
      } catch (error) {
        // 删除失败不能假装成功刷新列表
        Message.error('删除失败，请重试');
      }
    },
  });
};
const changeSelectType = debounce(() => {
  startGetList();
}, 100);
</script>

<style scoped lang="less">
.list-box {
  :deep(.ivu-tooltip),
  :deep(.ivu-tooltip-rel) {
    display: block;
    min-width: 0;
    width: 100%;
    height: 100%;
  }
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: @kt-grid-gap;
  margin: @kt-s3;
}

.tmpl-img-box {
  position: relative;
  width: 100%;
  .del-btn {
    position: absolute;
    top: 4px;
    right: 4px;
    z-index: 2;
    width: 22px;
    height: 22px;
    line-height: 22px;
    text-align: center;
    border-radius: @kt-r-badge;
    background: @kt-danger;
    color: @kt-canvas;
    cursor: pointer;
    opacity: 0;
  }
  &:hover .del-btn {
    opacity: 1;
  }
  cursor: pointer;
  border-radius: @kt-r-btn;
  overflow: hidden;
  &:hover {
    :deep(.ivu-image-img) {
      opacity: 0.8;
    }
  }
}
</style>
