<!--
 * @Author: 秦少卫
 * @Date: 2024-06-11 09:12:24
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-12 09:02:50
 * @Description: logo
-->

<template>
  <div class="logo">
    <a :href="webInfo.url" target="_blank">
      <img :src="webInfo.img" alt="webInfo.name" />
    </a>
  </div>
</template>

<script setup name="Logo">
import { getWebInfo } from '@/api/material';
import { get, pick } from 'lodash-es';
const baseURL = import.meta.env.APP_APIHOST;

const webInfo = ref({
  name: '',
  logo: '',
  url: '',
});

const getWebInfoFun = async () => {
  const res = await getWebInfo();
  const info = pick(res.data.data.attributes, ['name', 'url']);
  info.img = baseURL + get(res.data, 'data.attributes.logo.data.attributes.url');
  webInfo.value = info;
};

getWebInfoFun();
</script>
<style scoped lang="less">
.logo {
  width: 117px;
  height: 44px;
  display: inline-block;
  margin-right: @kt-s2;
  a {
    display: flex;
    height: 100%;
    align-items: center;
    img {
      display: inline-block;
      height: 80%;
      // logo 图自带白底黑字：反相+screen 融入深色顶栏
      filter: invert(1);
      mix-blend-mode: screen;
    }
    span {
      font-size: @kt-fs-title;
      font-weight: @kt-fw-head;
      margin-left: @kt-s2;
    }
  }
  // text-align: center;
  // vertical-align: middle;
  // .ivu-icon {
  //   vertical-align: super;
  // }
}
</style>
