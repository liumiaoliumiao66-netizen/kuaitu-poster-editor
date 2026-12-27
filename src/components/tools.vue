<template>
  <div>
    <Divider plain orientation="left">{{ $t('common_elements') }}</Divider>
    <div class="tool-box">
      <span
        title="添加文字（点击或拖到画布）"
        @click="() => addText()"
        :draggable="true"
        @dragend="addText"
      >
        <textIcon width="26" height="26"></textIcon>
        <em>文字</em>
      </span>
      <span
        title="添加文本框（点击或拖到画布）"
        @click="() => addTextBox()"
        :draggable="true"
        @dragend="addTextBox"
      >
        <textBoxIcon width="26" height="26"></textBoxIcon>
        <em>文本框</em>
      </span>
      <span
        title="添加矩形（点击或拖到画布）"
        @click="() => addRect()"
        :draggable="true"
        @dragend="addRect"
      >
        <rectIcon width="26" height="26"></rectIcon>
        <em>矩形</em>
      </span>
      <span
        title="添加圆形（点击或拖到画布）"
        @click="() => addCircle()"
        :draggable="true"
        @dragend="addCircle"
      >
        <circleIcon width="26" height="26"></circleIcon>
        <em>圆形</em>
      </span>
      <span
        title="添加三角形（点击或拖到画布）"
        @click="() => addTriangle()"
        :draggable="true"
        @dragend="addTriangle"
      >
        <triangleIcon width="26" height="26"></triangleIcon>
        <em>三角形</em>
      </span>
      <!-- 多边形按钮 -->
      <span
        title="添加多边形（点击或拖到画布）"
        @click="() => addPolygon()"
        :draggable="true"
        @dragend="addPolygon"
      >
        <polygonIcon width="26" height="26"></polygonIcon>
        <em>多边形</em>
      </span>
    </div>
  </div>
</template>

<script setup name="Tools">
import { getPolygonVertices } from '@/utils/math';
import useSelect from '@/hooks/select';
import circleIcon from '@/assets/icon/tools/circle.svg';
import polygonIcon from '@/assets/icon/tools/polygon.svg';
import rectIcon from '@/assets/icon/tools/rect.svg';
import textIcon from '@/assets/icon/tools/text.svg';
import textBoxIcon from '@/assets/icon/tools/textBox.svg';
import triangleIcon from '@/assets/icon/tools/triangle.svg';
import { useI18n } from 'vue-i18n';
import { stampElementKind } from '@/components/effects/elementType.js';

// Draw line/arrow/polygon, free draw, path text, barcode and QR entries were
// removed 2026-12-23 (stopgate); only common elements remain here.
const defaultPosition = { shadow: '', fontFamily: 'arial' };

const { t } = useI18n();
const { fabric, canvasEditor } = useSelect();

const addText = (event) => {
  const text = new fabric.IText(t('everything_is_fine'), {
    ...defaultPosition,
    fontSize: 80,
    fill: '#000000FF',
  });

  stampElementKind(text, 'text');
  canvasEditor.addBaseType(text, { center: true, event });
};

const addTextBox = (event) => {
  const text = new fabric.Textbox(t('everything_goes_well'), {
    ...defaultPosition,
    splitByGrapheme: true,
    width: 400,
    fontSize: 80,
    fill: '#000000FF',
  });

  stampElementKind(text, 'text');
  canvasEditor.addBaseType(text, { center: true, event });
};

const addTriangle = (event) => {
  const triangle = new fabric.Triangle({
    ...defaultPosition,
    width: 400,
    height: 400,
    fill: '#92706BFF',
    name: '三角形',
  });
  stampElementKind(triangle, 'shape');
  canvasEditor.addBaseType(triangle, { center: true, event });
};

const addPolygon = (event) => {
  const polygon = new fabric.Polygon(getPolygonVertices(5, 200), {
    ...defaultPosition,
    fill: '#CCCCCCFF',
    name: '多边形',
  });
  polygon.set({
    // 创建完设置宽高，不然宽高会变成自动的值
    width: 400,
    height: 400,
    // 关闭偏移
    pathOffset: {
      x: 0,
      y: 0,
    },
  });
  stampElementKind(polygon, 'shape');
  canvasEditor.addBaseType(polygon, { center: true, event });
};

const addCircle = (event) => {
  const circle = new fabric.Circle({
    ...defaultPosition,
    radius: 150,
    fill: '#57606BFF',
    name: '圆形',
  });
  stampElementKind(circle, 'shape');
  canvasEditor.addBaseType(circle, { center: true, event });
};

const addRect = (event) => {
  const rect = new fabric.Rect({
    ...defaultPosition,
    fill: '#F57274FF',
    width: 400,
    height: 400,
    name: '矩形',
  });

  stampElementKind(rect, 'shape');
  canvasEditor.addBaseType(rect, { center: true, event });
};
</script>

<style scoped lang="less">
.tool-box {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: @kt-s2;
  margin: @kt-s3;
  span {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: @kt-s1;
    text-align: center;
    padding: @kt-s2;
    background: @kt-surface;
    border-radius: @kt-r-btn;
    cursor: pointer;
    svg {
      fill: @kt-muted;
    }
    em {
      font-style: normal;
      font-size: @kt-fs-aux;
      color: @kt-muted;
      line-height: 1.2;
    }
    &:hover {
      background: @kt-hover-bg;
      svg {
        fill: @kt-blue;
      }
      em {
        color: @kt-text;
      }
    }
  }
  .bg {
    background: @kt-line;
    &:hover {
      svg {
        fill: @kt-blue;
      }
    }
  }
}
.img {
  width: 20px;
}
</style>
