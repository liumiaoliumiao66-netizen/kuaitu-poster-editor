<!--
 * @Author: 秦少卫
 * @Date: 2024-05-17 15:31:24
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-07-06 17:16:52
 * @Description: 素材列表
-->

<template>
  <div>
    <!-- 搜索组件 -->
    <searchType
      ref="selectTypeRef"
      :typeListApi="getMaterialTypes"
      @change="searchChange"
    ></searchType>

    <!-- 分类列表 -->
    <typeList
      v-show="!filters.material_type.$contains && !filters.name.$contains"
      :typeApi="getMaterialTypes"
      :typeListApi="getMaterialsByType"
      typeKey="material_type"
      :formatData="formatData"
      collection="materials"
      item-label="素材"
      @selectType="selectType"
      @click="addItem"
      @dragend="dragItem"
    ></typeList>

    <!-- 搜索分页列表 -->
    <pageList
      v-if="filters.material_type.$contains || filters.name.$contains"
      DOMId="materialList"
      :pageListApi="getMaterials"
      :filters="filters"
      @click="addItem"
      :formatData="formatData"
      collection="materials"
      item-label="素材"
      @dragend="dragItem"
    ></pageList>
  </div>
</template>

<script setup name="Material">
import searchType from '@/components/common/searchType';
import typeList from '@/components/common/typeList.vue';
import pageList from '@/components/common/pageList.vue';
import useSelect from '@/hooks/select';
import { getMaterialInfoUrl, getMaterialPreviewUrl } from '@/hooks/usePageList';
import { getMaterialTypes, getMaterialsByType, getMaterials } from '@/api/material';
import useCalculate from '@/hooks/useCalculate';
import { stampElementKind } from '@/components/effects/elementType.js';
import { useRoute } from 'vue-router';

const { canvasEditor } = useSelect();
const route = useRoute();

const { isOutsideCanvas } = useCalculate();
const selectTypeRef = ref();

const filters = reactive({
  material_type: {
    $contains: '',
  },
  name: {
    $contains: '',
  },
});

// 分页格式化
const formatData = (data) => {
  if (!Array.isArray(data)) return [];
  return data.map((item) => {
    const attrs = item?.attributes || {};
    return {
      id: item?.id,
      name: attrs.name || '',
      desc: attrs.desc || '',
      src: getMaterialInfoUrl(attrs.img),
      previewSrc: getMaterialPreviewUrl(attrs.img),
    };
  });
};

// 搜索改变
const searchChange = async ({ searchKeyWord, typeValue }) => {
  filters.name.$contains = '';
  filters.material_type.$contains = '';
  await nextTick();
  filters.name.$contains = searchKeyWord || '';
  filters.material_type.$contains = typeValue || '';
};

// 分类列表选择
const selectType = async (type) => {
  filters.material_type.$contains = type;
  selectTypeRef.value?.setType?.(type);
  await nextTick();
};

// createImgByElement 加载失败时永不 settle，加超时避免点击无反应假死
const createImg = (target) => {
  if (!target || !target.src) return Promise.resolve(null);
  return Promise.race([
    canvasEditor.createImgByElement(target),
    new Promise((resolve) => setTimeout(() => resolve(null), 15000)),
  ]).catch(() => null);
};

// 按照类型渲染
const dragItem = async ({ e }) => {
  if (!e || isOutsideCanvas(e.clientX, e.clientY)) return;
  const imgItem = await createImg(e.target);
  if (!imgItem) return;
  stampElementKind(imgItem, 'material');
  canvasEditor.addBaseType(imgItem, {
    scale: true,
    event: e,
  });
};

const addItem = async ({ e, kind = 'material' }) => {
  const imgItem = await createImg(e?.target);
  if (!imgItem) return;
  stampElementKind(imgItem, kind);
  canvasEditor.addBaseType(imgItem, {
    scale: true,
  });
};

onMounted(async () => {
  // 默认添加图片（?loadFile=<url>）
  const loadFile = route?.query?.loadFile;
  const url = Array.isArray(loadFile) ? loadFile[0] : loadFile;
  if (!url || typeof url !== 'string') return;
  // 不用 Utils.insertImgFile：它无 onerror（坏 URL 永挂）且把 img 插进 body 可见
  const image = await new Promise((resolve) => {
    const imgEl = document.createElement('img');
    imgEl.onload = () => resolve(imgEl);
    imgEl.onerror = () => resolve(null);
    imgEl.src = url;
  });
  if (!image) return;
  // addItem 解构 { e }，此前传 { target } 导致 e.target 崩溃
  await addItem({ e: { target: image }, kind: 'image' });
});
</script>

<style scoped lang="less"></style>
