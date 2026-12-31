use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use socket2::{Domain, Protocol, Socket, Type};
use tauri::Emitter;

// ---------------------------------------------------------------------------
// Shared LAN helpers
// ---------------------------------------------------------------------------

pub const DEFAULT_SYNC_PORT: u16 = 53318;
const SYNC_PORT_FALLBACK_COUNT: u16 = 16;
const MULTICAST_ADDR: Ipv4Addr = Ipv4Addr::new(239, 255, 77, 77);
const BEACON_PREFIX_V2: &str = "IVORY_SYNC_V2";
const BEACON_PREFIX_V1: &str = "IVORY_SYNC_V1";
const PROTOCOL_VERSION: u8 = 2;
const MAX_CONCURRENT_CONNS: usize = 8;
const MAX_PAYLOAD_BYTES: usize = 32 * 1024 * 1024;
const PEER_TTL: Duration = Duration::from_secs(45);
const PAIR_REQUEST_TTL: Duration = Duration::from_secs(120);
const MAX_PENDING_PAIR_REQUESTS: usize = 32;
const MAX_PENDING_PAIR_PER_IP: usize = 4;
const PAIR_REQUEST_MIN_INTERVAL: Duration = Duration::from_secs(2);
const AUTH_MAX_SKEW_SECS: u64 = 300;
const MAX_SEEN_NONCES: usize = 512;
const REGISTER_COOLDOWN: Duration = Duration::from_secs(10);

fn normalize_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(v6),
        },
        other => other,
    }
}

#[cfg(test)]
fn ip_string(ip: IpAddr) -> String {
    normalize_ip(ip).to_string()
}

fn is_local_lan_addr(ip: IpAddr) -> bool {
    match normalize_ip(ip) {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
        IpAddr::V6(v6) => v6.is_loopback(),
    }
}

fn sanitize_field(input: &str, max_len: usize) -> String {
    input
        .chars()
        .filter(|&c| c != '|' && !c.is_control())
        .take(max_len)
        .collect()
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

pub fn compute_short_code(device_id: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(device_id.as_bytes());
    let digest = hasher.finalize();
    let raw = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) % 1_000_000;
    format!("{:03} {:03}", raw / 1000, raw % 1000)
}

fn generate_hex_secret(num_bytes: usize) -> String {
    ivory_core::crypto::generate_random_bytes_hex(num_bytes).unwrap_or_else(|_| {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let mut hasher = Sha256::new();
        hasher.update(nanos.to_le_bytes());
        hasher.update(std::process::id().to_le_bytes());
        let mut out = String::with_capacity(num_bytes * 2);
        for i in 0..num_bytes {
            hasher.update(i.to_le_bytes());
            let h = hasher.clone().finalize();
            out.push_str(&format!("{:02x}", h[i % h.len()]));
        }
        out
    })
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

fn ipv4_priority(ip: Ipv4Addr) -> u8 {
    let o = ip.octets();
    // Deprioritize virtual bridges (Docker 172.17.x, libvirt 192.168.122.x, CGNAT 100.64.x).
    if o[0] == 192 && o[1] == 168 && o[2] != 122 {
        return 0;
    }
    if o[0] == 10 {
        return 1;
    }
    if o[0] == 172 && (16..=31).contains(&o[1]) && o[1] != 17 && o[1] != 18 {
        return 2;
    }
    if o[0] == 192 && o[1] == 168 {
        return 3;
    }
    if ip.is_private() {
        return 4;
    }
    5
}

fn push_unique_ipv4(out: &mut Vec<Ipv4Addr>, ip: Ipv4Addr) {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_link_local() || ip.is_multicast() {
        return;
    }
    if !out.contains(&ip) {
        out.push(ip);
    }
}

/// Discovers active local IPv4 addresses sorted with physical Wi-Fi/Ethernet subnets first.
pub fn detect_local_ipv4s() -> Vec<Ipv4Addr> {
    let mut ips = Vec::new();
    let targets = [
        "192.168.1.1:80",
        "192.168.0.1:80",
        "192.168.2.1:80",
        "192.168.43.1:80",
        "192.168.137.1:80",
        "10.0.0.1:80",
        "10.0.2.2:80",
        "172.16.0.1:80",
        "1.1.1.1:80",
        "8.8.8.8:80",
    ];
    for target in targets {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(target).is_ok() {
                if let Ok(SocketAddr::V4(addr)) = sock.local_addr() {
                    push_unique_ipv4(&mut ips, *addr.ip());
                }
            }
        }
    }

    // On Linux/Android also parse /proc/net/fib_trie for local interface addresses
    // (works even on completely offline Wi-Fi routers with no default gateway).
    #[cfg(any(target_os = "linux", target_os = "android"))]
    if let Ok(content) = std::fs::read_to_string("/proc/net/fib_trie") {
        let mut prev_ip: Option<Ipv4Addr> = None;
        for line in content.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("|-- ") {
                prev_ip = rest.trim().parse::<Ipv4Addr>().ok();
            } else if trimmed.starts_with("/32 host LOCAL") {
                if let Some(ip) = prev_ip.take() {
                    push_unique_ipv4(&mut ips, ip);
                }
            }
        }
    }

    ips.sort_by_key(|ip| ipv4_priority(*ip));
    ips
}

pub fn detect_primary_ipv4() -> Option<Ipv4Addr> {
    detect_local_ipv4s().into_iter().next()
}

fn create_reusable_tcp_listener(port: u16) -> std::io::Result<TcpListener> {
    let socket = Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP))?;
    socket.set_reuse_address(true)?;
    let addr = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port);
    socket.bind(&addr.into())?;
    socket.listen(64)?;
    Ok(socket.into())
}

fn create_reusable_udp_socket(port: u16) -> std::io::Result<UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    socket.set_reuse_address(true)?;
    let addr = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port);
    socket.bind(&addr.into())?;
    Ok(socket.into())
}

fn bind_sync_tcp_listener() -> Result<(TcpListener, u16), String> {
    for offset in 0..SYNC_PORT_FALLBACK_COUNT {
        let port = DEFAULT_SYNC_PORT + offset;
        if let Ok(listener) = create_reusable_tcp_listener(port) {
            return Ok((listener, port));
        }
    }
    let listener = create_reusable_tcp_listener(0)
        .map_err(|e| format!("Yerel eşitleme portu açılamadı: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Port okunamadı: {e}"))?
        .port();
    Ok((listener, port))
}

fn read_until_deadline(stream: &mut TcpStream, out: &mut Vec<u8>, target_len: Option<usize>, deadline: Instant) -> bool {
    let mut buf = [0u8; 8192];
    loop {
        if let Some(target) = target_len {
            if out.len() >= target {
                return true;
            }
        }
        if Instant::now() >= deadline {
            return false;
        }
        match stream.read(&mut buf) {
            Ok(0) => return target_len.is_none(),
            Ok(n) => {
                out.extend_from_slice(&buf[..n]);
                if out.len() > MAX_PAYLOAD_BYTES + 32768 {
                    return false;
                }
                if target_len.is_none() && out.windows(4).any(|w| w == b"\r\n\r\n") {
                    return true;
                }
            }
            Err(ref e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(ref e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => {
                if Instant::now() < deadline {
                    continue;
                }
                return false;
            }
            Err(_) => return false,
        }
    }
}

struct HttpRequest {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl HttpRequest {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

fn read_http_request(stream: &mut TcpStream, deadline: Instant) -> Option<HttpRequest> {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(900)));
    let mut raw = Vec::with_capacity(4096);
    if !read_until_deadline(stream, &mut raw, None, deadline) {
        return None;
    }
    let hdr_end = raw.windows(4).position(|w| w == b"\r\n\r\n")?;
    if hdr_end > 32768 {
        return None;
    }
    let hdr_text = String::from_utf8_lossy(&raw[..hdr_end]).into_owned();
    let mut lines = hdr_text.lines();
    let first_line = lines.next()?;
    let mut parts = first_line.split_whitespace();
    let method = parts.next()?.to_string();
    let raw_target = parts.next()?;
    let path = raw_target.split('?').next().unwrap_or(raw_target).to_string();

    let mut headers = Vec::new();
    let mut content_len: usize = 0;
    let mut expects_continue = false;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_string();
            let val = v.trim().to_string();
            if key.eq_ignore_ascii_case("content-length") {
                content_len = val.parse::<usize>().ok()?;
            } else if key.eq_ignore_ascii_case("expect") && val.eq_ignore_ascii_case("100-continue") {
                expects_continue = true;
            }
            headers.push((key, val));
        }
    }

    if content_len > MAX_PAYLOAD_BYTES {
        return None;
    }

    if expects_continue {
        let _ = stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n");
        let _ = stream.flush();
    }

    let body_start = hdr_end + 4;
    if content_len > 0 {
        if !read_until_deadline(stream, &mut raw, Some(body_start + content_len), deadline) {
            return None;
        }
    }

    let body = if content_len > 0 && raw.len() >= body_start + content_len {
        raw[body_start..body_start + content_len].to_vec()
    } else {
        Vec::new()
    };

    Some(HttpRequest {
        method,
        path,
        headers,
        body,
    })
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn http_request_json(
    ip: Ipv4Addr,
    port: u16,
    method: &str,
    path: &str,
    extra_headers: &[(&str, String)],
    body: Option<&[u8]>,
    connect_timeout: Duration,
    io_timeout: Duration,
) -> Result<(u16, Vec<u8>), String> {
    let addr = SocketAddr::V4(SocketAddrV4::new(ip, port));
    let mut stream = TcpStream::connect_timeout(&addr, connect_timeout)
        .map_err(|_| format!("Cihaza ({ip}:{port}) bağlanılamadı. İki cihazın aynı Wi-Fi ağında ve güvenlik duvarının {port} portuna izin verdiğinden emin olun."))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(900)));
    let _ = stream.set_write_timeout(Some(io_timeout));

    let mut req = format!("{method} {path} HTTP/1.1\r\nHost: {ip}:{port}\r\nConnection: close\r\n");
    for (k, v) in extra_headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    if let Some(payload) = body {
        req.push_str("Content-Type: application/json; charset=utf-8\r\n");
        req.push_str(&format!("Content-Length: {}\r\n", payload.len()));
    }
    req.push_str("\r\n");

    stream
        .write_all(req.as_bytes())
        .and_then(|_| match body {
            Some(payload) => stream.write_all(payload),
            None => Ok(()),
        })
        .and_then(|_| stream.flush())
        .map_err(|e| format!("İstek gönderilemedi ({ip}:{port}): {e}"))?;

    let deadline = Instant::now() + io_timeout;
    let mut raw = Vec::with_capacity(4096);
    if !read_until_deadline(&mut stream, &mut raw, None, deadline) {
        return Err(format!("Cihazdan ({ip}:{port}) yanıt alınamadı (zaman aşımı)."));
    }
    let sep = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| "Geçersiz eşitleme yanıtı.".to_string())?;
    let hdr = String::from_utf8_lossy(&raw[..sep]).into_owned();
    let status_code = hdr
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse::<u16>().ok())
        .unwrap_or(0);
    let content_len = hdr.lines().find_map(|line| {
        let (k, v) = line.split_once(':')?;
        if k.trim().eq_ignore_ascii_case("content-length") {
            v.trim().parse::<usize>().ok()
        } else {
            None
        }
    });

    if let Some(cl) = content_len {
        if cl > MAX_PAYLOAD_BYTES {
            return Err("Eşitleme verisi izin verilen boyut sınırını aşıyor.".to_string());
        }
        let target = sep + 4 + cl;
        if !read_until_deadline(&mut stream, &mut raw, Some(target), deadline) {
            return Err("Eşitleme yanıtı eksik alındı.".to_string());
        }
        return Ok((status_code, raw[sep + 4..target].to_vec()));
    }

    // No Content-Length: read until EOF.
    let mut buf = [0u8; 8192];
    loop {
        if Instant::now() >= deadline {
            break;
        }
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&buf[..n]);
                if raw.len() > MAX_PAYLOAD_BYTES + 32768 {
                    return Err("Eşitleme verisi izin verilen boyut sınırını aşıyor.".to_string());
                }
            }
            Err(ref e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(ref e) if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut => continue,
            Err(_) => break,
        }
    }
    Ok((status_code, raw[sep + 4..].to_vec()))
}

