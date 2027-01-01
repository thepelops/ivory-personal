#[cfg(target_os = "windows")]
mod win_frame {
    use std::ffi::c_void;

    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_CAPTION_COLOR: u32 = 35;
    const DWMWCP_DONOTROUND: u32 = 1;

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    fn parse_colorref(hex: &str) -> Option<u32> {
        let clean = hex.trim().trim_start_matches('#');
        if clean.len() != 6 {
            return None;
        }
        let r = u32::from_str_radix(&clean[0..2], 16).ok()?;
        let g = u32::from_str_radix(&clean[2..4], 16).ok()?;
        let b = u32::from_str_radix(&clean[4..6], 16).ok()?;
        Some(r | (g << 8) | (b << 16))
    }

    pub fn apply_angular_theme(window: &tauri::WebviewWindow, border_hex: &str, bg_hex: &str) {
        if let Ok(hwnd) = window.hwnd() {
            let handle = hwnd.0 as isize;
            let corner_pref: u32 = DWMWCP_DONOTROUND;
            unsafe {
                let _ = DwmSetWindowAttribute(
                    handle,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    &corner_pref as *const u32 as *const c_void,
                    std::mem::size_of::<u32>() as u32,
                );
                if let Some(border_color) = parse_colorref(border_hex) {
                    let _ = DwmSetWindowAttribute(
                        handle,
                        DWMWA_BORDER_COLOR,
                        &border_color as *const u32 as *const c_void,
                        std::mem::size_of::<u32>() as u32,
                    );
                }
                if let Some(caption_color) = parse_colorref(bg_hex) {
                    let _ = DwmSetWindowAttribute(
                        handle,
                        DWMWA_CAPTION_COLOR,
                        &caption_color as *const u32 as *const c_void,
                        std::mem::size_of::<u32>() as u32,
                    );
                }
            }
        }
    }
}

#[tauri::command]
fn sync_window_theme(
    #[allow(unused_variables)] window: tauri::WebviewWindow,
    #[allow(unused_variables)] border_color: String,
    #[allow(unused_variables)] bg_color: String,
) {
    #[cfg(target_os = "windows")]
    win_frame::apply_angular_theme(&window, &border_color, &bg_color);
}

mod lan;
mod pdf_storage;

use lan::{lan_presence, lan_sync};

#[tauri::command]
fn start_lan_sync_server(
    bundle: String,
    state: tauri::State<'_, lan_sync::LanSyncState>,
) -> Result<(String, String), String> {
    lan_sync::start_server(bundle, &state)
}

#[tauri::command]
fn stop_lan_sync_server(state: tauri::State<'_, lan_sync::LanSyncState>) {
    lan_sync::stop_server(&state);
}

#[tauri::command]
async fn fetch_lan_sync_bundle(code_or_addr: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || lan_sync::fetch_bundle(code_or_addr))
        .await
        .map_err(|e| format!("Aktarım görevi hatası: {e}"))?
}

#[tauri::command]
fn start_lan_presence(
    app: tauri::AppHandle,
    device_id: String,
    device_name: String,
    notes_json: String,
    fingerprint: String,
    trusted_peers: Option<Vec<lan_presence::TrustedPeerInput>>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<u16, String> {
    lan_presence::start(
        app,
        device_id,
        device_name,
        notes_json,
        fingerprint,
        trusted_peers,
        &state,
    )
}

#[tauri::command]
fn update_lan_presence_notes(
    notes_json: String,
    fingerprint: String,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) {
    lan_presence::update_notes(notes_json, fingerprint, &state);
}

#[tauri::command]
fn update_lan_trusted_peers(
    trusted_peers: Vec<lan_presence::TrustedPeerInput>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) {
    lan_presence::update_trusted_peers(trusted_peers, &state);
}

#[tauri::command]
fn list_lan_peers(
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Vec<lan_presence::LanPeerDto> {
    lan_presence::list_peers(&state)
}

#[tauri::command]
fn stop_lan_presence(state: tauri::State<'_, lan_presence::LanPresenceState>) {
    lan_presence::stop(&state);
}

#[tauri::command]
fn get_local_lan_info(
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> lan_presence::LocalLanInfo {
    lan_presence::local_info(&state)
}

#[tauri::command]
fn trigger_lan_rescan(state: tauri::State<'_, lan_presence::LanPresenceState>) -> bool {
    lan_presence::trigger_rescan(&state)
}

#[tauri::command]
async fn request_lan_pairing(
    ip: String,
    port: u16,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<String, String> {
    let info_opt = state.identity.lock().ok().and_then(|g| g.clone());
    if info_opt.is_none() {
        return Err("Yerel eşleme servisi aktif değil.".to_string());
    }
    lan_presence::request_pairing(ip, port, &state)
}

#[tauri::command]
async fn respond_lan_pairing(
    request_id: String,
    accept: bool,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<Option<lan_presence::TrustedPeerInput>, String> {
    lan_presence::respond_pairing(request_id, accept, &state)
}

#[tauri::command]
async fn probe_lan_direct(
    address: String,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<lan_presence::LanPeerDto, String> {
    let identity = state.identity.lock().ok().and_then(|g| g.clone());
    let fp = state.fingerprint.lock().map(|g| g.clone()).unwrap_or_default();
    let peers = std::sync::Arc::clone(&state.peers);
    let trusted = std::sync::Arc::clone(&state.trusted);
    tauri::async_runtime::spawn_blocking(move || {
        lan_presence::probe_direct_address(address, identity, fp, &peers, &trusted)
    })
    .await
    .map_err(|e| format!("Cihaz yoklama hatası: {e}"))?
}

#[tauri::command]
async fn fetch_lan_direct(
    address: String,
    my_notes_json: Option<String>,
    self_device_id: Option<String>,
    pair_key: Option<String>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<String, String> {
    let peers = std::sync::Arc::clone(&state.peers);
    let trusted = std::sync::Arc::clone(&state.trusted);
    tauri::async_runtime::spawn_blocking(move || {
        let cleaned = address
            .trim()
            .trim_start_matches("http://")
            .trim_start_matches("https://")
            .trim_end_matches('/');
        let addr: std::net::SocketAddrV4 = cleaned
            .parse()
            .map_err(|_| "Geçersiz IP:Port formatı. Örnek: 192.168.1.42:53318".to_string())?;
        lan_presence::sync_with_peer_v2(
            addr.ip().to_string(),
            addr.port(),
            None,
            my_notes_json,
            self_device_id,
            pair_key,
            true,
            &peers,
            &trusted,
        )
    })
    .await
    .map_err(|e| format!("Manuel eşitleme görevi hatası: {e}"))?
}

#[tauri::command]
async fn fetch_lan_peer_notes(
    ip: String,
    port: u16,
    peer_device_id: Option<String>,
    my_notes_json: Option<String>,
    self_device_id: Option<String>,
    pair_key: Option<String>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<String, String> {
    let peers = std::sync::Arc::clone(&state.peers);
    let trusted = std::sync::Arc::clone(&state.trusted);
    tauri::async_runtime::spawn_blocking(move || {
        lan_presence::sync_with_peer_v2(
            ip,
            port,
            peer_device_id,
            my_notes_json,
            self_device_id,
            pair_key,
            false,
            &peers,
            &trusted,
        )
    })
    .await
    .map_err(|e| format!("Eşitleme görevi hatası: {e}"))?
}

#[tauri::command]
async fn pdf_copy_write(
    app: tauri::AppHandle,
    id: String,
    name: String,
    content_hash: String,
    bytes: Vec<u8>,
) -> Result<pdf_storage::StoredPdfEntry, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pdf_storage::write_copy(&app, &id, &name, &content_hash, &bytes)
    })
    .await
    .map_err(|e| format!("PDF kaydetme görevi hatası: {e}"))?
}

#[tauri::command]
async fn pdf_copy_read(
    app: tauri::AppHandle,
    id: String,
) -> Result<Option<Vec<u8>>, String> {
    tauri::async_runtime::spawn_blocking(move || pdf_storage::read_copy(&app, &id))
        .await
        .map_err(|e| format!("PDF okuma görevi hatası: {e}"))?
}

#[tauri::command]
async fn pdf_copy_exists(
    app: tauri::AppHandle,
    id: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || pdf_storage::exists_copy(&app, &id))
        .await
        .map_err(|e| format!("PDF kontrol görevi hatası: {e}"))?
}

#[tauri::command]
async fn pdf_copy_delete(
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || pdf_storage::delete_copy(&app, &id))
        .await
        .map_err(|e| format!("PDF silme görevi hatası: {e}"))?
}

#[tauri::command]
async fn pdf_storage_info(
    app: tauri::AppHandle,
) -> Result<pdf_storage::PdfStorageInfo, String> {
    tauri::async_runtime::spawn_blocking(move || pdf_storage::storage_info(&app))
        .await
        .map_err(|e| format!("PDF klasör bilgisi hatası: {e}"))?
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod window_state {
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use tauri::Manager;

    const STATE_FILE: &str = "window-state.txt";
    const MIN_WIDTH: u32 = 360;
    const MIN_HEIGHT: u32 = 580;

    #[derive(Clone, Copy, Debug)]
    pub struct SavedWindowState {
        pub x: i32,
        pub y: i32,
        pub width: u32,
        pub height: u32,
        pub maximized: bool,
    }

    pub struct WindowStateManager {
        pub ready: AtomicBool,
        pub current: Mutex<Option<SavedWindowState>>,
        pub last_flush: Mutex<Option<Instant>>,
    }

    impl Default for WindowStateManager {
        fn default() -> Self {
            Self {
                ready: AtomicBool::new(false),
                current: Mutex::new(None),
                last_flush: Mutex::new(None),
            }
        }
    }

    fn state_path(app: &tauri::AppHandle) -> Option<PathBuf> {
        app.path().app_local_data_dir().ok().map(|dir| dir.join(STATE_FILE))
    }

    fn load_from_disk(app: &tauri::AppHandle) -> Option<SavedWindowState> {
        let path = state_path(app)?;
        let content = std::fs::read_to_string(path).ok()?;
        let mut x: Option<i32> = None;
        let mut y: Option<i32> = None;
        let mut width: Option<u32> = None;
        let mut height: Option<u32> = None;
        let mut maximized = false;

        for line in content.lines() {
            let Some((key, val)) = line.split_once('=') else {
                continue;
            };
            match key.trim() {
                "x" => x = val.trim().parse().ok(),
                "y" => y = val.trim().parse().ok(),
                "width" => width = val.trim().parse().ok(),
                "height" => height = val.trim().parse().ok(),
                "maximized" => maximized = val.trim() == "true",
                _ => {}
            }
        }

        let (x, y, width, height) = (x?, y?, width?, height?);
        if width < MIN_WIDTH || height < MIN_HEIGHT {
            return None;
        }
        Some(SavedWindowState {
            x,
            y,
            width,
            height,
            maximized,
        })
    }

    fn write_to_disk(app: &tauri::AppHandle, state: &SavedWindowState) {
        let Some(path) = state_path(app) else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let body = format!(
            "x={}\ny={}\nwidth={}\nheight={}\nmaximized={}\n",
            state.x, state.y, state.width, state.height, state.maximized
        );
        let _ = std::fs::write(path, body);
    }

    fn clamp_size_to_monitor(win: &tauri::WebviewWindow, width: u32, height: u32) -> (u32, u32) {
        let monitor = win
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| win.primary_monitor().ok().flatten());
        if let Some(mon) = monitor {
            let mon_size = mon.size();
            let max_w = mon_size.width.saturating_sub(32).max(MIN_WIDTH);
            let max_h = mon_size.height.saturating_sub(64).max(MIN_HEIGHT);
            (
                width.clamp(MIN_WIDTH, max_w),
                height.clamp(MIN_HEIGHT, max_h),
            )
        } else {
            (width.max(MIN_WIDTH), height.max(MIN_HEIGHT))
        }
    }

    pub fn restore(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
        let manager = app.state::<WindowStateManager>();
        if let Some(mut saved) = load_from_disk(app) {
            let (clamped_w, clamped_h) = clamp_size_to_monitor(win, saved.width, saved.height);
            saved.width = clamped_w;
            saved.height = clamped_h;
            let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
                saved.width,
                saved.height,
            )));
            let _ = win.center();
            if saved.maximized {
                let _ = win.maximize();
            }
            if let Ok(pos) = win.outer_position() {
                saved.x = pos.x;
                saved.y = pos.y;
            }
            if let Ok(mut guard) = manager.current.lock() {
                *guard = Some(saved);
            }
        } else {
            if let Ok(size) = win.inner_size() {
                let (clamped_w, clamped_h) = clamp_size_to_monitor(win, size.width, size.height);
                if clamped_w != size.width || clamped_h != size.height {
                    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
                        clamped_w,
                        clamped_h,
                    )));
                }
            }
            let _ = win.center();
        }
        manager.ready.store(true, Ordering::SeqCst);
    }

    pub fn handle_window_event(win: &tauri::Window, force_flush: bool) {
        if win.label() != "main" {
            return;
        }
        let app = win.app_handle();
        let manager = app.state::<WindowStateManager>();
        if !manager.ready.load(Ordering::SeqCst) {
            return;
        }

        let minimized = win.is_minimized().unwrap_or(false);
        let maximized = win.is_maximized().unwrap_or(false);

        let snapshot = {
            let Ok(mut guard) = manager.current.lock() else {
                return;
            };
            if !minimized {
                if maximized {
                    if let Some(prev) = guard.as_mut() {
                        prev.maximized = true;
                    } else if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
                        *guard = Some(SavedWindowState {
                            x: pos.x,
                            y: pos.y,
                            width: size.width.max(MIN_WIDTH),
                            height: size.height.max(MIN_HEIGHT),
                            maximized: true,
                        });
                    }
                } else if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
                    if size.width >= MIN_WIDTH
                        && size.height >= MIN_HEIGHT
                        && pos.x > -30000
                        && pos.y > -30000
                    {
                        *guard = Some(SavedWindowState {
                            x: pos.x,
                            y: pos.y,
                            width: size.width,
                            height: size.height,
                            maximized: false,
                        });
                    }
                }
            }
            *guard
        };

        let Some(state) = snapshot else {
            return;
        };

        let should_flush = if force_flush {
            true
        } else if let Ok(mut last) = manager.last_flush.lock() {
            let now = Instant::now();
            let due = last
                .map(|prev| now.duration_since(prev) >= Duration::from_millis(400))
                .unwrap_or(true);
            if due {
                *last = Some(now);
            }
            due
        } else {
            false
        };

        if should_flush {
            write_to_disk(app, &state);
        }
    }
}

