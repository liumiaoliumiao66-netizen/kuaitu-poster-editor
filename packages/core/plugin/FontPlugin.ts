/*
 * @Author: 秦少卫
 * @Date: 2024-04-21 23:51:01
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-07 21:53:36
 * @Description: 自定义字体
 */

// const repoSrc = 'http://localhost:1337';
import { fabric } from 'fabric';
import FontFaceObserver from 'fontfaceobserver';
import axios from 'axios';
import { downFile } from '../utils/utils';
import type { IEditor, IPluginTempl } from '@kuaitu/core';

type IPlugin = Pick<FontPlugin, 'getFontList' | 'loadFont' | 'getFontJson' | 'downFontByJSON'>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

interface FontSource {
  name: string;
  type: string;
  file: string;
  img: string;
}

class FontPlugin implements IPluginTempl {
  private tempPromise: Promise<FontSource[]> | null;
  static pluginName = 'FontPlugin';
  static apis = ['getFontList', 'loadFont', 'getFontJson', 'downFontByJSON'];
  repoSrc: string;
  cacheList: FontSource[];
  constructor(public canvas: fabric.Canvas, public editor: IEditor, config: { repoSrc: string }) {
    this.repoSrc = config.repoSrc;
    this.cacheList = [];
    this.tempPromise = null;
  }

  hookImportBefore(json: string) {
    return this.downFontByJSON(json);
  }
  getFontList() {
    // 返回暂存字体
    if (this.cacheList.length) {
      return Promise.resolve(this.cacheList);
    }
    if (this.tempPromise) return this.tempPromise;
    this.tempPromise = axios
      .get(`${this.repoSrc}/api/fonts?populate=*&pagination[pageSize]=100`)
      .then((res) => {
        const list = (res.data.data || [])
          .filter(
            (item: any) =>
              item &&
              item.attributes &&
              item.attributes.name &&
              item.attributes.file &&
              item.attributes.file.data &&
              item.attributes.file.data.attributes &&
              item.attributes.file.data.attributes.url
          )
          .map((item: any) => {
            const imgUrl =
              item.attributes.img &&
              item.attributes.img.data &&
              item.attributes.img.data.attributes &&
              item.attributes.img.data.attributes.url;
            return {
              name: item.attributes.name,
              type: item.attributes.type,
              file: this.repoSrc + item.attributes.file.data.attributes.url,
              img: imgUrl ? this.repoSrc + imgUrl : '',
            };
          });
        this.cacheList = list;
        this.createFontCSS(list);
        return list;
      })
      .catch((e) => {
        this.tempPromise = null;
        throw e;
      });
    return this.tempPromise;
  }

  async downFontByJSON(str: string) {
    const object = JSON.parse(str);
    const skipFonts = ['arial'];
    // Import may run before any font-list fetch: without the list the
    // CSS is not injected and every font looks unavailable. Fetch it
    // first, bounded so a dead local library cannot hang the import.
    if (!this.cacheList.length) {
      await Promise.race([
        this.getFontList().catch(() => [] as FontSource[]),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }
    const fontFamilies: string[] = [];
    const collect = (item: any) => {
      if (!item) return;
      if (
        typeof item.type === 'string' &&
        item.type.includes('text') &&
        item.fontFamily &&
        !skipFonts.includes(item.fontFamily) &&
        this.cacheList.find((font) => font.name === item.fontFamily)
      ) {
        fontFamilies.push(item.fontFamily);
      }
      // Text inside groups (nested included) needs its font too.
      if (Array.isArray(item.objects)) item.objects.forEach(collect);
    };
    if (object.objects) {
      object.objects.forEach(collect);
    } else {
      collect(object);
    }

    const fontFamiliesAll = [...new Set(fontFamilies)].map((fontName) => {
      const font = new FontFaceObserver(fontName);
      // 3s cap: a missing/broken font must never hang restore for 150s.
      return Promise.race([
        font.load(null, 3000).catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    });
    return Promise.all(fontFamiliesAll);
  }

  // 获取字体数据 新增字体样式使用
  getFontJson() {
    const activeObject = this.canvas.getActiveObject();
    if (activeObject) {
      const json = activeObject.toJSON(['id', 'gradientAngle', 'selectable', 'hasControls']);
      const fileStr = `data:text/json;charset=utf-8,${encodeURIComponent(
        JSON.stringify(json, null, '\t')
      )}`;
      const dataUrl = activeObject.toDataURL({});
      downFile(fileStr, 'font.json');
      downFile(dataUrl, 'font.png');
    }
  }

  loadFont(fontName: string) {
    const font = new FontFaceObserver(fontName);
    const apply = () => {
      // Apply to every selected text object (group children included),
      // not just the first selected object.
      const applyTo = (obj: any) => {
        if (obj && typeof obj.type === 'string' && obj.type.includes('text')) {
          obj.set('fontFamily', fontName);
          obj.dirty = true;
        }
        if (obj && obj.getObjects) obj.getObjects().forEach(applyTo);
      };
      this.canvas.getActiveObjects().forEach(applyTo);
      this.canvas.renderAll();
    };
    // A font FontFaceObserver cannot confirm (e.g. system font) must
    // not reject into callers or block applying the user's choice.
    return font.load(null, 10000).then(apply, apply);
  }

  createFontCSS(arr: any[]) {
    let code = '';
    arr.forEach((item) => {
      code =
        code +
        `
    @font-face {
      font-family: ${item.name};
      src: url('${item.file}');
    }
    `;
    });
    const style = document.createElement('style');
    try {
      style.appendChild(document.createTextNode(code));
    } catch (error) {
      // style.styleSheet.cssText = code;
    }
    const head = document.getElementsByTagName('head')[0];
    head.appendChild(style);
  }

  destroy() {
    console.log('pluginDestroy');
  }
}

export default FontPlugin;
