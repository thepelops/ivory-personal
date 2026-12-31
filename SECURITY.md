# Güvenlik / Security

## Türkçe

Ivory Personal, verilerini kendi cihazında tutmak için tasarlandı.

- **Hesap ve telemetri yok:** Notlar, çizimler, PDF'ler ve ödeme kayıtları hiçbir sunucuya gönderilmez.
- **Tam çevrimdışı yazı tipleri:** Uygulama yazı tipleri (`DM Sans`, `Newsreader`, `Ivory Iosevka`) yerel paket içinde `.woff2` olarak gelir. Çalışma zamanında Google Fonts CDN `<link>` enjeksiyonu kaldırılmıştır (`src/utils/fonts.ts`).
- **Katı WebView kısıtı (CSP):** Arayüz katmanı dışarıya doğrudan API/veri isteği atamaz (`src-tauri/tauri.conf.json` içindeki `connect-src 'self' ipc: http://ipc.localhost`). `style-src` ve `font-src` politikalarından `fonts.googleapis.com` ve `fonts.gstatic.com` tamamen kaldırılmıştır.
- **Doğrulanmış güncellemeler:** İsteğe bağlı güncelleme kontrolü ve indirmeler Rust üzerinden HTTPS ile yalnızca `https://github.com/thepelops/ivory-personal/` adresinden başlatılır. Yönlendirme politikası en fazla 5 HTTPS atlamasına ve yalnızca bu önek veya tam olarak `objects.githubusercontent.com` / `release-assets.githubusercontent.com` ana bilgisayarlarına izin verir. Dosya adlarında `/`, `\` ve `..` doğrudan reddedilir; dosyalar sunulmadan önce SHA-256 özeti ile doğrulanır. Android'de ayrıca aynı imza anahtarı eşleşmesi zorunludur.
- **Yerel ağ eşitleme (LAN Sync v2):** Cihaz eşleme 6 haneli SHA-256 türevli doğrulama kodu ve 256-bit anahtar ile AES-256-GCM şifreleme kullanır; şifreleme/çözme doğrudan Rust (`src-tauri/src/lan.rs`) katmanında yapılır.
  - Eski `X-Ivory-Manual-Sync: 1` kimlik doğrulama atlama yolu kaldırılmıştır (`GET /notes`, `POST /sync` istekleri `401 manual_sync_disabled` döner).
  - `/api/ivory/v2/sync` fail-closed çalışır: `X-Ivory-Encrypted: 1` olmadan gelen istekler `400 encryption_required` ile reddedilir; şifreleme hatasında düz metin JSON yerine `500 encrypt_failed` döner.
  - Düz metin `X-Ivory-Sync-Key` başlığı yerine HMAC-SHA256 (`X-Ivory-Timestamp`, `X-Ivory-Nonce`, `X-Ivory-Signature`) doğrulaması (±300 sn saat farkı + 512 kayıtlık replay önbelleği) kullanılır.
  - `pair-complete` hedef IP ve `device_id` ile bağlı ve tek kullanımlıktır; `pair-request` yanıtları `serde_json::json!` ile kaçışlanır, IP başına hız sınırı ve bekleyen istek limitleri (global 32, IP başına 4) uygulanır.
  - DoS sınırları: en fazla 8 eşzamanlı bağlantı, 32 MiB yük/paket limiti.
- **Planlanan güvenlik iyileştirmeleri:** Güncelleme manifesti (`latest.json`) için ayrık Ed25519 imza doğrulaması ve LAN eşleştirmede X25519/ECDH anahtar değişimi çevrimdışı Cargo önbelleğinde ilgili kasa bulunmadığından (`ed25519-dalek`, `x25519-dalek`) sonraki sürümler için planlanmıştır.
- **Depo dışı gizli anahtarlar:** İmzalama anahtarları ve yerel yapılandırma dosyaları Git deposunun dışında tutulur.

Bir güvenlik açığı fark edersen herkese açık bir issue açmak yerine GitHub Security Advisories üzerinden özel olarak bildirebilirsin.

---

## English

Ivory Personal is built to keep your data on your own device.

- **No accounts or telemetry:** Notes, drawings, PDFs, and payment records are never uploaded to any server.
- **Strictly offline fonts:** Core fonts (`DM Sans`, `Newsreader`, `Ivory Iosevka`) are shipped locally as `.woff2` files. Runtime Google Fonts CDN `<link>` injection has been removed (`src/utils/fonts.ts`).
- **Strict WebView sandbox (CSP):** The UI cannot make direct external API/data requests (`connect-src 'self' ipc: http://ipc.localhost` in `src-tauri/tauri.conf.json`). `fonts.googleapis.com` and `fonts.gstatic.com` have been removed from `style-src` and `font-src`.
- **Verified updates:** Optional update checks and downloads run through Rust over HTTPS and must start from `https://github.com/thepelops/ivory-personal/`. Redirects are capped at 5 HTTPS hops and restricted to that prefix or exact hosts `objects.githubusercontent.com` / `release-assets.githubusercontent.com`. File names containing `/`, `\`, or `..` are rejected directly; SHA-256 checksums are verified before presenting a file. Android also enforces matching release keystore signatures for in-place upgrades.
- **Local network sync (LAN Sync v2):** Device pairing uses a 6-digit SHA-256-derived verification code and a 256-bit key with AES-256-GCM encryption handled directly in Rust (`src-tauri/src/lan.rs`).
  - Legacy `X-Ivory-Manual-Sync: 1` authentication bypass is removed (`GET /notes`, `POST /sync` reject with `401 manual_sync_disabled`).
  - `/api/ivory/v2/sync` is fail-closed: requests without `X-Ivory-Encrypted: 1` return `400 encryption_required`, and encryption failures return `500 encrypt_failed` (never plaintext JSON).
  - Plaintext `X-Ivory-Sync-Key` auth is replaced with HMAC-SHA256 (`X-Ivory-Timestamp`, `X-Ivory-Nonce`, `X-Ivory-Signature`) with ±300s clock skew checks and a bounded seen-nonce replay cache (512 entries).
  - `pair-complete` is strictly single-use and bound to peer IP + `device_id`; `pair-request` uses `serde_json::json!` escaping, per-IP rate limiting, and pending caps (global 32, per-IP 4).
  - DoS bounds: `MAX_CONCURRENT_CONNS = 8`, `MAX_PAYLOAD_BYTES = 32 MiB`.
- **Planned improvements:** Detached Ed25519 signature verification for update manifests (`latest.json`) and X25519/ECDH pairing key exchange remain planned items (not added yet as `ed25519-dalek` and `x25519-dalek` are not in the offline Cargo cache).
- **No secrets in git:** Signing keystores and local config files are kept outside the repository.

If you find a security issue, please report it privately through GitHub Security Advisories on this repository instead of opening a public issue.