fn parse_ipv4_port(input: &str) -> Result<(Ipv4Addr, u16), String> {
    let cleaned = input
        .trim()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/');
    let addr: SocketAddrV4 = cleaned
        .parse()
        .map_err(|_| "Geçersiz IP:Port formatı. Örnek: 192.168.1.42:53318".to_string())?;
    if addr.port() == 0 {
        return Err("Geçersiz port numarası.".to_string());
    }
    Ok((*addr.ip(), addr.port()))
}

struct ActiveConnGuard(Arc<AtomicUsize>);
impl Drop for ActiveConnGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

// ---------------------------------------------------------------------------
// Module 1: One-time PIN code transfer server (legacy / advanced fallback)
// ---------------------------------------------------------------------------

pub mod lan_sync {
    use super::*;

    const BASE62: &[u8; 62] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    const PORT_BASE: u16 = 49152;
    const PORT_COUNT: u16 = 16384;
    const MAX_BUNDLE_BYTES: usize = 32 * 1024 * 1024;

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
        let trimmed = input
            .trim()
            .trim_start_matches("http://")
            .trim_start_matches("https://")
            .trim_end_matches('/');
        if trimmed.contains(':') {
            return parse_ipv4_port(trimmed);
        }
        if trimmed.len() != 8 {
            return Err("Aktarım kodu 8 haneli veya IP:Port formatında olmalıdır.".to_string());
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

    fn bind_lan_listener() -> Result<(TcpListener, u16), String> {
        let seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| (d.subsec_nanos() as u16) % PORT_COUNT)
            .unwrap_or(0);
        for step in 0..256u16 {
            let port = PORT_BASE + ((seed + step) % PORT_COUNT);
            if let Ok(listener) = create_reusable_tcp_listener(port) {
                return Ok((listener, port));
            }
        }
        Err("Yerel aktarım portu açılamadı.".to_string())
    }

    pub fn start_server(bundle: String, state: &LanSyncState) -> Result<(String, String), String> {
        stop_server(state);
        let ip = detect_primary_ipv4().ok_or_else(|| {
            "Yerel Wi-Fi IP adresi algılanamadı. Cihazın bir ağa bağlı olduğundan emin olun.".to_string()
        })?;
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
                            let _ = stream.set_write_timeout(Some(Duration::from_secs(20)));
                            let deadline = Instant::now() + Duration::from_secs(10);
                            let Some(req) = read_http_request(&mut stream, deadline) else {
                                write_http_response(&mut stream, "400 Bad Request", "text/plain", b"");
                                return;
                            };
                            if req.method != "GET" || req.path != "/sync" {
                                write_http_response(&mut stream, "404 Not Found", "text/plain", b"");
                                return;
                            }
                            write_http_response(
                                &mut stream,
                                "200 OK",
                                "text/plain; charset=utf-8",
                                payload_ref.as_bytes(),
                            );
                        });
                    }
                    Err(ref e) if e.kind() == ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(100));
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
        let (status, body) = http_request_json(
            ip,
            port,
            "GET",
            "/sync",
            &[],
            None,
            Duration::from_secs(5),
            Duration::from_secs(20),
        )?;
        if status != 200 {
            return Err(format!(
                "Gönderen cihaz ({ip}:{port}) aktarım paketini vermedi (HTTP {status}). Kodun süresi dolmuş olabilir."
            ));
        }
        if body.len() > MAX_BUNDLE_BYTES {
            return Err("Aktarım verisi izin verilen boyut sınırını aşıyor.".to_string());
        }
        String::from_utf8(body).map_err(|_| "Aktarım verisi çözülemedi.".to_string())
    }
}

// ---------------------------------------------------------------------------
// Module 2: LocalSend-style discovery, persistent pairing & 2-way LAN sync
// ---------------------------------------------------------------------------

pub mod lan_presence {
    use super::*;

