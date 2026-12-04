export const SUPPORTED_LANGUAGES = [
  'en',
  'es',
  'fr',
  'de',
  'pt',
  'it',
  'ja',
  'ko',
  'zh'
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<'auto' | SupportedLanguage, string> = {
  auto: 'Auto (Jellyfin / Browser)',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  pt: 'Português',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  zh: '中文'
};

export const UI_LANG_STORAGE_KEY = 'jellyemu_ui_lang';

const SUPPORTED_SET = new Set<string>(SUPPORTED_LANGUAGES);

export function normalizeLanguageCode(raw?: string | null): SupportedLanguage | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned || cleaned === 'auto') return null;
  if (SUPPORTED_SET.has(cleaned)) return cleaned as SupportedLanguage;
  const base = cleaned.split('-')[0];
  if (SUPPORTED_SET.has(base)) return base as SupportedLanguage;
  return null;
}

function getJellyfinWebUserLanguage(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const apiClient = (window as any).ApiClient;
    const userId = typeof apiClient?.getCurrentUserId === 'function' ? apiClient.getCurrentUserId() : null;
    if (userId) {
      const direct =
        window.localStorage.getItem(`${userId}-displaylanguage`) ||
        window.localStorage.getItem(`user-${userId}-displaylanguage`);
      if (direct) return direct;
    }

    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.toLowerCase().endsWith('displaylanguage')) {
        const val = window.localStorage.getItem(key);
        if (val) return val;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function getUiLanguagePreference(): 'auto' | SupportedLanguage {
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage?.getItem(UI_LANG_STORAGE_KEY) : null;
    if (!saved || saved === 'auto') return 'auto';
    return normalizeLanguageCode(saved) || 'auto';
  } catch {
    return 'auto';
  }
}

export function detectInitialLanguage(): SupportedLanguage {
  // 1. Explicit JellyEmu preference
  const pref = getUiLanguagePreference();
  if (pref !== 'auto') return pref;

  // 2. Jellyfin Web user display language
  const jfUserLang = normalizeLanguageCode(getJellyfinWebUserLanguage());
  if (jfUserLang) return jfUserLang;

  // 3. Jellyfin server UICulture injected into player.html
  try {
    const playerLang = normalizeLanguageCode((window as any).__JELLYEMU_PLAYER_DATA__?.uiLanguage);
    if (playerLang) return playerLang;
  } catch {
    // Ignore
  }

  // 4. Browser / OS language
  if (typeof navigator !== 'undefined') {
    const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
    for (const c of candidates) {
      const norm = normalizeLanguageCode(c);
      if (norm) return norm;
    }
  }

  return 'en';
}
