# Ivory Personal

Notlar, defterler, sonsuz tuval, PDF çalışması, bağlantılar, görevler ve düzenli ödemeler için çevrimdışı, yerel öncelikli çalışma alanı.

**Android**, **Linux** ve **Windows** üzerinde çalışır. Hesap, bulut sunucusu ve telemetri yoktur; verilerin cihazında kalır.

**[Türkçe](#türkçe) · [English](#english) · [İndir / Download](https://github.com/thepelops/ivory-personal/releases/latest)**

---

## Türkçe

### Özellikler

- **Notlar:** Markdown düzenleme ve okuma modu, `[[wikilink]]` ve `/bagla` komutları, sürüm geçmişi (Zaman Tüneli) ve şifreli notlar (AES-256-GCM).
- **Defterler:**
  - **Çift Sayfa (`Lay-Flat Smyth-Sewn`):** Gerçek düz yatan kitap düzeni, iplik dikişli orta sırt, ince keten yan kapaklar, 620 ms yatay WebGL2 sayfa çevirme.
  - **Tek Sayfa (Wire-O):** Boşta ve çevirme sırasında **tek** WebGL2 3D fırçalanmış çelik spiral tel, delik içinden geçen fiziksel 3D yaprak ve kâğıt üstü tel gölgesi.
  - **Yeni Defter Atölyesi:** Canlı SVG önizlemeli, kâğıt rengi ve kapak seçicili editoryal oluşturma penceresi.
- **Sonsuz Tuval:** 5 kalem ucu (ince, tükenmez, dolma, kurşun, fırça), nesne ve kısmi silgi, akıcı lazer işaretçi ve masaüstünde **Üst / Sol / Sağ** konumlandırılabilen araç çubuğu.
- **Bağlantılar (Zihin Ağı):** **Liste** ve **Zihin Ağı** çift modlu görünüm; canlı tür adet rozetleri (Not, Defter, Tuval, PDF), arama, kenar türü lejantı ve hızlı bağ kurma/koparma.
- **PDF Çalışma Alanı:** Doğrudan ham PDF üzerine çizim/metin/yapışkan not/görsel kaydetme, yer imleri, okuma filtreleri ve gömülü Pomodoro sayacı.
- **Görevler:** Bağımsız görev kartları ve not içi kontrol listeleri; arama, filtre, sütun içi sürükle-bırak sıralama ve geri alma.
- **Ödemeler:** Fatura, abonelik ve taksit takibi, çoklu para birimi toplamları, yerel hatırlatmalar ve `.md` / `.txt` yedek çıktısı.
- **Yerel Wi-Fi Eşitleme:** Aynı ağdaki cihazlar arasında 6 haneli doğrulama kodlu, şifreli, bulutsuz eşitleme.
- **Odak Sesleri:** Çevrimdışı ortam sesleri ve metronom.

### Tasarım ve Mimari

- **Mora (koyu) ↔ Fildişi (açık)** çift tema, `Sistem` 50/50 bölünmüş önizleme ve 9 bağımsız vurgu rengi.
- **Tam çevrimdışı tipografi:** `DM Sans`, `Newsreader` ve `Iosevka Extended` `.woff2` dosyaları uygulamayla birlikte gelir.
- Küçük telefondan geniş masaüstü ekranlara kadar akışkan yerleşim (`prefers-reduced-motion` desteğiyle).
- Ağır işlemler (SQLite WAL + FTS5 arama, AES-256-GCM şifreleme, LCS diff, LWW eşitleme ve ödeme hesapları) Rust çekirdeğinde (`crates/ivory-core`) çalışır.

### İndirme

Güncel dosyalar [Sürümler sayfasında](https://github.com/thepelops/ivory-personal/releases/latest):

- **Android (8.0+):** `ivory-personal-1.0.0-android.apk` (universal `arm64` + `armv7`)
- **Linux:** `ivory-personal-1.0.0-x86_64.rpm` veya `ivory-personal-1.0.0-x86_64.AppImage`
- **Windows:** `ivory-personal-1.0.0-setup.exe`

Güncellemeleri uygulama içindeki **Ayarlar → Hakkında** bölümünden kontrol edebilirsin.

### Gizlilik ve Güvenlik

Tüm veriler cihazda saklanır; telemetri veya hesap zorunluluğu yoktur. Güncelleme kontrolü, döviz kurları ve marka simgeleri isteğe bağlıdır ve Rust katmanından HTTPS ile çalışır. Ayrıntılar: [SECURITY.md](SECURITY.md).

### Kaynaktan Derleme

```bash
npm install
npm run dev                                             # geliştirme sunucusu
npm run build                                           # tip kontrolü + derleme
npm run lint                                            # oxlint kontrolü
npm run test:unit                                       # birim testler
cargo test --manifest-path crates/ivory-core/Cargo.toml # Rust çekirdek testleri
cargo test --manifest-path src-tauri/Cargo.toml         # Tauri backend testleri
```

Paketleme (Tauri v2):

- Linux (RPM + AppImage + yerel kullanıcı kurulumu): `./scripts/build-linux-fedora.sh --appimage`
- Windows (Linux'tan NSIS çapraz derleme): `./scripts/build-windows-from-linux.sh`
- Android (imzalı universal APK): `./scripts/build-android-apk.sh`

---

## English

A local-first personal workspace for notes, notebooks, infinite canvas, PDF annotation, connections, tasks, and recurring payments.

Runs on **Android**, **Linux**, and **Windows**. No accounts, no cloud, no tracking.

### Features

- **Notes:** Markdown editing and reading mode, `[[wikilinks]]` and `/bagla` linking, Time Machine version diffs, and AES-256-GCM encrypted notes.
- **Notebooks:**
  - **Double-page (`Lay-Flat Smyth-Sewn`):** Flat editorial book spread with stitched center thread, slim linen outer covers, and 620 ms horizontal WebGL2 page turning.
  - **Single-page (Wire-O):** A single unified WebGL2 3D brushed-steel spiral wire across idle and turn states, with physical ring pass-through and cast shadow.
  - **New Notebook Studio:** Editorial creation dialog with live SVG previews, paper tone, and cover controls.
- **Infinite Canvas:** Five pen nibs, object and partial eraser, smooth laser pointer, and a desktop toolbar dockable to **Top / Left / Right**.
- **Connections (Mind Network):** Dual **List** and **Graph** views with live per-type counts (Note, Notebook, Canvas, PDF), search, edge legend, and quick link/unlink controls.
- **PDF Study:** Direct in-place annotation export into PDF bytes, bookmarks, reading filters, and built-in Pomodoro timer.
- **Tasks:** Standalone task cards alongside note checklists, with search, filters, column reordering, and undo.
- **Payments:** Bills, subscriptions, installments, multi-currency totals, local reminders, and `.md` / `.txt` backup export.
- **Local Wi-Fi Sync:** Encrypted peer-to-peer sync over your local network with 6-digit pairing verification.
- **Focus Audio:** Offline ambient sounds and metronome.

Bundled offline fonts (`DM Sans`, `Newsreader`, `Iosevka Extended`). Core heavy work (SQLite WAL + FTS5 search, AES-256-GCM crypto, LCS diff, LWW sync merge, and payment math) runs in `crates/ivory-core` (Rust).

### Download & Privacy

Grab builds from [Releases](https://github.com/thepelops/ivory-personal/releases/latest) (`.apk`, `.rpm`, `.AppImage`, `-setup.exe`). Check for updates under **Settings → About**. All user data stays local; optional network helpers run through Rust. See [SECURITY.md](SECURITY.md).

### Build

```bash
npm install && npm run build && npm run lint && npm run test:unit
cargo test --manifest-path crates/ivory-core/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## Lisans / License

[GNU GPL-3.0](LICENSE)
