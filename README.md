<div align="center">
  <img src="public/brand/ivory-mark.svg" alt="Ivory Personal logo" width="60" height="60" />

  <h1>Ivory Personal</h1>

  <p>
    Notlar, defterler, sonsuz tuval, PDF çalışması, bağlantılar, görevler ve düzenli ödemeler için<br />
    çevrimdışı, yerel öncelikli kişisel çalışma alanı.
  </p>

  <p>
    <a href="https://github.com/thepelops/ivory-personal/releases/latest">
      <img alt="Latest Release" src="https://img.shields.io/github/v/release/thepelops/ivory-personal?style=flat-square&label=release&color=9e86d9&labelColor=18181b" />
    </a>
    <img alt="Platforms" src="https://img.shields.io/badge/platform-Android%20%7C%20Linux%20%7C%20Windows-27272a?style=flat-square&labelColor=18181b" />
    <img alt="Offline-First" src="https://img.shields.io/badge/offline--first-no%20telemetry-27272a?style=flat-square&labelColor=18181b" />
    <a href="LICENSE">
      <img alt="License GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-27272a?style=flat-square&labelColor=18181b" />
    </a>
  </p>

  <p>
    <strong><a href="#türkçe">Türkçe</a></strong> ·
    <strong><a href="#english">English</a></strong> ·
    <strong><a href="https://github.com/thepelops/ivory-personal/releases/latest">İndir / Download</a></strong> ·
    <strong><a href="SECURITY.md">Güvenlik / Security</a></strong>
  </p>
</div>

---

## Türkçe

**Ivory Personal**, günlük not alma, defter/PDF çalışma, görev takibi ve düzenli ödeme yönetimini tek bir sakin arayüzde toplar. Hesap, bulut sunucusu ve telemetri yoktur; tüm verilerin cihazında kalır.

### Özellikler

| Alan | Öne çıkanlar |
| --- | --- |
| **Notlar** | Markdown düzenleme ve okuma, `[[wikilink]]` ve `/bagla` bağlantıları, sürüm geçmişi (Zaman Tüneli), AES-256-GCM şifreli notlar ve hızlı komut paleti (`Ctrl+K`). |
| **Defterler** | **Çift Sayfa (Lay-Flat Smyth-Sewn)** dikişli kitap düzeni ve 620 ms WebGL2 sayfa çevirme; **Tek Sayfa (Wire-O)** tek parça 3D fırçalanmış çelik spiral; yazı modunda **2-parmak pinch-zoom**, anında kaybolan boş sayfa yer tutucusu ve 2 katmanlı **Yeni Defter** atölyesi. |
| **Sonsuz Tuval** | 5 kalem ucu (ince, tükenmez, dolma, kurşun, fırça), yenilenmiş nesne/kısmi silgi ve kalem ucu simgeleri, akıcı lazer işaretçi; masaüstünde **Üst / Sol / Sağ** konumlandırılabilen araç çubuğu. |
| **Bağlantılar** | **Liste** ve **Zihin Ağı** çift görünüm, canlı tür sayaçları (Not, Defter, Tuval, PDF), arama, temiz kenar lejantı ve hızlı bağ kurma/koparma. |
| **PDF Çalışma** | Doğrudan PDF içine çizim, metin, yapışkan not ve görsel işleyip dışa aktarma; yer imleri, okuma filtreleri, gömülü Pomodoro sayacı ve isteğe bağlı yüklenen hafif PDF motoru. |
| **Görevler** | Bağımsız görev kartları ve not içi kontrol listeleri, sütun içi sıralama, geri alma, mobilde yatay kaydırılabilir (`snap-x`) sütunlar ve sade ekleme kapsülü. |
| **Ödemeler** | Fatura, abonelik ve taksit takibi (tam sayı kuruş/minor unit hassasiyeti), çoklu para birimi toplamları, yerel hatırlatmalar, Türkçe `GG.AA.YYYY` tarih girişi ve `.md` / `.txt` yedek çıktısı. |
| **Yerel Wi-Fi Eşitleme** | Aynı ağdaki cihazlar arasında bulutsuz, 6 haneli doğrulama kodlu, **AES-256-GCM + HMAC-SHA256** korumalı eşitleme (replay ve hız sınırı korumalı). |
| **Odak Sesleri** | Çevrimdışı **Ortam** sesleri ve **Ritim** metronomu (lisans atıfları Ayarlar → Hakkında içinde). |
| **Mobil & Tablet Uyumu** | Evrensel **2-bar** mobil üst şerit, tablet/mobilde `[☰] [←] Başlık` breadcrumb, LIFO Android geri tuşu, tema uyumlu sistem çubukları ve dokunmatik dostu hedefler. |

