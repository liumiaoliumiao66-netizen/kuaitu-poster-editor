<!--
 * @Author: 秦少卫
 * @Date: 2022-09-03 19:16:55
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-05-11 15:49:01
 * @LastEditors: 秦少卫
 * @LastEditTime: 2023-04-10 14:33:18
 * @Description: 保存文件
-->

<template>
  <div class="save-box">
    <Button class="clear-btn" type="text" title="清空画布全部内容（不可撤销）" @click="beforeClear">
      {{ $t('save.empty') }}
    </Button>
    <Dropdown @on-click="saveWith">
      <Button type="primary">
        {{ $t('save.down') }}
        <Icon type="ios-arrow-down"></Icon>
      </Button>
      <template #list>
        <DropdownMenu>
          <DropdownItem name="saveMyClould">{{ $t('save.save_my_spase') }}</DropdownItem>
          <DropdownItem name="saveImg" divided>{{ $t('save.save_as_picture') }}</DropdownItem>
          <DropdownItem name="saveJpg">导出 JPG（可调大小）</DropdownItem>
          <DropdownItem name="saveSvg">{{ $t('save.save_as_svg') }}</DropdownItem>
          <DropdownItem name="clipboard" divided>{{ $t('save.copy_to_clipboard') }}</DropdownItem>
          <DropdownItem name="clipboardBase64">{{ $t('save.copy_to_clipboardstr') }}</DropdownItem>
          <DropdownItem name="saveJson" divided>{{ $t('save.save_as_json') }}</DropdownItem>
          <DropdownItem name="saveBatch">批量导出多尺寸</DropdownItem>
        </DropdownMenu>
      </template>
    </Dropdown>
    <Modal v-model="jpgModal" title="导出 JPG" @on-ok="doSaveJpg" ok-text="导出" cancel-text="取消">
      <div class="export-row">
        <span>导出范围</span>
        <label>
          <input type="radio" value="crop" v-model="jpgMode" @change="updateJpgPreview" />
          裁切（仅画布尺寸）
        </label>
        <label>
          <input type="radio" value="expand" v-model="jpgMode" @change="updateJpgPreview" />
          扩图（保留超界效果）
        </label>
      </div>
      <div class="export-row">
        <span>文件名</span>
        <input type="text" class="export-text" v-model="jpgName" spellcheck="false" />
        <span class="export-ext">.jpg</span>
      </div>
      <div class="export-row">
        <span>导出路径</span>
        <input type="text" class="export-text" v-model="exportDir" spellcheck="false" />
      </div>
      <div class="export-row">
        <span>质量</span>
        <input
          type="range"
          min="5"
          max="100"
          step="1"
          v-model.number="jpgQuality"
          @input="updateJpgPreview"
        />
        <span class="export-num">{{ jpgQuality }}%</span>
      </div>
      <div class="export-row">
        <span>目标大小 KB（0=不限）</span>
        <input
          type="number"
          min="0"
          v-model.number="jpgTargetKB"
          @input="updateJpgPreview"
          style="width: 90px"
        />
      </div>
      <div class="export-row">
        <span>导出倍率</span>
        <label v-for="n in [1, 2, 3]" :key="n">
          <input type="radio" :value="n" v-model.number="jpgScale" @change="updateJpgPreview" />
          {{ n }}x
        </label>
        <span>{{ jpgWidth }}×{{ jpgHeight }}</span>
      </div>
      <p class="export-estimate">
        预估文件大小：约 {{ jpgSizeKB }} KB
        <span v-if="jpgTargetKB">（实际质量 {{ jpgRealQuality }}%）</span>
        <span v-if="jpgOverTarget" class="warn">
          已用最低质量仍超过目标大小，导出文件将大于目标
        </span>
        <span v-if="jpgFallback" class="warn">
          mozjpeg 不可用，已回退浏览器编码（低于100可能4:2:0）
        </span>
        <span v-else>（mozjpeg 4:4:4 无色度抽样）</span>
        <span v-if="jpgCapped" class="warn">画布过大，导出尺寸已封顶为实际像素（不插值放大）</span>
      </p>
    </Modal>
    <Modal v-model="pngModal" title="导出 PNG" @on-ok="doSavePng" ok-text="导出" cancel-text="取消">
      <div class="export-row">
        <span>导出范围</span>
        <span>仅画布内（不含画布外背景）</span>
      </div>
      <div class="export-row">
        <span>文件名</span>
        <input type="text" class="export-text" v-model="pngName" spellcheck="false" />
        <span class="export-ext">.png</span>
      </div>
      <div class="export-row">
        <span>导出路径</span>
        <input type="text" class="export-text" v-model="exportDir" spellcheck="false" />
      </div>
      <div class="export-row">
        <span>导出倍率</span>
        <label v-for="n in [1, 2, 3]" :key="n">
          <input type="radio" :value="n" v-model.number="pngScale" @change="updatePngPreview" />
          {{ n }}x
        </label>
        <span>{{ pngWidth }}×{{ pngHeight }}</span>
      </div>
      <p class="export-estimate">
        预估文件大小：约 {{ pngSizeKB }} KB
        <span v-if="pngCapped" class="warn">画布过大，导出尺寸已封顶为实际像素（不插值放大）</span>
      </p>
      <p class="export-estimate">倍率越大越清晰，文件也越大；1x 为画布原始尺寸。</p>
    </Modal>
    <Modal
      v-model="batchModal"
      title="批量导出多尺寸"
      @on-ok="doSaveBatch"
      ok-text="导出"
      cancel-text="取消"
    >
      <div class="export-row">
        <span>文件名前缀</span>
        <input type="text" class="export-text" v-model="batchName" spellcheck="false" />
        <span class="export-ext">-720x960.png 等</span>
      </div>
      <div class="export-row">
        <span>导出路径</span>
        <input type="text" class="export-text" v-model="exportDir" spellcheck="false" />
      </div>
      <p class="export-estimate">
        导出 720 / 1080 / 540 / 360 四种宽度的 PNG，同名文件自动加序号不覆盖。
      </p>
    </Modal>
  </div>
