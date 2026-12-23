# Güvenlik Politikası / Security Policy

`Ivory Personal`, çevrimdışı öncelikli (offline-first) ve yerel odaklı (local-first) bir kişisel çalışma alanıdır.

## Gizlilik ve Güvenlik İlkeleri

- **Sıfır telemetri / Sıfır bulut hesabı:** Uygulama kullanıcı verilerini hiçbir sunucuya göndermez.
- **Katı CSP:** WebView içinden dış ağa doğrudan `fetch()` veya uzak görsel yüklemesi yapılmaz (`src-tauri/tauri.conf.json`).
- **Ağ işlemleri yalnızca Rust katmanında:** İsteğe bağlı döviz kuru, site simgesi ve sürüm güncelleme kontrolleri yalnızca Tauri Rust komutları üzerinden HTTPS ile yapılır ve Ayarlar'dan kapatılabilir.
- **İmzalı ve doğrulanmış güncellemeler:**
  - Tüm güncelleme paketleri yalnızca `https://github.com/thepelops/ivory-personal/` adresinden indirilir.
  - Her paket kurulumdan önce **SHA-256** özeti ile doğrulanır; uyuşmazlık durumunda dosya reddedilir.
  - Android tarafında ayrıca işletim sisteminin release keystore imza eşleşmesi zorunludur.
- **Yerel anahtarlar:** İmzalama anahtarları (`*.keystore`, `keystore.properties`, `*.jks`) hiçbir zaman depoya gönderilmez.

## Güvenlik Açığı Bildirimi

Bir güvenlik açığı tespit ederseniz lütfen herkese açık Issue açmak yerine GitHub **Private Vulnerability Reporting** üzerinden veya doğrudan depo yöneticisine (`@thepelops`) özel olarak bildirin:

- Depo: `https://github.com/thepelops/ivory-personal`

---

## English Summary

`Ivory Personal` is an offline-first, local-first personal workspace with zero telemetry and strict CSP. Optional update checks run strictly through the Rust backend, restrict downloads to `https://github.com/thepelops/ivory-personal/`, verify SHA-256 checksums before exposing downloaded binaries, and rely on Android APK keystore signature matching for in-place upgrades. Signing keys (`*.keystore`, `keystore.properties`) are strictly gitignored. Please report vulnerabilities privately via GitHub Security Advisories on `thepelops/ivory-personal`.