mod internal_vault {
    use std::fs;
    use std::io::Write;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::Manager;

    const WINDOWS_RESERVED: &[&str] = &[
        "con", "prn", "aux", "nul",
        "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
        "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];

    fn validate_workspace_id(workspace_id: &str) -> Result<&str, String> {
        if workspace_id.is_empty()
            || workspace_id.len() > 160
            || !workspace_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err("Geçersiz çalışma alanı kimliği.".to_string());
        }
        Ok(workspace_id)
    }

    fn is_windows_reserved(segment: &str) -> bool {
        let stem = segment.split('.').next().unwrap_or(segment).to_ascii_lowercase();
        WINDOWS_RESERVED.contains(&stem.as_str())
    }

    fn validate_rel_path(rel_path: &str) -> Result<Vec<&str>, String> {
        if rel_path.is_empty()
            || rel_path.starts_with('/')
            || rel_path.ends_with('/')
            || rel_path.contains('\\')
            || rel_path.contains('\0')
        {
            return Err("Dosya yolu geçersiz.".to_string());
        }
        let mut parts = Vec::new();
        for part in rel_path.split('/') {
            if part.is_empty()
                || part == "."
                || part == ".."
                || part.ends_with('.')
                || part.ends_with(' ')
                || is_windows_reserved(part)
                || !part.bytes().all(|b| {
                    b.is_ascii_alphanumeric() || b == b'_' || b == b'.' || b == b'-' || b == b' '
                })
            {
                return Err("Dosya yolu geçersiz.".to_string());
            }
            parts.push(part);
        }
        if parts.is_empty() {
            return Err("Dosya yolu geçersiz.".to_string());
        }
        Ok(parts)
    }

    fn vaults_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
        let base = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("Uygulama veri dizini alınamadı: {e}"))?;
        Ok(base.join("vaults"))
    }

    fn reject_symlink(path: &Path) -> Result<(), String> {
        match fs::symlink_metadata(path) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err("Sembolik bağlantılara erişim engellendi.".to_string());
                }
                Ok(())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Dosya bilgisi okunamadı: {e}")),
        }
    }

    fn resolve_jailed_path(
        app: &tauri::AppHandle,
        workspace_id: &str,
        parts: &[&str],
    ) -> Result<(PathBuf, PathBuf), String> {
        let clean_id = validate_workspace_id(workspace_id)?;
        let root = vaults_root(app)?;
        reject_symlink(&root)?;
        let ws_root = root.join(clean_id);
        reject_symlink(&ws_root)?;
        let mut cur = ws_root.clone();
        for part in parts {
            cur.push(part);
            reject_symlink(&cur)?;
        }
        Ok((ws_root, cur))
    }

    pub fn read(
        app: &tauri::AppHandle,
        workspace_id: &str,
        rel_path: &str,
    ) -> Result<Option<Vec<u8>>, String> {
        let parts = validate_rel_path(rel_path)?;
        let (_, target) = resolve_jailed_path(app, workspace_id, &parts)?;
        match fs::read(&target) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Kasa dosyası okunamadı: {e}")),
        }
    }

    pub fn write(
        app: &tauri::AppHandle,
        workspace_id: &str,
        rel_path: &str,
        bytes: &[u8],
    ) -> Result<(), String> {
        let parts = validate_rel_path(rel_path)?;
        let (_, target) = resolve_jailed_path(app, workspace_id, &parts)?;
        let parent = target
            .parent()
            .ok_or_else(|| "Hedef klasör çözülemedi.".to_string())?;
        fs::create_dir_all(parent).map_err(|e| format!("Kasa klasörü oluşturulamadı: {e}"))?;
        reject_symlink(parent)?;
        reject_symlink(&target)?;

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id();
        let file_name = target
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Dosya adı geçersiz.".to_string())?;
        let tmp_path = parent.join(format!(".tmp.{file_name}.{pid}.{nanos}"));

        let write_result = (|| -> Result<(), String> {
            let mut file = fs::File::create(&tmp_path)
                .map_err(|e| format!("Geçici kasa dosyası oluşturulamadı: {e}"))?;
            file.write_all(bytes)
                .map_err(|e| format!("Kasa dosyasına yazılamadı: {e}"))?;
            file.sync_all()
                .map_err(|e| format!("Kasa dosyası diske işlenemedi: {e}"))?;
            drop(file);
            fs::rename(&tmp_path, &target)
                .map_err(|e| format!("Kasa dosyası taşınamadı: {e}"))?;
            Ok(())
        })();

        if write_result.is_err() {
            let _ = fs::remove_file(&tmp_path);
        }
        write_result
    }

    fn collect_files(base_dir: &Path, prefix: &str, out: &mut Vec<String>) -> Result<(), String> {
        let entries = match fs::read_dir(base_dir) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(format!("Kasa klasörü okunamadı: {e}")),
        };
        for entry_res in entries {
            let entry = entry_res.map_err(|e| format!("Kasa girdisi okunamadı: {e}"))?;
            let file_type = entry
                .file_type()
                .map_err(|e| format!("Girdi türü okunamadı: {e}"))?;
            if file_type.is_symlink() {
                continue;
            }
            let name = match entry.file_name().into_string() {
                Ok(n) => n,
                Err(_) => continue,
            };
            if name.starts_with(".tmp.") {
                continue;
            }
            let rel = if prefix.is_empty() {
                name
            } else {
                format!("{prefix}/{name}")
            };
            if file_type.is_dir() {
                collect_files(&entry.path(), &rel, out)?;
            } else if file_type.is_file() {
                out.push(rel);
            }
        }
        Ok(())
    }

    pub fn list(
        app: &tauri::AppHandle,
        workspace_id: &str,
        prefix: Option<String>,
    ) -> Result<Vec<String>, String> {
        let clean_prefix = prefix.unwrap_or_default();
        let parts = if clean_prefix.is_empty() {
            Vec::new()
        } else {
            validate_rel_path(&clean_prefix)?
        };
        let (_, start_dir) = resolve_jailed_path(app, workspace_id, &parts)?;
        let mut out = Vec::new();
        let normalized_prefix = parts.join("/");
        collect_files(&start_dir, &normalized_prefix, &mut out)?;
        Ok(out)
    }

    pub fn list_workspaces(app: &tauri::AppHandle) -> Result<Vec<String>, String> {
        let root = vaults_root(app)?;
        reject_symlink(&root)?;
        let entries = match fs::read_dir(&root) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("Kasa listesi okunamadı: {e}")),
        };
        let mut out = Vec::new();
        for entry_res in entries {
            let Ok(entry) = entry_res else { continue };
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() || ft.is_symlink() {
                continue;
            }
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if validate_workspace_id(&name).is_err() {
                continue;
            }
            let manifest_path = entry.path().join("workspace.json");
            if matches!(fs::symlink_metadata(&manifest_path), Ok(m) if m.file_type().is_file()) {
                out.push(name);
            }
        }
        Ok(out)
    }
}

