# Security / Güvenlik

Ivory Personal is built to keep your data on your own device.

- **No accounts or telemetry:** Notes, drawings, PDFs, and payment records are never uploaded anywhere.
- **Strict WebView sandbox:** The UI cannot make direct external requests (`connect-src` in `src-tauri/tauri.conf.json`).
- **Verified updates:** Optional update checks and downloads run through Rust over HTTPS, only accept URLs from `https://github.com/thepelops/ivory-personal/`, and verify SHA-256 checksums before presenting a file. Android also enforces matching release keystore signatures for in-place upgrades.
- **No secrets in git:** Signing keystores and local config files are kept outside the repository.

If you find a security issue, please report it privately through GitHub Security Advisories on this repository instead of opening a public issue.

---

Ivory Personal verilerini kendi cihazında tutmak için tasarlandı.

- **Hesap ve telemetri yok:** Notlar, çizimler, PDF'ler ve ödeme kayıtları hiçbir sunucuya gönderilmez.
- **Katı WebView kısıtı:** Arayüz katmanı dışarıya doğrudan istek atamaz.
- **Doğrulanmış güncellemeler:** İsteğe bağlı güncelleme kontrolü ve indirmeler yalnızca `https://github.com/thepelops/ivory-personal/` adresinden Rust üzerinden yapılır ve kurulumdan önce SHA-256 ile doğrulanır. Android'de ayrıca aynı imza anahtarı eşleşmesi zorunludur.
- **Gizli anahtar yok:** İmzalama anahtarları ve yerel yapılandırmalar depo dışında tutulur.

Bir güvenlik açığı fark edersen herkese açık issue açmak yerine GitHub Security Advisories üzerinden özel olarak bildirebilirsin.
