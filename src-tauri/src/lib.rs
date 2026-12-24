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

mod lan_sync {
    use std::io::{Read, Write};
    use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener, UdpSocket};
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    const BASE62: &[u8; 62] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    const PORT_BASE: u16 = 49152;
    const PORT_COUNT: u16 = 16384;
    const MAX_CONCURRENT_CONNS: usize = 8;
    const MAX_BUNDLE_BYTES: usize = 64 * 1024 * 1024;

    pub struct LanSyncState {
        pub stop_flag: Mutex<Option<Arc<AtomicBool>>>,
        pub accept_thread: Mutex<Option<std::thread::JoinHandle<()>>>,
    }

    impl Default for LanSyncState {
        fn default() -> Self {
            Self {
                stop_flag: Mutex::new(None),
                accept_thread: Mutex::new(None),
            }
        }
    }

    fn encode_code(ip: Ipv4Addr, port: u16) -> String {
        let ip_u32 = u32::from(ip) as u64;
        let port_off = (port - PORT_BASE) as u64;
        let mut val = (ip_u32 << 14) | port_off;
        let mut chars = [b'0'; 8];
        for i in (0..8).rev() {
            chars[i] = BASE62[(val % 62) as usize];
            val /= 62;
        }
        String::from_utf8_lossy(&chars).into_owned()
    }

    fn decode_code(input: &str) -> Result<(Ipv4Addr, u16), String> {
        let trimmed = input.trim();
        if trimmed.contains(':') {
            let addr: SocketAddrV4 = trimmed
                .parse()
                .map_err(|_| "Geçersiz IP:Port adresi.".to_string())?;
            return Ok((*addr.ip(), addr.port()));
        }
        if trimmed.len() != 8 {
            return Err("Aktarım kodu 8 haneli olmalıdır.".to_string());
        }
        let mut val: u64 = 0;
        for b in trimmed.bytes() {
            let digit = BASE62
                .iter()
                .position(|&c| c == b)
                .ok_or_else(|| "Aktarım kodunda geçersiz karakter var.".to_string())?;
            val = val
                .checked_mul(62)
                .and_then(|v| v.checked_add(digit as u64))
                .ok_or_else(|| "Aktarım kodu çözülemedi.".to_string())?;
        }
        let ip_u32 = (val >> 14) as u32;
        let port_off = (val & 0x3FFF) as u16;
        let port = PORT_BASE
            .checked_add(port_off)
            .ok_or_else(|| "Aktarım kodundaki port geçersiz.".to_string())?;
        Ok((Ipv4Addr::from(ip_u32), port))
    }

    fn detect_local_ipv4() -> Result<Ipv4Addr, String> {
        let targets = ["8.8.8.8:80", "192.168.1.1:80", "10.0.0.1:80", "172.16.0.1:80"];
        for target in targets {
            if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
                if sock.connect(target).is_ok() {
                    if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                        let ip = *addr.ip();
                        if !ip.is_loopback() && !ip.is_unspecified() {
                            return Ok(ip);
                        }
                    }
                }
            }
        }
        Err("Yerel Wi-Fi IP adresi algılanamadı. Cihazın bir ağa bağlı olduğundan emin olun.".to_string())
    }

    fn bind_lan_listener() -> Result<(TcpListener, u16), String> {
        let seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| (d.subsec_nanos() as u16) % PORT_COUNT)
            .unwrap_or(0);
        for step in 0..256u16 {
            let port = PORT_BASE + ((seed + step) % PORT_COUNT);
            if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)) {
                return Ok((listener, port));
            }
        }
        Err("Yerel aktarım portu açılamadı.".to_string())
    }

    struct ActiveConnGuard(Arc<AtomicUsize>);
    impl Drop for ActiveConnGuard {
        fn drop(&mut self) {
            self.0.fetch_sub(1, Ordering::Relaxed);
        }
    }

    pub fn start_server(bundle: String, state: &LanSyncState) -> Result<(String, String), String> {
        stop_server(state);
        let ip = detect_local_ipv4()?;
        let (listener, port) = bind_lan_listener()?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Port hazırlanamadı: {e}"))?;

        let stop = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = state.stop_flag.lock() {
            *guard = Some(Arc::clone(&stop));
        }

        let payload = Arc::new(bundle);
        let active_conns = Arc::new(AtomicUsize::new(0));
        let handle = std::thread::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        if active_conns.fetch_add(1, Ordering::Relaxed) >= MAX_CONCURRENT_CONNS {
                            active_conns.fetch_sub(1, Ordering::Relaxed);
                            continue;
                        }
                        let guard = ActiveConnGuard(Arc::clone(&active_conns));
                        let payload_ref = Arc::clone(&payload);
                        std::thread::spawn(move || {
                            let _conn_guard = guard;
                            let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                            let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));
                            let deadline = Instant::now() + Duration::from_secs(5);
                            let mut raw = Vec::with_capacity(1024);
                            let mut buf = [0u8; 1024];
                            let mut header_end = None;
                            while header_end.is_none() && raw.len() < 4096 && Instant::now() < deadline {
                                match stream.read(&mut buf) {
                                    Ok(0) | Err(_) => break,
                                    Ok(n) => {
                                        raw.extend_from_slice(&buf[..n]);
                                        header_end = raw.windows(4).position(|w| w == b"\r\n\r\n");
                                    }
                                }
                            }
                            let is_valid_req = header_end
                                .map(|end| {
                                    let req = String::from_utf8_lossy(&raw[..end]);
                                    req.lines().next().map(|l| l.starts_with("GET /sync HTTP/1.")).unwrap_or(false)
                                })
                                .unwrap_or(false);

                            if !is_valid_req {
                                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                                let _ = stream.flush();
                                return;
                            }

                            let body = payload_ref.as_bytes();
                            let header = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                                body.len()
                            );
                            let _ = stream.write_all(header.as_bytes());
                            let _ = stream.write_all(body);
                            let _ = stream.flush();
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(120));
                    }
                    Err(_) => break,
                }
            }
        });
        if let Ok(mut guard) = state.accept_thread.lock() {
            *guard = Some(handle);
        }

        Ok((encode_code(ip, port), format!("{ip}:{port}")))
    }

    pub fn stop_server(state: &LanSyncState) {
        if let Ok(mut guard) = state.stop_flag.lock() {
            if let Some(flag) = guard.take() {
                flag.store(true, Ordering::Relaxed);
            }
        }
        if let Ok(mut guard) = state.accept_thread.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
    }

    pub fn fetch_bundle(code_or_addr: String) -> Result<String, String> {
        let (ip, port) = decode_code(&code_or_addr)?;
        let addr = SocketAddr::V4(SocketAddrV4::new(ip, port));
        let mut stream = std::net::TcpStream::connect_timeout(&addr, Duration::from_secs(5))
            .map_err(|_| format!("Gönderen cihaza ({ip}:{port}) bağlanılamadı. İki cihaz da aynı Wi-Fi ağında mı?"))?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let req = format!("GET /sync HTTP/1.1\r\nHost: {ip}:{port}\r\nConnection: close\r\n\r\n");
        stream
            .write_all(req.as_bytes())
            .map_err(|e| format!("İstek gönderilemedi: {e}"))?;
        let mut raw = Vec::new();
        stream
            .take((MAX_BUNDLE_BYTES + 8192) as u64)
            .read_to_end(&mut raw)
            .map_err(|e| format!("Veri okunamadı: {e}"))?;
        if raw.len() > MAX_BUNDLE_BYTES {
            return Err("Aktarım verisi izin verilen boyut sınırını aşıyor.".to_string());
        }
        let sep = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .ok_or_else(|| "Geçersiz aktarım yanıtı.".to_string())?;
        String::from_utf8(raw[sep + 4..].to_vec())
            .map_err(|_| "Aktarım verisi çözülemedi.".to_string())
    }
}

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