    #[derive(Clone, Debug, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct TrustedPeerInput {
        pub device_id: String,
        pub device_name: String,
        pub pair_key: String,
        pub last_ip: Option<String>,
        pub last_port: Option<u16>,
        pub paired_at: Option<u64>,
    }

    #[derive(Clone, Debug, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct LanPeerDto {
        pub device_id: String,
        pub device_name: String,
        pub platform: String,
        pub ip: String,
        pub port: u16,
        pub fingerprint: String,
        pub short_code: String,
        pub protocol_version: u8,
        pub paired: bool,
        pub online: bool,
    }

    #[derive(Clone, Debug, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct LocalLanInfo {
        pub ip: Option<String>,
        pub ips: Vec<String>,
        pub port: Option<u16>,
        pub active: bool,
        pub scanning: bool,
        pub device_id: Option<String>,
        pub device_name: Option<String>,
        pub short_code: Option<String>,
        pub discovery_error: Option<String>,
    }

    #[derive(Clone, Debug, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct DeviceInfoPacket {
        protocol_version: u8,
        device_id: String,
        device_name: String,
        platform: String,
        port: u16,
        fingerprint: String,
        short_code: String,
        paired: bool,
    }

    #[derive(Clone, Debug, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct PairRequestPacket {
        request_id: String,
        device_id: String,
        device_name: String,
        platform: Option<String>,
        port: u16,
        short_code: String,
    }

    #[derive(Clone, Debug, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct PairCompletePacket {
        request_id: String,
        device_id: String,
        device_name: String,
        port: u16,
        pair_key: String,
    }

    #[derive(Clone, Debug, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct PairRejectPacket {
        request_id: String,
        device_id: String,
    }

    #[derive(Clone, Debug, Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PairRequestEvent {
        request_id: String,
        device_id: String,
        device_name: String,
        platform: String,
        ip: String,
        port: u16,
        short_code: String,
    }

    #[derive(Clone, Debug, Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PairCompletedEvent {
        request_id: String,
        device_id: String,
        device_name: String,
        ip: String,
        port: u16,
        pair_key: String,
    }

    #[derive(Clone, Debug, Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PairRejectedEvent {
        request_id: String,
        device_id: String,
    }

    #[derive(Clone)]
    pub struct DiscoveredPeer {
        pub device_id: String,
        pub device_name: String,
        pub platform: String,
        pub ip: String,
        pub port: u16,
        pub fingerprint: String,
        pub short_code: String,
        pub protocol_version: u8,
        pub session_token: String,
        pub last_seen: Instant,
        pub last_register_attempt: Option<Instant>,
    }

    #[derive(Clone)]
    pub struct IncomingPairRequest {
        pub device_id: String,
        pub device_name: String,
        pub ip: String,
        pub port: u16,
        pub created_at: Instant,
    }

    #[derive(Clone)]
    pub struct OutgoingPairStatus {
        pub status: String, // "pending" | "approved" | "rejected"
        pub target_device_id: Option<String>,
        pub target_ip: String,
        pub created_at: Instant,
    }

    #[derive(Clone)]
    pub struct IdentityInfo {
        pub device_id: String,
        pub device_name: String,
        pub short_code: String,
        pub tcp_port: u16,
    }

    pub struct LanPresenceState {
        pub stop_flag: Mutex<Option<Arc<AtomicBool>>>,
        pub threads: Mutex<Vec<std::thread::JoinHandle<()>>>,
        pub notes_json: Arc<Mutex<String>>,
        pub fingerprint: Arc<Mutex<String>>,
        pub identity: Arc<Mutex<Option<IdentityInfo>>>,
        pub peers: Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        pub trusted: Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
        pub incoming_pairs: Arc<Mutex<HashMap<String, IncomingPairRequest>>>,
        pub outgoing_pairs: Arc<Mutex<HashMap<String, OutgoingPairStatus>>>,
        pub pair_rate_limits: Arc<Mutex<HashMap<String, Instant>>>,
        pub seen_nonces: Arc<Mutex<HashMap<String, Instant>>>,
        pub active_port: Arc<Mutex<Option<u16>>>,
        pub local_ips: Arc<Mutex<Vec<String>>>,
        pub discovery_error: Arc<Mutex<Option<String>>>,
        pub rescan_requested: Arc<AtomicBool>,
        pub subnet_scanning: Arc<AtomicBool>,
    }

    impl Default for LanPresenceState {
        fn default() -> Self {
            Self {
                stop_flag: Mutex::new(None),
                threads: Mutex::new(Vec::new()),
                notes_json: Arc::new(Mutex::new("{\"version\":2,\"notes\":[],\"paymentPlans\":[],\"paymentEntries\":[]}".to_string())),
                fingerprint: Arc::new(Mutex::new("0".to_string())),
                identity: Arc::new(Mutex::new(None)),
                peers: Arc::new(Mutex::new(HashMap::new())),
                trusted: Arc::new(Mutex::new(HashMap::new())),
                incoming_pairs: Arc::new(Mutex::new(HashMap::new())),
                outgoing_pairs: Arc::new(Mutex::new(HashMap::new())),
                pair_rate_limits: Arc::new(Mutex::new(HashMap::new())),
                seen_nonces: Arc::new(Mutex::new(HashMap::new())),
                active_port: Arc::new(Mutex::new(None)),
                local_ips: Arc::new(Mutex::new(Vec::new())),
                discovery_error: Arc::new(Mutex::new(None)),
                rescan_requested: Arc::new(AtomicBool::new(false)),
                subnet_scanning: Arc::new(AtomicBool::new(false)),
            }
        }
    }

    fn build_info_packet(
        identity: &IdentityInfo,
        fp: &str,
        paired: bool,
    ) -> DeviceInfoPacket {
        DeviceInfoPacket {
            protocol_version: PROTOCOL_VERSION,
            device_id: identity.device_id.clone(),
            device_name: identity.device_name.clone(),
            platform: current_platform().to_string(),
            port: identity.tcp_port,
            fingerprint: fp.to_string(),
            short_code: identity.short_code.clone(),
            paired,
        }
    }

    fn upsert_peer(
        peers_arc: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        self_id: &str,
        device_id: String,
        device_name: String,
        platform: String,
        ip: String,
        port: u16,
        fingerprint: String,
        protocol_version: u8,
        session_token: String,
    ) -> bool {
        if device_id.is_empty() || device_id == self_id || port == 0 {
            return false;
        }
        let short_code = compute_short_code(&device_id);
        let Ok(mut guard) = peers_arc.lock() else {
            return false;
        };
        let now = Instant::now();
        let should_register = match guard.get(&device_id) {
            Some(prev) => prev
                .last_register_attempt
                .map(|t| now.duration_since(t) >= REGISTER_COOLDOWN)
                .unwrap_or(true),
            None => true,
        };
        let last_register_attempt = guard.get(&device_id).and_then(|p| p.last_register_attempt);
        guard.insert(
            device_id.clone(),
            DiscoveredPeer {
                device_id,
                device_name: if device_name.trim().is_empty() {
                    "Ivory Cihazı".to_string()
                } else {
                    device_name
                },
                platform: if platform.trim().is_empty() {
                    "unknown".to_string()
                } else {
                    platform
                },
                ip,
                port,
                fingerprint,
                short_code,
                protocol_version,
                session_token,
                last_seen: now,
                last_register_attempt,
            },
        );
        should_register
    }

    fn mark_register_attempted(
        peers_arc: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        device_id: &str,
    ) {
        if let Ok(mut guard) = peers_arc.lock() {
            if let Some(p) = guard.get_mut(device_id) {
                p.last_register_attempt = Some(Instant::now());
            }
        }
    }

    fn spawn_http_register(
        peer_ip: Ipv4Addr,
        peer_port: u16,
        peer_id: String,
        identity: IdentityInfo,
        fp_arc: Arc<Mutex<String>>,
        peers_arc: Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        trusted_arc: Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
    ) {
        mark_register_attempted(&peers_arc, &peer_id);
        std::thread::spawn(move || {
            let fp = fp_arc.lock().map(|g| g.clone()).unwrap_or_default();
            let paired = trusted_arc
                .lock()
                .map(|g| g.contains_key(&peer_id))
                .unwrap_or(false);
            let pkt = build_info_packet(&identity, &fp, paired);
            let Ok(body) = serde_json::to_vec(&pkt) else {
                return;
            };
            if let Ok((200, resp)) = http_request_json(
                peer_ip,
                peer_port,
                "POST",
                "/api/ivory/v2/register",
                &[],
                Some(&body),
                Duration::from_millis(800),
                Duration::from_secs(2),
            ) {
                if let Ok(info) = serde_json::from_slice::<DeviceInfoPacket>(&resp) {
                    upsert_peer(
                        &peers_arc,
                        &identity.device_id,
                        sanitize_field(&info.device_id, 80),
                        sanitize_field(&info.device_name, 80),
                        sanitize_field(&info.platform, 24),
                        peer_ip.to_string(),
                        info.port,
                        sanitize_field(&info.fingerprint, 128),
                        info.protocol_version,
                        String::new(),
                    );
                }
            }
        });
    }

    fn build_beacon_bytes(identity: &IdentityInfo, fp: &str, announce: bool) -> Vec<u8> {
        let ann = if announce { "1" } else { "0" };
        format!(
            "{BEACON_PREFIX_V2}|{}|{}|{}|{}|{}|{}|{}",
            identity.device_id,
            identity.device_name,
            identity.tcp_port,
            fp,
            current_platform(),
            ann,
            PROTOCOL_VERSION
        )
        .into_bytes()
    }

    fn send_beacon_all_interfaces(
        sock: &UdpSocket,
        bytes: &[u8],
        local_ips_arc: &Arc<Mutex<Vec<String>>>,
    ) {
        let ips = detect_local_ipv4s();
        if let Ok(mut guard) = local_ips_arc.lock() {
            *guard = ips.iter().map(|ip| ip.to_string()).collect();
        }
        let _ = sock.send_to(bytes, SocketAddrV4::new(Ipv4Addr::BROADCAST, DEFAULT_SYNC_PORT));
        let _ = sock.send_to(bytes, SocketAddrV4::new(MULTICAST_ADDR, DEFAULT_SYNC_PORT));
        for ip in ips {
            let o = ip.octets();
            let subnet_bcast = Ipv4Addr::new(o[0], o[1], o[2], 255);
            let _ = sock.send_to(bytes, SocketAddrV4::new(subnet_bcast, DEFAULT_SYNC_PORT));
        }
    }

    fn spawn_subnet_scan(
        identity: IdentityInfo,
        fp_arc: Arc<Mutex<String>>,
        peers_arc: Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        trusted_arc: Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
        scanning_flag: Arc<AtomicBool>,
        stop_flag: Arc<AtomicBool>,
    ) {
        if scanning_flag.swap(true, Ordering::AcqRel) {
            return;
        }
        std::thread::spawn(move || {
            let local_ips = detect_local_ipv4s();
            // Pick up to 2 highest-priority private /24 subnets to avoid hammering VPN ranges.
            let mut targets: Vec<Ipv4Addr> = Vec::new();
            for my_ip in local_ips.iter().filter(|ip| ip.is_private()).take(2) {
                let o = my_ip.octets();
                for host in 1u8..=254 {
                    if host == o[3] {
                        continue;
                    }
                    let cand = Ipv4Addr::new(o[0], o[1], o[2], host);
                    if !targets.contains(&cand) {
                        targets.push(cand);
                    }
                }
            }

            let queue = Arc::new(Mutex::new(targets));
            let worker_count = 24usize;
            let mut handles = Vec::with_capacity(worker_count);
            for _ in 0..worker_count {
                let q = Arc::clone(&queue);
                let stop = Arc::clone(&stop_flag);
                let id = identity.clone();
                let fp_a = Arc::clone(&fp_arc);
                let peers_a = Arc::clone(&peers_arc);
                let trusted_a = Arc::clone(&trusted_arc);
                handles.push(std::thread::spawn(move || {
                    loop {
                        if stop.load(Ordering::Relaxed) {
                            break;
                        }
                        let next_ip = q.lock().ok().and_then(|mut g| g.pop());
                        let Some(target_ip) = next_ip else {
                            break;
                        };
                        let Ok((200, body)) = http_request_json(
                            target_ip,
                            DEFAULT_SYNC_PORT,
                            "GET",
                            "/api/ivory/v2/info",
                            &[],
                            None,
                            Duration::from_millis(160),
                            Duration::from_millis(450),
                        ) else {
                            continue;
                        };
                        let Ok(info) = serde_json::from_slice::<DeviceInfoPacket>(&body) else {
                            continue;
                        };
                        if info.device_id == id.device_id || info.device_id.is_empty() {
                            continue;
                        }
                        let pid = sanitize_field(&info.device_id, 80);
                        upsert_peer(
                            &peers_a,
                            &id.device_id,
                            pid.clone(),
                            sanitize_field(&info.device_name, 80),
                            sanitize_field(&info.platform, 24),
                            target_ip.to_string(),
                            info.port,
                            sanitize_field(&info.fingerprint, 128),
                            info.protocol_version,
                            String::new(),
                        );
                        spawn_http_register(
                            target_ip,
                            info.port,
                            pid,
                            id.clone(),
                            Arc::clone(&fp_a),
                            Arc::clone(&peers_a),
                            Arc::clone(&trusted_a),
                        );
                    }
                }));
            }
            for h in handles {
                let _ = h.join();
            }
            scanning_flag.store(false, Ordering::Release);
        });
    }

    pub fn update_trusted_peers(trusted_list: Vec<TrustedPeerInput>, state: &LanPresenceState) {
        if let Ok(mut guard) = state.trusted.lock() {
            guard.clear();
            for item in trusted_list {
                let id = sanitize_field(&item.device_id, 80);
                let key = sanitize_field(&item.pair_key, 128);
                if id.is_empty() || key.is_empty() {
                    continue;
                }
                guard.insert(
                    id.clone(),
                    TrustedPeerInput {
                        device_id: id,
                        device_name: sanitize_field(&item.device_name, 80),
                        pair_key: key,
                        last_ip: item.last_ip,
                        last_port: item.last_port,
                        paired_at: item.paired_at,
                    },
                );
            }
        }
    }

    fn current_unix_secs() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    }

    fn build_hmac_canonical(
        method: &str,
        path: &str,
        timestamp: u64,
        nonce: &str,
        body: &[u8],
    ) -> String {
        let body_hash = ivory_core::crypto::sha256_hex(body);
        format!("{method}\n{path}\n{timestamp}\n{nonce}\n{body_hash}")
    }

    fn is_valid_nonce(nonce: &str) -> bool {
        let len = nonce.len();
        (16..=128).contains(&len)
            && nonce
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    }

    fn verify_hmac_sync_auth(
        req: &HttpRequest,
        peer_id: &str,
        pair_key: &str,
        seen_nonces: &Arc<Mutex<HashMap<String, Instant>>>,
        now_secs: u64,
    ) -> Result<(), &'static str> {
        let Some(ts_str) = req.header("x-ivory-timestamp") else {
            return Err("missing_hmac_auth");
        };
        let Some(nonce) = req.header("x-ivory-nonce") else {
            return Err("missing_hmac_auth");
        };
        let Some(sig) = req.header("x-ivory-signature") else {
            return Err("missing_hmac_auth");
        };
        let Ok(ts) = ts_str.trim().parse::<u64>() else {
            return Err("invalid_timestamp");
        };
        if now_secs.abs_diff(ts) > AUTH_MAX_SKEW_SECS {
            return Err("timestamp_skew");
        }
        let clean_nonce = nonce.trim();
        if !is_valid_nonce(clean_nonce) {
            return Err("invalid_nonce");
        }
        let canonical = build_hmac_canonical(&req.method, &req.path, ts, clean_nonce, &req.body);
        if !ivory_core::crypto::verify_hmac_sha256_hex(
            pair_key.as_bytes(),
            canonical.as_bytes(),
            sig,
        ) {
            return Err("signature_mismatch");
        }
        let nonce_key = format!("{peer_id}:{clean_nonce}");
        if let Ok(mut guard) = seen_nonces.lock() {
            let max_age = Duration::from_secs(AUTH_MAX_SKEW_SECS * 2);
            guard.retain(|_, seen_at| seen_at.elapsed() <= max_age);
            if guard.contains_key(&nonce_key) {
                return Err("replayed_request");
            }
            if guard.len() >= MAX_SEEN_NONCES {
                if let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, seen_at)| **seen_at)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest_key);
                }
            }
            guard.insert(nonce_key, Instant::now());
        }
        Ok(())
    }

    fn sign_sync_headers(
        sender_id: &str,
        method: &str,
        path: &str,
        pair_key: &str,
        body: &[u8],
        encrypted: bool,
    ) -> Result<Vec<(&'static str, String)>, String> {
        let ts = current_unix_secs();
        let nonce = generate_hex_secret(16);
        let canonical = build_hmac_canonical(method, path, ts, &nonce, body);
        let sig = ivory_core::crypto::hmac_sha256_hex(pair_key.as_bytes(), canonical.as_bytes())?;
        let mut headers = vec![
            ("X-Ivory-Device-Id", sender_id.to_string()),
            ("X-Ivory-Timestamp", ts.to_string()),
            ("X-Ivory-Nonce", nonce),
            ("X-Ivory-Signature", sig),
        ];
        if encrypted {
            headers.push(("X-Ivory-Encrypted", "1".to_string()));
        }
        Ok(headers)
    }

    fn handle_pair_request(
        body: &[u8],
        remote_ip: IpAddr,
        id_ref: &IdentityInfo,
        peers_ref: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        incoming_ref: &Arc<Mutex<HashMap<String, IncomingPairRequest>>>,
        rate_limits_ref: &Arc<Mutex<HashMap<String, Instant>>>,
    ) -> (&'static str, Vec<u8>, Option<PairRequestEvent>) {
        let ip_str = remote_ip.to_string();
        if let Ok(mut rl) = rate_limits_ref.lock() {
            rl.retain(|_, t| t.elapsed() <= PAIR_REQUEST_TTL);
            if let Some(last) = rl.get(&ip_str) {
                if last.elapsed() < PAIR_REQUEST_MIN_INTERVAL {
                    return (
                        "429 Too Many Requests",
                        b"{\"error\":\"rate_limited\"}".to_vec(),
                        None,
                    );
                }
            }
            rl.insert(ip_str.clone(), Instant::now());
        }

        let Ok(pkt) = serde_json::from_slice::<PairRequestPacket>(body) else {
            return (
                "400 Bad Request",
                b"{\"error\":\"invalid_pair_request\"}".to_vec(),
                None,
            );
        };
        let request_id = sanitize_field(&pkt.request_id, 80);
        let peer_id = sanitize_field(&pkt.device_id, 80);
        let peer_name = sanitize_field(&pkt.device_name, 80);
        let platform = pkt
            .platform
            .as_deref()
            .map(|s| sanitize_field(s, 24))
            .unwrap_or_else(|| "unknown".to_string());
        if request_id.is_empty()
            || peer_id.is_empty()
            || peer_id == id_ref.device_id
            || pkt.port == 0
        {
            return (
                "400 Bad Request",
                b"{\"error\":\"invalid_fields\"}".to_vec(),
                None,
            );
        }

        if let Ok(mut guard) = incoming_ref.lock() {
            guard.retain(|_, v| v.created_at.elapsed() <= PAIR_REQUEST_TTL);
            if !guard.contains_key(&request_id) {
                let per_ip_count = guard.values().filter(|v| v.ip == ip_str).count();
                if guard.len() >= MAX_PENDING_PAIR_REQUESTS
                    || per_ip_count >= MAX_PENDING_PAIR_PER_IP
                {
                    return (
                        "429 Too Many Requests",
                        b"{\"error\":\"too_many_pending_requests\"}".to_vec(),
                        None,
                    );
                }
            }
            guard.insert(
                request_id.clone(),
                IncomingPairRequest {
                    device_id: peer_id.clone(),
                    device_name: peer_name.clone(),
                    ip: ip_str.clone(),
                    port: pkt.port,
                    created_at: Instant::now(),
                },
            );
        }

        upsert_peer(
            peers_ref,
            &id_ref.device_id,
            peer_id.clone(),
            peer_name.clone(),
            platform.clone(),
            ip_str.clone(),
            pkt.port,
            String::new(),
            PROTOCOL_VERSION,
            String::new(),
        );
        let evt = PairRequestEvent {
            request_id: request_id.clone(),
            device_id: peer_id,
            device_name: peer_name,
            platform,
            ip: ip_str,
            port: pkt.port,
            short_code: compute_short_code(&pkt.device_id),
        };
        let resp = serde_json::json!({
            "status": "pending",
            "requestId": request_id,
            "shortCode": id_ref.short_code,
            "deviceId": id_ref.device_id,
            "deviceName": id_ref.device_name,
        });
        let resp_bytes = serde_json::to_vec(&resp).unwrap_or_else(|_| b"{}".to_vec());
        ("202 Accepted", resp_bytes, Some(evt))
    }

    fn handle_pair_complete(
        body: &[u8],
        remote_ip: IpAddr,
        outgoing_ref: &Arc<Mutex<HashMap<String, OutgoingPairStatus>>>,
        trusted_ref: &Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
    ) -> (&'static str, Vec<u8>, Option<PairCompletedEvent>) {
        let Ok(pkt) = serde_json::from_slice::<PairCompletePacket>(body) else {
            return (
                "400 Bad Request",
                b"{\"error\":\"invalid_pair_complete\"}".to_vec(),
                None,
            );
        };
        let request_id = sanitize_field(&pkt.request_id, 80);
        let peer_id = sanitize_field(&pkt.device_id, 80);
        let peer_name = sanitize_field(&pkt.device_name, 80);
        let pair_key = sanitize_field(&pkt.pair_key, 128);
        if request_id.is_empty() || peer_id.is_empty() || pair_key.len() < 32 {
            return (
                "400 Bad Request",
                b"{\"error\":\"unknown_request\"}".to_vec(),
                None,
            );
        }

        // Consume outgoing request atomically (strictly single-use).
        let pending = outgoing_ref.lock().ok().and_then(|mut guard| {
            guard.retain(|_, v| v.created_at.elapsed() <= PAIR_REQUEST_TTL);
            guard.remove(&request_id)
        });
        let Some(expected) = pending else {
            return (
                "400 Bad Request",
                b"{\"error\":\"unknown_request\"}".to_vec(),
                None,
            );
        };
        let remote_ip_str = remote_ip.to_string();
        if expected.status != "pending" || expected.target_ip != remote_ip_str {
            return (
                "403 Forbidden",
                b"{\"error\":\"peer_mismatch\"}".to_vec(),
                None,
            );
        }
        if let Some(ref expected_id) = expected.target_device_id {
            if !expected_id.is_empty() && expected_id != &peer_id {
                return (
                    "403 Forbidden",
                    b"{\"error\":\"peer_mismatch\"}".to_vec(),
                    None,
                );
            }
        }

        if let Ok(mut guard) = trusted_ref.lock() {
            guard.insert(
                peer_id.clone(),
                TrustedPeerInput {
                    device_id: peer_id.clone(),
                    device_name: peer_name.clone(),
                    pair_key: pair_key.clone(),
                    last_ip: Some(remote_ip_str.clone()),
                    last_port: Some(pkt.port),
                    paired_at: SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .ok()
                        .map(|d| d.as_millis() as u64),
                },
            );
        }
        let evt = PairCompletedEvent {
            request_id,
            device_id: peer_id,
            device_name: peer_name,
            ip: remote_ip_str,
            port: pkt.port,
            pair_key,
        };
        ("200 OK", b"{\"ok\":true}".to_vec(), Some(evt))
    }

    fn handle_sync_request(
        req: &HttpRequest,
        remote_ip: IpAddr,
        notes_ref: &Arc<Mutex<String>>,
        fp_ref: &Arc<Mutex<String>>,
        peers_ref: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        trusted_ref: &Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
        seen_nonces_ref: &Arc<Mutex<HashMap<String, Instant>>>,
        now_secs: u64,
    ) -> (&'static str, &'static str, Vec<(String, String)>, Vec<u8>, Option<String>) {
        let is_v2 = req.path.starts_with("/api/ivory/v2/");
        // Legacy manual-sync auth bypass is permanently removed.
        if req.header("x-ivory-manual-sync") == Some("1") {
            return (
                "401 Unauthorized",
                "application/json; charset=utf-8",
                Vec::new(),
                b"{\"error\":\"manual_sync_disabled\",\"message\":\"Eski eslenmemis esitleme modu guvenlik nedeniyle kaldirildi.\"}".to_vec(),
                None,
            );
        }

        let peer_id = req
            .header("x-ivory-device-id")
            .unwrap_or_default()
            .to_string();
        if peer_id.is_empty() {
            return (
                "401 Unauthorized",
                "application/json; charset=utf-8",
                Vec::new(),
                b"{\"error\":\"not_paired\",\"message\":\"Bu cihaz henuz eslenmemis. Once esleme onayi verin.\"}".to_vec(),
                None,
            );
        }

        let paired_entry = trusted_ref
            .lock()
            .ok()
            .and_then(|g| g.get(&peer_id).cloned());

        let (authorized, active_pair_key) = if let Some(tp) = paired_entry {
            // Require HMAC-SHA256 + timestamp + nonce authentication; reject plaintext X-Ivory-Sync-Key.
            if let Err(reason) =
                verify_hmac_sync_auth(req, &peer_id, &tp.pair_key, seen_nonces_ref, now_secs)
            {
                let body = serde_json::json!({
                    "error": reason,
                    "message": "Esleme imzasi dogrulanamadi. Lutfen cihazi yeniden esleyin."
                });
                return (
                    "401 Unauthorized",
                    "application/json; charset=utf-8",
                    Vec::new(),
                    serde_json::to_vec(&body).unwrap_or_else(|_| b"{\"error\":\"unauthorized\"}".to_vec()),
                    None,
                );
            }
            (true, Some(tp.pair_key))
        } else if !is_v2 {
            // Legacy v1 endpoints require a verified peer session_token from the same IP; never allow unpaired access.
            let provided_tok = req.header("x-ivory-sync-token").unwrap_or_default();
            let legacy_ok = !provided_tok.is_empty()
                && peers_ref
                    .lock()
                    .map(|g| {
                        g.get(&peer_id)
                            .map(|p| {
                                p.ip == remote_ip.to_string()
                                    && !p.session_token.is_empty()
                                    && ct_eq(provided_tok, &p.session_token)
                            })
                            .unwrap_or(false)
                    })
                    .unwrap_or(false);
            (legacy_ok, None)
        } else {
            (false, None)
        };

        if !authorized {
            return (
                "401 Unauthorized",
                "application/json; charset=utf-8",
                Vec::new(),
                b"{\"error\":\"not_paired\",\"message\":\"Bu cihaz henuz eslenmemis. Once esleme onayi verin.\"}".to_vec(),
                None,
            );
        }

        // Fail-closed: v2 POST MUST be encrypted.
        let encrypted_req = req.header("x-ivory-encrypted") == Some("1");
        if is_v2 && req.method == "POST" && !encrypted_req {
            return (
                "400 Bad Request",
                "application/json; charset=utf-8",
                Vec::new(),
                b"{\"error\":\"encryption_required\"}".to_vec(),
                None,
            );
        }

        if let Ok(mut guard) = peers_ref.lock() {
            if let Some(p) = guard.get_mut(&peer_id) {
                p.ip = remote_ip.to_string();
                p.last_seen = Instant::now();
            }
        }

        let mut received_notes: Option<String> = None;
        if req.method == "POST" && !req.body.is_empty() {
            let decoded_json = if encrypted_req {
                let Some(ref key) = active_pair_key else {
                    return (
                        "401 Unauthorized",
                        "application/json",
                        Vec::new(),
                        b"{\"error\":\"missing_key\"}".to_vec(),
                        None,
                    );
                };
                let Ok(cipher_text) = String::from_utf8(req.body.clone()) else {
                    return (
                        "400 Bad Request",
                        "application/json",
                        Vec::new(),
                        b"{\"error\":\"bad_cipher\"}".to_vec(),
                        None,
                    );
                };
                match ivory_core::crypto::decrypt_text(cipher_text.trim(), key) {
                    Ok(plain) => Some(plain),
                    Err(_) => {
                        return (
                            "401 Unauthorized",
                            "application/json",
                            Vec::new(),
                            b"{\"error\":\"decrypt_failed\"}".to_vec(),
                            None,
                        );
                    }
                }
            } else {
                String::from_utf8(req.body.clone()).ok()
            };
            received_notes = decoded_json;
        }

        let local_body = notes_ref
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| {
                "{\"version\":2,\"notes\":[],\"paymentPlans\":[],\"paymentEntries\":[]}".to_string()
            });
        let local_fp = fp_ref.lock().map(|g| g.clone()).unwrap_or_default();

        if is_v2 {
            // Fail-closed: NEVER fall back to plaintext JSON on v2 response.
            let Some(ref key) = active_pair_key else {
                return (
                    "500 Internal Server Error",
                    "application/json",
                    Vec::new(),
                    b"{\"error\":\"encrypt_failed\"}".to_vec(),
                    received_notes,
                );
            };
            match ivory_core::crypto::encrypt_text(&local_body, key) {
                Ok(cipher) => {
                    let extra_headers = vec![
                        ("X-Ivory-Encrypted".to_string(), "1".to_string()),
                        ("X-Ivory-Fingerprint".to_string(), local_fp),
                    ];
                    return (
                        "200 OK",
                        "text/plain; charset=utf-8",
                        extra_headers,
                        cipher.into_bytes(),
                        received_notes,
                    );
                }
                Err(_) => {
                    return (
                        "500 Internal Server Error",
                        "application/json",
                        Vec::new(),
                        b"{\"error\":\"encrypt_failed\"}".to_vec(),
                        received_notes,
                    );
                }
            }
        }

        (
            "200 OK",
            "application/json; charset=utf-8",
            Vec::new(),
            local_body.into_bytes(),
            received_notes,
        )
    }

    pub fn start(
        app: tauri::AppHandle,
        device_id: String,
        device_name: String,
        notes_json: String,
        fingerprint: String,
        trusted_peers: Option<Vec<TrustedPeerInput>>,
        state: &LanPresenceState,
    ) -> Result<u16, String> {
        stop(state);

        let clean_id = sanitize_field(&device_id, 80);
        if clean_id.is_empty() {
            return Err("Geçersiz cihaz kimliği.".to_string());
        }
        let clean_name = sanitize_field(&device_name, 80);
        let clean_name = if clean_name.trim().is_empty() {
            "Ivory Cihazı".to_string()
        } else {
            clean_name
        };
        let clean_fp = sanitize_field(&fingerprint, 128);

        if let Some(list) = trusted_peers {
            update_trusted_peers(list, state);
        }

        if let Ok(mut guard) = state.notes_json.lock() {
            *guard = notes_json;
        }
        if let Ok(mut guard) = state.fingerprint.lock() {
            *guard = clean_fp;
        }
        if let Ok(mut guard) = state.peers.lock() {
            guard.clear();
        }
        if let Ok(mut guard) = state.discovery_error.lock() {
            *guard = None;
        }

        let (listener, tcp_port) = bind_sync_tcp_listener()?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Port ayarlanamadı: {e}"))?;

        let identity = IdentityInfo {
            device_id: clean_id.clone(),
            device_name: clean_name,
            short_code: compute_short_code(&clean_id),
            tcp_port,
        };

        let stop_flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = state.stop_flag.lock() {
            *guard = Some(Arc::clone(&stop_flag));
        }
        if let Ok(mut guard) = state.identity.lock() {
            *guard = Some(identity.clone());
        }
        if let Ok(mut guard) = state.active_port.lock() {
            *guard = Some(tcp_port);
        }
        if let Ok(mut guard) = state.local_ips.lock() {
            *guard = detect_local_ipv4s().into_iter().map(|ip| ip.to_string()).collect();
        }
        state.rescan_requested.store(true, Ordering::Release);

        // --- Thread 1: HTTP/1.1 TCP Server (/api/ivory/v2/* + legacy /notes, /sync) ---
        let notes_arc = Arc::clone(&state.notes_json);
        let fp_arc_tcp = Arc::clone(&state.fingerprint);
        let peers_tcp = Arc::clone(&state.peers);
        let trusted_tcp = Arc::clone(&state.trusted);
        let incoming_pairs_tcp = Arc::clone(&state.incoming_pairs);
        let outgoing_pairs_tcp = Arc::clone(&state.outgoing_pairs);
        let rate_limits_tcp = Arc::clone(&state.pair_rate_limits);
        let seen_nonces_tcp = Arc::clone(&state.seen_nonces);
        let tcp_stop = Arc::clone(&stop_flag);
        let tcp_identity = identity.clone();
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
                        let fp_ref = Arc::clone(&fp_arc_tcp);
                        let peers_ref = Arc::clone(&peers_tcp);
                        let trusted_ref = Arc::clone(&trusted_tcp);
                        let incoming_ref = Arc::clone(&incoming_pairs_tcp);
                        let outgoing_ref = Arc::clone(&outgoing_pairs_tcp);
                        let rate_limits_ref = Arc::clone(&rate_limits_tcp);
                        let seen_nonces_ref = Arc::clone(&seen_nonces_tcp);
                        let id_ref = tcp_identity.clone();

                        std::thread::spawn(move || {
                            let _guard = conn_guard;
                            let remote_ip = normalize_ip(remote_addr.ip());
                            if !is_local_lan_addr(remote_ip) {
                                write_http_response(&mut stream, "403 Forbidden", "text/plain", b"");
                                return;
                            }
                            let _ = stream.set_write_timeout(Some(Duration::from_secs(20)));
                            let deadline = Instant::now() + Duration::from_secs(25);
                            let Some(req) = read_http_request(&mut stream, deadline) else {
                                write_http_response(&mut stream, "400 Bad Request", "application/json", b"{\"error\":\"bad_request\"}");
                                return;
                            };

                            match (req.method.as_str(), req.path.as_str()) {
                                // 1. Public discovery info (no user data)
                                ("GET", "/api/ivory/v2/info") => {
                                    let fp = fp_ref.lock().map(|g| g.clone()).unwrap_or_default();
                                    let pkt = build_info_packet(&id_ref, &fp, false);
                                    let json = serde_json::to_vec(&pkt).unwrap_or_else(|_| b"{}".to_vec());
                                    write_http_response(&mut stream, "200 OK", "application/json; charset=utf-8", &json);
                                }

                                // 2. LocalSend-style mutual register
                                ("POST", "/api/ivory/v2/register") => {
                                    if let Ok(info) = serde_json::from_slice::<DeviceInfoPacket>(&req.body) {
                                        let peer_id = sanitize_field(&info.device_id, 80);
                                        upsert_peer(
                                            &peers_ref,
                                            &id_ref.device_id,
                                            peer_id.clone(),
                                            sanitize_field(&info.device_name, 80),
                                            sanitize_field(&info.platform, 24),
                                            remote_ip.to_string(),
                                            info.port,
                                            sanitize_field(&info.fingerprint, 128),
                                            info.protocol_version,
                                            String::new(),
                                        );
                                        let paired = trusted_ref
                                            .lock()
                                            .map(|g| g.contains_key(&peer_id))
                                            .unwrap_or(false);
                                        let fp = fp_ref.lock().map(|g| g.clone()).unwrap_or_default();
                                        let pkt = build_info_packet(&id_ref, &fp, paired);
                                        let json = serde_json::to_vec(&pkt).unwrap_or_else(|_| b"{}".to_vec());
                                        write_http_response(&mut stream, "200 OK", "application/json; charset=utf-8", &json);
                                    } else {
                                        write_http_response(&mut stream, "400 Bad Request", "application/json", b"{\"error\":\"invalid_register\"}");
                                    }
                                }

                                // 3. Pairing request (User approves on receiving device)
                                ("POST", "/api/ivory/v2/pair-request") => {
                                    let (status, resp_bytes, evt_opt) = handle_pair_request(
                                        &req.body,
                                        remote_ip,
                                        &id_ref,
                                        &peers_ref,
                                        &incoming_ref,
                                        &rate_limits_ref,
                                    );
                                    if let Some(evt) = evt_opt {
                                        let _ = app_handle.emit("lan-pair-request", evt);
                                    }
                                    write_http_response(
                                        &mut stream,
                                        status,
                                        "application/json; charset=utf-8",
                                        &resp_bytes,
                                    );
                                }

                                // 4. Initiator receives approval callback with shared 256-bit pairKey
                                ("POST", "/api/ivory/v2/pair-complete") => {
                                    let (status, resp_bytes, evt_opt) = handle_pair_complete(
                                        &req.body,
                                        remote_ip,
                                        &outgoing_ref,
                                        &trusted_ref,
                                    );
                                    if let Some(evt) = evt_opt {
                                        let _ = app_handle.emit("lan-pair-completed", evt);
                                    }
                                    write_http_response(
                                        &mut stream,
                                        status,
                                        "application/json; charset=utf-8",
                                        &resp_bytes,
                                    );
                                }

                                // 5. Initiator receives rejection callback
                                ("POST", "/api/ivory/v2/pair-reject") => {
                                    if let Ok(pkt) = serde_json::from_slice::<PairRejectPacket>(&req.body) {
                                        let request_id = sanitize_field(&pkt.request_id, 80);
                                        let remote_ip_str = remote_ip.to_string();
                                        let rejected = outgoing_ref
                                            .lock()
                                            .ok()
                                            .and_then(|mut guard| {
                                                guard.retain(|_, v| v.created_at.elapsed() <= PAIR_REQUEST_TTL);
                                                let matches = guard
                                                    .get(&request_id)
                                                    .map(|st| st.target_ip == remote_ip_str)
                                                    .unwrap_or(false);
                                                if matches {
                                                    guard.remove(&request_id)
                                                } else {
                                                    None
                                                }
                                            });
                                        if rejected.is_some() {
                                            let _ = app_handle.emit(
                                                "lan-pair-rejected",
                                                PairRejectedEvent {
                                                    request_id,
                                                    device_id: sanitize_field(&pkt.device_id, 80),
                                                },
                                            );
                                        }
                                    }
                                    write_http_response(&mut stream, "200 OK", "application/json", b"{\"ok\":true}");
                                }

                                // 6. Authenticated 2-way sync (v2 HMAC + encrypted fail-closed; no manual bypass)
                                ("POST", "/api/ivory/v2/sync")
                                | ("GET", "/api/ivory/v2/sync")
                                | ("POST", "/sync")
                                | ("GET", "/notes") => {
                                    let (status, content_type, extra_headers, body_bytes, received_notes) =
                                        handle_sync_request(
                                            &req,
                                            remote_ip,
                                            &notes_ref,
                                            &fp_ref,
                                            &peers_ref,
                                            &trusted_ref,
                                            &seen_nonces_ref,
                                            current_unix_secs(),
                                        );
                                    if let Some(peer_json) = received_notes {
                                        let _ = app_handle.emit("lan-notes-received", peer_json);
                                    }
                                    if extra_headers.is_empty() {
                                        write_http_response(&mut stream, status, content_type, &body_bytes);
                                    } else {
                                        let mut header = format!(
                                            "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\n"
                                        );
                                        for (k, v) in extra_headers {
                                            header.push_str(&format!("{k}: {v}\r\n"));
                                        }
                                        header.push_str(&format!(
                                            "Content-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                                            body_bytes.len()
                                        ));
                                        let _ = stream.write_all(header.as_bytes());
                                        if !body_bytes.is_empty() {
                                            let _ = stream.write_all(&body_bytes);
                                        }
                                        let _ = stream.flush();
                                    }
                                }

                                _ => {
                                    write_http_response(&mut stream, "404 Not Found", "application/json", b"{\"error\":\"not_found\"}");
                                }
                            }
                        });
                    }
                    Err(ref e) if e.kind() == ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(80));
                    }
                    Err(_) => break,
                }
            }
        });

        // --- Thread 2: UDP Beacon Broadcaster (all interfaces + multicast + burst) ---
        let bcast_stop = Arc::clone(&stop_flag);
        let fp_arc_bcast = Arc::clone(&state.fingerprint);
        let local_ips_arc = Arc::clone(&state.local_ips);
        let rescan_arc = Arc::clone(&state.rescan_requested);
        let peers_bcast = Arc::clone(&state.peers);
        let trusted_bcast = Arc::clone(&state.trusted);
        let scanning_bcast = Arc::clone(&state.subnet_scanning);
        let bcast_identity = identity.clone();

        let bcast_handle = std::thread::spawn(move || {
            let Ok(sock) = UdpSocket::bind("0.0.0.0:0") else {
                return;
            };
            let _ = sock.set_broadcast(true);
            let mut initial_done = false;
            while !bcast_stop.load(Ordering::Relaxed) {
                let fp = fp_arc_bcast.lock().map(|g| g.clone()).unwrap_or_default();
                let requested = rescan_arc.swap(false, Ordering::AcqRel);
                let burst_count = if requested || !initial_done { 3 } else { 1 };
                let bytes = build_beacon_bytes(&bcast_identity, &fp, requested || !initial_done);
                for idx in 0..burst_count {
                    if bcast_stop.load(Ordering::Relaxed) {
                        break;
                    }
                    send_beacon_all_interfaces(&sock, &bytes, &local_ips_arc);
                    if idx + 1 < burst_count {
                        std::thread::sleep(Duration::from_millis(180));
                    }
                }
                if requested || !initial_done {
                    initial_done = true;
                    spawn_subnet_scan(
                        bcast_identity.clone(),
                        Arc::clone(&fp_arc_bcast),
                        Arc::clone(&peers_bcast),
                        Arc::clone(&trusted_bcast),
                        Arc::clone(&scanning_bcast),
                        Arc::clone(&bcast_stop),
                    );
                }
                for _ in 0..25 {
                    if bcast_stop.load(Ordering::Relaxed) || rescan_arc.load(Ordering::Acquire) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
        });

        // --- Thread 3: UDP Discovery Listener (SO_REUSEADDR, all-interface multicast join, instant reply) ---
        let listen_stop = Arc::clone(&stop_flag);
        let peers_listen = Arc::clone(&state.peers);
        let trusted_listen = Arc::clone(&state.trusted);
        let fp_listen = Arc::clone(&state.fingerprint);
        let disc_err_arc = Arc::clone(&state.discovery_error);
        let listen_identity = identity;

        let listen_handle = std::thread::spawn(move || {
            let sock = match create_reusable_udp_socket(DEFAULT_SYNC_PORT) {
                Ok(s) => s,
                Err(e) => {
                    if let Ok(mut guard) = disc_err_arc.lock() {
                        *guard = Some(format!(
                            "UDP keşif portu ({DEFAULT_SYNC_PORT}) dinlenemedi: {e}. Alt ağ ve manuel IP taraması aktif."
                        ));
                    }
                    return;
                }
            };
            let _ = sock.set_broadcast(true);
            let _ = sock.join_multicast_v4(&MULTICAST_ADDR, &Ipv4Addr::UNSPECIFIED);
            for iface_ip in detect_local_ipv4s() {
                let _ = sock.join_multicast_v4(&MULTICAST_ADDR, &iface_ip);
            }
            let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));

            let mut buf = [0u8; 2048];
            while !listen_stop.load(Ordering::Relaxed) {
                let Ok((len, src)) = sock.recv_from(&mut buf) else {
                    continue;
                };
                let Ok(text) = std::str::from_utf8(&buf[..len]) else {
                    continue;
                };
                let parts: Vec<&str> = text.trim().split('|').collect();
                if parts.len() < 5 {
                    continue;
                }
                let prefix = parts[0];
                if prefix != BEACON_PREFIX_V2 && prefix != BEACON_PREFIX_V1 {
                    continue;
                }
                let peer_id = sanitize_field(parts[1], 80);
                if peer_id == listen_identity.device_id || peer_id.is_empty() {
                    continue;
                }
                let Ok(peer_port) = parts[3].parse::<u16>() else {
                    continue;
                };
                let peer_name = sanitize_field(parts[2], 80);
                let peer_fp = sanitize_field(parts[4], 128);
                let src_ip = normalize_ip(src.ip());
                let (platform, is_announce, proto_ver, session_token) = if prefix == BEACON_PREFIX_V2 {
                    let plat = parts.get(5).map(|s| sanitize_field(s, 24)).unwrap_or_else(|| "unknown".to_string());
                    let ann = parts.get(6).copied() == Some("1");
                    let pv = parts.get(7).and_then(|s| s.parse::<u8>().ok()).unwrap_or(2);
                    (plat, ann, pv, String::new())
                } else {
                    let tok = parts.get(5).map(|s| sanitize_field(s, 128)).unwrap_or_default();
                    ("unknown".to_string(), false, 1u8, tok)
                };

                let should_register = upsert_peer(
                    &peers_listen,
                    &listen_identity.device_id,
                    peer_id.clone(),
                    peer_name,
                    platform,
                    src_ip.to_string(),
                    peer_port,
                    peer_fp,
                    proto_ver,
                    session_token,
                );

                // LocalSend-style instant unicast reply + HTTP /register handshake
                if is_announce {
                    let my_fp = fp_listen.lock().map(|g| g.clone()).unwrap_or_default();
                    let reply = build_beacon_bytes(&listen_identity, &my_fp, false);
                    let _ = sock.send_to(&reply, src);
                }
                if should_register && proto_ver >= 2 {
                    if let IpAddr::V4(v4) = src_ip {
                        spawn_http_register(
                            v4,
                            peer_port,
                            peer_id,
                            listen_identity.clone(),
                            Arc::clone(&fp_listen),
                            Arc::clone(&peers_listen),
                            Arc::clone(&trusted_listen),
                        );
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
            *guard = sanitize_field(&fingerprint, 128);
        }
    }

    pub fn list_peers(state: &LanPresenceState) -> Vec<LanPeerDto> {
        let now = Instant::now();
        let trusted_ids: std::collections::HashSet<String> = state
            .trusted
            .lock()
            .map(|g| g.keys().cloned().collect())
            .unwrap_or_default();
        let Ok(mut guard) = state.peers.lock() else {
            return Vec::new();
        };
        guard.retain(|_, p| now.duration_since(p.last_seen) <= PEER_TTL);
        let mut out: Vec<LanPeerDto> = guard
            .values()
            .map(|p| LanPeerDto {
                device_id: p.device_id.clone(),
                device_name: p.device_name.clone(),
                platform: p.platform.clone(),
                ip: p.ip.clone(),
                port: p.port,
                fingerprint: p.fingerprint.clone(),
                short_code: p.short_code.clone(),
                protocol_version: p.protocol_version,
                paired: trusted_ids.contains(&p.device_id),
                online: true,
            })
            .collect();
        out.sort_by(|a, b| b.paired.cmp(&a.paired).then_with(|| a.device_name.cmp(&b.device_name)));
        out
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
        let ips = state
            .local_ips
            .lock()
            .ok()
            .map(|g| g.clone())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| detect_local_ipv4s().into_iter().map(|ip| ip.to_string()).collect());
        let ip = ips.first().cloned();
        let id = state.identity.lock().ok().and_then(|g| g.clone());
        let discovery_error = state.discovery_error.lock().ok().and_then(|g| g.clone());
        LocalLanInfo {
            ip,
            ips,
            port,
            active,
            scanning: state.subnet_scanning.load(Ordering::Acquire),
            device_id: id.as_ref().map(|i| i.device_id.clone()),
            device_name: id.as_ref().map(|i| i.device_name.clone()),
            short_code: id.as_ref().map(|i| i.short_code.clone()),
            discovery_error,
        }
    }

    pub fn trigger_rescan(state: &LanPresenceState) -> bool {
        let active = state
            .stop_flag
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|f| !f.load(Ordering::Relaxed)))
            .unwrap_or(false);
        if active {
            let ips = detect_local_ipv4s();
            if let Ok(mut guard) = state.local_ips.lock() {
                *guard = ips.into_iter().map(|ip| ip.to_string()).collect();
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
        if let Ok(mut guard) = state.identity.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = state.discovery_error.lock() {
            *guard = None;
        }
    }

    pub fn request_pairing(
        ip: String,
        port: u16,
        state: &LanPresenceState,
    ) -> Result<String, String> {
        let parsed_ip: Ipv4Addr = ip
            .trim()
            .parse()
            .map_err(|_| "Geçersiz cihaz IP adresi.".to_string())?;
        let identity = state
            .identity
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .ok_or_else(|| "Yerel eşleme servisi aktif değil.".to_string())?;
        let request_id = format!("pr-{}", generate_hex_secret(12));
        let pkt = PairRequestPacket {
            request_id: request_id.clone(),
            device_id: identity.device_id,
            device_name: identity.device_name,
            platform: Some(current_platform().to_string()),
            port: identity.tcp_port,
            short_code: identity.short_code,
        };
        let body = serde_json::to_vec(&pkt).map_err(|e| format!("İstek hazırlanamadı: {e}"))?;
        let (status, resp) = http_request_json(
            parsed_ip,
            port,
            "POST",
            "/api/ivory/v2/pair-request",
            &[],
            Some(&body),
            Duration::from_secs(4),
            Duration::from_secs(8),
        )?;
        if status != 200 && status != 202 {
            return Err(format!("Eşleme isteği reddedildi (HTTP {status}). İki cihazın güncel olduğundan emin olun."));
        }
        let target_device_id = serde_json::from_slice::<serde_json::Value>(&resp)
            .ok()
            .and_then(|v| v.get("deviceId").and_then(|d| d.as_str()).map(|s| sanitize_field(s, 80)))
            .filter(|s| !s.is_empty());
        if let Ok(mut guard) = state.outgoing_pairs.lock() {
            guard.retain(|_, v| v.created_at.elapsed() <= PAIR_REQUEST_TTL);
            guard.insert(
                request_id.clone(),
                OutgoingPairStatus {
                    status: "pending".to_string(),
                    target_device_id,
                    target_ip: parsed_ip.to_string(),
                    created_at: Instant::now(),
                },
            );
        }
        String::from_utf8(resp).map_err(|_| "Geçersiz eşleme yanıtı.".to_string())
    }

    pub fn respond_pairing(
        request_id: String,
        accept: bool,
        state: &LanPresenceState,
    ) -> Result<Option<TrustedPeerInput>, String> {
        let req = state
            .incoming_pairs
            .lock()
            .ok()
            .and_then(|mut g| g.remove(&request_id))
            .ok_or_else(|| "Eşleme isteği bulunamadı veya süresi doldu.".to_string())?;
        let identity = state
            .identity
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .ok_or_else(|| "Yerel eşleme servisi aktif değil.".to_string())?;
        let peer_ip: Ipv4Addr = req
            .ip
            .parse()
            .map_err(|_| "Karşı cihazın IP adresi geçersiz.".to_string())?;

        if !accept {
            let pkt = PairRejectPacket {
                request_id,
                device_id: identity.device_id,
            };
            if let Ok(body) = serde_json::to_vec(&pkt) {
                let _ = http_request_json(
                    peer_ip,
                    req.port,
                    "POST",
                    "/api/ivory/v2/pair-reject",
                    &[],
                    Some(&body),
                    Duration::from_secs(3),
                    Duration::from_secs(5),
                );
            }
            return Ok(None);
        }

        let pair_key = generate_hex_secret(32);
        let pkt = PairCompletePacket {
            request_id,
            device_id: identity.device_id,
            device_name: identity.device_name,
            port: identity.tcp_port,
            pair_key: pair_key.clone(),
        };
        let body = serde_json::to_vec(&pkt).map_err(|e| format!("Yanıt hazırlanamadı: {e}"))?;
        let (status, _) = http_request_json(
            peer_ip,
            req.port,
            "POST",
            "/api/ivory/v2/pair-complete",
            &[],
            Some(&body),
            Duration::from_secs(4),
            Duration::from_secs(8),
        )?;
        if status != 200 {
            return Err(format!("Eşleme onayı karşı cihaza iletilemedi (HTTP {status})."));
        }

        let trusted = TrustedPeerInput {
            device_id: req.device_id.clone(),
            device_name: req.device_name,
            pair_key,
            last_ip: Some(req.ip),
            last_port: Some(req.port),
            paired_at: SystemTime::now().duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64),
        };
        if let Ok(mut guard) = state.trusted.lock() {
            guard.insert(req.device_id, trusted.clone());
        }
        Ok(Some(trusted))
    }

    pub fn probe_direct_address(
        address: String,
        identity: Option<IdentityInfo>,
        fp: String,
        peers: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        trusted: &Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
    ) -> Result<LanPeerDto, String> {
        let (ip, port) = parse_ipv4_port(&address)?;
        let (status, body) = http_request_json(
            ip,
            port,
            "GET",
            "/api/ivory/v2/info",
            &[],
            None,
            Duration::from_secs(4),
            Duration::from_secs(6),
        )?;
        if status != 200 {
            return Err(format!("Cihaz ({ip}:{port}) yanıt vermedi (HTTP {status})."));
        }
        let info: DeviceInfoPacket = serde_json::from_slice(&body)
            .map_err(|_| "Bu adreste uyumlu bir Ivory Personal cihazı bulunamadı.".to_string())?;
        let self_id = identity.as_ref().map(|i| i.device_id.as_str()).unwrap_or("");
        if info.device_id == self_id {
            return Err("Kendi cihaz adresinizi girdiniz.".to_string());
        }
        let pid = sanitize_field(&info.device_id, 80);
        upsert_peer(
            peers,
            self_id,
            pid.clone(),
            sanitize_field(&info.device_name, 80),
            sanitize_field(&info.platform, 24),
            ip.to_string(),
            info.port,
            sanitize_field(&info.fingerprint, 128),
            info.protocol_version,
            String::new(),
        );
        if let Some(id) = identity {
            spawn_http_register(
                ip,
                info.port,
                pid.clone(),
                id,
                Arc::new(Mutex::new(fp)),
                Arc::clone(peers),
                Arc::clone(trusted),
            );
        }
        let paired = trusted.lock().map(|g| g.contains_key(&pid)).unwrap_or(false);
        Ok(LanPeerDto {
            device_id: pid,
            device_name: sanitize_field(&info.device_name, 80),
            platform: sanitize_field(&info.platform, 24),
            ip: ip.to_string(),
            port: info.port,
            fingerprint: sanitize_field(&info.fingerprint, 128),
            short_code: compute_short_code(&info.device_id),
            protocol_version: info.protocol_version,
            paired,
            online: true,
        })
    }

    pub fn sync_with_peer_v2(
        ip: String,
        port: u16,
        peer_device_id: Option<String>,
        my_notes_json: Option<String>,
        self_device_id: Option<String>,
        pair_key: Option<String>,
        allow_manual_legacy: bool,
        peers: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        trusted: &Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
    ) -> Result<String, String> {
        let parsed_ip: Ipv4Addr = ip
            .trim()
            .parse()
            .map_err(|_| "Geçersiz cihaz IP adresi.".to_string())?;
        let sender_id = self_device_id
            .map(|s| sanitize_field(&s, 80))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "ivory-peer".to_string());

        let resolved_pair_key = pair_key
            .map(|k| sanitize_field(k.trim(), 128))
            .filter(|k| !k.is_empty())
            .or_else(|| {
                let target_id = peer_device_id.as_deref()?;
                trusted.lock().ok().and_then(|g| g.get(target_id).map(|t| t.pair_key.clone()))
            });

        // If we have a shared pairKey, always use HMAC-authenticated encrypted v2 sync endpoint.
        if let Some(key) = resolved_pair_key {
            let encrypted_body = if let Some(plain) = my_notes_json.as_deref() {
                let cipher = ivory_core::crypto::encrypt_text(plain, &key)
                    .map_err(|e| format!("Eşitleme verisi şifrelenemedi: {e}"))?;
                Some(cipher.into_bytes())
            } else {
                None
            };
            let method = if encrypted_body.is_some() { "POST" } else { "GET" };
            let headers = sign_sync_headers(
                &sender_id,
                method,
                "/api/ivory/v2/sync",
                &key,
                encrypted_body.as_deref().unwrap_or(&[]),
                encrypted_body.is_some(),
            )?;
            let (status, resp_bytes) = http_request_json(
                parsed_ip,
                port,
                method,
                "/api/ivory/v2/sync",
                &headers,
                encrypted_body.as_deref(),
                Duration::from_secs(5),
                Duration::from_secs(25),
            )?;
            if status == 401 {
                let msg = String::from_utf8_lossy(&resp_bytes);
                if msg.contains("key_mismatch") || msg.contains("signature_mismatch") {
                    return Err("Eşleme anahtarı uyuşmuyor. İki cihazı birbirinden kaldırıp yeniden eşleyin.".to_string());
                }
                if msg.contains("replayed_request") || msg.contains("timestamp_skew") {
                    return Err("İstek güvenlik doğrulamasından geçemedi. Cihaz saatlerini kontrol edin ve tekrar deneyin.".to_string());
                }
                return Err("Karşı cihaz bu cihazla henüz eşlenmemiş. Önce 'Eşle' butonuna basın.".to_string());
            }
            if status != 200 {
                return Err(format!("Eşitleme başarısız oldu (HTTP {status})."));
            }
            let text = String::from_utf8(resp_bytes)
                .map_err(|_| "Eşitleme verisi çözülemedi.".to_string())?;
            // Fail-closed: never accept plaintext JSON on v2 sync responses.
            if let Ok(plain) = ivory_core::crypto::decrypt_text(text.trim(), &key) {
                return Ok(plain);
            }
            return Err("Şifreli eşitleme yanıtı çözülemedi. Yeniden eşleyin.".to_string());
        }

        // Legacy manual bypass (X-Ivory-Manual-Sync: 1) has been removed for security.
        let _ = allow_manual_legacy;
        let legacy_token = peers.lock().ok().and_then(|g| {
            g.values()
                .find(|p| p.ip == parsed_ip.to_string() && p.port == port)
                .map(|p| p.session_token.clone())
                .filter(|t| !t.is_empty())
        });

        let Some(tok) = legacy_token else {
            return Err("Cihaz henüz eşlenmemiş. Önce 'Eşle' butonuna basarak onaylayın.".to_string());
        };
        let headers = vec![
            ("X-Ivory-Device-Id", sender_id),
            ("X-Ivory-Sync-Token", tok),
        ];

        let (method, path, body) = match my_notes_json.as_deref() {
            Some(json) => ("POST", "/sync", Some(json.as_bytes())),
            None => ("GET", "/notes", None),
        };
        let (status, resp_bytes) = http_request_json(
            parsed_ip,
            port,
            method,
            path,
            &headers,
            body,
            Duration::from_secs(5),
            Duration::from_secs(20),
        )?;
        if status == 401 {
            return Err("Karşı cihaz eşitlemeyi reddetti. İki cihazı eşleyin veya aynı sürümü kullandığınızdan emin olun.".to_string());
        }
        if status != 200 {
            return Err(format!("Eşitleme başarısız oldu (HTTP {status})."));
        }
        String::from_utf8(resp_bytes).map_err(|_| "Not verisi çözülemedi.".to_string())
    }

    #[cfg(test)]
    pub(super) fn sign_sync_headers_for_test(
        sender_id: &str,
        method: &str,
        path: &str,
        pair_key: &str,
        body: &[u8],
        encrypted: bool,
    ) -> Vec<(String, String)> {
        sign_sync_headers(sender_id, method, path, pair_key, body, encrypted)
            .unwrap()
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect()
    }

    #[cfg(test)]
    pub(super) fn handle_pair_request_for_test(
        body: &[u8],
        remote_ip: IpAddr,
        id_ref: &IdentityInfo,
        peers_ref: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        incoming_ref: &Arc<Mutex<HashMap<String, IncomingPairRequest>>>,
        rate_limits_ref: &Arc<Mutex<HashMap<String, Instant>>>,
    ) -> (&'static str, Vec<u8>, bool) {
        let (s, b, e) =
            handle_pair_request(body, remote_ip, id_ref, peers_ref, incoming_ref, rate_limits_ref);
        (s, b, e.is_some())
    }

    #[cfg(test)]
    pub(super) fn handle_pair_complete_for_test(
        body: &[u8],
        remote_ip: IpAddr,
        outgoing_ref: &Arc<Mutex<HashMap<String, OutgoingPairStatus>>>,
        trusted_ref: &Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
    ) -> (&'static str, Vec<u8>, bool) {
        let (s, b, e) = handle_pair_complete(body, remote_ip, outgoing_ref, trusted_ref);
        (s, b, e.is_some())
    }

    #[cfg(test)]
    pub(super) fn handle_sync_request_for_test(
        req: &HttpRequest,
        remote_ip: IpAddr,
        notes_ref: &Arc<Mutex<String>>,
        fp_ref: &Arc<Mutex<String>>,
        peers_ref: &Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
        trusted_ref: &Arc<Mutex<HashMap<String, TrustedPeerInput>>>,
        seen_nonces_ref: &Arc<Mutex<HashMap<String, Instant>>>,
    ) -> (&'static str, &'static str, Vec<(String, String)>, Vec<u8>, Option<String>) {
        handle_sync_request(
            req,
            remote_ip,
            notes_ref,
            fp_ref,
            peers_ref,
            trusted_ref,
            seen_nonces_ref,
            current_unix_secs(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_ipv4_mapped_ipv6_addresses() {
        let mapped: IpAddr = "::ffff:192.168.1.42".parse().unwrap();
        assert_eq!(ip_string(mapped), "192.168.1.42");
        assert!(is_local_lan_addr(mapped));
    }

    #[test]
    fn computes_deterministic_6_digit_short_code() {
        let a = compute_short_code("device-alpha");
        let b = compute_short_code("device-alpha");
        let c = compute_short_code("device-beta");
        assert_eq!(a, b);
        assert_eq!(a.len(), 7); // "NNN NNN"
        assert_ne!(a, c);
    }

    #[test]
    fn prioritizes_physical_lan_over_docker_bridge() {
        let wifi: Ipv4Addr = "192.168.1.102".parse().unwrap();
        let docker: Ipv4Addr = "172.17.0.1".parse().unwrap();
        let libvirt: Ipv4Addr = "192.168.122.1".parse().unwrap();
        assert!(ipv4_priority(wifi) < ipv4_priority(libvirt));
        assert!(ipv4_priority(libvirt) < ipv4_priority(docker));
    }

    fn make_test_trusted(pair_key: &str) -> Arc<Mutex<HashMap<String, lan_presence::TrustedPeerInput>>> {
        let mut map = HashMap::new();
        map.insert(
            "peer-1".to_string(),
            lan_presence::TrustedPeerInput {
                device_id: "peer-1".to_string(),
                device_name: "Test Peer".to_string(),
                pair_key: pair_key.to_string(),
                last_ip: Some("192.168.1.50".to_string()),
                last_port: Some(53318),
                paired_at: None,
            },
        );
        Arc::new(Mutex::new(map))
    }

    fn make_signed_req(
        method: &str,
        path: &str,
        peer_id: &str,
        pair_key: &str,
        body: Vec<u8>,
        encrypted: bool,
    ) -> HttpRequest {
        let mut headers: Vec<(String, String)> = lan_presence::sign_sync_headers_for_test(
            peer_id, method, path, pair_key, &body, encrypted,
        );
        headers.retain(|(k, _)| !k.is_empty());
        HttpRequest {
            method: method.to_string(),
            path: path.to_string(),
            headers,
            body,
        }
    }

    #[test]
    fn legacy_manual_sync_bypass_is_rejected() {
        let notes = Arc::new(Mutex::new("{\"notes\":[\"secret\"]}".to_string()));
        let fp = Arc::new(Mutex::new("fp1".to_string()));
        let peers = Arc::new(Mutex::new(HashMap::new()));
        let trusted = Arc::new(Mutex::new(HashMap::new()));
        let seen = Arc::new(Mutex::new(HashMap::new()));
        let req = HttpRequest {
            method: "GET".to_string(),
            path: "/notes".to_string(),
            headers: vec![
                ("X-Ivory-Device-Id".to_string(), "attacker".to_string()),
                ("X-Ivory-Manual-Sync".to_string(), "1".to_string()),
            ],
            body: Vec::new(),
        };
        let (status, _, _, body, received) = lan_presence::handle_sync_request_for_test(
            &req,
            "192.168.1.99".parse().unwrap(),
            &notes,
            &fp,
            &peers,
            &trusted,
            &seen,
        );
        assert_eq!(status, "401 Unauthorized");
        assert!(received.is_none());
        assert!(!String::from_utf8_lossy(&body).contains("secret"));
    }

    #[test]
    fn v2_sync_rejects_unencrypted_post_and_plaintext_key_header() {
        let key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        let notes = Arc::new(Mutex::new("{\"version\":2,\"notes\":[]}".to_string()));
        let fp = Arc::new(Mutex::new("fp1".to_string()));
        let peers = Arc::new(Mutex::new(HashMap::new()));
        let trusted = make_test_trusted(key);
        let seen = Arc::new(Mutex::new(HashMap::new()));

        // 1. Plaintext X-Ivory-Sync-Key without HMAC headers must fail with 401.
        let plaintext_key_req = HttpRequest {
            method: "GET".to_string(),
            path: "/api/ivory/v2/sync".to_string(),
            headers: vec![
                ("X-Ivory-Device-Id".to_string(), "peer-1".to_string()),
                ("X-Ivory-Sync-Key".to_string(), key.to_string()),
            ],
            body: Vec::new(),
        };
        let (status, _, _, _, _) = lan_presence::handle_sync_request_for_test(
            &plaintext_key_req,
            "192.168.1.50".parse().unwrap(),
            &notes,
            &fp,
            &peers,
            &trusted,
            &seen,
        );
        assert_eq!(status, "401 Unauthorized");

        // 2. Valid HMAC but missing X-Ivory-Encrypted: 1 on POST must fail with 400.
        let unenc_post = make_signed_req(
            "POST",
            "/api/ivory/v2/sync",
            "peer-1",
            key,
            b"{\"notes\":[]}".to_vec(),
            false,
        );
        let (status2, _, _, body2, received2) = lan_presence::handle_sync_request_for_test(
            &unenc_post,
            "192.168.1.50".parse().unwrap(),
            &notes,
            &fp,
            &peers,
            &trusted,
            &seen,
        );
        assert_eq!(status2, "400 Bad Request");
        assert!(String::from_utf8_lossy(&body2).contains("encryption_required"));
        assert!(received2.is_none());
    }

    #[test]
    fn v2_sync_hmac_accepts_valid_and_rejects_replay() {
        let key = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
        let notes = Arc::new(Mutex::new("{\"version\":2,\"notes\":[\"ok\"]}".to_string()));
        let fp = Arc::new(Mutex::new("fp1".to_string()));
        let peers = Arc::new(Mutex::new(HashMap::new()));
        let trusted = make_test_trusted(key);
        let seen = Arc::new(Mutex::new(HashMap::new()));

        let cipher = ivory_core::crypto::encrypt_text("{\"notes\":[\"in\"]}", key).unwrap();
        let req = make_signed_req(
            "POST",
            "/api/ivory/v2/sync",
            "peer-1",
            key,
            cipher.into_bytes(),
            true,
        );

        let (status, _, extra, resp_bytes, received) = lan_presence::handle_sync_request_for_test(
            &req,
            "192.168.1.50".parse().unwrap(),
            &notes,
            &fp,
            &peers,
            &trusted,
            &seen,
        );
        assert_eq!(status, "200 OK");
        assert_eq!(received.as_deref(), Some("{\"notes\":[\"in\"]}"));
        assert!(extra.iter().any(|(k, v)| k == "X-Ivory-Encrypted" && v == "1"));
        let resp_text = String::from_utf8(resp_bytes).unwrap();
        let decrypted = ivory_core::crypto::decrypt_text(resp_text.trim(), key).unwrap();
        assert_eq!(decrypted, "{\"version\":2,\"notes\":[\"ok\"]}");

        // Replaying the exact same signed request (same nonce) must be rejected.
        let (replay_status, _, _, replay_body, _) = lan_presence::handle_sync_request_for_test(
            &req,
            "192.168.1.50".parse().unwrap(),
            &notes,
            &fp,
            &peers,
            &trusted,
            &seen,
        );
        assert_eq!(replay_status, "401 Unauthorized");
        assert!(String::from_utf8_lossy(&replay_body).contains("replayed_request"));
    }

    #[test]
    fn pair_complete_is_single_use_and_peer_bound() {
        let outgoing = Arc::new(Mutex::new(HashMap::new()));
        let trusted = Arc::new(Mutex::new(HashMap::new()));
        outgoing.lock().unwrap().insert(
            "pr-1".to_string(),
            lan_presence::OutgoingPairStatus {
                status: "pending".to_string(),
                target_device_id: Some("peer-ok".to_string()),
                target_ip: "192.168.1.10".to_string(),
                created_at: Instant::now(),
            },
        );
        let key = "a".repeat(64);
        let payload = serde_json::to_vec(&serde_json::json!({
            "requestId": "pr-1",
            "deviceId": "peer-ok",
            "deviceName": "Phone",
            "port": 53318,
            "pairKey": key,
        }))
        .unwrap();

        // Wrong IP rejected without consuming request? Wait: it consumes on check; re-insert for single-use test.
        let (s1, _, _) = lan_presence::handle_pair_complete_for_test(
            &payload,
            "192.168.1.99".parse().unwrap(),
            &outgoing,
            &trusted,
        );
        assert_eq!(s1, "403 Forbidden");
        assert!(trusted.lock().unwrap().is_empty());

        // Re-create pending request for legitimate completion, then replay must fail.
        outgoing.lock().unwrap().insert(
            "pr-2".to_string(),
            lan_presence::OutgoingPairStatus {
                status: "pending".to_string(),
                target_device_id: Some("peer-ok".to_string()),
                target_ip: "192.168.1.10".to_string(),
                created_at: Instant::now(),
            },
        );
        let payload2 = serde_json::to_vec(&serde_json::json!({
            "requestId": "pr-2",
            "deviceId": "peer-ok",
            "deviceName": "Phone",
            "port": 53318,
            "pairKey": key,
        }))
        .unwrap();
        let (s2, _, evt) = lan_presence::handle_pair_complete_for_test(
            &payload2,
            "192.168.1.10".parse().unwrap(),
            &outgoing,
            &trusted,
        );
        assert_eq!(s2, "200 OK");
        assert!(evt);

        // Replay with a different key must be rejected (request consumed).
        let replay_payload = serde_json::to_vec(&serde_json::json!({
            "requestId": "pr-2",
            "deviceId": "peer-ok",
            "deviceName": "Evil",
            "port": 53318,
            "pairKey": "b".repeat(64),
        }))
        .unwrap();
        let (s3, _, _) = lan_presence::handle_pair_complete_for_test(
            &replay_payload,
            "192.168.1.10".parse().unwrap(),
            &outgoing,
            &trusted,
        );
        assert_eq!(s3, "400 Bad Request");
        assert_eq!(trusted.lock().unwrap().get("peer-ok").unwrap().pair_key, key);
    }

    #[test]
    fn pair_request_escapes_json_and_enforces_rate_limit() {
        let id = lan_presence::IdentityInfo {
            device_id: "self-id".to_string(),
            device_name: "Emir's \"PC\"\nLine".to_string(),
            short_code: "123 456".to_string(),
            tcp_port: 53318,
        };
        let peers = Arc::new(Mutex::new(HashMap::new()));
        let incoming = Arc::new(Mutex::new(HashMap::new()));
        let rl = Arc::new(Mutex::new(HashMap::new()));

        let body = serde_json::to_vec(&serde_json::json!({
            "requestId": "req-1",
            "deviceId": "peer-1",
            "deviceName": "Phone",
            "port": 53318,
            "shortCode": "999 000"
        }))
        .unwrap();

        let (status, resp_bytes, evt) = lan_presence::handle_pair_request_for_test(
            &body,
            "192.168.1.20".parse().unwrap(),
            &id,
            &peers,
            &incoming,
            &rl,
        );
        assert_eq!(status, "202 Accepted");
        assert!(evt);
        let parsed: serde_json::Value = serde_json::from_slice(&resp_bytes).unwrap();
        assert_eq!(parsed["deviceName"], "Emir's \"PC\"\nLine");

        // Immediate second request from same IP must hit rate limit.
        let (rl_status, _, rl_evt) = lan_presence::handle_pair_request_for_test(
            &body,
            "192.168.1.20".parse().unwrap(),
            &id,
            &peers,
            &incoming,
            &rl,
        );
        assert_eq!(rl_status, "429 Too Many Requests");
        assert!(!rl_evt);
    }
}