#[tauri::command]
fn vault_read(
    app: tauri::AppHandle,
    workspace_id: String,
    rel_path: String,
) -> Result<Option<Vec<u8>>, String> {
    internal_vault::read(&app, &workspace_id, &rel_path)
}

#[tauri::command]
fn vault_write(
    app: tauri::AppHandle,
    workspace_id: String,
    rel_path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    internal_vault::write(&app, &workspace_id, &rel_path, &bytes)
}

#[tauri::command]
fn vault_list(
    app: tauri::AppHandle,
    workspace_id: String,
    prefix: Option<String>,
) -> Result<Vec<String>, String> {
    internal_vault::list(&app, &workspace_id, prefix)
}

#[tauri::command]
fn vault_list_workspaces(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    internal_vault::list_workspaces(&app)
}

mod payments_net {
    use std::net::IpAddr;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    const MAX_LOGO_BYTES: usize = 256 * 1024;
    const MIN_LOGO_BYTES: usize = 64;
    const USER_AGENT: &str = "IvoryPersonal/1.2.0";

    #[derive(serde::Serialize, Debug, Clone)]
    pub struct FetchedLogo {
        pub bytes: Vec<u8>,
        pub mime: String,
        pub ext: String,
    }

    #[derive(serde::Serialize, Debug, Clone)]
    pub struct FxRatesResponse {
        pub try_rate: f64,
        pub usd: f64,
        pub eur: f64,
        pub gbp: f64,
        pub fetched_at_ms: u64,
    }

    pub fn validate_public_domain(raw: &str) -> Result<String, String> {
        let mut domain = raw.trim().to_ascii_lowercase();
        if domain.is_empty() || domain.len() > 120 {
            return Err("Alan adı boş olamaz ve 120 karakteri aşamaz.".to_string());
        }
        if domain.contains("://")
            || domain.contains('/')
            || domain.contains('\\')
            || domain.contains('?')
            || domain.contains('#')
            || domain.contains(':')
            || domain.contains('@')
            || domain.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return Err("Yalnızca geçerli bir alan adı girin (ör. netflix.com).".to_string());
        }
        if !domain
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
        {
            return Err("Alan adı yalnızca ASCII harf, rakam, nokta ve tire içerebilir.".to_string());
        }
        if let Some(stripped) = domain.strip_prefix("www.") {
            if !stripped.contains('.') {
                return Err("Geçersiz alan adı.".to_string());
            }
            domain = stripped.to_string();
        }
        if domain.is_empty()
            || domain.len() > 120
            || !domain.contains('.')
            || domain.starts_with('.')
            || domain.ends_with('.')
            || domain.starts_with('-')
            || domain.ends_with('-')
            || domain.contains("..")
        {
            return Err("Geçersiz alan adı biçimi.".to_string());
        }
        if domain.parse::<IpAddr>().is_ok() {
            return Err("IP adreslerinden logo alınamaz.".to_string());
        }
        if domain == "localhost"
            || domain.ends_with(".localhost")
            || domain.ends_with(".local")
            || domain.ends_with(".internal")
            || domain.ends_with(".lan")
        {
            return Err("Yerel alan adlarından logo alınamaz.".to_string());
        }
        let labels: Vec<&str> = domain.split('.').collect();
        if labels.len() < 2 {
            return Err("Geçersiz alan adı.".to_string());
        }
        for label in &labels {
            if label.is_empty()
                || label.len() > 63
                || label.starts_with('-')
                || label.ends_with('-')
            {
                return Err("Geçersiz alan adı etiketi.".to_string());
            }
        }
        let tld = labels[labels.len() - 1];
        if tld.len() < 2 || !tld.bytes().all(|b| b.is_ascii_lowercase()) {
            return Err("Geçersiz üst düzey alan adı.".to_string());
        }
        Ok(domain)
    }

    pub fn detect_raster_image(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
        if bytes.len() < MIN_LOGO_BYTES || bytes.len() > MAX_LOGO_BYTES {
            return None;
        }
        let prefix_len = bytes.len().min(64);
        let trimmed: Vec<u8> = bytes[..prefix_len]
            .iter()
            .skip_while(|b| b.is_ascii_whitespace())
            .copied()
            .collect();
        if !trimmed.is_empty() {
            let lower = String::from_utf8_lossy(&trimmed).to_ascii_lowercase();
            if lower.starts_with("<html")
                || lower.starts_with("<!doctype")
                || lower.starts_with("<svg")
                || lower.starts_with("<?xml")
            {
                return None;
            }
        }
        if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
            Some(("image/png", "png"))
        } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            Some(("image/jpeg", "jpg"))
        } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
            Some(("image/webp", "webp"))
        } else if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) {
            Some(("image/x-icon", "ico"))
        } else {
            None
        }
    }

    pub fn invert_and_validate_rate(raw: f64) -> Result<f64, String> {
        if !raw.is_finite() || raw <= 0.0 {
            return Err("Geçersiz döviz kuru değeri.".to_string());
        }
        let inverted = 1.0 / raw;
        if !inverted.is_finite() || !(0.01..=10000.0).contains(&inverted) {
            return Err("Döviz kuru beklenen aralık dışında.".to_string());
        }
        Ok(inverted)
    }

    fn parse_fx_response(json: &serde_json::Value) -> Result<FxRatesResponse, String> {
        let rates = json
            .get("rates")
            .and_then(|v| v.as_object())
            .ok_or_else(|| "Döviz yanıtında kur tablosu bulunamadı.".to_string())?;
        let read_rate = |code: &str| -> Result<f64, String> {
            let val = rates
                .get(code)
                .and_then(|v| v.as_f64())
                .ok_or_else(|| format!("{code} kuru bulunamadı."))?;
            invert_and_validate_rate(val)
        };
        let usd = read_rate("USD")?;
        let eur = read_rate("EUR")?;
        let gbp = read_rate("GBP")?;
        let fetched_at_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        Ok(FxRatesResponse {
            try_rate: 1.0,
            usd,
            eur,
            gbp,
            fetched_at_ms,
        })
    }

    pub async fn fetch_site_logo(domain: String) -> Result<FetchedLogo, String> {
        let clean = validate_public_domain(&domain)?;
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .user_agent(USER_AGENT)
            .build()
            .map_err(|e| format!("HTTP istemcisi hazırlanamadı: {e}"))?;

        let urls = [
            format!("https://favicon.vemetric.com/{clean}?size=128"),
            format!("https://www.google.com/s2/favicons?domain={clean}&sz=128"),
            format!("https://icons.duckduckgo.com/ip3/{clean}.ico"),
        ];

        let mut last_err = String::from("Uygun logo bulunamadı.");
        for url in urls {
            let resp = match client.get(&url).send().await {
                Ok(r) => r,
                Err(e) => {
                    last_err = format!("İstek başarısız: {e}");
                    continue;
                }
            };
            if !resp.status().is_success() {
                last_err = format!("Sunucu {} yanıtını döndürdü.", resp.status());
                continue;
            }
            if let Some(len) = resp.content_length() {
                if len > MAX_LOGO_BYTES as u64 {
                    last_err = "Logo dosyası boyut sınırını aşıyor.".to_string();
                    continue;
                }
            }
            let bytes = match resp.bytes().await {
                Ok(b) => b,
                Err(e) => {
                    last_err = format!("Logo verisi okunamadı: {e}");
                    continue;
                }
            };
            if bytes.len() > MAX_LOGO_BYTES || bytes.len() < MIN_LOGO_BYTES {
                last_err = "Logo boyutu geçersiz.".to_string();
                continue;
            }
            let Some((mime, ext)) = detect_raster_image(&bytes) else {
                last_err = "Logo biçimi desteklenmiyor.".to_string();
                continue;
            };
            return Ok(FetchedLogo {
                bytes: bytes.to_vec(),
                mime: mime.to_string(),
                ext: ext.to_string(),
            });
        }
        Err(format!("Site logosu alınamadı: {last_err}"))
    }

    pub async fn fetch_fx_rates() -> Result<FxRatesResponse, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(6))
            .user_agent(USER_AGENT)
            .build()
            .map_err(|e| format!("HTTP istemcisi hazırlanamadı: {e}"))?;

        let urls = [
            "https://api.frankfurter.dev/v1/latest?base=TRY&symbols=USD,EUR,GBP",
            "https://open.er-api.com/v6/latest/TRY",
        ];

        let mut last_err = String::from("Döviz servislerine ulaşılamadı.");
        for url in urls {
            let resp = match client.get(url).send().await {
                Ok(r) => r,
                Err(e) => {
                    last_err = format!("Bağlantı hatası: {e}");
                    continue;
                }
            };
            if !resp.status().is_success() {
                last_err = format!("Sunucu {} yanıtını döndürdü.", resp.status());
                continue;
            }
            let json: serde_json::Value = match resp.json().await {
                Ok(v) => v,
                Err(e) => {
                    last_err = format!("JSON çözümlenemedi: {e}");
                    continue;
                }
            };
            match parse_fx_response(&json) {
                Ok(parsed) => return Ok(parsed),
                Err(e) => {
                    last_err = e;
                }
            }
        }
        Err(format!("Döviz kurları güncellenemedi: {last_err}"))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn validates_public_domains() {
            assert_eq!(validate_public_domain("netflix.com").unwrap(), "netflix.com");
            assert_eq!(validate_public_domain("  WWW.Spotify.COM ").unwrap(), "spotify.com");
            assert_eq!(
                validate_public_domain("sub.example.co.uk").unwrap(),
                "sub.example.co.uk"
            );

            assert!(validate_public_domain("").is_err());
            assert!(validate_public_domain("https://netflix.com").is_err());
            assert!(validate_public_domain("http://netflix.com").is_err());
            assert!(validate_public_domain("netflix.com/favicon.ico").is_err());
            assert!(validate_public_domain("netflix.com:443").is_err());
            assert!(validate_public_domain("netflix.com?a=1").is_err());
            assert!(validate_public_domain("netflix.com#top").is_err());
            assert!(validate_public_domain("user@netflix.com").is_err());
            assert!(validate_public_domain("netflix..com").is_err());
            assert!(validate_public_domain("..etc/passwd").is_err());
            assert!(validate_public_domain("-netflix.com").is_err());
            assert!(validate_public_domain("netflix.com-").is_err());
            assert!(validate_public_domain(".netflix.com").is_err());
            assert!(validate_public_domain("netflix.com.").is_err());
            assert!(validate_public_domain("localhost").is_err());
            assert!(validate_public_domain("app.localhost").is_err());
            assert!(validate_public_domain("printer.local").is_err());
            assert!(validate_public_domain("api.internal").is_err());
            assert!(validate_public_domain("nas.lan").is_err());
            assert!(validate_public_domain("127.0.0.1").is_err());
            assert!(validate_public_domain("192.168.1.10").is_err());
            assert!(validate_public_domain("::1").is_err());
            assert!(validate_public_domain("www.com").is_err());
            assert!(validate_public_domain("netflix com").is_err());
            assert!(validate_public_domain(&format!("{}.com", "a".repeat(120))).is_err());
        }

        #[test]
        fn detects_raster_images_and_rejects_unsafe_payloads() {
            let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
            png.resize(64, 0x00);
            assert_eq!(detect_raster_image(&png), Some(("image/png", "png")));

            let mut jpg = vec![0xFF, 0xD8, 0xFF, 0xE0];
            jpg.resize(64, 0x00);
            assert_eq!(detect_raster_image(&jpg), Some(("image/jpeg", "jpg")));

            let mut webp = b"RIFF\x24\x00\x00\x00WEBP".to_vec();
            webp.resize(64, 0x00);
            assert_eq!(detect_raster_image(&webp), Some(("image/webp", "webp")));

            let mut ico = vec![0x00, 0x00, 0x01, 0x00];
            ico.resize(64, 0x00);
            assert_eq!(detect_raster_image(&ico), Some(("image/x-icon", "ico")));

            // Tiny payload rejected
            let tiny_png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
            assert_eq!(detect_raster_image(&tiny_png), None);

            // Oversized payload rejected
            let mut huge_png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
            huge_png.resize(MAX_LOGO_BYTES + 1, 0x00);
            assert_eq!(detect_raster_image(&huge_png), None);

            // SVG, XML, and HTML payloads rejected
            let mut svg = b"   <svg xmlns=\"http://www.w3.org/2000/svg\"></svg>".to_vec();
            svg.resize(80, b' ');
            assert_eq!(detect_raster_image(&svg), None);

            let mut xml = b"<?xml version=\"1.0\"?><svg></svg>".to_vec();
            xml.resize(80, b' ');
            assert_eq!(detect_raster_image(&xml), None);

            let mut html = b"<!DOCTYPE html><html><body>404</body></html>".to_vec();
            html.resize(80, b' ');
            assert_eq!(detect_raster_image(&html), None);

            let mut html2 = b"<html><head><title>err</title></head></html>".to_vec();
            html2.resize(80, b' ');
            assert_eq!(detect_raster_image(&html2), None);
        }

        #[test]
        fn inverts_and_validates_fx_rates() {
            let usd = invert_and_validate_rate(0.025).unwrap();
            assert!((usd - 40.0).abs() < 1e-9);

            let eur = invert_and_validate_rate(0.02).unwrap();
            assert!((eur - 50.0).abs() < 1e-9);

            assert!(invert_and_validate_rate(0.0).is_err());
            assert!(invert_and_validate_rate(-0.02).is_err());
            assert!(invert_and_validate_rate(f64::NAN).is_err());
            assert!(invert_and_validate_rate(f64::INFINITY).is_err());
            assert!(invert_and_validate_rate(0.00001).is_err()); // 100000.0 > 10000.0
            assert!(invert_and_validate_rate(1000.0).is_err()); // 0.001 < 0.01
        }
    }
}

