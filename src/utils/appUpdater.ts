import { invoke } from '@tauri-apps/api/core';

const AUTO_CHECK_KEY = 'ivory:auto-check-updates';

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

export interface InstallUpdateResult {
  ok: boolean;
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

export async function checkAppUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    throw new Error('Güncelleme kontrolü yalnızca kurulu uygulamada çalışır.');
  }
  return invoke<UpdateCheckResult>('check_app_update');
}

export async function downloadAndInstallUpdate(info: UpdateCheckResult): Promise<InstallUpdateResult> {
  if (!info.downloadUrl || !info.sha256 || !info.fileName) {
    return {
      ok: false,
      error: 'Bu platform için doğrulanmış kurulum paketi bulunamadı.',
    };
  }
  const downloadedPath = await invoke<string>('download_verified_update', {
    url: info.downloadUrl,
    expectedSha256: info.sha256,
    fileName: info.fileName,
  });

  const androidBridge = (window as unknown as {
    __IVORY_ANDROID__?: { installApk?: (path: string) => string };
  }).__IVORY_ANDROID__;

  if (androidBridge?.installApk) {
    try {
      const parsed = JSON.parse(androidBridge.installApk(downloadedPath)) as {
        ok?: boolean;
        needsPermission?: boolean;
        error?: string;
      };
      if (parsed.needsPermission) {
        return {
          ok: false,
          needsPermission: true,
          downloadedPath,
          error: 'Bilinmeyen uygulama kurulum iznini açtıktan sonra tekrar dokun.',
        };
      }
      if (!parsed.ok) {
        return {
          ok: false,
          downloadedPath,
          error: parsed.error || 'Kurulum ekranı açılamadı.',
        };
      }
      return { ok: true, downloadedPath };
    } catch (e) {
      return {
        ok: false,
        downloadedPath,
        error: e instanceof Error ? e.message : 'Android kurulum köprüsü hatası.',
      };
    }
  }

  return { ok: true, downloadedPath };
}