### Tasarım ve Mimari

- **Mora (koyu varsayılan) ↔ Fildişi (açık)** çift tema, `Sistem` 50/50 önizleme, 9 vurgu rengi, `backdrop-filter: blur` olmadan yüksek okunabilirlik ve logo türevi **Kesik Sütun** simge/boş durum sistemi.
- **Tam çevrimdışı tipografi:** `DM Sans`, `Newsreader` ve `Ivory Iosevka` `.woff2` yazı tipleri paketle birlikte gelir; harici CDN isteği yoktur.
- **Rust çekirdeği (`crates/ivory-core`):** SQLite WAL + FTS5 arama, Türkçe anlamsal sıralama, AES-256-GCM şifreleme, LCS diff, LWW eşitleme birleştirme ve ödeme hesapları.
- **Hızlı açılış & hafif paket:** Stale-while-revalidate soğuk açılış önbelleği, küçültülmüş `pdf.worker.min.mjs` ve yalnızca dışa aktarmada yüklenen `pdf-export` (`pdf-lib`) modülü.

### İndirme ve Güncelleme

En güncel dosyalar her zaman **[Sürümler sayfasında](https://github.com/thepelops/ivory-personal/releases/latest)** yayınlanır:

| Platform | Paket | Not |
| --- | --- | --- |
| **Android (8.0+)** | `ivory-personal-<sürüm>-android.apk` | İmzalı universal APK (`arm64-v8a` + `armeabi-v7a`) |
| **Linux (Fedora / RPM)** | `ivory-personal-<sürüm>-x86_64.rpm` | `sudo dnf install ./ivory-personal-<sürüm>-x86_64.rpm` |
| **Linux (AppImage)** | `ivory-personal-<sürüm>-x86_64.AppImage` | `chmod +x` ile doğrudan çalışır |
| **Windows (x64)** | `ivory-personal-<sürüm>-setup.exe` | Kullanıcı bazlı NSIS kurulumu |

- Güncellemeleri **Ayarlar → Hakkında** bölümünden kontrol edebilirsin. Masaüstünde paketler SHA-256 ile doğrulanıp doğrudan uygulanabilir; Android'de güvenli tarayıcı indirmesi kullanılır.
- Her sürümdeki `latest.json` dosyası tüm paketlerin `sha256` özetlerini içerir.
- **LAN Eşitleme uyumluluğu:** `v1.0.1` ve sonrası zorunlu şifreleme + HMAC-SHA256 kullandığından eski `v1.0.0` ile eşleşmez; tüm cihazlarını güncel sürüme taşı.

### Gizlilik ve Güvenlik

Tüm kullanıcı verileri cihazında tutulur; telemetri veya hesap zorunluluğu yoktur. Arayüz katmanı sıkı CSP ile dış ağa kapalıdır; isteğe bağlı güncelleme kontrolü, döviz kuru ve marka simgesi istekleri yalnızca Rust katmanından HTTPS ile yürütülür. Ayrıntılar için [SECURITY.md](SECURITY.md) dosyasını incele.

### Kaynaktan Derleme

```bash
npm install
npm run dev                                             # geliştirme sunucusu
npm run build                                           # tip kontrolü + üretim derlemesi
npm run lint                                            # oxlint kontrolü
npm run test:unit                                       # birim testler
cargo test --manifest-path crates/ivory-core/Cargo.toml # Rust çekirdek testleri
cargo test --manifest-path src-tauri/Cargo.toml         # Tauri arka uç testleri
```

Paketleme betikleri (Tauri v2):

- **Linux (RPM + AppImage + KDE kullanıcı kurulum betiği):** `./scripts/build-linux-fedora.sh --appimage`
- **Windows (Linux'tan NSIS çapraz derleme):** `./scripts/build-windows-from-linux.sh`
- **Android (imzalı universal APK):** `./scripts/build-android-apk.sh`
- **Sürüm manifesti (`latest.json` + SHA-256):** `node scripts/prepare-github-release.mjs`

Değişiklik geçmişi: [CHANGELOG.md](CHANGELOG.md).

---

## English

**Ivory Personal** is an offline-first, local-first personal workspace for notes, notebooks, infinite canvas, PDF study, connections, tasks, and recurring payments. Runs on **Android**, **Linux**, and **Windows** — no accounts, no cloud, no telemetry.

### Features

| Area | Highlights |
| --- | --- |
| **Notes** | Markdown editing and reading, `[[wikilinks]]` and `/bagla`, Time Machine version diffs, AES-256-GCM encrypted notes, and fast command palette (`Ctrl+K`). |
| **Notebooks** | **Double-page (Lay-Flat Smyth-Sewn)** spread with 620 ms WebGL2 page turning; **Single-page (Wire-O)** unified 3D brushed-steel spiral; **2-finger pinch-zoom** in write mode, instant blank-page placeholder clearing, and a 2-layer creation studio. |
| **Infinite Canvas** | Five pen nibs, refined nib/eraser SVG icons, smooth laser pointer, and a desktop toolbar dockable to **Top / Left / Right**. |
| **Connections** | Dual **List** and **Graph** views with live per-type counts (Note, Notebook, Canvas, PDF), search, clean legend, and quick link/unlink controls. |
| **PDF Study** | Direct in-place annotation export into PDF bytes, bookmarks, reading filters, built-in Pomodoro timer, and on-demand lazy PDF export engine. |
| **Tasks** | Standalone task cards alongside note checklists, column reordering, undo, swipeable mobile columns, and compact quick-add bar. |
| **Payments** | Bills, subscriptions, and installments (integer minor-unit math), multi-currency totals, local reminders, and `.md` / `.txt` backup export. |
| **Local Wi-Fi Sync** | Cloudless peer-to-peer sync with 6-digit SHA-256 pairing verification, **AES-256-GCM encryption**, and **HMAC-SHA256** replay-protected authentication. |
| **Focus Audio** | Offline ambient sounds and **Ritim** metronome (attributions under Settings → About). |
| **Mobile & Tablet UX** | Universal 2-bar mobile strip, `[☰] [←] Title` breadcrumb on tablet/mobile, LIFO Android back-stack handling, and theme-matched system bars. |

### Architecture & Design

- Dual **Mora (dark default) ↔ Fildişi (light)** themes with 9 curated accents, zero `backdrop-filter: blur`, and strictly bundled offline `.woff2` fonts (`DM Sans`, `Newsreader`, `Ivory Iosevka`).
- Core heavy work (SQLite WAL + FTS5 search, AES-256-GCM crypto, LCS diff, LWW sync merge, payment math) runs in `crates/ivory-core` (Rust).
- Fast stale-while-revalidate startup, minified `pdf.worker.min.mjs`, and lazy-loaded `pdf-export` (`pdf-lib`) chunk.

### Download & Privacy

Grab the latest installers (`.apk`, `.rpm`, `.AppImage`, `-setup.exe`) and SHA-256 manifest (`latest.json`) from **[Releases](https://github.com/thepelops/ivory-personal/releases/latest)**. Check for updates under **Settings → About** (desktop verifies SHA-256 and supports direct apply; Android opens the verified browser download). Optional network helpers run exclusively through Rust over HTTPS. See [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md).

### Build from Source

```bash
npm install && npm run build && npm run lint && npm run test:unit
cargo test --manifest-path crates/ivory-core/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

Package scripts: `./scripts/build-linux-fedora.sh --appimage`, `./scripts/build-windows-from-linux.sh`, `./scripts/build-android-apk.sh`, and `node scripts/prepare-github-release.mjs`.

---

## Lisans / License

[GNU GPL-3.0](LICENSE)