#[tauri::command]
async fn fetch_site_logo(domain: String) -> Result<payments_net::FetchedLogo, String> {
    payments_net::fetch_site_logo(domain).await
}

#[tauri::command]
async fn fetch_fx_rates() -> Result<payments_net::FxRatesResponse, String> {
    payments_net::fetch_fx_rates().await
}

mod app_updater {
    use serde::{Deserialize, Serialize};
    use sha2::{Digest, Sha256};
    use std::path::PathBuf;
    use std::time::Duration;
    use tauri::Manager;

    const MANIFEST_URL: &str =
        "https://github.com/thepelops/ivory-personal/releases/latest/download/latest.json";
    const ALLOWED_DOWNLOAD_PREFIX: &str = "https://github.com/thepelops/ivory-personal/";
    const ALLOWED_REDIRECT_HOSTS: &[&str] = &[
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    ];
    const MAX_UPDATE_BYTES: usize = 150 * 1024 * 1024;
    const MAX_UPDATE_REDIRECTS: usize = 5;

    fn is_allowed_update_url(url: &str) -> bool {
        url.starts_with("https://") && url.starts_with(ALLOWED_DOWNLOAD_PREFIX)
    }

    fn is_allowed_update_redirect_url(url: &reqwest::Url) -> bool {
        if url.scheme() != "https" {
            return false;
        }
        if is_allowed_update_url(url.as_str()) {
            return true;
        }
        matches!(
            url.host_str(),
            Some(host) if ALLOWED_REDIRECT_HOSTS.contains(&host.to_ascii_lowercase().as_str())
        )
    }

