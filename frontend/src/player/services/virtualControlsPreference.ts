const key = (userId?: string) => `jellyemu.virtualControls.${userId?.replace(/-/g, '').toLowerCase() || 'device'}`;

export function readVirtualControls(userId?: string): { enabled: boolean; lefty: boolean } | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(userId)) || 'null');
    return typeof value?.enabled === 'boolean' && typeof value?.lefty === 'boolean' ? value : null;
  } catch {
    return null;
  }
}

export function saveVirtualControls(userId: string | undefined, enabled: boolean, lefty: boolean): void {
  try {
    localStorage.setItem(key(userId), JSON.stringify({ enabled, lefty }));
  } catch {
    // Server preferences remain available when device storage is unavailable.
  }
}
