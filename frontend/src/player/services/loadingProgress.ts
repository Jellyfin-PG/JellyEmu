function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.ceil(bytes / 1e3)} KB`;
}

export function downloadProgress(loaded: number, total: number, elapsedSeconds: number): string {
  const speed = elapsedSeconds >= 0.25 && loaded > 0 ? loaded / elapsedSeconds : 0;
  const rate = speed > 0 ? `${(speed * 8 / 1e6).toFixed(1)} Mbps` : 'Measuring speed…';
  if (total <= 0) return `${size(loaded)} downloaded @ ${rate}`;
  const current = Math.min(loaded, total);
  const remaining = speed > 0 ? Math.ceil((total - current) / speed) : null;
  const time = remaining === null ? '' : remaining > 0
    ? `\nAbout ${remaining >= 60 ? `${Math.floor(remaining / 60)}m ${remaining % 60}s` : `${remaining}s`} left`
    : '\nDownload complete';
  return `Downloading ${Math.floor(current / total * 100)}%\n${size(current)} of ${size(total)} @ ${rate}${time}`;
}

export function startStartupProgress(core: string): (success: boolean) => void {
  const bar = document.querySelector<HTMLProgressElement>('#je-loader-transfer progress');
  const details = document.getElementById('je-loader-transfer-details');
  const key = `jellyemu-startup-ms:${core || 'unknown'}`;
  const started = performance.now();
  let estimate = 0;
  try {
    const previous = Number(localStorage.getItem(key));
    if (Number.isFinite(previous) && previous > 0) estimate = previous;
  } catch { /* Storage is optional. */ }
  const show = () => {
    const elapsed = Math.max(0, performance.now() - started);
    if (estimate > 0) {
      const percent = Math.min(95, Math.floor(elapsed / estimate * 100));
      if (bar) { bar.max = 100; bar.value = percent; }
      if (details) {
        const remaining = Math.ceil((estimate - elapsed) / 1000);
        details.textContent = remaining > 0 ? `Starting emulator · ${percent}% estimated · About ${remaining}s left` : 'Starting emulator · Taking longer than usual…';
      }
    } else {
      bar?.removeAttribute('value');
      if (details) details.textContent = 'Starting emulator…';
    }
  };
  show();
  const timer = setInterval(show, 250);
  return (success: boolean) => {
    clearInterval(timer);
    if (!success) return;
    const elapsed = Math.max(1, performance.now() - started);
    try { localStorage.setItem(key, String(estimate > 0 ? Math.round(estimate * 0.6 + elapsed * 0.4) : Math.round(elapsed))); } catch { /* Storage is optional. */ }
    if (bar) { bar.max = 100; bar.value = 100; }
  };
}