    fn updater_redirect_policy() -> reqwest::redirect::Policy {
        reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= MAX_UPDATE_REDIRECTS {
                return attempt.error("Çok fazla güncelleme yönlendirmesi engellendi.");
            }
            if !is_allowed_update_redirect_url(attempt.url()) {
                return attempt.error("Güvenilmeyen güncelleme yönlendirmesi reddedildi.");
            }
            attempt.follow()
        })
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ReleaseAsset {
        url: String,
        sha256: String,
        file_name: Option<String>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ReleaseManifest {
        version: String,
        notes: Option<String>,
        published_at: Option<String>,
        release_url: Option<String>,
        android: Option<ReleaseAsset>,
        linux: Option<ReleaseAsset>,
        #[serde(rename = "linuxAppImage", default)]
        linux_app_image: Option<ReleaseAsset>,
        windows: Option<ReleaseAsset>,
    }

    #[derive(Debug, Clone, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct InstallUpdateResult {
        pub restarted: bool,
        pub method: String,
        pub message: String,
    }

    #[derive(Debug, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct UpdateCheckResult {
        pub current_version: String,
        pub latest_version: String,
        pub update_available: bool,
        pub notes: String,
        pub published_at: String,
        pub release_url: String,
        pub download_url: String,
        pub sha256: String,
        pub file_name: String,
        pub platform: String,
    }

    fn parse_semver(v: &str) -> (u64, u64, u64) {
        let clean = v.trim().trim_start_matches(['v', 'V']);
        let core = clean.split(['-', '+']).next().unwrap_or("");
        let mut parts = core.split('.');
        let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        (major, minor, patch)
    }

    pub fn is_newer_version(latest: &str, current: &str) -> bool {
        parse_semver(latest) > parse_semver(current)
    }

    fn current_platform() -> &'static str {
        #[cfg(target_os = "android")]
        {
            "android"
        }
        #[cfg(target_os = "windows")]
        {
            "windows"
        }
        #[cfg(target_os = "linux")]
        {
            "linux"
        }
        #[cfg(not(any(target_os = "android", target_os = "windows", target_os = "linux")))]
        {
            "other"
        }
    }

    fn sanitize_file_name(input: &str) -> Result<String, String> {
        let trimmed = input.trim();
        if trimmed.is_empty()
            || trimmed == "."
            || trimmed == ".."
            || trimmed.contains('/')
            || trimmed.contains('\\')
            || trimmed.contains("..")
            || trimmed.len() > 128
            || !trimmed
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        {
            return Err("Geçersiz güncelleme dosya adı.".to_string());
        }
        Ok(trimmed.to_string())
    }

    fn is_valid_sha256_hex(s: &str) -> bool {
        s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit())
    }

    fn hex_lower(bytes: &[u8]) -> String {
        let mut out = String::with_capacity(bytes.len() * 2);
        for b in bytes {
            out.push_str(&format!("{b:02x}"));
        }
        out
    }

    pub async fn check_update() -> Result<UpdateCheckResult, String> {
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .redirect(updater_redirect_policy())
            .user_agent(format!("IvoryPersonal/{current_version}"))
            .build()
            .map_err(|e| format!("Güncelleme istemcisi oluşturulamadı: {e}"))?;

        let response = client
            .get(MANIFEST_URL)
            .send()
            .await
            .map_err(|e| format!("Güncelleme sunucusuna ulaşılamadı: {e}"))?;

        if !response.status().is_success() {
            return Err(format!(
                "Güncelleme bildirimi alınamadı (HTTP {}).",
                response.status().as_u16()
            ));
        }

        // TODO(security): Verify detached Ed25519 signature over `latest.json` against a pinned
        // release public key before trusting asset URLs/SHA-256 digests. `ed25519-dalek` is not
        // currently in the offline Cargo cache (`ring` is only transitive via rustls); add the
        // crate explicitly when online and verify `signature` header/field here.
        let manifest: ReleaseManifest = response
            .json()
            .await
            .map_err(|e| format!("Güncelleme bildirimi okunamadı: {e}"))?;

        let platform = current_platform().to_string();
        let asset = match platform.as_str() {
            "android" => manifest.android,
            "windows" => manifest.windows,
            "linux" => select_linux_asset(
                manifest.linux,
                manifest.linux_app_image,
                is_running_as_appimage(),
            ),
            _ => None,
        };

        let (download_url, sha256, file_name) = match asset {
            Some(a) if a.url.starts_with(ALLOWED_DOWNLOAD_PREFIX) && is_valid_sha256_hex(&a.sha256) => {
                let fallback = a
                    .url
                    .rsplit('/')
                    .next()
                    .unwrap_or("ivory-personal-update")
                    .to_string();
                let name = a
                    .file_name
                    .as_deref()
                    .and_then(|s| sanitize_file_name(s).ok())
                    .or_else(|| sanitize_file_name(&fallback).ok())
                    .unwrap_or_else(|| "ivory-personal-update".to_string());
                (a.url, a.sha256.to_ascii_lowercase(), name)
            }
            _ => (String::new(), String::new(), String::new()),
        };

        let release_url = manifest
            .release_url
            .filter(|u| u.starts_with(ALLOWED_DOWNLOAD_PREFIX))
            .unwrap_or_else(|| "https://github.com/thepelops/ivory-personal/releases/latest".to_string());

        let update_available = is_newer_version(&manifest.version, &current_version);
        Ok(UpdateCheckResult {
            current_version,
            latest_version: manifest.version,
            update_available,
            notes: manifest.notes.unwrap_or_default(),
            published_at: manifest.published_at.unwrap_or_default(),
            release_url,
            download_url,
            sha256,
            file_name,
            platform,
        })
    }

    #[derive(Debug, Clone, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct UpdateProgressEvent {
        pub phase: String,
        pub downloaded_bytes: u64,
        pub total_bytes: u64,
        pub percent: Option<u8>,
        pub message: String,
    }

    fn emit_progress(
        app: &tauri::AppHandle,
        phase: &str,
        downloaded_bytes: u64,
        total_bytes: u64,
        percent: Option<u8>,
        message: &str,
    ) {
        use tauri::Emitter;
        let _ = app.emit(
            "app-update-progress",
            UpdateProgressEvent {
                phase: phase.to_string(),
                downloaded_bytes,
                total_bytes,
                percent,
                message: message.to_string(),
            },
        );
    }

    fn file_matches_sha256(path: &std::path::Path, expected_lower: &str) -> bool {
        use std::io::Read;
        let Ok(mut file) = std::fs::File::open(path) else {
            return false;
        };
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        loop {
            match file.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => hasher.update(&buf[..n]),
                Err(_) => return false,
            }
        }
        hex_lower(&hasher.finalize()) == expected_lower
    }

    pub async fn download_verified(
        app: tauri::AppHandle,
        url: String,
        expected_sha256: String,
        file_name: String,
    ) -> Result<String, String> {
        use std::io::Write;

        if !url.starts_with(ALLOWED_DOWNLOAD_PREFIX) {
            return Err("Güvenilmeyen güncelleme adresi reddedildi.".to_string());
        }
        let expected = expected_sha256.trim().to_ascii_lowercase();
        if !is_valid_sha256_hex(&expected) {
            return Err("Geçersiz SHA-256 doğrulama özeti.".to_string());
        }
        let clean_name = sanitize_file_name(&file_name)?;

        let mut dir: PathBuf = app
            .path()
            .app_cache_dir()
            .map_err(|e| format!("Önbellek dizini bulunamadı: {e}"))?;
        dir.push("updates");
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Güncelleme klasörü oluşturulamadı: {e}"))?;
        let target = dir.join(&clean_name);

        // Reuse an already downloaded and SHA-256-verified installer/APK (e.g. after granting Android install permission).
        if target.is_file() && file_matches_sha256(&target, &expected) {
            let size = std::fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
            emit_progress(&app, "cached", size, size, Some(100), "İndirilen paket hazır.");
            return Ok(target.to_string_lossy().into_owned());
        }

        emit_progress(&app, "connecting", 0, 0, None, "Bağlantı kuruluyor…");

        let current_version = env!("CARGO_PKG_VERSION");
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .redirect(updater_redirect_policy())
            .user_agent(format!("IvoryPersonal/{current_version}"))
            .build()
            .map_err(|e| format!("İndirme istemcisi oluşturulamadı: {e}"))?;

        let mut response = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("Güncelleme indirilemedi: {e}"))?;

        if !response.status().is_success() {
            return Err(format!(
                "Güncelleme dosyası indirilemedi (HTTP {}).",
                response.status().as_u16()
            ));
        }

        let total_bytes = response.content_length().unwrap_or(0);
        if total_bytes as usize > MAX_UPDATE_BYTES {
            return Err("Güncelleme dosyası güvenlik sınırını aşıyor.".to_string());
        }

        let part_path = dir.join(format!("{clean_name}.part"));
        let mut part_file = std::fs::File::create(&part_path)
            .map_err(|e| format!("Geçici güncelleme dosyası açılamadı: {e}"))?;
        let mut hasher = Sha256::new();
        let mut downloaded_bytes: u64 = 0;
        let mut last_percent: Option<u8> = None;
        let mut last_emit = std::time::Instant::now()
            .checked_sub(Duration::from_secs(1))
            .unwrap_or_else(std::time::Instant::now);

        emit_progress(
            &app,
            "downloading",
            0,
            total_bytes,
            if total_bytes > 0 { Some(0) } else { None },
            "İndiriliyor…",
        );

        let stream_result: Result<(), String> = async {
            while let Some(chunk) = response
                .chunk()
                .await
                .map_err(|e| format!("İndirme akışı kesildi: {e}"))?
            {
                downloaded_bytes = downloaded_bytes.saturating_add(chunk.len() as u64);
                if downloaded_bytes as usize > MAX_UPDATE_BYTES {
                    return Err("Güncelleme dosyası güvenlik sınırını aşıyor.".to_string());
                }
                part_file
                    .write_all(&chunk)
                    .map_err(|e| format!("Güncelleme dosyasına yazılamadı: {e}"))?;
                hasher.update(&chunk);

                let pct = if total_bytes > 0 {
                    Some(((downloaded_bytes.saturating_mul(100)) / total_bytes).min(100) as u8)
                } else {
                    None
                };
                let pct_step = match (last_percent, pct) {
                    (Some(prev), Some(curr)) => curr >= prev.saturating_add(2) || curr == 100,
                    (None, Some(_)) => true,
                    _ => false,
                };
                if pct_step || last_emit.elapsed() >= Duration::from_millis(200) {
                    last_percent = pct;
                    last_emit = std::time::Instant::now();
                    emit_progress(
                        &app,
                        "downloading",
                        downloaded_bytes,
                        total_bytes,
                        pct,
                        "İndiriliyor…",
                    );
                }
            }
            part_file
                .flush()
                .map_err(|e| format!("Güncelleme dosyası kaydedilemedi: {e}"))?;
            drop(part_file);
            Ok(())
        }
        .await;

        if let Err(err) = stream_result {
            let _ = std::fs::remove_file(&part_path);
            return Err(err);
        }

        emit_progress(
            &app,
            "verifying",
            downloaded_bytes,
            if total_bytes > 0 { total_bytes } else { downloaded_bytes },
            Some(100),
            "Dosya doğrulanıyor…",
        );

        let actual = hex_lower(&hasher.finalize());
        if actual != expected {
            let _ = std::fs::remove_file(&part_path);
            return Err("SHA-256 doğrulaması başarısız! İndirilen dosya güvenlik nedeniyle reddedildi.".to_string());
        }

        std::fs::rename(&part_path, &target)
            .map_err(|e| format!("Güncelleme dosyası taşınamadı: {e}"))?;

        emit_progress(
            &app,
            "ready",
            downloaded_bytes,
            if total_bytes > 0 { total_bytes } else { downloaded_bytes },
            Some(100),
            "Kuruluma hazır.",
        );

        Ok(target.to_string_lossy().into_owned())
    }

    fn is_running_as_appimage() -> bool {
        #[cfg(target_os = "linux")]
        {
            std::env::var_os("APPIMAGE").is_some_and(|v| !v.is_empty())
        }
        #[cfg(not(target_os = "linux"))]
        {
            false
        }
    }

    fn select_linux_asset(
        linux_rpm: Option<ReleaseAsset>,
        linux_app_image: Option<ReleaseAsset>,
        running_as_appimage: bool,
    ) -> Option<ReleaseAsset> {
        if running_as_appimage {
            linux_app_image.or(linux_rpm)
        } else {
            linux_rpm.or(linux_app_image)
        }
    }

    #[allow(dead_code)]
    fn is_appimage_package(file_name: &str) -> bool {
        file_name.to_ascii_lowercase().ends_with(".appimage")
    }

    #[allow(dead_code)]
    fn is_rpm_package(file_name: &str) -> bool {
        file_name.to_ascii_lowercase().ends_with(".rpm")
    }

    #[allow(dead_code)]
    fn is_windows_exe_package(file_name: &str) -> bool {
        file_name.to_ascii_lowercase().ends_with(".exe")
    }

    fn verify_cached_package(
        app: &tauri::AppHandle,
        expected_sha256: &str,
        file_name: &str,
    ) -> Result<PathBuf, String> {
        let expected = expected_sha256.trim().to_ascii_lowercase();
        if !is_valid_sha256_hex(&expected) {
            return Err("Geçersiz SHA-256 doğrulama özeti.".to_string());
        }
        let clean_name = sanitize_file_name(file_name)?;
        let mut dir: PathBuf = app
            .path()
            .app_cache_dir()
            .map_err(|e| format!("Önbellek dizini bulunamadı: {e}"))?;
        dir.push("updates");
        let canonical_dir = std::fs::canonicalize(&dir)
            .map_err(|_| "Doğrulanmış güncelleme paketi bulunamadı.".to_string())?;
        let target = dir.join(&clean_name);
        let canonical_target = std::fs::canonicalize(&target)
            .map_err(|_| "İndirilen güncelleme dosyası bulunamadı.".to_string())?;
        if !canonical_target.starts_with(&canonical_dir) || !canonical_target.is_file() {
            return Err("Geçersiz güncelleme dosyası yolu reddedildi.".to_string());
        }
        if !file_matches_sha256(&canonical_target, &expected) {
            return Err(
                "SHA-256 doğrulaması başarısız! Kurulum güvenlik nedeniyle iptal edildi."
                    .to_string(),
            );
        }
        Ok(canonical_target)
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    fn schedule_app_exit(app: tauri::AppHandle) {
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            app.exit(0);
        });
    }

    #[cfg(target_os = "windows")]
    fn install_windows_nsis(
        app: &tauri::AppHandle,
        installer_path: &std::path::Path,
    ) -> Result<InstallUpdateResult, String> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;

        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Uygulama yolu alınamadı: {e}"))?;
        let current_pid = std::process::id().to_string();

        // Pass all paths via environment variables to avoid shell quoting/injection issues.
        let ps_script = concat!(
            "$ErrorActionPreference = 'Stop'; ",
            "$pidToWait = [int]$env:IVORY_UPDATE_PID; ",
            "$installer = $env:IVORY_UPDATE_INSTALLER; ",
            "$exe = $env:IVORY_UPDATE_EXE; ",
            "try { Wait-Process -Id $pidToWait -Timeout 25 -ErrorAction SilentlyContinue } catch {}; ",
            "Start-Sleep -Milliseconds 350; ",
            "$proc = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru; ",
            "if ($proc.ExitCode -eq 0 -and (Test-Path -LiteralPath $exe)) { ",
            "  Start-Process -FilePath $exe | Out-Null; ",
            "}",
        );

        emit_progress(
            app,
            "installing",
            0,
            0,
            None,
            "Güncelleme uygulanıyor…",
        );

        std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_script])
            .env("IVORY_UPDATE_INSTALLER", installer_path)
            .env("IVORY_UPDATE_EXE", &current_exe)
            .env("IVORY_UPDATE_PID", current_pid)
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|e| format!("Sessiz güncelleme başlatılamadı: {e}"))?;

        emit_progress(
            app,
            "restarting",
            0,
            0,
            Some(100),
            "Güncelleme kuruluyor, uygulama yeniden başlatılacak…",
        );
        schedule_app_exit(app.clone());

        Ok(InstallUpdateResult {
            restarted: true,
            method: "windows-nsis-silent".to_string(),
            message: "Güncelleme arka planda kuruluyor. Uygulama birkaç saniye içinde yeniden açılacak.".to_string(),
        })
    }

    #[cfg(target_os = "linux")]
    const LINUX_RPM_PACKAGE_NAME: &str = "ivory-personal";

    #[cfg(target_os = "linux")]
    const LINUX_RPM_BIN_PATH: &str = "/usr/bin/ivory-personal";

    #[cfg(any(target_os = "linux", test))]
    fn select_rpm_dnf_subcommand(package_installed: bool) -> &'static str {
        if package_installed {
            "upgrade"
        } else {
            "install"
        }
    }

    #[cfg(any(target_os = "linux", test))]
    fn extract_version_from_rpm_name(file_name: &str) -> Option<String> {
        let stem = file_name
            .strip_suffix(".rpm")
            .or_else(|| file_name.strip_suffix(".RPM"))?;
        stem.split(['-', '_', ' ']).find_map(|part| {
            let clean = part.strip_prefix('v').unwrap_or(part);
            let mut segs = clean.split('.');
            let (Some(a), Some(b), Some(c), None) =
                (segs.next(), segs.next(), segs.next(), segs.next())
            else {
                return None;
            };
            if [a, b, c]
                .iter()
                .all(|s| !s.is_empty() && s.bytes().all(|ch| ch.is_ascii_digit()))
            {
                Some(clean.to_string())
            } else {
                None
            }
        })
    }

    #[cfg(any(target_os = "linux", test))]
    fn parse_installed_rpm_version(stdout: &str) -> Option<String> {
        stdout
            .lines()
            .rev()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(|line| line.to_string())
    }

    #[cfg(any(target_os = "linux", test))]
    fn verify_installed_rpm_version(
        expected_version: Option<&str>,
        installed_version: Option<&str>,
        bin_exists: bool,
    ) -> Result<(), String> {
        let Some(installed) = installed_version else {
            return Err(
                "Paket kurulumu doğrulanamadı: ivory-personal sistemde kurulu görünmüyor."
                    .to_string(),
            );
        };
        if !bin_exists {
            return Err(
                "Paket kuruldu görünüyor ancak /usr/bin/ivory-personal bulunamadı.".to_string(),
            );
        }
        if let Some(expected) = expected_version {
            if is_newer_version(expected, installed) {
                return Err(format!(
                    "Paket beklenen sürüme güncellenemedi (beklenen: {expected}, kurulu: {installed})."
                ));
            }
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    fn query_installed_rpm_version() -> Option<String> {
        let output = std::process::Command::new("/usr/bin/rpm")
            .args(["-q", "--qf", "%{VERSION}\n", LINUX_RPM_PACKAGE_NAME])
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        parse_installed_rpm_version(&String::from_utf8_lossy(&output.stdout))
    }

    #[cfg(any(target_os = "linux", test))]
    fn build_linux_relaunch_script(clear_appimage_env: bool) -> &'static str {
        if clear_appimage_env {
            concat!(
                "unset APPIMAGE APPDIR OWD ARGV0 LD_LIBRARY_PATH; ",
                "pid=\"$IVORY_RELAUNCH_PID\"; ",
                "exe=\"$IVORY_RELAUNCH_EXE\"; ",
                "i=0; ",
                "while [ \"$i\" -lt 100 ] && kill -0 \"$pid\" 2>/dev/null; do ",
                "sleep 0.1; ",
                "i=$((i + 1)); ",
                "done; ",
                "sleep 0.15; ",
                "exec \"$exe\"",
            )
        } else {
            concat!(
                "pid=\"$IVORY_RELAUNCH_PID\"; ",
                "exe=\"$IVORY_RELAUNCH_EXE\"; ",
                "i=0; ",
                "while [ \"$i\" -lt 100 ] && kill -0 \"$pid\" 2>/dev/null; do ",
                "sleep 0.1; ",
                "i=$((i + 1)); ",
                "done; ",
                "sleep 0.15; ",
                "exec \"$exe\"",
            )
        }
    }

    #[cfg(target_os = "linux")]
    fn spawn_detached_linux(path: &std::path::Path, clear_appimage_env: bool) -> Result<(), String> {
        let pid = std::process::id().to_string();
        let script = build_linux_relaunch_script(clear_appimage_env);
        let exe_str = path.to_string_lossy().into_owned();

        // Run the relaunch helper in a separate transient systemd user unit so that:
        // 1) It waits for this process to exit (avoiding tauri_plugin_single_instance collision).
        // 2) It lives outside our cgroup (avoiding KillMode=control-group termination on exit).
        let systemd_run = std::path::Path::new("/usr/bin/systemd-run");
        if systemd_run.exists() {
            let nonce = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            let unit = format!("ivory-personal-relaunch-{pid}-{nonce}");
            let mut cmd = std::process::Command::new(systemd_run);
            cmd.args([
                "--user",
                "--collect",
                "--quiet",
                "--no-block",
                &format!("--unit={unit}"),
                &format!("--setenv=IVORY_RELAUNCH_PID={pid}"),
                &format!("--setenv=IVORY_RELAUNCH_EXE={exe_str}"),
            ]);
            for key in [
                "DISPLAY",
                "WAYLAND_DISPLAY",
                "XDG_RUNTIME_DIR",
                "DBUS_SESSION_BUS_ADDRESS",
                "XDG_SESSION_TYPE",
                "XDG_CURRENT_DESKTOP",
                "LANG",
                "LC_ALL",
                "GDK_BACKEND",
                "WEBKIT_DISABLE_DMABUF_RENDERER",
                "WEBKIT_DISABLE_COMPOSITING_MODE",
            ] {
                if let Ok(val) = std::env::var(key) {
                    if !val.is_empty() {
                        cmd.arg(format!("--setenv={key}={val}"));
                    }
                }
            }
            cmd.args(["/bin/sh", "-c", script])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());

            if cmd.status().is_ok_and(|s| s.success()) {
                return Ok(());
            }
        }

        let setsid = std::path::Path::new("/usr/bin/setsid");
        let mut cmd = if setsid.exists() {
            let mut c = std::process::Command::new(setsid);
            c.args(["-f", "/bin/sh", "-c", script]);
            c
        } else {
            let mut c = std::process::Command::new("/bin/sh");
            c.args(["-c", script]);
            #[cfg(unix)]
            {
                use std::os::unix::process::CommandExt;
                c.process_group(0);
            }
            c
        };

        cmd.env("IVORY_RELAUNCH_PID", &pid)
            .env("IVORY_RELAUNCH_EXE", &exe_str);
        if clear_appimage_env {
            // Avoid leaking the old AppImage mount environment into the new AppImage process.
            cmd.env_remove("APPIMAGE")
                .env_remove("APPDIR")
                .env_remove("OWD")
                .env_remove("ARGV0")
                .env_remove("LD_LIBRARY_PATH");
        }
        cmd.stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        cmd.spawn()
            .map(|_| ())
            .map_err(|e| format!("Güncellenen uygulama başlatılamadı: {e}"))
    }

    #[cfg(target_os = "linux")]
    fn install_linux_appimage(
        app: &tauri::AppHandle,
        downloaded_path: &std::path::Path,
    ) -> Result<InstallUpdateResult, String> {
        use std::os::unix::fs::PermissionsExt;

        let dest_str = std::env::var_os("APPIMAGE")
            .filter(|v| !v.is_empty())
            .ok_or_else(|| "AppImage dosya konumu bulunamadı.".to_string())?;
        let dest = PathBuf::from(dest_str);
        let parent = dest
            .parent()
            .ok_or_else(|| "AppImage üst klasörü bulunamadı.".to_string())?;
        let file_name = dest
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("IvoryPersonal.AppImage");

        emit_progress(app, "installing", 0, 0, Some(100), "Uygulama dosyası güncelleniyor…");

        // Copy into the destination directory first so rename stays atomic even across filesystems.
        let tmp_path = parent.join(format!(".{file_name}.update-{}", std::process::id()));
        if let Err(e) = std::fs::copy(downloaded_path, &tmp_path) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("AppImage dosyası kopyalanamadı: {e}"));
        }
        if let Err(e) = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o755)) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("AppImage çalıştırma izni verilemedi: {e}"));
        }
        if let Err(e) = std::fs::rename(&tmp_path, &dest) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("AppImage dosyası değiştirilemedi: {e}"));
        }

        let _ = std::fs::remove_file(downloaded_path);
        spawn_detached_linux(&dest, true)?;

        emit_progress(
            app,
            "restarting",
            0,
            0,
            Some(100),
            "Güncelleme tamamlandı, yeniden başlatılıyor…",
        );
        schedule_app_exit(app.clone());

        Ok(InstallUpdateResult {
            restarted: true,
            method: "linux-appimage".to_string(),
            message: "Güncelleme tamamlandı. Uygulama yeniden başlatılıyor…".to_string(),
        })
    }

    #[cfg(target_os = "linux")]
    async fn install_linux_rpm(
        app: &tauri::AppHandle,
        rpm_path: &std::path::Path,
    ) -> Result<InstallUpdateResult, String> {
        let rpm_owned = rpm_path.to_path_buf();
        emit_progress(
            app,
            "installing",
            0,
            0,
            None,
            "Paket kuruluyor (sistem şifresi istenebilir)…",
        );

        let output = tauri::async_runtime::spawn_blocking(move || {
            let pkexec = std::path::Path::new("/usr/bin/pkexec");
            if !pkexec.exists() {
                return Err("Yönetici yetki aracı (pkexec) bulunamadı.".to_string());
            }
            let use_dnf = std::path::Path::new("/usr/bin/dnf").exists();
            let mut cmd = std::process::Command::new(pkexec);
            if use_dnf {
                let package_installed = query_installed_rpm_version().is_some();
                let subcommand = select_rpm_dnf_subcommand(package_installed);
                cmd.args(["/usr/bin/dnf", "-y", subcommand])
                    .arg(&rpm_owned);
            } else {
                cmd.args(["/usr/bin/rpm", "-Uvh", "--replacepkgs"])
                    .arg(&rpm_owned);
            }
            cmd.output()
                .map_err(|e| format!("Paket kurulumu başlatılamadı: {e}"))
        })
        .await
        .map_err(|e| format!("Kurulum görevi başarısız oldu: {e}"))??;

        if !output.status.success() {
            let code = output.status.code().unwrap_or(-1);
            if code == 126 || code == 127 {
                return Err("Yönetici izni verilmedi veya kurulum iptal edildi.".to_string());
            }
            let stderr = String::from_utf8_lossy(&output.stderr);
            let detail = stderr
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("Bilinmeyen paket yöneticisi hatası.")
                .trim();
            return Err(format!("Paket kurulumu başarısız: {detail}"));
        }

        let expected_version = rpm_path
            .file_name()
            .and_then(|s| s.to_str())
            .and_then(extract_version_from_rpm_name);
        let installed_version = query_installed_rpm_version();
        let installed_bin = PathBuf::from(LINUX_RPM_BIN_PATH);
        if let Err(err) = verify_installed_rpm_version(
            expected_version.as_deref(),
            installed_version.as_deref(),
            installed_bin.is_file(),
        ) {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let detail = stderr
                .lines()
                .chain(stdout.lines())
                .rev()
                .find(|l| !l.trim().is_empty())
                .map(str::trim);
            return Err(match detail {
                Some(line) => format!("{err} ({line})"),
                None => err,
            });
        }

        let _ = std::fs::remove_file(rpm_path);

        spawn_detached_linux(&installed_bin, false)?;

        emit_progress(
            app,
            "restarting",
            0,
            0,
            Some(100),
            "Güncelleme tamamlandı, yeniden başlatılıyor…",
        );
        schedule_app_exit(app.clone());

        Ok(InstallUpdateResult {
            restarted: true,
            method: "linux-rpm".to_string(),
            message: "Güncelleme tamamlandı. Uygulama yeniden başlatılıyor…".to_string(),
        })
    }

    pub async fn install_verified(
        app: tauri::AppHandle,
        expected_sha256: String,
        file_name: String,
    ) -> Result<InstallUpdateResult, String> {
        let verified_path = verify_cached_package(&app, &expected_sha256, &file_name)?;

        #[cfg(target_os = "windows")]
        {
            if !is_windows_exe_package(&file_name) {
                return Err("Desteklenmeyen Windows güncelleme paketi.".to_string());
            }
            return install_windows_nsis(&app, &verified_path);
        }

        #[cfg(target_os = "linux")]
        {
            if is_appimage_package(&file_name) && is_running_as_appimage() {
                return install_linux_appimage(&app, &verified_path);
            }
            if is_rpm_package(&file_name) {
                return install_linux_rpm(&app, &verified_path).await;
            }
            let _ = verified_path;
            return Err("Bu Linux paket türü için doğrudan kurulum desteklenmiyor.".to_string());
        }

        #[cfg(not(any(target_os = "windows", target_os = "linux")))]
        {
            let _ = verified_path;
            Err("Bu platformda doğrudan uygulama içi kurulum desteklenmiyor.".to_string())
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn compares_semver_accurately() {
            assert!(is_newer_version("0.3.1", "0.3.0"));
            assert!(is_newer_version("v0.4.0", "0.3.9"));
            assert!(is_newer_version("1.0.0", "0.9.9"));
            assert!(!is_newer_version("0.3.0", "0.3.0"));
            assert!(!is_newer_version("v0.2.9", "0.3.0"));
        }

        #[test]
        fn rejects_unsafe_file_names() {
            assert!(sanitize_file_name("../evil.apk").is_err());
            assert!(sanitize_file_name("dir/evil.apk").is_err());
            assert!(sanitize_file_name("..\\evil.exe").is_err());
            assert!(sanitize_file_name("foo..bar.apk").is_err());
            assert!(sanitize_file_name("..").is_err());
            assert!(sanitize_file_name("").is_err());
            assert!(sanitize_file_name("ivory-1.0.0.apk").is_ok());
        }

        #[test]
        fn selects_matching_linux_asset_for_runtime() {
            let mk = |name: &str| ReleaseAsset {
                url: format!("https://github.com/thepelops/ivory-personal/releases/download/v1.0.1/{name}"),
                sha256: "a".repeat(64),
                file_name: Some(name.to_string()),
            };
            let rpm_selected = select_linux_asset(
                Some(mk("ivory-1.0.1.rpm")),
                Some(mk("ivory-1.0.1.AppImage")),
                false,
            );
            assert_eq!(rpm_selected.unwrap().file_name.as_deref(), Some("ivory-1.0.1.rpm"));

            let appimage_selected = select_linux_asset(
                Some(mk("ivory-1.0.1.rpm")),
                Some(mk("ivory-1.0.1.AppImage")),
                true,
            );
            assert_eq!(
                appimage_selected.unwrap().file_name.as_deref(),
                Some("ivory-1.0.1.AppImage")
            );
            assert!(is_appimage_package("ivory-1.0.1.AppImage"));
            assert!(is_rpm_package("ivory-1.0.1.rpm"));
            assert!(is_windows_exe_package("ivory-1.0.1-setup.exe"));
        }

        #[test]
        fn allows_only_https_repo_prefix_for_updates() {
            assert!(is_allowed_update_url(
                "https://github.com/thepelops/ivory-personal/releases/download/v1.0.0/app.apk"
            ));
            assert!(!is_allowed_update_url(
                "http://github.com/thepelops/ivory-personal/releases/download/v1.0.0/app.apk"
            ));
            assert!(!is_allowed_update_url(
                "https://evil.example/thepelops/ivory-personal/app.apk"
            ));
            assert!(!is_allowed_update_url(
                "https://objects.githubusercontent.com/github-production-release-asset/123"
            ));
        }

        #[test]
        fn allows_only_github_release_cdn_hosts_on_redirects() {
            let repo = reqwest::Url::parse(
                "https://github.com/thepelops/ivory-personal/releases/download/v1.0.0/app.apk",
            )
            .unwrap();
            let objects = reqwest::Url::parse(
                "https://objects.githubusercontent.com/github-production-release-asset/123",
            )
            .unwrap();
            let release_assets = reqwest::Url::parse(
                "https://release-assets.githubusercontent.com/github-production-release-asset/123",
            )
            .unwrap();
            let http_objects = reqwest::Url::parse(
                "http://objects.githubusercontent.com/github-production-release-asset/123",
            )
            .unwrap();
            let evil = reqwest::Url::parse("https://evil.example/app.apk").unwrap();
            let raw = reqwest::Url::parse("https://raw.githubusercontent.com/a/b/c").unwrap();
            let lookalike =
                reqwest::Url::parse("https://objects.githubusercontent.com.evil.com/app.apk")
                    .unwrap();

            assert!(is_allowed_update_redirect_url(&repo));
            assert!(is_allowed_update_redirect_url(&objects));
            assert!(is_allowed_update_redirect_url(&release_assets));
            assert!(!is_allowed_update_redirect_url(&http_objects));
            assert!(!is_allowed_update_redirect_url(&evil));
            assert!(!is_allowed_update_redirect_url(&raw));
            assert!(!is_allowed_update_redirect_url(&lookalike));
        }

        #[test]
        fn selects_dnf_install_when_rpm_is_not_installed() {
            assert_eq!(select_rpm_dnf_subcommand(false), "install");
            assert_eq!(select_rpm_dnf_subcommand(true), "upgrade");
        }

        #[test]
        fn extracts_version_from_rpm_file_names() {
            assert_eq!(
                extract_version_from_rpm_name("ivory-personal-1.2.0-x86_64.rpm").as_deref(),
                Some("1.2.0")
            );
            assert_eq!(
                extract_version_from_rpm_name("Ivory Personal-1.2.0-1.x86_64.rpm").as_deref(),
                Some("1.2.0")
            );
            assert_eq!(
                extract_version_from_rpm_name("ivory-personal-v0.3.11-1.x86_64.RPM").as_deref(),
                Some("0.3.11")
            );
            assert_eq!(extract_version_from_rpm_name("ivory-personal.rpm"), None);
            assert_eq!(extract_version_from_rpm_name("ivory-personal-1.2.0.AppImage"), None);
        }

        #[test]
        fn parses_and_verifies_installed_rpm_version() {
            assert_eq!(parse_installed_rpm_version("1.2.0\n").as_deref(), Some("1.2.0"));
            assert_eq!(parse_installed_rpm_version("   \n\n"), None);

            assert!(verify_installed_rpm_version(Some("1.2.0"), Some("1.2.0"), true).is_ok());
            assert!(verify_installed_rpm_version(Some("1.2.0"), Some("1.2.1"), true).is_ok());
            assert!(verify_installed_rpm_version(None, Some("1.2.0"), true).is_ok());

            assert!(verify_installed_rpm_version(Some("1.2.0"), None, true).is_err());
            assert!(verify_installed_rpm_version(Some("1.2.0"), Some("1.2.0"), false).is_err());
            assert!(verify_installed_rpm_version(Some("1.2.0"), Some("1.1.0"), true).is_err());
        }

        #[test]
        fn relaunch_script_waits_for_pid_using_env_vars() {
            let script = build_linux_relaunch_script(false);
            assert!(script.contains("$IVORY_RELAUNCH_PID"));
            assert!(script.contains("$IVORY_RELAUNCH_EXE"));
            assert!(script.contains("kill -0"));
            assert!(script.contains("exec \"$exe\""));
            assert!(!script.contains("unset APPIMAGE"));

            let appimage_script = build_linux_relaunch_script(true);
            assert!(appimage_script.contains("unset APPIMAGE APPDIR OWD ARGV0 LD_LIBRARY_PATH"));
            assert!(appimage_script.contains("exec \"$exe\""));
        }
    }
}

