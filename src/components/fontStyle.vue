<template>
  <div>
    <searchType
      ref="selectTypeRef"
      :typeListApi="getFontStyleTypes"
      @change="searchChange"
    ></searchType>
    <typeList
      v-show="!filters.font_style_type.$contains && !filters.name.$contains"
      :typeApi="getFontStyleTypes"
      :typeListApi="getFontStyleListByType"
      typeKey="font_style_type"
      :formatData="formatData"
      collection="font-styles"
      item-label="标题预设"
      wide
      :page-size="100"
      sortable-types
      :type-order-api="saveFontStyleTypeOrder"
      @selectType="selectType"
      @click="addItem"
      @dragend="dragItem"
    ></typeList>
    <pageList
      v-if="filters.font_style_type.$contains || filters.name.$contains"
      DOMId="fontMaterialList"
      :pageListApi="getFontStyles"
      :filters="filters"
      :formatData="formatData"
      collection="font-styles"
      item-label="标题预设"
      wide
      @click="addItem"
      @dragend="dragItem"
    ></pageList>
  </div>
</template>

<script setup name="ImportSvg">
import searchType from '@/components/common/searchType';
import typeList from '@/components/common/typeList.vue';
import pageList from '@/components/common/pageList.vue';
import useSelect from '@/hooks/select';
import useCalculate from '@/hooks/useCalculate';
import { getMaterialInfoUrl, getMaterialPreviewUrl } from '@/hooks/usePageList';
import {
  getFontStyleTypes,
  getFontStyleListByType,
  getFontStyles,
  saveFontStyleTypeOrder,
} from '@/api/material';
import { fabric } from 'fabric';
import { v4 as uuid } from 'uuid';
import { Spin, Message } from 'view-ui-plus';
import { useI18n } from 'vue-i18n';
import { stampElementKind } from '@/components/effects/elementType.js';
import { fitPointText, markPointText } from '@/components/effects/pointText.js';
import {
  applyTitleTemplate,
  getTitleTemplate,
  markTitleTemplateApplied,
} from '@/components/effects/titleTemplate.js';
import {
  TITLE_PRESET_VERSION,
  titlePresetVersionOf,
} from '@/components/effects/titlePresetVersion.js';
const { t } = useI18n();
const { canvasEditor } = useSelect();
const { isOutsideCanvas } = useCalculate();

// Sequential queue: rapid clicks on several presets must each land, never
// race each other (first invisible / second crash, 2026-12-22).
let addQueue = Promise.resolve();
const enqueueAdd = (task) => {
  addQueue = addQueue.then(task, task);
  return addQueue;
};
const withTimeout = (promise, ms, tag) =>
  Promise.race([
    Promise.resolve().then(() => promise),
    new Promise((resolve, reject) => setTimeout(() => reject(new Error(tag)), ms)),
  ]);

async function preloadPresetFont(json) {
  // @font-face is only injected by getFontList(); without it
  // FontFaceObserver in downFontByJSON waits on a font that never loads.
  try {
    if (canvasEditor.getFontList) {
      await withTimeout(canvasEditor.getFontList(), 4000, 'getFontList timeout');
    }
  } catch (e) {
    void e;
  }
  try {
    await withTimeout(canvasEditor.downFontByJSON(JSON.stringify(json)), 4000, 'font timeout');
  } catch (e) {
    void e;
  }
}

function fabricFromObject(el) {
  return new Promise((resolve, reject) => {
    const type = el && typeof el.type === 'string' ? el.type : '';
    const ctorName = type.charAt(0).toUpperCase() + type.slice(1);
    const Ctor = fabric[ctorName];
    if (!Ctor || typeof Ctor.fromObject !== 'function') {
      reject(new Error('未知标题预设类型: ' + type));
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        reject(new Error('标题预设加载超时'));
      }
    }, 8000);
    try {
      Ctor.fromObject(el, (fabricEl) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (fabricEl) resolve(fabricEl);
        else reject(new Error('标题预设解析为空'));
      });
    } catch (e) {
      if (!done) {
        done = true;
        clearTimeout(timer);
        reject(e);
      }
    }
  });
}

