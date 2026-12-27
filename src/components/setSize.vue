<template>
  <div v-if="!isSelect" class="attr-item-box">
    <Divider plain orientation="left">
      <h4>{{ $t('bgSeting.size') }}</h4>
    </Divider>
    <div v-for="group in presetGroups" :key="group.ratio" class="size-group">
      <span class="size-ratio">{{ group.ratio }}</span>
      <button
        v-for="p in group.items"
        :key="p.w + 'x' + p.h"
        type="button"
        class="size-preset"
        :class="{ on: width === p.w && height === p.h }"
        :title="`画布改为 ${p.w}×${p.h}，内容等比缩放居中`"
        @click="applyPreset(p.w, p.h)"
      >
        {{ p.w }}×{{ p.h }}
      </button>
    </div>
    <Form :label-width="40" inline class="form-wrap">
      <FormItem :label="$t('bgSeting.width')" prop="name">
        <InputNumber disabled v-model="width" readonly></InputNumber>
      </FormItem>
      <FormItem :label="$t('bgSeting.height')" prop="name">
        <InputNumber disabled v-model="height" readonly></InputNumber>
      </FormItem>
      <FormItem :label-width="0">
        <Button type="text" title="宽高互换" @click="swapSize">
          <Icon type="md-swap" />
        </Button>
        <Button type="text" title="自定义尺寸" @click="showSetSize">
          <Icon type="md-create" />
        </Button>
      </FormItem>
    </Form>
    <modalSzie :title="$t('setSizeTip')" ref="modalSizeRef" @set="handleConfirm"></modalSzie>
  </div>
</template>

<script setup name="CanvasSize">
import useSelect from '@/hooks/select';
import modalSzie from '@/components/common/modalSzie';

const { isSelect, canvasEditor } = useSelect();

const modalSizeRef = ref(null);

const width = ref(0);
const height = ref(0);

// Common cover/canvas sizes (本地用户 2026-12-23). 3:4 default stays 900x1200.
const presetGroups = [
  {
    ratio: '3:4',
    items: [
      { w: 720, h: 960 },
      { w: 900, h: 1200 },
      { w: 1080, h: 1440 },
    ],
  },
  {
    ratio: '9:16',
    items: [
      { w: 720, h: 1280 },
      { w: 1080, h: 1920 },
    ],
  },
  {
    ratio: '16:9',
    items: [
      { w: 1280, h: 720 },
      { w: 1920, h: 1080 },
    ],
  },
  { ratio: '1:1', items: [{ w: 1080, h: 1080 }] },
  { ratio: '4:3', items: [{ w: 1440, h: 1080 }] },
];

onMounted(() => {
  const size = canvasEditor.getWorkspase();
  const { width: w, height: h } = size || {};
  width.value = w;
  height.value = h;
  canvasEditor.on('sizeChange', (w, h) => {
    width.value = w;
    height.value = h;
  });
});

const applyPreset = (w, h) => {
  if (w === width.value && h === height.value) return;
  canvasEditor.setSize(w, h);
};

const swapSize = () => {
  if (width.value && height.value && width.value !== height.value) {
    canvasEditor.setSize(height.value, width.value);
  }
};

const showSetSize = () => {
  modalSizeRef.value.showSetSize(width.value, height.value);
};
const handleConfirm = (w, h) => {
  canvasEditor.setSize(w, h);
};
</script>

<style scoped lang="less">
:deep(.ivu-form-item) {
  margin-bottom: 0;
}

:deep(.ivu-input-number) {
  width: 70px;
}
.form-wrap {
  display: flex;
  margin-top: @kt-s2;
}
.size-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: @kt-s2;
  margin-bottom: @kt-s2;
}
.size-ratio {
  width: 34px;
  flex: none;
  font-size: @kt-fs-label;
  font-weight: @kt-fw-head;
  color: @kt-muted;
}
.size-preset {
  border: 1px solid @kt-line;
  background: @kt-surface;
  color: @kt-text;
  border-radius: @kt-r-ctl;
  padding: @kt-s1 @kt-s2;
  font-size: @kt-fs-label;
  cursor: pointer;
  &:hover {
    background: @kt-hover-bg;
  }
  &.on {
    background: @kt-blue;
    border-color: @kt-blue;
    color: @kt-text;
    font-weight: @kt-fw-head;
  }
}
</style>