#[tauri::command]
async fn check_app_update() -> Result<app_updater::UpdateCheckResult, String> {
    app_updater::check_update().await
}

#[tauri::command]
async fn download_verified_update(
    app: tauri::AppHandle,
    url: String,
    expected_sha256: String,
    file_name: String,
) -> Result<String, String> {
    app_updater::download_verified(app, url, expected_sha256, file_name).await
}

#[tauri::command]
async fn install_verified_update(
    app: tauri::AppHandle,
    expected_sha256: String,
    file_name: String,
) -> Result<app_updater::InstallUpdateResult, String> {
    app_updater::install_verified(app, expected_sha256, file_name).await
}

#[tauri::command]
fn open_release_url(url: String) -> Result<(), String> {
    let clean = url.trim();
    if !clean.starts_with("https://github.com/thepelops/ivory-personal/") {
        return Err("İzin verilmeyen bağlantı adresi.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", clean])
            .spawn()
            .map_err(|e| format!("Tarayıcı açılamadı: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(clean)
            .spawn()
            .map_err(|e| format!("Tarayıcı açılamadı: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(clean)
            .spawn()
            .map_err(|e| format!("Tarayıcı açılamadı: {e}"))?;
        return Ok(());
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Err("Bu platformda harici tarayıcı açılamadı.".to_string())
    }
}

#[tauri::command]
async fn pdf_read_source_or_copy(
    app: tauri::AppHandle,
    id: String,
    source_path: Option<String>,
) -> Result<Option<pdf_storage::ReadPdfResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pdf_storage::read_source_or_copy(&app, &id, source_path.as_deref())
    })
    .await
    .map_err(|e| format!("PDF kaynak okuma hatası: {e}"))?
}

