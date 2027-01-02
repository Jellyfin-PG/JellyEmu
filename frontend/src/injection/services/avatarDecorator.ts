import { getAvatarBorder, getAvatarPreset, loadRemoteCosmeticsCatalog } from '../../shared/avatarCatalog';
import { jellyfinApi } from '../../shared/apiClient';
import { injectionService } from './injectionService';

export interface JellyEmuProfileAppearance {
  avatarPreset: string;
  avatarBorder: string;
}

const STORAGE_KEY_PREFIX = 'jellyemu:profile-appearance:';

let _currentAppearance: JellyEmuProfileAppearance = {
  avatarPreset: 'default',
  avatarBorder: 'none'
};
let _appearanceMap = new Map<string, JellyEmuProfileAppearance>();
let _mapFetchStarted = false;
let _loadedUserId: string | null = null;
let _initialized = false;

function normalizeUserId(uid?: string | null): string {
  return (uid || '').replace(/-/g, '').toLowerCase();
}

function readCachedAppearance(userId: string): JellyEmuProfileAppearance | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      avatarPreset: typeof parsed?.avatarPreset === 'string' ? parsed.avatarPreset : 'default',
      avatarBorder: typeof parsed?.avatarBorder === 'string' ? parsed.avatarBorder : 'none'
    };
  } catch {
    return null;
  }
}

export function saveCachedAppearance(userId: string, appearance: JellyEmuProfileAppearance): void {
  _currentAppearance = { ...appearance };
  const norm = normalizeUserId(userId);
  if (norm) {
    _appearanceMap.set(norm, { ...appearance });
  }
  try {
    localStorage.setItem(`${STORAGE_KEY_PREFIX}${userId}`, JSON.stringify(_currentAppearance));
  } catch { }
  applyToAllAvatars();
}

export function getCurrentAppearance(): JellyEmuProfileAppearance {
  return { ..._currentAppearance };
}

function decorateAvatarElement(el: HTMLElement, appearance: JellyEmuProfileAppearance): void {
  const border = appearance.avatarBorder || 'none';
  const presetId = appearance.avatarPreset || 'default';

  const existingFrame = el.querySelector(':scope > .je-avatar-frame') as HTMLElement | null;
  if (border === 'none') {
    el.removeAttribute('data-je-avatar-border');
    if (existingFrame) existingFrame.remove();
  } else {
    el.setAttribute('data-je-avatar-border', border);
    const borderPreset = getAvatarBorder(border);
    if (borderPreset && borderPreset.svg) {
      el.style.setProperty('overflow', 'visible', 'important');
      if (el.parentElement) {
        el.parentElement.style.setProperty('overflow', 'visible', 'important');
      }
      const btn = el.closest('button, .MuiIconButton-root, .MuiButtonBase-root');
      if (btn instanceof HTMLElement) {
        btn.style.setProperty('overflow', 'visible', 'important');
      }
      const frameEl = existingFrame || document.createElement('span');
      frameEl.className = 'je-avatar-frame';
      frameEl.setAttribute('aria-hidden', 'true');
      if (frameEl.getAttribute('data-frame-id') !== borderPreset.id) {
        frameEl.setAttribute('data-frame-id', borderPreset.id);
        frameEl.innerHTML = borderPreset.svg;
      }
      if (!existingFrame) {
        el.appendChild(frameEl);
      }
    } else if (existingFrame) {
      existingFrame.remove();
    }
  }

  const existingCustom = el.querySelector(':scope > .je-avatar-custom') as HTMLElement | null;
  if (presetId === 'default') {
    if (existingCustom) existingCustom.remove();
    el.removeAttribute('data-je-avatar-preset');
    return;
  }

  const preset = getAvatarPreset(presetId);
  if (!preset || preset.id === 'default') {
    if (existingCustom) existingCustom.remove();
    el.removeAttribute('data-je-avatar-preset');
    return;
  }

  el.setAttribute('data-je-avatar-preset', preset.id);
  const customEl = existingCustom || document.createElement('span');
  customEl.className = 'je-avatar-custom';
  customEl.setAttribute('aria-hidden', 'true');
  customEl.style.background = preset.bg;
  if (customEl.getAttribute('data-preset-id') !== preset.id) {
    customEl.setAttribute('data-preset-id', preset.id);
    customEl.innerHTML = preset.svg;
  }
  if (!existingCustom) {
    el.appendChild(customEl);
  }
}

function clearAvatarDecoration(el: HTMLElement): void {
  el.removeAttribute('data-je-avatar-border');
  el.removeAttribute('data-je-avatar-preset');
  el.querySelector(':scope > .je-avatar-frame')?.remove();
  el.querySelector(':scope > .je-avatar-custom')?.remove();
}