mod lan_presence {
    use std::collections::HashMap;
    use std::hash::{BuildHasher, Hasher};
    use std::io::{Read, Write};
    use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener, TcpStream, UdpSocket};
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
    use tauri::Emitter;

    const DISCOVERY_PORT: u16 = 53318;
    const MULTICAST_ADDR: Ipv4Addr = Ipv4Addr::new(239, 255, 77, 77);
    const BEACON_PREFIX: &str = "IVORY_SYNC_V1";
    const MAX_CONCURRENT_CONNS: usize = 8;
    const MAX_PAYLOAD_BYTES: usize = 32 * 1024 * 1024;

    #[derive(Clone)]
    pub struct PeerInfo {
        pub device_id: String,
        pub device_name: String,
        pub ip: String,
        pub port: u16,
        pub fingerprint: String,
        pub session_token: String,
        pub last_seen: Instant,
    }

    pub struct LocalLanInfo {
        pub ip: Option<String>,
        pub port: Option<u16>,
        pub active: bool,
    }

    impl LocalLanInfo {
        pub fn to_json(&self) -> String {
            let ip_json = match &self.ip {
                Some(ip) => format!("\"{}\"", ip.replace('\\', "\\\\").replace('"', "\\\"")),
                None => "null".to_string(),
            };
            let port_json = match self.port {
                Some(port) => port.to_string(),
                None => "null".to_string(),
            };
            format!(
                "{{\"ip\":{},\"port\":{},\"active\":{}}}",
                ip_json, port_json, self.active
            )
        }
    }

    pub struct LanPresenceState {
        pub stop_flag: Mutex<Option<Arc<AtomicBool>>>,
        pub threads: Mutex<Vec<std::thread::JoinHandle<()>>>,
        pub notes_json: Arc<Mutex<String>>,
        pub fingerprint: Arc<Mutex<String>>,
        pub peers: Arc<Mutex<HashMap<String, PeerInfo>>>,
        pub active_port: Arc<Mutex<Option<u16>>>,
        pub local_ip: Arc<Mutex<Option<String>>>,
        pub rescan_requested: Arc<AtomicBool>,
    }

    impl Default for LanPresenceState {
        fn default() -> Self {
            Self {
                stop_flag: Mutex::new(None),
                threads: Mutex::new(Vec::new()),
                notes_json: Arc::new(Mutex::new("[]".to_string())),
                fingerprint: Arc::new(Mutex::new("0".to_string())),
                peers: Arc::new(Mutex::new(HashMap::new())),
                active_port: Arc::new(Mutex::new(None)),
                local_ip: Arc::new(Mutex::new(None)),
                rescan_requested: Arc::new(AtomicBool::new(false)),
            }
        }
    }

    fn sanitize_field(input: &str, max_len: usize) -> String {
        input
            .chars()
            .filter(|&c| c != '|' && !c.is_control())
            .take(max_len)
            .collect()
    }

    fn generate_session_token() -> String {
        let mut out = String::with_capacity(32);
        for round in 0..2u64 {
            let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            hasher.write_u128(nanos);
            hasher.write_u64(round ^ (std::process::id() as u64));
            let val = hasher.finish();
            out.push_str(&format!("{val:016x}"));
        }
        out
    }

    fn ct_eq(a: &str, b: &str) -> bool {
        let ab = a.as_bytes();
        let bb = b.as_bytes();
        if ab.len() != bb.len() || ab.is_empty() {
            return false;
        }
        let mut diff = 0u8;
        for (&x, &y) in ab.iter().zip(bb.iter()) {
            diff |= x ^ y;
        }
        diff == 0
    }

    struct ActiveConnGuard(Arc<AtomicUsize>);
    impl Drop for ActiveConnGuard {
        fn drop(&mut self) {
            self.0.fetch_sub(1, Ordering::Relaxed);
        }
    }

    fn detect_local_ipv4() -> Option<Ipv4Addr> {
        let targets = [
            "8.8.8.8:80",
            "1.1.1.1:80",
            "192.168.1.1:80",
            "192.168.0.1:80",
            "192.168.43.1:80",
            "192.168.137.1:80",
            "10.0.0.1:80",
            "172.16.0.1:80",
        ];
        let mut fallback: Option<Ipv4Addr> = None;
        for target in targets {
            if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
                if sock.connect(target).is_ok() {
                    if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                        let ip = *addr.ip();
                        if !ip.is_loopback() && !ip.is_unspecified() && !ip.is_link_local() {
                            if ip.is_private() {
                                return Some(ip);
                            }
                            if fallback.is_none() {
                                fallback = Some(ip);
                            }
                        }
                    }
                }
            }
        }
        fallback
    }

    fn is_local_lan_addr(ip: IpAddr) -> bool {
        match ip {
            IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
            IpAddr::V6(v6) => v6.is_loopback(),
        }
    }

    fn send_beacon_once(
        sock: &UdpSocket,
        bytes: &[u8],
        local_ip_arc: &Arc<Mutex<Option<String>>>,
    ) {
        let _ = sock.send_to(bytes, SocketAddrV4::new(Ipv4Addr::BROADCAST, DISCOVERY_PORT));
        let _ = sock.send_to(bytes, SocketAddrV4::new(MULTICAST_ADDR, DISCOVERY_PORT));
        if let Some(ip) = detect_local_ipv4() {
            if let Ok(mut guard) = local_ip_arc.lock() {
                *guard = Some(ip.to_string());
            }
            let o = ip.octets();
            let subnet_bcast = Ipv4Addr::new(o[0], o[1], o[2], 255);
            let _ = sock.send_to(bytes, SocketAddrV4::new(subnet_bcast, DISCOVERY_PORT));
        }
    }

    pub fn start(
        app: tauri::AppHandle,
        device_id: String,
        device_name: String,
        notes_json: String,
        fingerprint: String,
        auth_token: Option<String>,
        state: &LanPresenceState,
    ) -> Result<u16, String> {
        stop(state);

        let clean_id = sanitize_field(&device_id, 80);
        if clean_id.is_empty() {
            return Err("Geçersiz cihaz kimliği.".to_string());
        }
        let clean_name = sanitize_field(&device_name, 80);
        let clean_fp = sanitize_field(&fingerprint, 64);

        let explicit_secret = auth_token
            .map(|t| sanitize_field(t.trim(), 128))
            .filter(|t| !t.is_empty());
        let has_explicit_secret = explicit_secret.is_some();
        let expected_token = explicit_secret.unwrap_or_else(generate_session_token);
        let advertised_token = if has_explicit_secret {
            String::new()
        } else {
            expected_token.clone()
        };

        if let Ok(mut guard) = state.notes_json.lock() {
            *guard = notes_json;
        }
        if let Ok(mut guard) = state.fingerprint.lock() {
            *guard = clean_fp;
        }
        if let Ok(mut guard) = state.peers.lock() {
            guard.clear();
        }

        let listener = TcpListener::bind("0.0.0.0:0")
            .map_err(|e| format!("Yerel eşitleme portu açılamadı: {e}"))?;
        let tcp_port = listener
            .local_addr()
            .map_err(|e| format!("Port okunamadı: {e}"))?
            .port();
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Port ayarlanamadı: {e}"))?;

        let stop_flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = state.stop_flag.lock() {
            *guard = Some(Arc::clone(&stop_flag));
        }
        if let Ok(mut guard) = state.active_port.lock() {
            *guard = Some(tcp_port);
        }
        if let Ok(mut guard) = state.local_ip.lock() {
            *guard = detect_local_ipv4().map(|ip| ip.to_string());
        }
        state.rescan_requested.store(true, Ordering::Release);

        // TCP server thread: authenticated bidirectional sync
        let notes_arc = Arc::clone(&state.notes_json);
        let peers_for_tcp = Arc::clone(&state.peers);
        let tcp_stop = Arc::clone(&stop_flag);
        let expected_token_arc = Arc::new(expected_token);
        let active_conns = Arc::new(AtomicUsize::new(0));
        let tcp_handle = std::thread::spawn(move || {
            while !tcp_stop.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((mut stream, remote_addr)) => {
                        if active_conns.fetch_add(1, Ordering::Relaxed) >= MAX_CONCURRENT_CONNS {
                            active_conns.fetch_sub(1, Ordering::Relaxed);
                            continue;
                        }
                        let conn_guard = ActiveConnGuard(Arc::clone(&active_conns));
                        let app_handle = app.clone();
                        let notes_ref = Arc::clone(&notes_arc);
                        let peers_ref = Arc::clone(&peers_for_tcp);
                        let token_ref = Arc::clone(&expected_token_arc);

                        std::thread::spawn(move || {
                            let _guard = conn_guard;
                            let _ = stream.set_read_timeout(Some(Duration::from_secs(4)));
                            let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));
                            let deadline = Instant::now() + Duration::from_secs(12);

                            let mut raw = Vec::with_capacity(4096);
                            let mut buf = [0u8; 4096];
                            let mut header_end = None;
                            while header_end.is_none() && raw.len() < 16384 && Instant::now() < deadline {
                                match stream.read(&mut buf) {
                                    Ok(0) | Err(_) => break,
                                    Ok(n) => {
                                        raw.extend_from_slice(&buf[..n]);
                                        header_end = raw.windows(4).position(|w| w == b"\r\n\r\n");
                                    }
                                }
                            }

                            let Some(hdr_end) = header_end else {
                                let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                                let _ = stream.flush();
                                return;
                            };

                            let hdr_text = String::from_utf8_lossy(&raw[..hdr_end]);
                            let first_line = hdr_text.lines().next().unwrap_or("");
                            let is_get_notes = first_line.starts_with("GET /notes HTTP/1.");
                            let is_post_sync = first_line.starts_with("POST /sync HTTP/1.");
                            if !is_get_notes && !is_post_sync {
                                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                                let _ = stream.flush();
                                return;
                            }

                            let header_val = |name: &str| -> Option<String> {
                                hdr_text.lines().find_map(|line| {
                                    let (k, v) = line.split_once(':')?;
                                    if k.trim().eq_ignore_ascii_case(name) {
                                        Some(v.trim().to_string())
                                    } else {
                                        None
                                    }
                                })
                            };

                            let provided_token = header_val("x-ivory-sync-token").unwrap_or_default();
                            let token_ok = ct_eq(&provided_token, &token_ref);
                            let peer_id = header_val("x-ivory-device-id").unwrap_or_default();
                            let is_manual_direct = header_val("x-ivory-manual-sync").as_deref() == Some("1");

                            // When an explicit shared secret is configured, always require token_ok.
                            // Otherwise allow either a UDP-discovered peer with matching session token,
                            // or an explicit manual IP:Port sync from a private LAN address.
                            let authorized = if has_explicit_secret {
                                token_ok
                            } else if token_ok {
                                let remote_ip = match remote_addr.ip() {
                                    IpAddr::V4(v4) => v4.to_string(),
                                    IpAddr::V6(v6) => v6.to_string(),
                                };
                                peers_ref
                                    .lock()
                                    .map(|g| {
                                        g.get(&peer_id)
                                            .map(|p| p.ip == remote_ip && p.last_seen.elapsed() <= Duration::from_secs(18))
                                            .unwrap_or(false)
                                    })
                                    .unwrap_or(false)
                            } else {
                                is_manual_direct
                                    && !peer_id.is_empty()
                                    && is_local_lan_addr(remote_addr.ip())
                            };

                            if !authorized {
                                let _ = stream.write_all(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                                let _ = stream.flush();
                                return;
                            }

                            let content_len: usize = header_val("content-length")
                                .and_then(|v| v.parse::<usize>().ok())
                                .unwrap_or(0);

                            if is_post_sync && content_len > 0 && content_len <= MAX_PAYLOAD_BYTES {
                                let body_start = hdr_end + 4;
                                while raw.len() < body_start + content_len && Instant::now() < deadline {
                                    match stream.read(&mut buf) {
                                        Ok(0) | Err(_) => break,
                                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                                    }
                                }
                                if raw.len() >= body_start + content_len {
                                    if let Ok(peer_notes) =
                                        String::from_utf8(raw[body_start..body_start + content_len].to_vec())
                                    {
                                        let _ = app_handle.emit("lan-notes-received", peer_notes);
                                    }
                                }
                            }

                            let body = notes_ref
                                .lock()
                                .map(|g| g.clone())
                                .unwrap_or_else(|_| "[]".to_string());
                            let header = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                                body.len()
                            );
                            let _ = stream.write_all(header.as_bytes());
                            let _ = stream.write_all(body.as_bytes());
                            let _ = stream.flush();
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(120));
                    }
                    Err(_) => break,
                }
            }
        });

        // UDP beacon broadcaster thread
        let bcast_stop = Arc::clone(&stop_flag);
        let fp_arc = Arc::clone(&state.fingerprint);
        let local_ip_arc = Arc::clone(&state.local_ip);
        let rescan_arc = Arc::clone(&state.rescan_requested);
        let bcast_id = clean_id.clone();
        let bcast_name = clean_name;
        let bcast_token = advertised_token;
        let bcast_handle = std::thread::spawn(move || {
            let Ok(sock) = UdpSocket::bind("0.0.0.0:0") else {
                return;
            };
            let _ = sock.set_broadcast(true);
            while !bcast_stop.load(Ordering::Relaxed) {
                let fp = fp_arc.lock().map(|g| g.clone()).unwrap_or_default();
                let msg = if bcast_token.is_empty() {
                    format!("{BEACON_PREFIX}|{bcast_id}|{bcast_name}|{tcp_port}|{fp}")
                } else {
                    format!("{BEACON_PREFIX}|{bcast_id}|{bcast_name}|{tcp_port}|{fp}|{bcast_token}")
                };
                let bytes = msg.as_bytes();
                let burst_count = if rescan_arc.swap(false, Ordering::AcqRel) { 3 } else { 1 };
                for idx in 0..burst_count {
                    if bcast_stop.load(Ordering::Relaxed) {
                        break;
                    }
                    send_beacon_once(&sock, bytes, &local_ip_arc);
                    if idx + 1 < burst_count {
                        std::thread::sleep(Duration::from_millis(200));
                    }
                }
                for _ in 0..25 {
                    if bcast_stop.load(Ordering::Relaxed) || rescan_arc.load(Ordering::Acquire) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
        });

        // UDP discovery listener thread
        let listen_stop = Arc::clone(&stop_flag);
        let peers_arc = Arc::clone(&state.peers);
        let self_id = clean_id;
        let listen_handle = std::thread::spawn(move || {
            let Ok(sock) = UdpSocket::bind(("0.0.0.0", DISCOVERY_PORT)) else {
                return;
            };
            let _ = sock.set_broadcast(true);
            let _ = sock.join_multicast_v4(&MULTICAST_ADDR, &Ipv4Addr::UNSPECIFIED);
            let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));
            let mut buf = [0u8; 1024];
            while !listen_stop.load(Ordering::Relaxed) {
                if let Ok((len, src)) = sock.recv_from(&mut buf) {
                    if let Ok(text) = std::str::from_utf8(&buf[..len]) {
                        let parts: Vec<&str> = text.trim().split('|').collect();
                        if parts.len() >= 5 && parts[0] == BEACON_PREFIX {
                            let peer_id = sanitize_field(parts[1], 80);
                            if peer_id == self_id || peer_id.is_empty() {
                                continue;
                            }
                            if let Ok(port) = parts[3].parse::<u16>() {
                                let ip = src.ip().to_string();
                                let peer_token = parts
                                    .get(5)
                                    .map(|s| sanitize_field(s, 128))
                                    .unwrap_or_default();
                                if let Ok(mut guard) = peers_arc.lock() {
                                    guard.insert(
                                        peer_id.clone(),
                                        PeerInfo {
                                            device_id: peer_id,
                                            device_name: sanitize_field(parts[2], 80),
                                            ip,
                                            port,
                                            fingerprint: sanitize_field(parts[4], 64),
                                            session_token: peer_token,
                                            last_seen: Instant::now(),
                                        },
                                    );
                                }
                            }
                        }
                    }
                }
            }
        });

        if let Ok(mut guard) = state.threads.lock() {
            guard.push(tcp_handle);
            guard.push(bcast_handle);
            guard.push(listen_handle);
        }

        Ok(tcp_port)
    }

    pub fn update_notes(notes_json: String, fingerprint: String, state: &LanPresenceState) {
        if let Ok(mut guard) = state.notes_json.lock() {
            *guard = notes_json;
        }
        if let Ok(mut guard) = state.fingerprint.lock() {
            *guard = sanitize_field(&fingerprint, 64);
        }
    }

    pub fn list_peers(state: &LanPresenceState) -> Vec<(String, String, String, u16, String)> {
        let now = Instant::now();
        let Ok(mut guard) = state.peers.lock() else {
            return Vec::new();
        };
        guard.retain(|_, p| now.duration_since(p.last_seen) <= Duration::from_secs(12));
        guard
            .values()
            .map(|p| {
                (
                    p.device_id.clone(),
                    p.device_name.clone(),
                    p.ip.clone(),
                    p.port,
                    p.fingerprint.clone(),
                )
            })
            .collect()
    }

    pub fn local_info(state: &LanPresenceState) -> LocalLanInfo {
        let active = state
            .stop_flag
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|f| !f.load(Ordering::Relaxed)))
            .unwrap_or(false);
        let port = if active {
            state.active_port.lock().ok().and_then(|g| *g)
        } else {
            None
        };
        let ip = state
            .local_ip
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .or_else(|| detect_local_ipv4().map(|addr| addr.to_string()));
        LocalLanInfo { ip, port, active }
    }

    pub fn trigger_rescan(state: &LanPresenceState) -> bool {
        let active = state
            .stop_flag
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|f| !f.load(Ordering::Relaxed)))
            .unwrap_or(false);
        if active {
            if let Some(ip) = detect_local_ipv4() {
                if let Ok(mut guard) = state.local_ip.lock() {
                    *guard = Some(ip.to_string());
                }
            }
            state.rescan_requested.store(true, Ordering::Release);
            true
        } else {
            false
        }
    }

    pub fn stop(state: &LanPresenceState) {
        state.rescan_requested.store(false, Ordering::Relaxed);
        if let Ok(mut guard) = state.stop_flag.lock() {
            if let Some(flag) = guard.take() {
                flag.store(true, Ordering::Relaxed);
            }
        }
        if let Ok(mut guard) = state.threads.lock() {
            for handle in guard.drain(..) {
                let _ = handle.join();
            }
        }
        if let Ok(mut guard) = state.active_port.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = state.local_ip.lock() {
            *guard = None;
        }
    }

    fn parse_ipv4_port(input: &str) -> Result<(Ipv4Addr, u16), String> {
        let cleaned = input
            .trim()
            .trim_start_matches("http://")
            .trim_start_matches("https://")
            .trim_end_matches('/');
        let addr: SocketAddrV4 = cleaned
            .parse()
            .map_err(|_| "Geçersiz IP:Port formatı. Örnek: 192.168.1.42:54321".to_string())?;
        if addr.port() == 0 {
            return Err("Geçersiz port numarası.".to_string());
        }
        Ok((*addr.ip(), addr.port()))
    }

    pub fn fetch_direct(
        address: String,
        my_notes_json: Option<String>,
        self_device_id: Option<String>,
        auth_token: Option<String>,
        peers: &Arc<Mutex<HashMap<String, PeerInfo>>>,
    ) -> Result<String, String> {
        let (parsed_ip, port) = parse_ipv4_port(&address)?;
        let token = auth_token
            .map(|t| sanitize_field(t.trim(), 128))
            .filter(|t| !t.is_empty())
            .or_else(|| {
                peers.lock().ok().and_then(|g| {
                    g.values()
                        .find(|p| p.ip == parsed_ip.to_string() && p.port == port)
                        .map(|p| p.session_token.clone())
                        .filter(|t| !t.is_empty())
                })
            })
            .unwrap_or_default();
        let sender_id = self_device_id
            .map(|s| sanitize_field(&s, 80))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "ivory-manual-peer".to_string());

        let ip_str = parsed_ip.to_string();
        let addr = SocketAddr::V4(SocketAddrV4::new(parsed_ip, port));
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(5))
            .map_err(|_| format!("Cihaza ({ip_str}:{port}) bağlanılamadı. İki cihazın da aynı Wi-Fi ağında ve Ivory'nin açık olduğundan emin olun."))?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));

        let token_header = if token.is_empty() {
            String::new()
        } else {
            format!("X-Ivory-Sync-Token: {token}\r\n")
        };

        if let Some(body) = my_notes_json {
            let req = format!(
                "POST /sync HTTP/1.1\r\nHost: {ip_str}:{port}\r\n{token_header}X-Ivory-Device-Id: {sender_id}\r\nX-Ivory-Manual-Sync: 1\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream
                .write_all(req.as_bytes())
                .and_then(|_| stream.write_all(body.as_bytes()))
                .and_then(|_| stream.flush())
                .map_err(|e| format!("İstek gönderilemedi: {e}"))?;
        } else {
            let req = format!(
                "GET /notes HTTP/1.1\r\nHost: {ip_str}:{port}\r\n{token_header}X-Ivory-Device-Id: {sender_id}\r\nX-Ivory-Manual-Sync: 1\r\nConnection: close\r\n\r\n"
            );
            stream
                .write_all(req.as_bytes())
                .map_err(|e| format!("İstek gönderilemedi: {e}"))?;
        }

        let mut raw = Vec::new();
        stream
            .take((MAX_PAYLOAD_BYTES + 8192) as u64)
            .read_to_end(&mut raw)
            .map_err(|e| format!("Notlar okunamadı: {e}"))?;
        if raw.len() > MAX_PAYLOAD_BYTES {
            return Err("Eşitleme verisi izin verilen boyut sınırını aşıyor.".to_string());
        }
        let sep = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .ok_or_else(|| "Geçersiz eşitleme yanıtı.".to_string())?;
        let hdr = String::from_utf8_lossy(&raw[..sep]);
        if !hdr.lines().next().unwrap_or("").contains(" 200 ") {
            return Err("Cihaz manuel eşitleme isteğini reddetti (yetkisiz veya eşleşme anahtarı uyumsuz).".to_string());
        }
        String::from_utf8(raw[sep + 4..].to_vec())
            .map_err(|_| "Not verisi çözülemedi.".to_string())
    }

    pub fn fetch_peer_notes_with_peers(
        ip: String,
        port: u16,
        my_notes_json: Option<String>,
        self_device_id: Option<String>,
        auth_token: Option<String>,
        peers: &Arc<Mutex<HashMap<String, PeerInfo>>>,
    ) -> Result<String, String> {
        let parsed_ip: Ipv4Addr = ip
            .trim()
            .parse()
            .map_err(|_| "Geçersiz cihaz IP adresi.".to_string())?;
        let token = auth_token
            .map(|t| sanitize_field(t.trim(), 128))
            .filter(|t| !t.is_empty())
            .or_else(|| {
                peers.lock().ok().and_then(|g| {
                    g.values()
                        .find(|p| p.ip == parsed_ip.to_string() && p.port == port)
                        .map(|p| p.session_token.clone())
                        .filter(|t| !t.is_empty())
                })
            })
            .ok_or_else(|| "Cihaz doğrulama anahtarı bulunamadı.".to_string())?;
        let sender_id = self_device_id
            .map(|s| sanitize_field(&s, 80))
            .unwrap_or_default();

        let addr = SocketAddr::V4(SocketAddrV4::new(parsed_ip, port));
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(4))
            .map_err(|_| format!("Cihaza ({ip}:{port}) bağlanılamadı."))?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
        if let Some(body) = my_notes_json {
            let req = format!(
                "POST /sync HTTP/1.1\r\nHost: {ip}:{port}\r\nX-Ivory-Sync-Token: {token}\r\nX-Ivory-Device-Id: {sender_id}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream
                .write_all(req.as_bytes())
                .and_then(|_| stream.write_all(body.as_bytes()))
                .and_then(|_| stream.flush())
                .map_err(|e| format!("İstek gönderilemedi: {e}"))?;
        } else {
            let req = format!(
                "GET /notes HTTP/1.1\r\nHost: {ip}:{port}\r\nX-Ivory-Sync-Token: {token}\r\nX-Ivory-Device-Id: {sender_id}\r\nConnection: close\r\n\r\n"
            );
            stream
                .write_all(req.as_bytes())
                .map_err(|e| format!("İstek gönderilemedi: {e}"))?;
        }
        let mut raw = Vec::new();
        stream
            .take((MAX_PAYLOAD_BYTES + 8192) as u64)
            .read_to_end(&mut raw)
            .map_err(|e| format!("Notlar okunamadı: {e}"))?;
        if raw.len() > MAX_PAYLOAD_BYTES {
            return Err("Eşitleme verisi izin verilen boyut sınırını aşıyor.".to_string());
        }
        let sep = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .ok_or_else(|| "Geçersiz eşitleme yanıtı.".to_string())?;
        let hdr = String::from_utf8_lossy(&raw[..sep]);
        if !hdr.lines().next().unwrap_or("").contains(" 200 ") {
            return Err("Cihaz eşitleme isteğini reddetti (yetkisiz veya eşleşme uyumsuz).".to_string());
        }
        String::from_utf8(raw[sep + 4..].to_vec())
            .map_err(|_| "Not verisi çözülemedi.".to_string())
    }
}

