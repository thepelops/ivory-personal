# Ivory Personal

Notlarını, defterlerini, çizim tuvalini, PDF çalışmalarını, görevlerini ve düzenli ödemelerini tek bir yerde tutan; **Rust çekirdekli**, yerel öncelikli kişisel çalışma alanı.

**Android**, **Linux** ve **Windows** üzerinde çalışır. Hesap, bulut sunucusu veya takip yoktur; tüm verilerin kendi cihazında durur.

**[Türkçe](#türkçe) · [English](#english) · [İndir / Download](https://github.com/thepelops/ivory-personal/releases/latest)**

---

## Türkçe

Not yazmak için başka, PDF okumak için başka, çizim veya abonelik takibi için başka uygulama açmak yerine; günlük çalışma düzenini tek, sakin ve çevrimdışı bir alanda toplamak için yapıldı.

### Neler Var?

- **Notlar ve Defterler:** Markdown ve okuma modunda düzenleme, Zaman Tüneli sürüm farkları, şifreli notlar ve sayfa çevirebildiğin spiral defterler.
- **Sonsuz Tuval:** Kalem ve dokunmatik için hızlı dairesel araç çubuğu (düşük gecikmeli sürükleme ve özelleştirilebilir renk yuvaları), çizgili, noktalı ya da boş kâğıt düzenleri.
- **PDF Çalışma Alanı:** PDF üzerinde doğrudan işaretleme, vurgulama, yer imleri, okuma filtreleri ve gömülü odak sayacı (Pomodoro).
- **Görevler:** Tüm notlarındaki kontrol listelerini tek panoda gör, masaüstü ve mobilde sütunlar arasında sürükleyip taşı ve tamamla.
- **Ödemeler ve Abonelikler:** Aylık faturalar, yıllık yenilemeler, taksitler, çoklu para birimi toplamları ve yerel hatırlatmalar.
- **Yerel Wi-Fi Eşitleme:** Telefon ve bilgisayar arasında bulut olmadan, aynı ağ üzerinden doğrudan veri eşitleme.
- **Odak Sesleri:** Çevrimdışı çalışan ortam sesleri ve sade metronom.

### Görsel Kimlik & Tema

- **Obsidian (koyu) ↔ Warm Parchment (açık)** çift tema sistemi ve tek kaynak değişken altyapısı (`src/personal/theme-tokens.css`).
- Temadan bağımsız seçilebilen **9 koyu vurgu rengi preset'i** (Lavanta, Kızıl, Terracotta, Ochre, Orman, Petrol, Kobalt, Mürdüm, Arduvaz).
- Tek kaynak SVG'den üretilen **"Kesik Sütun `i` Monogramı"** ikonu (Web, masaüstü PNG/`.ico`/`.icns`, iOS ve Android adaptive + monochrome + yuvarlak ikon).
- Genel arayüz animasyonlarının kapatıldığı sade performans modu; yalnızca PDF/Defter/Tuval yüzen hızlı araç çubuğu ve yükleme göstergeleri animasyonludur.

### Bağımsız Rust Çekirdeği (`crates/ivory-core`)

Platformdan bağımsız çalışan ortak Rust kütüphanesi, ağır işlemleri arayüz iş parçacığından alıp arka plan thread'lerinde çalıştırır:

- **Arama & İndeks (`store.rs`, `search.rs`):** SQLite WAL + FTS5 tabanlı yerel arama, Türkçe karakter katlama, hafif ek kökleyici ve eş anlamlı genişletme. Kilitli notların düz metin içeriği SQLite'a yazılmaz; çöpteki notlar indekslenmez.
- **Kriptografi (`crypto.rs`):** Web Crypto ile byte-uyumlu PBKDF2-HMAC-SHA256 (100.000 tur) + AES-256-GCM şifreleme/çözme ve toplu işlem desteği.
- **Zaman Tüneli Diff (`diff.rs`):** Düz bellek tablolu LCS satır karşılaştırma motoru.
- **LAN Sync Birleştirme (`sync.rs`):** Silme tombstone'larını koruyan LWW birleştirme ve path-traversal korumalı SHA-256 logo doğrulama.
- **Ödeme Motoru (`payments.rs`):** Sıfır dış crate bağımlılığıyla Gregoryen tarih/yenileme hesapları, kur çevrimi, aylık yük, cari ay ilerlemesi, yıllık özet ve aciliyet sıralaması.

### Yakında

- **Bağlantılar (Zihin Ağı):** Not, defter, tuval ve PDF'ler arasındaki görsel bağlantılar şu an geliştirme aşamasında; özellik bayrağı arkasında tutuluyor ve sonraki sürümlerde açılacak.

### İndirme ve Güncelleme

Güncel kurulum dosyalarını [Sürümler (Releases) sayfasından](https://github.com/thepelops/ivory-personal/releases/latest) indirebilirsin:

- **Android (8.0+):** `ivory-personal-*-android.apk` (`arm64` / `armv7`, imzalı)
- **Linux:** `ivory-personal-*-x86_64.rpm` veya `ivory-personal-*-x86_64.AppImage`
- **Windows:** `ivory-personal-*-setup.exe`

Kurulu kopyalarda yeni sürümler **Ayarlar → Genel & Pencere → Güncellemeler** bölümünden kontrol edilebilir. İndirilen paketler kurulmadan önce SHA-256 özeti ile doğrulanır.

### Gizlilik

Notların, çizimlerin, PDF dosyaların ve ödeme kayıtların yalnızca cihazında saklanır. Telemetri, analitik veya zorunlu hesap yoktur. İsteğe bağlı ağ özellikleri (güncelleme kontrolü, döviz kurları ve site simgeleri) WebView dışında Rust katmanında çalışır ve kapatılabilir. Ayrıntılar [SECURITY.md](SECURITY.md) dosyasındadır.

### Kaynaktan Derleme

```bash
npm install
npm run dev                                               # yerel geliştirme sunucusu
npm run build                                             # tip kontrolü ve derleme
npm run test:unit                                         # TypeScript birim testleri
cargo test --manifest-path crates/ivory-core/Cargo.toml   # Rust çekirdek testleri
```

Yerel uygulama hedefleri (Tauri v2):

```bash
npm run desktop:build:linux
npm run desktop:build:windows
npm run android:build
```

---

## English

A local-first personal workspace powered by a **Rust core**, keeping notes, notebooks, an infinite canvas, PDF annotations, tasks, and recurring payments in one calm app on your own device.

Runs on **Android**, **Linux**, and **Windows**. No account, no cloud server, no tracking.

### What's Inside

- **Notes & Notebooks:** Markdown and reading-mode editing, Time Machine diffs, encrypted notes, and spiral-bound notebooks you can flip through.
- **Infinite Canvas:** Stylus- and touch-friendly freehand drawing with a low-latency draggable radial toolbar, customizable ink presets, and dotted, lined, or blank paper.
- **PDF Study:** Annotate PDFs directly with highlights, pen markup, bookmarks, reading filters, and a built-in focus timer (Pomodoro).
- **Tasks:** Gather checkboxes from all your notes on a single board and drag them across columns on desktop and mobile.
- **Payments & Subscriptions:** Track monthly bills, yearly renewals, installments, and multi-currency totals with local reminders.
- **Local Wi-Fi Sync:** Sync notes and payment records directly between phone and computer over your local network, with no cloud in between.
- **Focus Audio:** Offline ambient soundscapes and a simple metronome.

### Visual System & Identity

- **Obsidian (dark) ↔ Warm Parchment (light)** dual theme powered by single-source tokens (`src/personal/theme-tokens.css`).
- **9 independent accent presets** (Lavender, Crimson, Terracotta, Ochre, Forest, Teal, Cobalt, Plum, Slate).
- Single-source SVG **"Cut-Column `i` Monogram"** brand icon across Web, Desktop (PNG/`.ico`/`.icns`), iOS, and Android (adaptive + monochrome + round).
- Performance-focused UI: heavy `backdrop-filter: blur` layers removed and global UI animations disabled (only the floating radial toolbar and loading spinners remain animated).

### Shared Rust Core (`crates/ivory-core`)

A Tauri-independent Rust library running heavy workloads off the WebView main thread:

- **Search & Index (`store.rs`, `search.rs`):** SQLite WAL + FTS5 local index with Turkish diacritic folding, light stemming, and offline synonym expansion. Locked note contents are never indexed in plaintext.
- **Cryptography (`crypto.rs`):** PBKDF2-HMAC-SHA256 (100k rounds) + AES-256-GCM encryption/decryption, byte-compatible with Web Crypto.
- **Time Machine Diff (`diff.rs`):** Flat-buffer LCS line diff engine.
- **LAN Sync Merge (`sync.rs`):** Tombstone-aware LWW record merging and SHA-256 logo asset verification with path-traversal protection.
- **Payments Engine (`payments.rs`):** Zero-dependency Gregorian date/recurrence engine, FX conversion, monthly burden, current-month cycle progress, yearly summary, and urgency sorting.

### Coming Soon

- **Connections (Mind Graph):** Visual links across notes, notebooks, canvases, and PDFs are behind a feature flag while in development and will be enabled in a future release.

### Download & Updates

Grab the latest build from the [Releases page](https://github.com/thepelops/ivory-personal/releases/latest):

- **Android (8.0+):** `ivory-personal-*-android.apk` (universal `arm64` / `armv7`, signed)
- **Linux:** `ivory-personal-*-x86_64.rpm` or `ivory-personal-*-x86_64.AppImage`
- **Windows:** `ivory-personal-*-setup.exe`

Installed copies can check for updates under **Settings → General & Window → Updates**. Downloaded files are verified with SHA-256 before installation.

### Privacy

Your notes, drawings, PDFs, and payment records stay on your device. There is no telemetry, no analytics, and no account requirement. Optional network features (update checks, exchange rates, and site icons) run in Rust outside the WebView and can be turned off. See [SECURITY.md](SECURITY.md) for details.

### Building from Source

```bash
npm install
npm run dev                                               # local dev server
npm run build                                             # type-check + production build
npm run test:unit                                         # TypeScript unit tests
cargo test --manifest-path crates/ivory-core/Cargo.toml   # Rust core tests
```

Native targets (Tauri v2):

```bash
npm run desktop:build:linux
npm run desktop:build:windows
npm run android:build
```

---

## Lisans / License

[GNU AGPL-3.0](LICENSE)
