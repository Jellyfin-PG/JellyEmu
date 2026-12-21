export interface AvatarPreset {
  id: string;
  label: string;
  animated?: boolean;
  bg: string;
  svg: string;
}

export interface AvatarBorderPreset {
  id: string;
  label: string;
  animated?: boolean;
  previewStyle: string;
  svg: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'default',
    label: 'Jellyfin Default',
    bg: 'transparent',
    svg: ''
  }
];

export const AVATAR_BORDERS: AvatarBorderPreset[] = [
  {
    id: 'none',
    label: 'None',
    previewStyle: '',
    svg: ''
  }
];

export function getAvatarPreset(id?: string | null): AvatarPreset {
  return AVATAR_PRESETS.find((p) => p.id === id) || AVATAR_PRESETS[0];
}

export function getAvatarBorder(id?: string | null): AvatarBorderPreset {
  return AVATAR_BORDERS.find((b) => b.id === id) || AVATAR_BORDERS[0];
}

let _remoteCatalogLoaded = false;

export async function loadRemoteCosmeticsCatalog(catalogUrl: string, force = false): Promise<boolean> {
  if (_remoteCatalogLoaded && !force) return false;
  try {
    const url = force ? `${catalogUrl}${catalogUrl.includes('?') ? '&' : '?'}refresh=true` : catalogUrl;
    const resp = await fetch(url);
    if (!resp.ok) return false;
    const data = await resp.json();
    let changed = false;

    if (Array.isArray(data?.avatars)) {
      for (const a of data.avatars) {
        if (!a?.id || !a?.svg) continue;
        const idx = AVATAR_PRESETS.findIndex((p) => p.id === a.id);
        const item: AvatarPreset = {
          id: String(a.id),
          label: String(a.label || a.id),
          animated: Boolean(a.animated),
          bg: String(a.bg || '#18181b'),
          svg: String(a.svg)
        };
        if (idx === -1) {
          AVATAR_PRESETS.push(item);
          changed = true;
        } else if (force) {
          AVATAR_PRESETS[idx] = item;
          changed = true;
        }
      }
    }

    if (Array.isArray(data?.frames)) {
      for (const f of data.frames) {
        if (!f?.id || !f?.svg) continue;
        const idx = AVATAR_BORDERS.findIndex((b) => b.id === f.id);
        const item: AvatarBorderPreset = {
          id: String(f.id),
          label: String(f.label || f.id),
          animated: Boolean(f.animated),
          previewStyle: '',
          svg: String(f.svg)
        };
        if (idx === -1) {
          AVATAR_BORDERS.push(item);
          changed = true;
        } else if (force) {
          AVATAR_BORDERS[idx] = item;
          changed = true;
        }
      }
    }

    _remoteCatalogLoaded = true;
    return changed;
  } catch {
    return false;
  }
}