</template>

<script setup name="save-bar">
import { Modal } from 'view-ui-plus';
import useSelect from '@/hooks/select';
import useMaterial from '@/hooks/useMaterial';
import { debounce } from 'lodash-es';
import { useI18n } from 'vue-i18n';
import { Spin } from 'view-ui-plus';
import { useRoute } from 'vue-router';
import { Message } from 'view-ui-plus';
import { getExportDir, setExportDir, defaultExportName } from '../../packages/core/exportFile';
const route = useRoute();

const { createTmplByCommon, updataTemplInfo, routerToId } = useMaterial();

const { t } = useI18n();

const { canvasEditor } = useSelect();
const cbMap = {
  async clipboard() {
    try {
      await canvasEditor.clipboard();
      Message.success('复制成功');
    } catch (error) {
      Message.error('复制失败');
    }
  },
  saveJson() {
    canvasEditor.saveJson();
  },
  saveSvg() {
    canvasEditor.saveSvg();
  },
  saveImg() {
    pngName.value = defaultExportName();
    exportDir.value = getExportDir();
    pngModal.value = true;
    updatePngPreview();
    updatePngPreview.flush();
  },
  saveBatch() {
    batchName.value = defaultExportName();
    exportDir.value = getExportDir();
    batchModal.value = true;
  },
  saveJpg() {
    jpgName.value = defaultExportName();
    exportDir.value = getExportDir();
    jpgModal.value = true;
    updateJpgPreview();
    updateJpgPreview.flush();
  },
  async clipboardBase64() {
    try {
      await canvasEditor.clipboardBase64();
      Message.success('复制成功');
    } catch (error) {
      Message.error('复制失败');
    }
  },
  async saveMyClould() {
    try {
      Spin.show();
      if (route?.query?.id) {
        await updataTemplInfo(route?.query?.id);
      } else {
        const res = await createTmplByCommon();
        routerToId(res.data.data.id);
      }
    } catch (error) {
      Message.warning('请登录');
    }
    Spin.hide();
  },
};

