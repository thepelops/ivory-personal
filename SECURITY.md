# Güvenlik / Security

## Türkçe

Ivory Personal, verilerini kendi cihazında tutmak için tasarlandı.

- **Hesap ve telemetri yok:** Notlar, çizimler, PDF'ler ve ödeme kayıtları hiçbir sunucuya gönderilmez.
- **Katı WebView kısıtı:** Arayüz katmanı dışarıya doğrudan API/veri isteği atamaz (`src-tauri/tauri.conf.json` içindeki `connect-src`). Yazı tipleri için yalnızca `fonts.googleapis.com` / `fonts.gstatic.com` izinli tutulur.
- **Doğrulanmış güncellemeler:** İsteğe bağlı güncelleme kontrolü ve indirmeler Rust üzerinden HTTPS ile yalnızca `https://github.com/thepelops/ivory-personal/` adresinden yapılır; dosyalar sunulmadan önce SHA-256 özeti ile doğrulanır. Android'de ayrıca aynı imza anahtarı eşleşmesi zorunludur.
- **Depo dışı gizli anahtarlar:** İmzalama anahtarları ve yerel yapılandırma dosyaları Git deposunun dışında tutulur.

Bir güvenlik açığı fark edersen herkese açık bir issue açmak yerine GitHub Security Advisories üzerinden özel olarak bildirebilirsin.

---

## English

Ivory Personal is built to keep your data on your own device.

- **No accounts or telemetry:** Notes, drawings, PDFs, and payment records are never uploaded to any server.
- **Strict WebView sandbox:** The UI cannot make direct external API/data requests (`connect-src` in `src-tauri/tauri.conf.json`). Only `fonts.googleapis.com` / `fonts.gstatic.com` are allowed for optional webfonts.
- **Verified updates:** Optional update checks and downloads run through Rust over HTTPS, only accept URLs from `https://github.com/thepelops/ivory-personal/`, and verify SHA-256 checksums before presenting a file. Android also enforces matching release keystore signatures for in-place upgrades.
- **No secrets in git:** Signing keystores and local config files are kept outside the repository.

If you find a security issue, please report it privately through GitHub Security Advisories on this repository instead of opening a public issue.
