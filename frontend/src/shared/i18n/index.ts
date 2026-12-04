import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import {
  detectInitialLanguage,
  getUiLanguagePreference,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  UI_LANG_STORAGE_KEY,
  type SupportedLanguage
} from './detectLanguage';

import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import de from './locales/de.json';
import pt from './locales/pt.json';
import it from './locales/it.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import zh from './locales/zh.json';

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      es: { translation: es },
      fr: { translation: fr },
      de: { translation: de },
      pt: { translation: pt },
      it: { translation: it },
      ja: { translation: ja },
      ko: { translation: ko },
      zh: { translation: zh }
    },
    lng: detectInitialLanguage(),
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === UI_LANG_STORAGE_KEY) {
      void i18n.changeLanguage(detectInitialLanguage());
    }
  });
}

export function setUiLanguage(pref: 'auto' | SupportedLanguage): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (pref === 'auto') {
        window.localStorage.removeItem(UI_LANG_STORAGE_KEY);
      } else {
        window.localStorage.setItem(UI_LANG_STORAGE_KEY, pref);
      }
    }
  } catch {
    // Ignore storage errors
  }
  void i18n.changeLanguage(detectInitialLanguage());
}

export {
  i18n,
  useTranslation,
  detectInitialLanguage,
  getUiLanguagePreference,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage
};
