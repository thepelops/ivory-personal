# Güvenlik / Security

## Türkçe

Ivory Personal, verilerini kendi cihazında tutmak için tasarlandı.

- **Hesap ve telemetri yok:** Notlar, çizimler, PDF'ler ve ödeme kayıtları hiçbir sunucuya gönderilmez.
- **Çevrimdışı yazı tipleri:** Uygulama yazı tipleri (`DM Sans`, `Newsreader`, `Iosevka Extended`) yerel paket içinde `.woff2` olarak gelir.
- **Katı WebView kısıtı:** Arayüz katmanı dışarıya doğrudan API/veri isteği atamaz (`src-tauri/tauri.conf.json` içindeki `connect-src 'self' ipc: http://ipc.localhost`). Stil/font politikası yalnızca yedek olarak `fonts.googleapis.com` / `fonts.gstatic.com` kaynaklarına izin verir.
- **Doğrulanmış güncellemeler:** İsteğe bağlı güncelleme kontrolü ve indirmeler Rust üzerinden HTTPS ile yalnızca `https://github.com/thepelops/ivory-personal/` adresinden yapılır; dosyalar sunulmadan önce SHA-256 özeti ile doğrulanır. Android'de ayrıca aynı imza anahtarı eşleşmesi zorunludur.
- **Yerel ağ eşitleme:** Cihaz eşleme 6 haneli doğrulama kodu ve 256-bit anahtar ile AES-256-GCM şifreleme kullanır.
- **Depo dışı gizli anahtarlar:** İmzalama anahtarları ve yerel yapılandırma dosyaları Git deposunun dışında tutulur.

Bir güvenlik açığı fark edersen herkese açık bir issue açmak yerine GitHub Security Advisories üzerinden özel olarak bildirebilirsin.

---

## English

Ivory Personal is built to keep your data on your own device.

- **No accounts or telemetry:** Notes, drawings, PDFs, and payment records are never uploaded to any server.
- **Bundled offline fonts:** Core fonts (`DM Sans`, `Newsreader`, `Iosevka Extended`) are shipped locally as `.woff2` files.
- **Strict WebView sandbox:** The UI cannot make direct external API/data requests (`connect-src 'self' ipc: http://ipc.localhost` in `src-tauri/tauri.conf.json`). Style/font policies retain `fonts.googleapis.com` / `fonts.gstatic.com` only as fallback.
- **Verified updates:** Optional update checks and downloads run through Rust over HTTPS, only accept URLs from `https://github.com/thepelops/ivory-personal/`, and verify SHA-256 checksums before presenting a file. Android also enforces matching release keystore signatures for in-place upgrades.
- **Local network sync:** Device pairing uses a 6-digit verification code and a 256-bit key with AES-256-GCM encryption.
- **No secrets in git:** Signing keystores and local config files are kept outside the repository.

If you find a security issue, please report it privately through GitHub Security Advisories on this repository instead of opening a public issue.
