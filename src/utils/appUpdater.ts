import { invoke } from '@tauri-apps/api/core';

const AUTO_CHECK_KEY = 'ivory:auto-check-updates';
const DISMISSED_VERSION_KEY = 'ivory:dismissed-update-version';

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  notes: string;
  publishedAt: string;
  releaseUrl: string;
  downloadUrl: string;
  sha256: string;
  fileName: string;
  platform: string;
}

export interface UpdateProgressEvent {
  phase: 'connecting' | 'downloading' | 'verifying' | 'cached' | 'ready' | 'installing' | 'restarting';
  downloadedBytes: number;
  totalBytes: number;
  percent: number | null;
  message: string;
}

export interface InstallUpdateResult {
  ok: boolean;
  openedBrowser?: boolean;
  restarted?: boolean;
  method?: string;
  message?: string;
  needsPermission?: boolean;
  downloadedPath?: string;
  error?: string;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}

export function isAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as unknown as { __IVORY_ANDROID__?: unknown }).__IVORY_ANDROID__ ||
      /Android/i.test(navigator.userAgent),
  );
}

export function getDismissedUpdateVersion(): string {
  try {
    return localStorage.getItem(DISMISSED_VERSION_KEY) || '';
  } catch {
    return '';
  }
}

export function dismissUpdateVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_VERSION_KEY, version.trim());
  } catch {
    /* ignore storage errors */
  }
}

export async function openReleaseUrl(url: string): Promise<{ ok: boolean; error?: string }> {
  const clean = url.trim();
  if (!clean.startsWith('https://github.com/thepelops/ivory-personal/')) {
    return { ok: false, error: 'Geçersiz güncelleme bağlantısı.' };
  }
  const androidBridge = (window as unknown as {
    __IVORY_ANDROID__?: { openExternalUrl?: (target: string) => string };
  }).__IVORY_ANDROID__;
  if (androidBridge?.openExternalUrl) {
    try {
      const parsed = JSON.parse(androidBridge.openExternalUrl(clean)) as {
        ok?: boolean;
        error?: string;
      };
      return { ok: Boolean(parsed.ok), error: parsed.error };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Tarayıcı açılamadı.' };
    }
  }
  try {
    await invoke('open_release_url', { url: clean });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Tarayıcı açılamadı.' };
  }
}

export function getAutoCheckUpdates(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_CHECK_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoCheckUpdates(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_CHECK_KEY, enabled ? 'true' : 'false');
  } catch {
    /* ignore storage errors */
  }
}

export function formatUpdateBytesMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/**
 * Turns raw release notes / markdown text into clean, short Turkish bullet items
 * (strips redundant headers, markdown tokens, and noisy parenthetical technical dumps).
 */
export function parseUpdateNoteItems(raw: string, maxItems = 4): string[] {
  if (!raw || typeof raw !== 'string') return [];

  let cleaned = raw
    .replace(/\r/g, '\n')
    // Strip markdown links [text](url) -> text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Strip markdown formatting chars
    .replace(/[*_`#>]+/g, '')
    // Drop leading "Ivory Personal v0.3.5 —" style title prefix
    .replace(/^\s*Ivory\s+Personal\s+v?\d+\.\d+\.\d+\s*[—–\-:]\s*/i, '')
    // Drop long parenthetical technical detail blocks (> 22 chars inside parentheses)
    .replace(/\(([^)]{22,})\)/g, '')
    .trim();

  if (!cleaned) return [];

  // Split by newlines / bullets first; if a single dense line remains, split cleanly on " — ", "; ", or " ve " only at top level
  let parts = cleaned
    .split(/\n+/)
    .map(line => line.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);

  if (parts.length === 1) {
    const single = parts[0].replace(/\.$/, '').trim();
    const bySep = single
      .split(/\s*[;—–]\s*/)
      .map(s => s.trim())
      .filter(s => s.length >= 4);
    if (bySep.length > 1) {
      parts = bySep;
    } else {
      const byComma = single
        .split(/,\s+/)
        .map(s => s.trim())
        .filter(s => s.length >= 6);
      if (byComma.length >= 2 && byComma.length <= 6) {
        parts = byComma;
      }
    }
  }

  return parts
    .map(item => item.replace(/\s{2,}/g, ' ').replace(/^[.,:\s-]+|[.,:\s-]+$/g, '').trim())
    .filter(item => item.length >= 4)
    .map(item => item.charAt(0).toUpperCase() + item.slice(1))
    .slice(0, maxItems);
}

export async function checkAppUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    throw new Error('Güncelleme kontrolü yalnızca kurulu uygulamada çalışır.');
  }
  return invoke<UpdateCheckResult>('check_app_update');
}

export async function downloadAndInstallUpdate(
  info: UpdateCheckResult,
  onProgress?: (event: UpdateProgressEvent) => void,
  options?: { installOnly?: boolean },
): Promise<InstallUpdateResult> {
  // On Android, open the official GitHub APK download directly in the user's browser
  // so no risky REQUEST_INSTALL_PACKAGES permission or Xiaomi security lock is needed.
  if (isAndroidRuntime()) {
    const target = info.downloadUrl || info.releaseUrl;
    if (!target) {
      return { ok: false, error: 'Güncelleme indirme bağlantısı bulunamadı.' };
    }
    const opened = await openReleaseUrl(target);
    if (!opened.ok) {
      return { ok: false, error: opened.error || 'Tarayıcı açılamadı.' };
    }
    return { ok: true, openedBrowser: true };
  }

  if (!info.downloadUrl || !info.sha256 || !info.fileName) {
    return {
      ok: false,
      error: 'Bu platform için doğrulanmış kurulum paketi bulunamadı.',
    };
  }

  let unlisten: (() => void) | undefined;
  if (onProgress && isTauriRuntime()) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      unlisten = await listen<UpdateProgressEvent>('app-update-progress', evt => {
        onProgress(evt.payload);
      });
    } catch {
      unlisten = undefined;
    }
  }

  let downloadedPath: string | undefined;
  try {
    if (!options?.installOnly) {
      downloadedPath = await invoke<string>('download_verified_update', {
        url: info.downloadUrl,
        expectedSha256: info.sha256,
        fileName: info.fileName,
      });
    }

    onProgress?.({
      phase: 'installing',
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 100,
      message: 'Güncelleme uygulanıyor…',
    });

    const installed = await invoke<{ restarted: boolean; method: string; message: string }>(
      'install_verified_update',
      {
        expectedSha256: info.sha256,
        fileName: info.fileName,
      },
    );

    return {
      ok: true,
      restarted: installed.restarted,
      method: installed.method,
      message: installed.message,
      downloadedPath,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e || 'Güncelleme başlatılamadı.');
    const needsPermission =
      /yetki|izin|iptal|pkexec/i.test(message);
    return {
      ok: false,
      needsPermission: Boolean(downloadedPath) || needsPermission,
      downloadedPath,
      error: message,
    };
  } finally {
    unlisten?.();
  }
}
