/*
 * @Author: 秦少卫
 * @Date: 2024-05-17 11:00:14
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-09 17:02:23
 * @Description: 分页通用
 */

const repoSrc = import.meta.env.APP_APIHOST;
import axios from 'axios';
import qs from 'qs';
import { computed, onBeforeUnmount, reactive, ref } from 'vue';

// 分类API
const typeApi = (url) => axios.get(`${repoSrc}/api/${url}?pagination[pageSize]=200`);

// 分页API
const pageApi = (url, queryParams) => axios.get(`${repoSrc}/api/${url}?${queryParams}`);

const getInfo = (id) => axios.get(`${repoSrc}/api/templs/${id}`);

function getQueryParams(option, filters) {
  filters.forEach((item) => {
    const { key, value, type } = item;
    if (value) {
      option.filters[key] = { [type]: value };
    }
  });
  return qs.stringify(option);
}

function getPageParams(
  page,
  typeValue,
  searchKeyWord,
  searchTypeKey,
  searchWordKey,
  pageSize,
  fields
) {
  const query = {
    populate: {
      img: '*',
    },
    filters: {},
    fields,
    pagination: {
      page: page,
      pageSize: pageSize,
    },
  };

  const queryParams = getQueryParams(query, [
    {
      key: searchTypeKey,
      value: typeValue,
      type: '$eq',
    },
    {
      key: searchWordKey,
      value: searchKeyWord,
      type: '$contains',
    },
  ]);
  return queryParams;
}

function getMaterialInfoUrl(info) {
  const imgUrl = info?.data?.attributes?.url || '';
  return repoSrc + imgUrl;
}

function getMaterialPreviewUrl(info) {
  const imgUrl = info?.data?.attributes?.formats?.small?.url || info?.data?.attributes?.url || '';
  return repoSrc + imgUrl;
}

export default function usePageList({
  typeUrl,
  listUrl,
  searchTypeKey,
  searchWordKey,
  scrollElement,
  pageSize,
  fields = [],
}) {
  const pageLoading = ref(false);
  // Request sequence + in-flight count: a slow earlier response must never
  // append into / overwrite a newer search, and pageLoading must stay true
  // until the newest request settles (type list and page list run together
  // on preset-saved and used to clear each other's spinner).
  let requestSeq = 0;
  let typeSeq = 0;
  let loadingCount = 0;
  let nextTimer = null;
  let disposed = false;
  const beginLoading = () => {
    loadingCount++;
    pageLoading.value = true;
  };
  const endLoading = () => {
    loadingCount = Math.max(0, loadingCount - 1);
    pageLoading.value = loadingCount > 0;
  };

  // 关键词
  const searchKeyWord = ref('');
  // 分类
  const typeValue = ref('');
  const typeList = ref([]);
  const typeText = computed(() => {
    const info = typeList.value.find((item) => item.value === typeValue.value);
    return info?.label || '全部';
  });

  // 素材列表
  const pageData = ref([]);
  const page = ref(1);
  const pagination = reactive({
    page: 0,
    pageCount: 0,
    pageSize: 10,
    total: 0,
  });

  // 是否到达底部
  const isDownBottm = computed(() => {
    return (
      pagination.pageCount > 0 &&
      pagination.page === page.value &&
      pagination.page >= pagination.pageCount
    );
  });
  // 获取分类列表
  const getTypeList = async () => {
    const seq = ++typeSeq;
    beginLoading();
    try {
      const res = await typeApi(typeUrl);
      if (disposed || seq !== typeSeq) return;
      const list = (res.data?.data || []).map((item) => {
        return {
          value: item.id,
          label: item.attributes?.name,
        };
      });
      typeList.value = [
        {
          label: '全部',
          value: '',
        },
        ...list,
      ];
    } catch (error) {
      if (!disposed && seq === typeSeq) typeList.value = [];
    } finally {
      endLoading();
    }
  };

  const getPageData = async () => {
    const seq = ++requestSeq;
    // Capture the query now: reading page/keyword after the await (or in a
    // delayed nextPage timer) fetched whatever the UI had moved on to and
    // appended duplicate/skipped pages.
    const params = getPageParams(
      page.value,
      typeValue.value,
      searchKeyWord.value,
      searchTypeKey,
      searchWordKey,
      pageSize,
      fields
    );
    beginLoading();
    try {
      const res = await pageApi(listUrl, params);
      if (disposed || seq !== requestSeq) return;
      const list = (res.data?.data || []).map((item) => {
        return {
          id: item.id,
          name: item.attributes?.name,
          desc: item.attributes?.desc,
          json: item.attributes?.json,
          src: getMaterialInfoUrl(item.attributes?.img),
          previewSrc: getMaterialPreviewUrl(item.attributes?.img),
        };
      });
      const meta = res.data?.meta?.pagination || {};
      Object.keys(meta).forEach((key) => {
        pagination[key] = meta[key];
      });
      const seen = new Set(pageData.value.map((item) => item.id));
      pageData.value = [...pageData.value, ...list.filter((item) => !seen.has(item.id))];
    } catch (error) {
      console.log(error);
    } finally {
      endLoading();
    }
  };

  const startGetList = () => {
    if (nextTimer) clearTimeout(nextTimer);
    nextTimer = null;
    requestSeq++; // invalidate any in-flight page response
    pageData.value = [];
    page.value = 1;
    // Reset stale pagination so nextPage cannot fire against the previous
    // search's pageCount before the first page of the new search lands.
    pagination.page = 0;
    pagination.pageCount = 0;
    pagination.total = 0;
    getPageData();
  };

  const onPresetSaved = () => {
    getTypeList();
    startGetList();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('kuaitu-preset-saved', onPresetSaved);
  }
  onBeforeUnmount(() => {
    disposed = true;
    requestSeq++;
    typeSeq++;
    if (nextTimer) clearTimeout(nextTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('kuaitu-preset-saved', onPresetSaved);
    }
  });

  const nextPage = () => {
    if (pageLoading.value || nextTimer) return;
    if (!pagination.pageCount || page.value >= pagination.pageCount) return;
    page.value++;
    nextTimer = setTimeout(() => {
      nextTimer = null;
      getPageData();
    }, 1000);
  };

  const showScroll = ref(false);
  const scrollHeight = ref(0);
  const startPage = async () => {
    const myTemplBox = document.querySelector(scrollElement);
    scrollHeight.value = myTemplBox?.offsetHeight || 0;
    showScroll.value = true;
    await getTypeList();
    await getPageData();
  };

  return {
    startPage,
    searchKeyWord,
    typeValue,
    typeText,
    typeList,
    pageLoading,
    pageData,
    isDownBottm,
    startGetList,
    nextPage,
    scrollHeight,
    showScroll,
    getInfo,
  };
}