#[tauri::command]
fn start_lan_presence(
    app: tauri::AppHandle,
    device_id: String,
    device_name: String,
    notes_json: String,
    fingerprint: String,
    auth_token: Option<String>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<u16, String> {
    lan_presence::start(app, device_id, device_name, notes_json, fingerprint, auth_token, &state)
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
fn list_lan_peers(
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Vec<(String, String, String, u16, String)> {
    lan_presence::list_peers(&state)
}

#[tauri::command]
fn stop_lan_presence(state: tauri::State<'_, lan_presence::LanPresenceState>) {
    lan_presence::stop(&state);
}

#[tauri::command]
fn get_local_lan_info(
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> tauri::ipc::Response {
    let info = lan_presence::local_info(&state);
    tauri::ipc::Response::new(tauri::ipc::InvokeResponseBody::Json(info.to_json()))
}

#[tauri::command]
fn trigger_lan_rescan(state: tauri::State<'_, lan_presence::LanPresenceState>) -> bool {
    lan_presence::trigger_rescan(&state)
}

#[tauri::command]
async fn fetch_lan_direct(
    address: String,
    my_notes_json: Option<String>,
    self_device_id: Option<String>,
    auth_token: Option<String>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<String, String> {
    let peers = std::sync::Arc::clone(&state.peers);
    tauri::async_runtime::spawn_blocking(move || {
        lan_presence::fetch_direct(address, my_notes_json, self_device_id, auth_token, &peers)
    })
    .await
    .map_err(|e| format!("Manuel eşitleme görevi hatası: {e}"))?
}

#[tauri::command]
async fn fetch_lan_peer_notes(
    ip: String,
    port: u16,
    my_notes_json: Option<String>,
    self_device_id: Option<String>,
    auth_token: Option<String>,
    state: tauri::State<'_, lan_presence::LanPresenceState>,
) -> Result<String, String> {
    let peers = std::sync::Arc::clone(&state.peers);
    tauri::async_runtime::spawn_blocking(move || {
        lan_presence::fetch_peer_notes_with_peers(ip, port, my_notes_json, self_device_id, auth_token, &peers)
    })
    .await
    .map_err(|e| format!("Eşitleme görevi hatası: {e}"))?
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
    const USER_AGENT: &str = "IvoryPersonal/0.3";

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
    const MAX_UPDATE_BYTES: usize = 150 * 1024 * 1024;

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
        windows: Option<ReleaseAsset>,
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
        let base = input
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .trim();
        if base.is_empty()
            || base == "."
            || base == ".."
            || base.len() > 128
            || !base
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        {
            return Err("Geçersiz güncelleme dosya adı.".to_string());
        }
        Ok(base.to_string())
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

        let manifest: ReleaseManifest = response
            .json()
            .await
            .map_err(|e| format!("Güncelleme bildirimi okunamadı: {e}"))?;

        let platform = current_platform().to_string();
        let asset = match platform.as_str() {
            "android" => manifest.android,
            "windows" => manifest.windows,
            "linux" => manifest.linux,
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

    pub async fn download_verified(
        app: tauri::AppHandle,
        url: String,
        expected_sha256: String,
        file_name: String,
    ) -> Result<String, String> {
        if !url.starts_with(ALLOWED_DOWNLOAD_PREFIX) {
            return Err("Güvenilmeyen güncelleme adresi reddedildi.".to_string());
        }
        let expected = expected_sha256.trim().to_ascii_lowercase();
        if !is_valid_sha256_hex(&expected) {
            return Err("Geçersiz SHA-256 doğrulama özeti.".to_string());
        }
        let clean_name = sanitize_file_name(&file_name)?;

        let current_version = env!("CARGO_PKG_VERSION");
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(180))
            .user_agent(format!("IvoryPersonal/{current_version}"))
            .build()
            .map_err(|e| format!("İndirme istemcisi oluşturulamadı: {e}"))?;

        let response = client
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

        if let Some(len) = response.content_length() {
            if len as usize > MAX_UPDATE_BYTES {
                return Err("Güncelleme dosyası güvenlik sınırını aşıyor.".to_string());
            }
        }

        let bytes = response
            .bytes()
            .await
            .map_err(|e| format!("İndirme akışı kesildi: {e}"))?;
        if bytes.len() > MAX_UPDATE_BYTES {
            return Err("Güncelleme dosyası güvenlik sınırını aşıyor.".to_string());
        }

        let actual = hex_lower(&Sha256::digest(&bytes));
        if actual != expected {
            return Err("SHA-256 doğrulaması başarısız! İndirilen dosya güvenlik nedeniyle reddedildi.".to_string());
        }

        let mut dir: PathBuf = app
            .path()
            .app_cache_dir()
            .map_err(|e| format!("Önbellek dizini bulunamadı: {e}"))?;
        dir.push("updates");
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Güncelleme klasörü oluşturulamadı: {e}"))?;

        let target = dir.join(&clean_name);
        std::fs::write(&target, &bytes)
            .map_err(|e| format!("Güncelleme dosyası kaydedilemedi: {e}"))?;

        Ok(target.to_string_lossy().into_owned())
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
            assert!(sanitize_file_name("../evil.apk").is_err() || sanitize_file_name("../evil.apk").unwrap() == "evil.apk");
            assert!(sanitize_file_name("..").is_err());
            assert!(sanitize_file_name("ivory-0.3.1.apk").is_ok());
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
            list_lan_peers,
            stop_lan_presence,
            get_local_lan_info,
            trigger_lan_rescan,
            fetch_lan_direct,
            fetch_lan_peer_notes,
            vault_read,
            vault_write,
            vault_list,
            vault_list_workspaces,
            fetch_site_logo,
            fetch_fx_rates,
            check_app_update,
            download_verified_update,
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
