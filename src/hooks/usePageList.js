/*
 * @Author: 秦少卫
 * @Date: 2024-05-29 15:39:20
 * @LastEditors: 秦少卫
 * @LastEditTime: 2024-06-09 16:52:59
 * @Description: 通用分页
 */

import qs from 'qs';
import { computed, onBeforeUnmount, reactive, ref } from 'vue';

const APIHOST = import.meta.env.APP_APIHOST;
export default function usePageList({
  el,
  apiClient,
  filters = {},
  sort = [],
  formatData,
  fields = [],
}) {
  // Request sequence: stale responses (previous search / superseded page)
  // must not append into the current list or overwrite its pagination.
  let requestSeq = 0;
  let nextTimer = null;
  let disposed = false;

  //  滚动条根据页面适应
  const showScroll = ref(false);
  const scrollHeight = ref(0);
  const startPage = async () => {
    const myTemplBox = document.querySelector(el);
    scrollHeight.value = myTemplBox?.offsetHeight || 0;
    showScroll.value = true;
    await startGetList();
  };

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
  const isDownBottom = computed(() => {
    return (
      pagination.pageCount > 0 &&
      pagination.page === page.value &&
      pagination.page >= pagination.pageCount
    );
  });

  const pageLoading = ref(false);
  const getPageData = async () => {
    const seq = ++requestSeq;
    pageLoading.value = true;
    try {
      const query = {
        populate: {
          img: '*',
        },
        filters: {},
        sort: sort,
        fields,
        pagination: {
          page: page.value,
          pageSize: pagination.pageSize,
        },
      };
      const params = addFilterParams(query, filters);
      const res = await apiClient(qs.stringify(params));
      if (disposed || seq !== requestSeq) return;
      const raw = res.data?.data || [];
      const list = formatData ? formatData(raw) : raw;
      const meta = res.data?.meta?.pagination || {};
      Object.keys(meta).forEach((key) => {
        pagination[key] = meta[key];
      });
      const seen = new Set(pageData.value.map((item) => item?.id).filter((id) => id !== undefined));
      pageData.value = [
        ...pageData.value,
        ...(list || []).filter((item) => item?.id === undefined || !seen.has(item.id)),
      ];
    } catch (error) {
      console.log(error);
    } finally {
      // Only the newest request may clear the spinner.
      if (seq === requestSeq) pageLoading.value = false;
    }
  };

  const startGetList = () => {
    if (nextTimer) clearTimeout(nextTimer);
    nextTimer = null;
    requestSeq++; // invalidate in-flight page response
    pageData.value = [];
    page.value = 1;
    pagination.page = 0;
    pagination.pageCount = 0;
    pagination.total = 0;
    return getPageData();
  };

  const onPresetSaved = () => startGetList();
  if (typeof window !== 'undefined') {
    window.addEventListener('kuaitu-preset-saved', onPresetSaved);
  }
  onBeforeUnmount(() => {
    disposed = true;
    requestSeq++;
    if (nextTimer) clearTimeout(nextTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('kuaitu-preset-saved', onPresetSaved);
    }
  });

  const nextPage = () => {
    // Guard re-entry: scroll handlers fire repeatedly, and each unguarded
    // call incremented page + queued a fetch, skipping/duplicating pages.
    if (pageLoading.value || nextTimer) return;
    if (!pagination.pageCount || page.value >= pagination.pageCount) return;
    page.value++;
    nextTimer = setTimeout(() => {
      nextTimer = null;
      getPageData();
    }, 1000);
  };

  const addFilterParams = (query, filters) => {
    Object.keys(filters).forEach((key) => {
      const itemFilter = {};
      Object.keys(filters[key]).forEach((myKey) => {
        const skip = ['$eq', '$contains'];
        const isNone = !filters[key][myKey];
        const isSkip = skip.includes(myKey) && isNone;
        // 不好包含跳过条件
        if (!isSkip) {
          itemFilter[myKey] = filters[key][myKey];
        } else {
          // 跳过条件下 判断是否过滤 默认过滤
          const isFilterEmpty = filters[key].filterEmpty;
          if (!isFilterEmpty) {
            itemFilter[myKey] = filters[key][myKey];
          }
        }
      });
      query.filters[key] = itemFilter;
    });
    return query;
  };

  return {
    pageData, // 分页数据
    showScroll,
    scrollHeight,
    pageLoading,
    isDownBottom, // 是否到达底部
    startPage, // 开始分页
    getPageData, // 获取分页数据
    startGetList, // 从第一个开始
    nextPage, // 下一页
  };
}

const getMaterialInfoUrl = (info) => {
  const imgUrl = info?.data?.attributes?.url || '';
  return APIHOST + imgUrl;
};

const getMaterialPreviewUrl = (info) => {
  const imgUrl = info?.data?.attributes?.formats?.small?.url || info?.data?.attributes?.url || '';
  return APIHOST + imgUrl;
};

export { getMaterialInfoUrl, getMaterialPreviewUrl };