function resolveAvatarUserId(el: HTMLElement): string | null {
  // Never decorate notification icons in dashboard activity lists
  if (el.querySelector('[data-testid="NotificationsIcon"]')) return null;

  // 1. Check <img src="/Users/{userId}/Images/Primary...">
  const img = el.querySelector('img');
  if (img?.src) {
    const m = img.src.match(/\/Users\/([a-f0-9-]+)\//i);
    if (m) return normalizeUserId(m[1]);
  }

  // 2. Check data-userid on element or ancestors (login switcher, user cards, dashboard)
  const withUid = el.closest('[data-userid]');
  const dataUid = withUid?.getAttribute('data-userid');
  if (dataUid) return normalizeUserId(dataUid);

  // 3. Check anchor href containing userId=
  const link = el.closest('a[href*="userId="]');
  const href = link?.getAttribute('href') || '';
  const hrefMatch = href.match(/[?&]userId=([a-f0-9-]+)/i);
  if (hrefMatch) return normalizeUserId(hrefMatch[1]);

  // 4. Header User Menu button or own Jellyfin profile page
  if (
    !el.closest('.MuiListItemAvatar-root') &&
    el.closest('button[aria-label="User Menu"], button[aria-controls="app-user-menu"], .headerUserButton, #userProfilePage, .userProfile')
  ) {
    const currentUid = injectionService.getCurrentUserId();
    return currentUid ? normalizeUserId(currentUid) : null;
  }

  return null;
}

export function applyToAllAvatars(): void {
  const currentNorm = normalizeUserId(injectionService.getCurrentUserId());
  document.querySelectorAll('.MuiAvatar-root').forEach((node) => {
    if (!(node instanceof HTMLElement)) return;
    const uid = resolveAvatarUserId(node);
    if (!uid) {
      clearAvatarDecoration(node);
      return;
    }

    const appearance = uid === currentNorm
      ? (_appearanceMap.get(uid) || _currentAppearance)
      : _appearanceMap.get(uid);

    if (!appearance || (appearance.avatarPreset === 'default' && appearance.avatarBorder === 'none')) {
      clearAvatarDecoration(node);
      return;
    }

    decorateAvatarElement(node, appearance);
  });
}

async function fetchPublicAppearanceMap(): Promise<void> {
  if (_mapFetchStarted) return;
  _mapFetchStarted = true;
  try {
    const resp = await fetch(jellyfinApi.getApiUrl('jellyemu/avatars'));
    if (!resp.ok) return;
    const data = await resp.json();
    const map = data?.avatars;
    if (map && typeof map === 'object') {
      const next = new Map<string, JellyEmuProfileAppearance>();
      for (const [k, v] of Object.entries(map)) {
        const normKey = normalizeUserId(k);
        if (!normKey) continue;
        const val = v as any;
        next.set(normKey, {
          avatarPreset: typeof val?.avatarPreset === 'string' ? val.avatarPreset : 'default',
          avatarBorder: typeof val?.avatarBorder === 'string' ? val.avatarBorder : 'none'
        });
      }
      _appearanceMap = next;
      applyToAllAvatars();
    }
  } catch {
    // Ignore offline errors
  }
}

async function syncFromServer(userId: string): Promise<void> {
  const cached = readCachedAppearance(userId);
  if (cached) {
    _currentAppearance = cached;
    applyToAllAvatars();
  }

  try {
    const prefs = await injectionService.getScopedPrefs(userId, 'global');
    const serverAppearance: JellyEmuProfileAppearance = {
      avatarPreset: typeof prefs?.avatarPreset === 'string' ? prefs.avatarPreset : (cached?.avatarPreset || 'default'),
      avatarBorder: typeof prefs?.avatarBorder === 'string' ? prefs.avatarBorder : (cached?.avatarBorder || 'none')
    };
    saveCachedAppearance(userId, serverAppearance);
  } catch {
    // Keep cached values offline
  }
}

export const avatarDecorator = {
  init: (): void => {
    if (_initialized) return;
    _initialized = true;

    const ensureSync = () => {
      void loadRemoteCosmeticsCatalog(jellyfinApi.getApiUrl('jellyemu/avatars/catalog')).then((changed) => {
        if (changed) applyToAllAvatars();
      });
      void fetchPublicAppearanceMap();
      const uid = injectionService.getCurrentUserId();
      if (uid && uid !== _loadedUserId) {
        _loadedUserId = uid;
        void syncFromServer(uid);
      }
      applyToAllAvatars();
    };

    ensureSync();

    const observer = new MutationObserver(() => {
      ensureSync();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    window.addEventListener('jellyemu:profile-updated', ((e: CustomEvent<JellyEmuProfileAppearance>) => {
      if (e.detail) {
        _currentAppearance = {
          avatarPreset: e.detail.avatarPreset || 'default',
          avatarBorder: e.detail.avatarBorder || 'none'
        };
        applyToAllAvatars();
      }
    }) as EventListener);
  }
};
