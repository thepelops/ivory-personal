# Ivory Personal

Notlarını, defterlerini, çizim tuvalini, PDF çalışmalarını, görevlerini ve düzenli ödemelerini tek bir yerde tutan; yerel öncelikli kişisel çalışma alanı.

**Android**, **Linux** ve **Windows** üzerinde çalışır. Hesap, bulut sunucusu veya takip yoktur; tüm verilerin kendi cihazında durur.

**[Türkçe](#türkçe) · [English](#english) · [İndir / Download](https://github.com/thepelops/ivory-personal/releases/latest)**

---

## Türkçe

Not yazmak için başka, PDF okumak için başka, çizim veya abonelik takibi için başka uygulama açmak yerine; günlük çalışma düzenini tek, sakin ve çevrimdışı bir alanda toplamak için yapıldı.

### Neler Var?

- **Notlar ve Defterler:** Markdown ve okuma modunda düzenleme, anlık sürüm geçmişi, şifreli notlar ve sayfa çevirebildiğin spiral defterler.
- **Sonsuz Tuval:** Kalem ve dokunmatik için hızlı dairesel araç çubuğu, özelleştirilebilir renk yuvaları ve çizgili, noktalı ya da boş kâğıt düzenleri.
- **PDF Çalışma Alanı:** PDF üzerinde doğrudan işaretleme, vurgulama, yer imleri, okuma filtreleri ve gömülü odak sayacı (Pomodoro).
- **Görevler:** Tüm notlarındaki kontrol listelerini tek panoda gör, sütunlar arasında taşı ve tamamla.
- **Ödemeler ve Abonelikler:** Aylık faturalar, yıllık yenilemeler, taksitler, çoklu para birimi toplamları ve yerel hatırlatmalar.
- **Yerel Wi-Fi Eşitleme:** Telefon ve bilgisayar arasında bulut olmadan, aynı ağ üzerinden doğrudan veri eşitleme.
- **Odak Sesleri:** Çevrimdışı çalışan ortam sesleri ve sade metronom.

### Yakında

- **Bağlantılar (Zihin Ağı):** Not, defter, tuval ve PDF'ler arasındaki görsel bağlantılar şu an geliştirme aşamasında; sonraki sürümlerden birinde açılacak.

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
npm run dev          # yerel geliştirme sunucusu
npm run build        # tip kontrolü ve derleme
npm run test:unit    # birim testler
```

Yerel uygulama hedefleri (Tauri v2):

```bash
npm run desktop:build:linux
npm run desktop:build:windows
npm run android:build
```

---

## English

A local-first workspace that keeps notes, notebooks, an infinite canvas, PDF annotations, tasks, and recurring payments in one calm app on your own device.

Runs on **Android**, **Linux**, and **Windows**. No account, no cloud server, no tracking.

### What's Inside

- **Notes & Notebooks:** Markdown and reading-mode editing, revision history snapshots, encrypted notes, and spiral-bound notebooks you can flip through.
- **Infinite Canvas:** Stylus- and touch-friendly freehand drawing with a quick radial toolbar, customizable ink presets, and dotted, lined, or blank paper.
- **PDF Study:** Annotate PDFs directly with highlights, pen markup, bookmarks, reading filters, and a built-in focus timer (Pomodoro).
- **Tasks:** Gather checkboxes from all your notes on a single board and move them across columns.
- **Payments & Subscriptions:** Track monthly bills, yearly renewals, installments, and multi-currency totals with local reminders.
- **Local Wi-Fi Sync:** Sync notes and payment records directly between phone and computer over your local network, with no cloud in between.
- **Focus Audio:** Offline ambient soundscapes and a simple metronome.

### Coming Soon

- **Connections (Mind Graph):** Visual links across notes, notebooks, canvases, and PDFs are currently in development and will be enabled in a future release.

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
npm run dev          # local dev server
npm run build        # type-check + production build
npm run test:unit    # unit tests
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
