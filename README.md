# Ivory Personal

Notlar, defterler, sonsuz tuval, PDF çalışması, görevler ve düzenli ödemeler için çevrimdışı, yerel öncelikli çalışma alanı.

**Android**, **Linux** ve **Windows** üzerinde çalışır. Hesap, bulut sunucusu ve takip yoktur; verilerin cihazında kalır.

**[Türkçe](#türkçe) · [English](#english) · [İndir / Download](https://github.com/thepelops/ivory-personal/releases/latest)**

---

## Türkçe

### Özellikler

- **Notlar ve Defterler:** Markdown ve okuma modu, sürüm geçmişi (Zaman Tüneli), şifreli notlar ve sayfa çevirme animasyonlu spiral/ciltli defterler.
- **Sonsuz Tuval:** 5 kalem ucu (ince, tükenmez, dolma, kurşun, fırça), nesne ve kısmi silgi, akıcı lazer işaretçi ve taşınabilir dairesel araç çubuğu.
- **PDF Çalışma Alanı:** Doğrudan PDF üzerine işaretleme ve kaydetme, yer imleri, okuma filtreleri ve gömülü Pomodoro sayacı.
- **Görevler:** Bağımsız görev kartları ve not içi kontrol listeleri; arama, filtre, sütun içi sürükle-bırak sıralama ve geri alma.
- **Ödemeler:** Fatura, abonelik ve taksit takibi, çoklu para birimi toplamları, yerel hatırlatmalar ve `.md` / `.txt` yedek çıktısı.
- **Yerel Wi-Fi Eşitleme:** Aynı ağdaki cihazlar arasında bulutsuz eşitleme.
- **Odak Sesleri:** Çevrimdışı ortam sesleri ve metronom.

### Tasarım

- **Mora (koyu) ↔ Fildişi (açık)** çift tema ve 9 bağımsız vurgu rengi.
- Küçük telefondan 2K monitöre kadar uyarlanan ölçekleme, isteğe bağlı hareket azaltma (`prefers-reduced-motion`) desteği.
- İndirme/kurulum ve ağır işlemler (arama indeksi, şifreleme, diff, ödeme hesapları) Rust çekirdeğinde (`crates/ivory-core`) çalışır.

### Yakında

- **Bağlantılar (Zihin Ağı):** Geliştirme aşamasında, şimdilik özellik bayrağı arkasında tutuluyor.

### İndirme

Güncel dosyalar [Sürümler sayfasında](https://github.com/thepelops/ivory-personal/releases/latest):

- **Android (8.0+):** `ivory-personal-*-android.apk`
- **Linux:** `ivory-personal-*-x86_64.rpm` veya `ivory-personal-*-x86_64.AppImage`
- **Windows:** `ivory-personal-*-setup.exe`

Güncellemeleri uygulama içindeki **Ayarlar → Genel** bölümünden kontrol edebilirsin.

### Gizlilik ve Güvenlik

Tüm veriler cihazda saklanır; telemetri veya hesap zorunluluğu yoktur. Güncelleme kontrolü, döviz kurları ve marka simgeleri isteğe bağlıdır ve Rust katmanından çalışır. Ayrıntılar: [SECURITY.md](SECURITY.md).

### Kaynaktan Derleme

```bash
npm install
npm run dev                                             # geliştirme sunucusu
npm run build                                           # tip kontrolü + derleme
npm run test:unit                                       # birim testler
cargo test --manifest-path crates/ivory-core/Cargo.toml # Rust çekirdek testleri
```

Paketleme (Tauri v2): `npm run desktop:build:linux`, `npm run desktop:build:windows`, `npm run android:build`.

---

## English

A local-first personal workspace for notes, notebooks, infinite canvas, PDF annotation, tasks, and recurring payments.

Runs on **Android**, **Linux**, and **Windows**. No accounts, no cloud, no tracking.

### Features

- **Notes & Notebooks:** Markdown editing, Time Machine diffs, encrypted notes, and spiral/bound notebooks with page-turn animations.
- **Infinite Canvas:** Five pens, object and partial eraser, smooth laser pointer, and a draggable radial toolbar.
- **PDF Study:** Direct in-place PDF annotation export, bookmarks, reading filters, and built-in Pomodoro timer.
- **Tasks:** Standalone task cards alongside note checklists, with search, filters, column reordering, and undo.
- **Payments:** Bills, subscriptions, installments, multi-currency totals, local reminders, and `.md` / `.txt` backup export.
- **Local Wi-Fi Sync:** Direct peer-to-peer sync over your local network.
- **Focus Audio:** Offline ambient sounds and metronome.

Core heavy work (SQLite FTS5 search, AES-256-GCM crypto, LCS diff, sync merge, and payment math) runs in `crates/ivory-core` (Rust). Visual **Connections (Mind Graph)** is behind a feature flag while in development.

### Download & Privacy

Grab builds from [Releases](https://github.com/thepelops/ivory-personal/releases/latest) (`.apk`, `.rpm`, `.AppImage`, `-setup.exe`). Check for updates under **Settings → General**. All user data stays local; optional network helpers run through Rust. See [SECURITY.md](SECURITY.md).

### Build

```bash
npm install && npm run build && npm run test:unit
cargo test --manifest-path crates/ivory-core/Cargo.toml
```

---

## Lisans / License

[GNU GPL-3.0](LICENSE)