#[tauri::command]
async fn pdf_read_path_file(
    source_path: String,
) -> Result<pdf_storage::ReadPathPdfResult, String> {
    tauri::async_runtime::spawn_blocking(move || pdf_storage::read_path_file(&source_path))
        .await
        .map_err(|e| format!("PDF dosya okuma hatası: {e}"))?
}

#[tauri::command]
async fn pdf_write_annotated(
    app: tauri::AppHandle,
    id: String,
    name: String,
    source_path: Option<String>,
    bytes: Vec<u8>,
) -> Result<pdf_storage::WriteAnnotatedPdfResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pdf_storage::write_annotated_pdf(&app, &id, &name, source_path.as_deref(), &bytes)
    })
    .await
    .map_err(|e| format!("PDF üzerine yazma görevi hatası: {e}"))?
}

mod core_bridge {
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};

    use ivory_core::store::IvoryIndexDb;
    use tauri::Manager;

    #[derive(Clone, Default)]
    pub struct CoreSearchState(pub Arc<Mutex<Option<IvoryIndexDb>>>);

    pub fn index_db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Uygulama veri dizini alınamadı: {e}"))?;
        Ok(dir.join("ivory-core-index.sqlite3"))
    }

    pub fn ensure_open<'a>(
        guard: &'a mut Option<IvoryIndexDb>,
        path: &std::path::Path,
    ) -> Result<&'a mut IvoryIndexDb, String> {
        if guard.is_none() {
            *guard = Some(IvoryIndexDb::open(path)?);
        }
        guard
            .as_mut()
            .ok_or_else(|| "SQLite arama indeksi başlatılamadı".to_string())
    }
}

