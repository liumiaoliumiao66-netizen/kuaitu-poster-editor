import { createI18n } from 'vue-i18n';
import zh from 'view-ui-plus/dist/locale/zh-CN';
import CN from './zh.json';
import { setLocal } from '@/utils/local';
import { LANG } from '@/config/constants/app';

// Language switcher removed 2026-12-23 (stopgate): UI is fixed to Chinese.
// Force-migrate any stored locale (e.g. 'en') so old settings cannot leave
// the UI without messages; i18n framework and $t calls stay as they are.
setLocal(LANG, 'zh');

const messages = {
  zh: Object.assign(CN, zh),
};

const i18n = createI18n({
  allowComposition: true,
  globalInjection: true,
  legacy: false,
  locale: 'zh',
  messages,
});

export default i18n;
export const t = (key: any) => {
  return i18n.global.t(key);
};