const exportDir = ref(getExportDir());
const jpgName = ref(defaultExportName());
const pngName = ref(defaultExportName());
const batchModal = ref(false);
const batchName = ref(defaultExportName());
const ensureExt = (name, ext) => {
  const base = String(name || '')
    .trim()
    .replace(new RegExp('\\.' + ext + '$', 'i'), '');
  return (base || defaultExportName()) + '.' + ext;
};
const toastExport = (save, label, extra = '') => {
  if (save?.fallback) {
    Message.warning(
      `${label}已导出，但本地库写入失败（${
        save.fallbackReason || '服务不可用'
      }），已改浏览器下载：${save.filename}${extra}`,
      { duration: 6 }
    );
  } else if (save?.path) {
    Message.success(
      `${label}已保存到 ${save.path}${save.renamed ? '（同名已自动加序号）' : ''}${extra}`,
      { duration: 6 }
    );
  } else {
    Message.success(`${label}已导出${extra}`);
  }
};
const jpgModal = ref(false);
const jpgQuality = ref(100);
const jpgMode = ref('crop');
const jpgTargetKB = ref(0);
const jpgSizeKB = ref(0);
const jpgRealQuality = ref(100);
const jpgScale = ref(1);
const jpgWidth = ref(0);
const jpgHeight = ref(0);
const jpgOverTarget = ref(false);
const jpgCapped = ref(false);
const jpgFallback = ref(false);
// Preview renders the real export bitmap (supersampled): debounce slider
// drags so a quality scrub does not queue a full render per tick.
let jpgPreviewSeq = 0;
const updateJpgPreview = debounce(async () => {
  const seq = ++jpgPreviewSeq;
  try {
    const res = await canvasEditor.previewJpg(
      jpgQuality.value / 100,
      jpgTargetKB.value || 0,
      jpgMode.value === 'expand',
      jpgScale.value
    );
    jpgSizeKB.value = res.sizeKB;
    jpgRealQuality.value = Math.round(res.quality * 100);
    jpgWidth.value = res.width;
    jpgHeight.value = res.height;
    if (seq !== jpgPreviewSeq) return;
    jpgOverTarget.value = !!res.overTarget;
    jpgCapped.value = !!res.capped;
    jpgFallback.value = !!res.fallback;
  } catch (error) {
    Message.error(`JPG 预览失败：${error?.message || error || '未知错误'}`);
  }
}, 200);
const doSaveJpg = async () => {
  try {
    setExportDir(exportDir.value);
    const res = await canvasEditor.saveJpg(
      jpgQuality.value / 100,
      jpgTargetKB.value || 0,
      jpgMode.value === 'expand',
      jpgScale.value,
      { dir: exportDir.value, filename: ensureExt(jpgName.value, 'jpg') }
    );
    const extra = res?.overTarget
      ? `（已用最低质量仍超过目标大小，约 ${res.sizeKB} KB）`
      : res?.fallback
      ? '（mozjpeg 不可用，已回退浏览器编码）'
      : '（mozjpeg 4:4:4）';
    toastExport(res?.save, 'JPG ', extra);
  } catch (error) {
    Message.error(`JPG 导出失败：${error?.message || error || '未知错误'}`);
  }
};

