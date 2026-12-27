/*
 * @Author: 秦少卫
 * @Date: 2023-08-04 21:13:16
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-05-11 14:20:26
 * @Description: 素材插件（2026-12-23 精简：仅保留 modalSzie 在用的 getSizeList，
 * 其余模板/素材列表 API 已由 src/api/material.ts 承担，删除）
 */

import { fabric } from 'fabric';
import axios from 'axios';
import type { IEditor, IPluginTempl } from '@kuaitu/core';

type IPlugin = Pick<MaterialPlugin, 'getSizeList'>;

declare module '@kuaitu/core' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface IEditor extends IPlugin {}
}

class MaterialPlugin implements IPluginTempl {
  static pluginName = 'MaterialPlugin';
  static apis = ['getSizeList'];
  repoSrc: string;
  constructor(public canvas: fabric.Canvas, public editor: IEditor, config: { repoSrc: string }) {
    this.repoSrc = config.repoSrc;
  }
  getSizeList() {
    return axios.get(`${this.repoSrc}/api/sizes?pagination[pageSize]=100`).then((res) => {
      const list = res.data.data.map((item: any) => {
        return {
          value: item.id,
          name: item.attributes.name,
          width: Number(item.attributes.width),
          height: Number(item.attributes.height),
          unit: item.attributes.unit,
        };
      });
      return list;
    });
  }
}

export default MaterialPlugin;
