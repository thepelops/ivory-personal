# Ivory Personal

Çevrimdışı öncelikli (offline-first), yerel odaklı (local-first) kişisel not, defter, sonsuz tuval, PDF çalışma, görev (Kanban), zihin ağı ve ödeme takip uygulaması.

**Hedef Platformlar:** Android (APK — `aarch64` / `armv7`), Linux (RPM / AppImage), Windows (NSIS).  
**Lisans:** [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)

## Özellikler

- **Yerel & Güvenli Depolama:** Revision-DAG veri yapısı, IndexedDB ve masaüstü/Android dosya sistemi (SAF) desteği.
- **Sıfır Telemetri & Katı CSP:** Notlar, finansal kayıtlar ve çizimler yalnızca cihazınızda saklanır.
- **Editör & Defterler:** Zengin metin, Markdown, yan yana görünüm, gerçekçi spiral defter sayfaları.
- **Sonsuz Tuval & PDF Çalışma:** Kalem/stylus desteği, çok renkli vurgu, katmanlı çizim.
- **Zihin Ağı & Görevler (Kanban):** Notlar arası bağlantılar (`[[...]]`), otomatik görev senkronizasyonu.
- **Ödemeler & Abonelikler:** Çoklu para birimi, taksit/yineleme takibi, yıllık özet ve yerel bildirimler.
- **Uygulama İçi Güncelleyici:** `https://github.com/thepelops/ivory-personal/releases` üzerinden SHA-256 doğrulamalı güncelleme kontrolü ve indirme.
- **Yerel Wi-Fi Eşitleme (LAN Sync):** İnternetsiz cihazlar arası şifreli eşitleme.

## Kurulum & Güncelleme

En güncel derlenmiş paketler [GitHub Releases](https://github.com/thepelops/ivory-personal/releases) sayfasında yayınlanır.

- **Android:** `Ivory Personal Android.apk` dosyasını kurun. Sonraki sürümler uygulama içindeki **Ayarlar → Genel & Pencere → Güncellemeler** bölümünden SHA-256 doğrulamasıyla indirilip güncellenir.
- **Linux / Windows:** İlgili `.rpm`, `.AppImage` veya `.exe` paketini indirip kurun.

> Güvenlik ve gizlilik ilkeleri için [SECURITY.md](SECURITY.md) dosyasına bakın.

## Geliştirme

```bash
npm install
npm run dev
```

## Test ve Doğrulama

```bash
npm run lint
npm run build
npm run test:unit
```

## Derleme

```bash
# Android APK (JAVA_HOME, ANDROID_HOME, NDK_HOME gerekli)
npm run android:build

# Release manifest (latest.json + SHA-256)
npm run release:manifest

# Masaüstü
npm run desktop:build:linux
npm run desktop:build:windows
```

Android imzalama için `~/.android/ivory-personal-signing/keystore.properties` (veya `IVORY_KEYSTORE_PROPS` ortam değişkeni) yerel olarak tanımlanmalıdır (git dışındadır).

## Lisans

Bu proje [AGPL-3.0](LICENSE) lisansı ile yayınlanmıştır.