const pngModal = ref(false);
const pngScale = ref(1);
const pngSizeKB = ref(0);
const pngWidth = ref(0);
const pngHeight = ref(0);
const pngCapped = ref(false);
const updatePngPreview = debounce(async () => {
  try {
    const res = await canvasEditor.previewImg(pngScale.value);
    pngSizeKB.value = res.sizeKB;
    pngWidth.value = res.width;
    pngHeight.value = res.height;
    pngCapped.value = !!res.capped;
  } catch (error) {
    Message.error(`PNG 预览失败：${error?.message || error || '未知错误'}`);
  }
}, 200);
const doSavePng = async () => {
  try {
    setExportDir(exportDir.value);
    const res = await canvasEditor.saveImg(pngScale.value, {
      dir: exportDir.value,
      filename: ensureExt(pngName.value, 'png'),
    });
    toastExport(res?.save, 'PNG ');
  } catch (error) {
    Message.error(`PNG 导出失败：${error?.message || error || '未知错误'}`);
  }
};
const doSaveBatch = async () => {
  try {
    setExportDir(exportDir.value);
    const results = await canvasEditor.saveBatch({
      dir: exportDir.value,
      filename: batchName.value.trim() || defaultExportName(),
    });
    const fell = (results || []).filter((r) => r?.fallback).length;
    if (fell) {
      Message.warning(
        `批量导出完成：${results.length} 个，其中 ${fell} 个本地库写入失败已改浏览器下载`,
        {
          duration: 6,
        }
      );
    } else if (results?.length) {
      Message.success(`批量导出完成：${results.length} 个已保存到 ${exportDir.value}`, {
        duration: 6,
      });
    }
  } catch (error) {
    Message.error(`批量导出失败：${error?.message || error || '未知错误'}`);
  }
};

const saveWith = debounce(function (type) {
  cbMap[type] && typeof cbMap[type] === 'function' && cbMap[type]();
}, 300);

/**
 * @desc clear canvas 清空画布
 */
const clear = () => {
  canvasEditor.clear();
  // fabric-history.js was never imported, so canvas.clearHistory does not
  // exist (threw after clearing, leaving the old undo stack able to
  // resurrect the cleared canvas). Reset history to the emptied state:
  // clear is intentionally not undoable.
  canvasEditor.clearAndSaveState();
};

const beforeClear = () => {
  Modal.confirm({
    title: t('tip'),
    content: `<p>${t('clearTip')}</p>`,
    okText: t('ok'),
    cancelText: t('cancel'),
    onOk: () => clear(),
  });
};
</script>

<style scoped lang="less">
.save-box {
  display: inline-flex;
  align-items: center;
  gap: @kt-s2;
  font-size: @kt-fs-label;
  font-variant-numeric: tabular-nums;
}
// 清空是危险操作：常态危险红描边字，hover 红底深字（唯一危险红令牌）
.clear-btn.ivu-btn-text {
  color: @kt-danger;
  border: 1px solid fade(@kt-danger, 55%);
  &:hover {
    background: @kt-danger;
    border-color: @kt-danger;
    color: @kt-canvas;
  }
}
.export-row {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  margin-bottom: @kt-s3;
  font-size: @kt-fs-label;
  font-variant-numeric: tabular-nums;
  color: @kt-text;
  > span:first-child {
    flex: none;
    min-width: 96px;
    color: @kt-muted;
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: @kt-s1;
    cursor: pointer;
    padding: @kt-s1 @kt-s2;
    border: 1px solid @kt-line;
    border-radius: @kt-r-btn;
    background: @kt-surface;
    &:hover {
      background: @kt-hover-bg;
    }
    &:has(input:checked) {
      border-color: @kt-blue;
      color: @kt-text;
    }
  }
  input[type='range'] {
    flex: 1;
  }
  input[type='number'] {
    background: @kt-surface;
    border: 1px solid @kt-line;
    border-radius: @kt-r-btn;
    color: @kt-num;
    padding: @kt-s1 @kt-s2;
    font-variant-numeric: tabular-nums;
  }
  .export-num {
    min-width: 44px;
    text-align: right;
    color: @kt-num;
    background: @kt-line;
    border: 1px solid @kt-line;
    border-radius: @kt-r-ctl;
    padding: @kt-s1 @kt-s2;
  }
}
.export-text {
  flex: 1;
  min-width: 0;
  background: @kt-surface;
  border: 1px solid @kt-line;
  border-radius: @kt-r-btn;
  color: @kt-text;
  padding: @kt-s1 @kt-s2;
  font-size: @kt-fs-label;
  &:focus {
    outline: none;
    border-color: @kt-blue;
  }
}
.export-ext {
  flex: none;
  color: @kt-muted;
}
.export-estimate {
  color: @kt-muted;
  font-variant-numeric: tabular-nums;
}
.warn {
  color: @kt-danger;
}
</style>
