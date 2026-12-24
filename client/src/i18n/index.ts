import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources } from './locales';
import {
  getResolvedLanguage,
  initLanguagePreference,
  subscribeLanguage,
} from './language-preference';

initLanguagePreference();

void i18n.use(initReactI18next).init({
  resources,
  lng: getResolvedLanguage(),
  fallbackLng: 'zh-CN',
  interpolation: { escapeValue: false },
  returnNull: false,
});

subscribeLanguage(() => {
  void i18n.changeLanguage(getResolvedLanguage());
});

export default i18n;