#[tauri::command]
async fn core_sync_search_index(
    app: tauri::AppHandle,
    state: tauri::State<'_, core_bridge::CoreSearchState>,
    docs: Vec<ivory_core::store::SearchIndexDoc>,
) -> Result<ivory_core::store::IndexStats, String> {
    let db_path = core_bridge::index_db_path(&app)?;
    let handle = state.inner().0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = handle
            .lock()
            .map_err(|_| "Arama indeksi kilidi alınamadı".to_string())?;
        let db = core_bridge::ensure_open(&mut guard, &db_path)?;
        db.sync_notes(&docs)
    })
    .await
    .map_err(|e| format!("İndeks iş parçacığı hatası: {e}"))?
}

#[tauri::command]
async fn core_search_notes(
    app: tauri::AppHandle,
    state: tauri::State<'_, core_bridge::CoreSearchState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<ivory_core::store::SearchHit>, String> {
    let db_path = core_bridge::index_db_path(&app)?;
    let handle = state.inner().0.clone();
    let max_hits = limit.unwrap_or(24).clamp(1, 100);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = handle
            .lock()
            .map_err(|_| "Arama indeksi kilidi alınamadı".to_string())?;
        let db = core_bridge::ensure_open(&mut guard, &db_path)?;
        db.search(&query, max_hits)
    })
    .await
    .map_err(|e| format!("Arama iş parçacığı hatası: {e}"))?
}

#[tauri::command]
async fn core_compute_diff(
    old_text: String,
    new_text: String,
) -> Result<ivory_core::diff::DiffSummary, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ivory_core::diff::compute_line_diff(&old_text, &new_text)
    })
    .await
    .map_err(|e| format!("Diff iş parçacığı hatası: {e}"))
}

#[tauri::command]
async fn core_hash_password(password: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ivory_core::crypto::hash_password(&password))
        .await
        .map_err(|e| format!("Hash iş parçacığı hatası: {e}"))
}

#[tauri::command]
async fn core_encrypt_text(text: String, password: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ivory_core::crypto::encrypt_text(&text, &password))
        .await
        .map_err(|e| format!("Şifreleme iş parçacığı hatası: {e}"))?
}

#[tauri::command]
async fn core_decrypt_text(encrypted_base64: String, password: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ivory_core::crypto::decrypt_text(&encrypted_base64, &password)
    })
    .await
    .map_err(|e| format!("Şifre çözme iş parçacığı hatası: {e}"))?
}

#[tauri::command]
async fn core_encrypt_batch(items: Vec<String>, password: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ivory_core::crypto::encrypt_batch(&items, &password)
    })
    .await
    .map_err(|e| format!("Toplu şifreleme iş parçacığı hatası: {e}"))?
}

#[tauri::command]
async fn core_decrypt_batch(items: Vec<String>, password: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ivory_core::crypto::decrypt_batch(&items, &password)
    })
    .await
    .map_err(|e| format!("Toplu şifre çözme iş parçacığı hatası: {e}"))?
}

#[tauri::command]
async fn core_merge_lww(
    incoming: Vec<ivory_core::sync::MergeRecord>,
    existing: Vec<ivory_core::sync::MergeRecord>,
    deleted: std::collections::HashMap<String, f64>,
) -> Result<ivory_core::sync::MergeOutput, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ivory_core::sync::merge_lww_records(incoming, existing, &deleted)
    })
    .await
    .map_err(|e| format!("Sync merge iş parçacığı hatası: {e}"))
}

#[tauri::command]
async fn core_compute_payment_analytics(
    plans: Vec<ivory_core::payments::PaymentPlan>,
    entries: Vec<ivory_core::payments::PaymentEntry>,
    today_iso: String,
    selected_year: Option<i32>,
    target_currency: ivory_core::payments::CurrencyCode,
    fx: ivory_core::payments::FxRatesCache,
) -> Result<ivory_core::payments::PaymentAnalyticsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ivory_core::payments::compute_payment_analytics(
            &plans,
            &entries,
            &today_iso,
            selected_year,
            target_currency,
            &fx,
        )
    })
    .await
    .map_err(|e| format!("Ödeme analitiği iş parçacığı hatası: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .manage(window_state::WindowStateManager::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            use tauri::Manager;
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                window_state::handle_window_event(window, false);
            }
            tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed => {
                window_state::handle_window_event(window, true);
            }
            _ => {}
        });

    builder
        .manage(lan_sync::LanSyncState::default())
        .manage(lan_presence::LanPresenceState::default())
        .manage(core_bridge::CoreSearchState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            sync_window_theme,
            start_lan_sync_server,
            stop_lan_sync_server,
            fetch_lan_sync_bundle,
            start_lan_presence,
            update_lan_presence_notes,
            update_lan_trusted_peers,
            list_lan_peers,
            stop_lan_presence,
            get_local_lan_info,
            trigger_lan_rescan,
            request_lan_pairing,
            respond_lan_pairing,
            probe_lan_direct,
            fetch_lan_direct,
            fetch_lan_peer_notes,
            pdf_copy_write,
            pdf_copy_read,
            pdf_read_source_or_copy,
            pdf_read_path_file,
            pdf_write_annotated,
            pdf_copy_exists,
            pdf_copy_delete,
            pdf_storage_info,
            open_release_url,
            vault_read,
            vault_write,
            vault_list,
            vault_list_workspaces,
            fetch_site_logo,
            fetch_fx_rates,
            check_app_update,
            download_verified_update,
            install_verified_update,
            core_sync_search_index,
            core_search_notes,
            core_compute_diff,
            core_hash_password,
            core_encrypt_text,
            core_decrypt_text,
            core_encrypt_batch,
            core_decrypt_batch,
            core_merge_lww,
            core_compute_payment_analytics
        ])
        .setup(|#[allow(unused_variables)] app| {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                use tauri::Manager;
                if let Some(win) = app.get_webview_window("main") {
                    window_state::restore(app.handle(), &win);
                    #[cfg(target_os = "windows")]
                    win_frame::apply_angular_theme(&win, "#3d3d3d", "#121212");
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Ivory Personal could not start");
}