async function addPreset(item, event) {
  const version = titlePresetVersionOf(item);
  if (version > TITLE_PRESET_VERSION) {
    Message.error(`该标题预设由更新版本创建（v${version}），请更新编辑器后再使用`);
    return;
  }
  // v1 dispatch point: future version branches (v2...) go here; migration
  // discipline lives in titlePresetVersion.js. Stored presets without a
  // version are always read as v1 and follow the unchanged v1 path.
  return addPresetV1(item, event);
}

async function addPresetV1(item, event) {
  Spin.show({
    render: (h) => h('div', t('alert.loading_data')),
  });
  try {
    if (!item || !item.json) throw new Error('标题预设数据为空');
    await preloadPresetFont(item.json);
    const el = JSON.parse(JSON.stringify(item.json));
    el.id = uuid();
    if (!el.extension || typeof el.extension !== 'object') el.extension = {};
    const fabricEl = await fabricFromObject(el);
    fabricEl.set({ id: uuid(), visible: true, opacity: el.opacity ?? 1 });
    if (!fabricEl.extension || typeof fabricEl.extension !== 'object') {
      fabricEl.extension = el.extension;
    }
    stampElementKind(fabricEl, 'title');
    // Title presets are point text (2026-12-24): box width follows the
    // content instead of the fixed design width. Glyph-image presets
    // are not textboxes and stay untouched. Fit before addBaseType so
    // centring/drop position use the fitted box, and before the first
    // selection stamps baseSize, so the toolbar starts at 100%.
    const pointText = markPointText(fabricEl);
    if (getTitleTemplate(fabricEl)) {
      applyTitleTemplate(fabricEl);
      markTitleTemplateApplied(fabricEl);
    }
    if (pointText) fitPointText(fabricEl, { fresh: true });
    canvasEditor.addBaseType(fabricEl, event ? { event } : undefined);
    if (pointText && document.fonts && document.fonts.ready) {
      // The preset font may finish loading after the first measure;
      // refit once with true metrics (percentage baseline follows).
      document.fonts.ready.then(() => {
        if (fabricEl.canvas && fitPointText(fabricEl)) {
          fabricEl.dirty = true;
          fabricEl.canvas.requestRenderAll();
        }
      });
    }
    fabricEl.dirty = true;
    if (fabricEl.canvas) fabricEl.canvas.requestRenderAll();
  } catch (e) {
    console.error('[kuaitu] 标题预设添加失败', e);
    Message.error('标题预设添加失败: ' + (e && e.message ? e.message : e));
  } finally {
    Spin.hide();
  }
}

const dragItem = ({ e, info: item }) => {
  if (isOutsideCanvas(e.clientX, e.clientY)) return;
  enqueueAdd(() => addPreset(item, e));
};

const addItem = ({ info: item }) => {
  enqueueAdd(() => addPreset(item));
};

const selectTypeRef = ref();
const filters = reactive({
  font_style_type: {
    $contains: '',
  },
  name: {
    $contains: '',
  },
});

const formatData = (data) => {
  return data.map((item) => {
    return {
      id: item.id,
      name: item.attributes.name,
      desc: item.attributes.desc,
      json: item.attributes.json,
      version: item.attributes.version,
      src: getMaterialInfoUrl(item.attributes.img),
      previewSrc: getMaterialPreviewUrl(item.attributes.img),
    };
  });
};

const searchChange = async ({ searchKeyWord, typeValue }) => {
  filters.name.$contains = '';
  filters.font_style_type.$contains = '';
  await nextTick();
  filters.name.$contains = searchKeyWord;
  filters.font_style_type.$contains = typeValue;
};

const selectType = async (type) => {
  filters.font_style_type.$contains = type;
  selectTypeRef.value.setType(type);
  await nextTick();
};
</script>

<style scoped lang="less"></style>
