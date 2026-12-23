# Ivory Personal

A calm, monochrome workspace for notes, notebooks, canvases, PDFs, tasks, and recurring payments — kept entirely on your own device.

Built for **Android**, **Linux**, and **Windows**. No account, no cloud server, no tracking.

**[English](#what-it-does) · [Türkçe](#türkçe) · [Download](https://github.com/thepelops/ivory-personal/releases/latest)**

---

## What It Does

Most note apps push your writing onto someone else's server or split your work across half a dozen tools. Ivory Personal puts everything in one quiet, fast, local workspace:

- **Notes & Notebooks** — Markdown and rich-text editing with revision history snapshots, wiki-style `[[links]]`, encrypted notes, and spiral-bound notebooks you can actually flip through.
- **Infinite Canvas** — Freehand drawing built for stylus and touch, with quick radial tools, customizable ink presets, and dotted/lined/blank paper.
- **PDF Study** — Read and annotate PDFs directly with highlights, pen markup, bookmarks, reading filters, and a built-in focus timer.
- **Mind Graph & Tasks** — See how your notes connect as an interactive graph, and track checkboxes from all your notes in a single Kanban board.
- **Payments & Subscriptions** — Keep track of monthly bills, yearly renewals, installments, and multi-currency totals in one place with local due-date reminders.
- **Local Wi-Fi Sync** — Sync notes and payment records directly between your phone and computer over your home network, with no cloud in the middle.
- **Focus Audio** — Built-in ambient soundscapes and a minimal metronome that work offline.

## Download

Grab the latest build from the [Releases page](https://github.com/thepelops/ivory-personal/releases/latest):

- **Android (8.0+):** `ivory-personal-*-android.apk` (universal `arm64` / `armv7`, signed)
- **Linux:** `ivory-personal-*-x86_64.rpm`
- **Windows:** `ivory-personal-*-setup.exe`

Installed copies can check for updates from **Settings → General & Window → Updates**. Downloads come only from this repository's GitHub Releases and are verified with SHA-256 before installation.

## Privacy

Your notes, drawings, PDFs, and payment records stay on your device. There is no telemetry, no analytics, and no remote account. The few optional network features (update checks, exchange rates, and site icons) run outside the WebView in Rust and can be turned off. Details are in [SECURITY.md](SECURITY.md).

## Building from Source

```bash
npm install
npm run dev          # local dev server
npm run build        # type-check + production frontend build
npm run test:unit    # domain unit tests
```

For native targets (Tauri v2):

```bash
npm run desktop:build:linux
npm run desktop:build:windows
npm run android:build
```

---

## Türkçe

Notlarını, defterlerini, çizim tuvalini, PDF notlarını, görevlerini ve düzenli ödemelerini tek bir yerde tutan; sade, koyu ve tamamen cihazında çalışan bir çalışma alanı.

**Android**, **Linux** ve **Windows** için hazır. Hesap yok, bulut sunucusu yok, takip yok.

### İçinde Neler Var?

- **Notlar ve Defterler:** Markdown ve zengin metin editörü, anlık kopya geçmişi, `[[bağlantılar]]`, şifreli notlar ve sayfa çevirebildiğin spiral defterler.
- **Sonsuz Tuval:** Kalem ve dokunmatik için hızlı radyal araç çubuğu, özelleştirilebilir renk yuvaları ve çizgili/noktalı/boş kâğıt seçenekleri.
- **PDF Çalışma:** PDF'lerin üzerinde doğrudan kalemle işaretleme, yer imleri, göz yormayan okuma filtreleri ve odak sayacı.
- **Zihin Ağı ve Görevler:** Notların arasındaki bağlantıları etkileşimli grafikte gör, tüm notlardaki kontrol listelerini tek bir Kanban panosunda takip et.
- **Ödemeler ve Abonelikler:** Aylık faturalar, yıllık yenilemeler, taksitler ve çoklu para birimi takibi — yerel hatırlatmalarla.
- **Yerel Wi-Fi Eşitleme:** Telefonun ve bilgisayarın arasındaki verileri bulut olmadan, doğrudan aynı ağ üzerinden eşitle.
- **Odak Sesleri:** Çevrimdışı çalışan ortam sesleri ve sade metronom.

### İndirme ve Güncelleme

En güncel dosyaları [Releases sayfasından](https://github.com/thepelops/ivory-personal/releases/latest) indirebilirsin:

- **Android (8.0+):** `ivory-personal-*-android.apk` (`arm64` / `armv7`, imzalı)
- **Linux:** `ivory-personal-*-x86_64.rpm`
- **Windows:** `ivory-personal-*-setup.exe`

Uygulama kuruluysa yeni sürümleri **Ayarlar → Genel & Pencere → Güncellemeler** bölümünden kontrol edebilirsin. İndirilen dosyalar kurulmadan önce SHA-256 ile doğrulanır.

### Gizlilik

Tüm verilerin kendi cihazında kalır; telemetri, reklam veya zorunlu hesap yoktur. İsteğe bağlı ağ özellikleri (güncelleme kontrolü, döviz kurları, site simgeleri) WebView dışından Rust katmanında çalışır ve kapatılabilir. Ayrıntılar için [SECURITY.md](SECURITY.md) dosyasına bakabilirsin.

### Kaynaktan Derleme

```bash
npm install
npm run dev
npm run build
npm run test:unit
npm run android:build
```

---

## License / Lisans

Licensed under [GNU AGPL-3.0](LICENSE).
