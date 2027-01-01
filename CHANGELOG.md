# Değişiklik Günlüğü

## 1.2.1 — 1 Ocak 2027

Editör fosforlu kalem (`<mark>`) satır geçişi ve köşeli gerçek kalem görünümü düzeltmesi, seçili metin için yüzen hızlı işlemler menüsü, Linux RPM güncelleyici & yeniden başlatma güvenilirliği, küçültülmüş ortam sesleri ve hızlı yerel derleme iyileştirmeleri (`Android versionCode: 10201`).

### Öne Çıkan Yenilikler
- **Yüzen Seçili Metin Mini Hap Widget'ı (`SelectionQuickMenu.tsx`, `selectionQuickMenuHelpers.ts`, `NoteEditor.tsx`):** Görsel editörde metin seçildiğinde otomatik açılan, **`~260px × 38px`** boyutunda, tam oval (`border-radius: 999px`) ve uygulamanın kendi `var(--bg-elevated)` / `var(--border-strong)` (açık modda `var(--bg-card)`) rengini kullanan kompakt yüzen widget eklendi.
  - Doğrudan hapta: **5 yuvarlak fosforlu kalem rengi** (aktif renge tekrar basınca kaldırır), **`[[ ]]` Bağla**, **`+ Görev`** (Kanban `TaskRecord`, `Ctrl+Z` destekli) ve **`Kopyala`** (tik onaylı).
  - **`•••` Diğer** menüsünde: *Yeni nota çıkar* (`[[Başlık]]` olarak bağlar), *Kalın*, *İtalik*, *Satır içi kod*, *Bağlantı ekle*, *Vurguyu kaldır* ve *Biçimi temizle*.
  - Üst araç çubuğuna çarpmamak için otomatik **alta döner**; dokunmatik/mobilde (`pointer: coarse`) Android'in yerel menüsüyle çakışmamak için seçimin altında açılır ve `onMouseDown` ile seçimi kaybetmez.

### Düzeltmeler
- **Mobil Görevler Sekme Şeridi & Boş Durum Yüksekliği (`TasksKanban.tsx`):** Dar mobil ekranlarda Arama/Filtre butonu başlık satırına taşınarak `Bekleyen` / `Sürüyor` / `Tamamlandı` sekmelerine tüm ekran genişliği (`flex-auto`, `min-h-[42px]`, `12px`) verildi (kırpılmasız); boş sütun ve boş kart yüksekliği `clamp(380px, 54dvh, 540px)` / `min-h-[260px]` değerine çıkarılarak telefon ekranının altındaki boşluk dengelendi.
- **Fosforlu Kalem & Kod Satır Çıkışı (`NoteEditor.tsx`):** `handleVisualBeforeInput` içinde `insertParagraph` (`Enter`) ve `insertLineBreak` (`Shift+Enter`) olayları yakalanarak vurgu/kod kapatıldığında (veya vurgu sonundayken `Enter`'a basıldığında) yeni satırın `<mark>`/`<code>` dışında tertemiz düz blok olarak açılması sağlandı; `handleVisualPaste` pending exit/open durumunu korur ve `unwrapEmptyInlineTags` tarayıcı/Android IME kaynaklı hayalet boş `<mark><br></mark>` kalıntılarını otomatik temizler.
- **Köşeli Gerçek Fosforlu Kalem Görünümü (`inlineFormat.ts`, `studio.css`, `personal.css`):** Eğik gradient solma ve `2px` yuvarlatma kaldırılarak keskin köşeli (`border-radius: 0`), düz şerit (`background-color: var(--_hl)`, `background-image: none`, `padding: 0 2px`, `box-decoration-break: clone`) stiline geçildi. `personal.css` içinde 5 semantik rengi `--accent-warm` ile ezen iki eski `!important` kuralı kaldırıldı.
- **Linux RPM Güncelleyici & Yeniden Başlatma (`src-tauri/src/lib.rs`):** Fedora 45 (`dnf5`) üzerinde paket kurulu değilken `dnf -y upgrade <rpm>` çağrısının sessizce `EXIT=0` ("Yapılacak bir şey yok.") dönüp indirilen RPM'i silmesi düzeltildi: kurulumdan önce `rpm -q ivory-personal` ile `dnf -y install` / `dnf -y upgrade` seçilir ve kurulum sonrası kurulu sürüm ile `/usr/bin/ivory-personal` doğrulanmadan paket dosyası silinmez. Yeniden başlatma `systemd-run --user --collect --quiet --no-block` (fallback: `setsid -f`) ile ayrı cgroup'a alındı ve yardımcı betik `IVORY_RELAUNCH_PID` kapanana kadar bekleyerek `tauri_plugin_single_instance` yarışını ve `KillMode=control-group` sonlandırmasını engeller (AppImage ortam değişkenleri shell içinde `unset` edilir).

### İyileştirmeler
- **Daha Hafif Paket & Hızlı Derleme:** Ortam sesleri 30 sn kusursuz döngü / 80 kbps MP3 olarak küçültüldü (`public/audio/*`), kullanılmayan PDF.js WASM fallback dosyaları (`copy-pdfjs-assets.mjs`) paket dışı bırakıldı; `release-fast` Cargo profili, `lld` bağlayıcı (`src-tauri/.cargo/config.toml`), `./scripts/build-linux-fedora.sh --fast` ve `./scripts/build-android-apk.sh` (`arm64` varsayılan, `--universal` / `--split-per-abi`) eklendi.

## 1.2.0 — 1 Ocak 2027

Birleşik `Ctrl+Z` geri al/yinele altyapısı, bas-çek editör biçimlendirme, İkinci Beyin `.md`/`.txt`/klasör köprüsü, hızlandırılmış Bağlantılar grafı, şifreli `.ivorynote` dışa aktarımı ve PDF-tarzı 5 renkli saydam fosforlu kalem (`Android versionCode: 10200`).

### Öne Çıkan Yenilikler
- **Birleşik `Ctrl+Z` & Bas-Çek Editör Araçları:** Özel `EditorHistory` (`500 ms` birleştirme, `120` adım) ve async-güvenli uygulama geneli `UndoManager` (`50` adım: çöpe taşıma, klasöre taşıma, sabitleme, yeniden adlandırma, görev & ödeme işlemleri). Görsel ve Markdown modunda `Fosforlu Vurgu`, `Satır İçi Kod` ve `Bağlantı` (`Ctrl+K` odak duyarlı: editörde bağlantı balonu, dışarıda Komut Paleti) gerçek bas-çek (toggle) çalışır; React 19 native `beforeinput` düzeltmesiyle ZWSP-siz `<mark>`/`<code>` geçişi sağlandı.
- **İkinci Beyin `.md` / `.txt` / Klasör Köprüsü (`markdownBridge.ts`):** Alt klasör hiyerarşisini ve YAML frontmatter metadata'sını (`title`, `tags`, `aliases`, `ivory-font`, `ivory-font-size`, `ivory-accent`, `ivory-encrypted`, `ivory-created`, `ivory-updated`) tam uyumlulukla içe/dışa aktarır; `validatePayload` içinde `fontSize` (10–36), `aliases` ve `sourcePath` doğrulaması eklendi. Aynı seçimdeki göreceli yerel görseller içerik adresli `assets/` deposuna kaydedilir; `ivory-encrypted: true` notlar gövde taranmadan kilitli olarak alınır.
- **Bağlantılar / Zihin Ağı İyileştirmeleri (`graphEngine.ts`, `MindNetworkView.tsx`, `LinksDialog.tsx`):** `[[hedef|alias#başlık^block]]` temiz çözümlemesi, fenced/inline kod bloğu koruması, Türkçe `.toLocaleLowerCase('tr')` case-fold birleştirme, gövde içi `#etiket` ve `./not.md` bağları eklendi; kilitli not gövdesi tarama yasağı korundu. `Set`-bazlı O(1) hover araması ve `isSettled` ile duran `rAF` sayesinde büyük not ağlarında performans artırıldı.
- **Güvenli & Şifreli Dışa Aktarım (`noteExport.ts`, `ExportNoteDialog.tsx`):** `NoteInspector`'daki kilitli not dışa aktarım sızıntısı kapatıldı (`exportNoteAsMarkdown` guard + kilitli tekil not ekranına doğrudan `Şifreli / Dışa aktar` kısayolu). Formatlar: `Markdown (.md)`, `Düz metin (.txt)`, `Şifreli zarf (.ivorynote)` + YAML frontmatter anahtarı. Kilitli notta parolasız **şifreli zarf** (PBKDF2-SHA256 100k + AES-256-GCM, Ivory'ye geri alınca parolayla açılır), parolalı **açık aktar** (düz metin uyarısıyla) veya topluda **atla** seçenekleri sunulur.
- **PDF-Tarzı 5 Renkli Saydam Fosforlu Kalem:** Editör `<mark>` kutu/çerçeve stilinden arındırılarak `box-decoration-break: clone`, organik `linear-gradient(104deg, ...)` kesik-uç bant ve açık modda `mix-blend-mode: multiply` ile PDF kalemi görünümüne geçirildi. Bölünmüş bas-çek buton + `▾` 5 semantik renk (`Sarı`, `Yeşil`, `Mavi`, `Pembe`, `Mor`) + `Vurguyu Kaldır` (`ivory:highlight-color`). Varsayılan sarı `==metin==` (Obsidian/Gemini MD uyumlu), diğer 4 renk `<mark data-hl="green|blue|pink|purple">metin</mark>` (hardcoded hex yok, Mora/Fildişi tokenları ayrı kalibre).
- **`oxlint 1.86.0` OOM Düzeltmesi:** `PersonalApp.tsx` içindeki `handleImportMarkdownFiles` döngüsü top-level `executeMarkdownImport` yardımcısına çıkarılarak lint sırasındaki 11–12 GB RAM sızıntısı giderildi (`1.3s`, `0 error`).

### Doğrulama
- `npm run test:unit` → **95/95 pass** (24 suite).
- `timeout 15 npm run lint` → **0 error**, 207 uyarı (`1.3s`).
- `npm run build` (`tsc -b && vite build`) → **pass** (`2.20s`).
- Canlı tarayıcı QA (`Mora` & `Fildişi`): **0 konsol hatası**; editör toggle/undo, 5 renkli vurgu, `ExportNoteDialog` (kilitli + açık mod) ve `Bağlantılar` butonları doğrulandı.

## 1.1.0 — 1 Ocak 2027

Çok platformlu UI/UX & performans yenilemesi (`Faz 0–6`, `57/57` madde), masaüstü doğrudan güncelleme uygulama ve PDF/defter performans paketi (`Android versionCode: 10100`).

### Öne Çıkan Yenilikler
- **Kritik Hatalar, Odak & Drawer (`Faz 1` — `06f9189`):** `Odak Başlat` sonrası geri çıkışta `focused` sıfırlama ve `.personal-nav:not(.is-open)` düzeltmesi (`T-09`); `PersonalNavDrawer` bileşeni (`memo`, `box-shadow` animasyon temizliği, `resize > 1180px` kapanış, scroll lock, swipe-to-close), `"Gezinme"`/`×` kaldırma ve `--z-drawer: 100` / `--z-drawer-shade: 99` (`TB-01`, `TB-16`, `TB-21`, `T-05`); dolu defterde `"Yazmaya başla…"` placeholder çakışması (`TB-07`), yazı modunda 2-parmak pinch-zoom + GPU transform (`TB-08`) ve dokunmatik/dar ekranda `CreateNotebookDialog` otomatik klavye engelleyicisi (`T-13`).
- **Tasarım Tokenları, Buton Oranı & Logo-Türevi İkonlar (`Faz 2` — `ba11e37`):** Global buton/input `--radius-md` (`8px`) ve `sm 32/12.5px`, `md 38/13.5px`, `lg 44/14px` oranı (`M-05`); AMOLED koyu modda `.studio-document-scroll` tepe ortam ışığı güçlendirmesi (`TB-04`); `.personal-topbar-cover-dot` kaldırma ve tablet/mobil alt ekranlarda `[☰] [←] Başlık` breadcrumb (`TB-12`); `trash` öğesinin `.personal-nav-system` içinde `Ayarlar` üstüne `tabular-nums` sayaç rozetiyle taşınması (`M-11`, `T-06`); resmi breakpoint standardı ve `--z-drawer-menu: 110` (`TB-15`); `IvoryEmptyIcons.tsx`, `IvoryGlyphs.tsx` ve `EmptyState.tsx` modülleriyle boş/dolu çöp kutusu ve başlangıç boş durum yenilemesi (`M-15`, `T-11`, `TB-03`).
- **Editör, Defter, Tuval & Sade Oluşturma Formları (`Faz 3` — `bb8b9bf`):** Evrensel mobil **2-bar** düzeni (`K-01`), ortak toolbar/inspector hizası, `EraserBlock`/`FinelinerNib`/`BallpointNib` SVG revizyonu (`K-05`), yüzen araç çubuğu iyileştirmeleri ve 2 katmanlı sade oluşturma akışları (`K-04`: `Yeni Defter`, `Yeni Tuval`).
- **Bağlantılar, Ayarlar, Klasörler & Komut Paleti (`Faz 4` — `0f14deb`):** Bağlantılar görsel/ikon/düzen yenilemesi ve `"Manuel / [[wikilink]] / Etiket"` lejant temizliği (`M-03`, `M-04`, `M-06`, `M-07`, `T-16`, `TB-14`); Ayarlar kart düzeni ve WCAG `"Kontrast"` rozetinin kaldırılması (`M-01`, `M-02`, `T-20`); canlı önizlemeli Klasör diyaloğu ve `FolderView` kimlik vurgusu (`M-10`); `CommandPalette` keskin `9px` scrollbar, `12–14.5px` tipografi, mobil `İptal`/gruplama ve `140ms` debounce + `rankNotesSemantically` ana-thread engeli (`M-14`, `T-18`, `TB-20`).
- **Görevler, Profil, Başlangıç, Medya, Ödemeler & Açılış Performansı (`Faz 5` — `317e1af`):** Kanban kart yüzeyi (`--bg-card`/`--radius-lg`), mobil `snap-x` swipe, koşullu `0/0` rozeti ve 2 katmanlı alt sheet (`M-08`, `T-17`); Profil `lg:items-start`, boş odak bilgi şeridi, mobil 2×2 KPI ve `160px` grafik (`M-12`, `T-10`, `TB-02`); Başlangıç başlık kontrastı, `.personal-today-chip` şeridi ve AMOLED ayrımı (`M-13`, `T-02`, `T-04`); `FocusSounds` (`Ortam` + `Ritim`) ve `PdfStudyWorkspace` token uyumu + `"Ses kaynakları"` lisansının `SettingsModal → Hakkında`'ya taşınması (`TB-18`, `TB-19`); Ödemeler yıllık başlık responsive ayarı, `PaymentPlanDialog` 3 sade satır + `Detaylar` akordeonu ve `LanSyncModal` `fullscreenMobile` (`M-09`, `T-19`, `TB-17`); stale-while-revalidate soğuk açılış, commit-barrier (`ensureInitialScanSettled`), prefix-filtreli `records/` IDB okuması ve atomik `pending-paths` önbelleği (`T-01`).
- **Masaüstü Doğrudan Güncelleme Uygulama (`b237df0`):** `install_verified_update` Rust komutu ve arayüz akışı ile Linux (RPM / AppImage) ve Windows (NSIS) üzerinde SHA-256 doğrulamalı güncelleme paketini uygulama içinden kurup yeniden başlatma desteği eklendi.
- **PDF Motoru, Defter Yer Tutucusu & Kod Temizliği (`97f2608`):** `pdf.min.mjs` / `pdf.worker.min.mjs` küçültülmüş sürümlerine geçildi (`2.2 MB → 1.26 MB` ham, `376 kB` gzip); `pdfExport.ts` / `pdf-lib` ayrı lazy `pdf-export` chunk'ına alındı (`canvas-engine` `448 kB → 270.84 kB` gzip, `-40%`); boş defter sayfasında ilk çizim anında `"Yazmaya başla…"` yazısının gecikmesiz gizlenmesi eklendi (2-parmak pinch geçiş korumasıyla); `ivoryGlyphPaths.ts` ayrımıyla `IvoryGlyphs.tsx` ve `pdfClient.ts` uyarı sayısı sıfırlandı.
- **Review Yamaları (`#53`, `#54`) & Test Profili (`Faz 6` — `4dcd683`):** `useWorkspace.ts` `refreshSeqRef` yarış koruması ve `putLogoAsset` / `removeFolderPermanently` barrier bağlantısı; `local.ts` `seedPendingPaths()` `tx.oncomplete` düzeltmesi; `InfiniteCanvas.tsx` yakalanmamış ilk touch pointer temizliği; `playwright.config.ts` `xiaomi-15t` (`412×915`) profili ve `tests/personal-mobile-layout.spec.ts` regresyon kontrolleri (`T-07`, `T-09`, `TB-16`, `T-13`, `TB-07`).

#### Canlı QA & Doğrulama
- **PC (`1280×800`, web prod):** `0` konsol hatası, `18/18` istek OK; Mora & Fildişi, Ayarlar, `Ctrl+K`, Bağlantılar, Görevler, Ödemeler, 2 katmanlı `Yeni Defter`, tablet/telefon duyarlı görünüm doğrulandı.
- **Android Emülatör (gerçek Tauri APK):** `Xiaomi_15T` (`1080×2400`) soğuk açılış `1038 ms` (2. açılış), `Xiaomi_Redmi_Pad_2` (`2560×1600`) soğuk açılış `576 ms`; `logcat` sıfır çökme. *(Fiziksel cihazda yumuşak klavye IME ve 2-parmak pinch son kontrolü önerilir.)*
- **Not:** `v1.1.0`, LAN Sync v2 (zorunlu şifreleme + HMAC-SHA256) protokolünü sürdürür; `v1.0.0` ile doğrudan eşleşmez.

## 1.0.1 — 31 Aralık 2026

Yerel Wi-Fi eşitleme güvenliği (zorunlu şifreleme + HMAC-SHA256), tam çevrimdışı yazı tipi listesi, Android LIFO geri tuşu/sistem çubuğu uyumu ve Bağlantılar/Yeni Defter/Görevler için "Sessiz Atölye" mobil sadeleşmesi tek sürümde (`Android versionCode: 10001`) toplandı.

### "Sessiz Atölye" Mobil Sadeleşme

Masaüstü düzenini birebir koruyarak yalnızca dar/mobil ekranlarda (`<= 767px` / `<= 680px`) **Bağlantılar**, **Yeni Defter** ve **Görevler** yüzeyleri çerçeve gürültüsünden arındırıldı ve sakin, tek yüzeyli bir akışa geçirildi.

#### Bağlantılar (`MindNetworkView.tsx`, `mind-network.css`)
- `<= 767px` mobilde 6 satırlık kontrol yığını **2 sakin satıra** indirildi: Satır 1'de `Bağlantılar` + `tabular-nums` sayaç, kompakt `[+ Bağ]` (`--accent-button`, `40px`) ve aktif filtre sayı rozetli `[Filtre]` butonu; Satır 2'de tam genişlik çerçevesiz `Liste | Zihin Ağı` segmented pill.
- Arama, tür çipleri, `Tümü | Bağlantılılar`, `Görünümü Sığdır`, `Ağ Ayarları` ve lejant `border-top: 2px solid var(--accent-primary)` imza çizgili tek yüzeyli bir bottom-sheet'e alındı (`pushBackLayer` ve `Escape` ile kapanır; P0-3 boş durum koruması sürdürülür).

#### Yeni Defter (`CreateNotebookDialog.tsx`, `create-notebook-dialog.css`)
- `<= 680px` mobilde `72px` sol etiketli tablo yapısı **dikey editoryal kartela akışına** dönüştürüldü: kompakt canlı önizleme (`156px`), 2 yan yana `Yapı` kartı (P1-1 dar ekran çift sayfa uyarısı korundu), tek satır 4'lü `Kâğıt` pill şeridi, 5 ferah `Ton` kartelası, tek satır yatay kaydırılabilir `30px` `Kapak` renk daireleri ve dokununca inline açılan katlanır `Klasör` satırı.

#### Görevler (`TasksKanban.tsx`)
- `< md` mobilde 7 bloklu yığın **3 sakin bloğa** indirildi: kompakt `Görevler` + `0 / 0` rozet başlığı; ayrı `[Detaylı ekle]` butonu yerine tek birleşik `Görev ekle…` kapsülü (`SlidersHorizontal` + `+`); kırpılmasız `Bekleyen | Sürüyor | Tamamlandı` sekme çubuğu + sağında aktif filtre rozetli `[Ara/Filtre]` ikonu.
- Arama ve filtre çipleri mobilde sekme şeridi altında tek yüzeyli (`--bg-elevated`) inline panel olarak açılır ve `pushBackLayer` ile Android geri tuşunda önce kapanır; sütun ve boş durum çift çerçeve gürültüsü yumuşatıldı.

#### Doğrulama
- `oxlint` (**0 hata**), `npm run test:unit` (**58/58**), `vite build` (`2.50s`, 0 hata).
- **Android APK (`arm64-v8a`):** `./scripts/build-android-apk.sh --arm64-only` (`JAVA_HOME=/home/fedora-pc/.local/jdk-21`) — `18517953` bayt, SHA-256 `b5abd7a117b85817a92afbfb1285a49d7b02eebb9be1979b3ee66c9cf30e1078`, `apksigner verify` PASS (`CN=Ivory Personal, O=PelopsLab, C=TR`).
- **AVD Canlı Doğrulama (`Pixel_Telefon` / `emulator-5554`, Mora koyu tema, `adb install -r` — tümü PASS):** Bağlantılar 2 satır + `[Filtre]` bottom-sheet LIFO, Yeni defter dikey kartela + katlanır `Klasör`, Görevler 3 sakin blok + inline filtre paneli LIFO ve `logcat` (0 hata/çökme).

### Android LIFO & Mobil Cila

Canlı AVD doğrulamalarında saptanan küçük iyileştirmeler ve `SidebarFolderMenu` geri tuşu hatası giderilerek tüm mobil katman/tema kontrolleri tam kapsama alındı.

#### LIFO Geri Tuşu & Android Kabuk (`MainActivity.kt`, `PersonalApp.tsx`)
- **Tek kaynaklı LIFO önceliği:** `PersonalApp.tsx` içindeki geri akışı (`backAction.current()`) başına `if (popTopBackLayer()) return;` eklendi; mobil çekmece (`navOpen`), üst `...` menüsü (`mobileTopMenuOpen`) ve komut paleti (`palette`) `backLayerStack`'e bağlandı. Böylece çekmece açıkken `SidebarFolderMenu` açıldığında 1. geri tuşu yalnızca menüyü kapatır (çekmece açık kalır), 2. geri tuşu çekmeceyi kapatır.
- **Yaşam döngüsü koruması:** `MainActivity.kt` `evaluateJavascript` geri çağrısına `!isFinishing && !isDestroyed` koruması eklendi.

#### Mobil Sekme/Boşluk, Dil & Derleme Betiği (`TasksKanban.tsx`, `payments.css`, `InfiniteCanvas.tsx`, `build-android-apk.sh`)
- **Görevler & Ödemeler mobil cilası:** `TasksKanban.tsx` mobil sekme şeridi `Bekleyen` / `Sürüyor` / `Tamamlandı` (`flex-auto`) düzenine geçirilerek `1080px`/`420dpi` ekranda kırpılmasız ve `...` olmadan sığması sağlandı; `payments.css` mobil boş durum ve alt boşluk ayarıyla `+ İlk ödemeni ekle` butonunun alt gezinme çizgisiyle çakışması giderildi.
- **Son `siz` kipi kalıntıları & derleme güvenliği:** `InfiniteCanvas.tsx` (`seç.`) ve `PersonalApp.tsx` (`bağla.`) içindeki kalan iki `siz` kipi metni `sen` kipine çevrildi. `scripts/build-android-apk.sh` kopyalama döngüsüne `-newer` marker filtresi eklenerek eski `universal`/`arm64` APK kalıntılarının yeni derleme çıktısını ezmesi önlendi.

#### Doğrulama
- `oxlint` (**0 hata**), `npm run test:unit` (**58/58**), `vite build` (`2.62s`, 0 hata), `bash -n scripts/build-android-apk.sh` geçti.
- **Android APK (`arm64-v8a`):** Doğrudan `./scripts/build-android-apk.sh --arm64-only` (`JAVA_HOME=/home/fedora-pc/.local/jdk-21`) ile üretildi, `-newer` marker filtresi canlı doğrulandı — `18513857` bayt (~18 MB), SHA-256 `a39cfc3519d30746dd3c70be4a868e135b7947d65f11a853133ed8a455306003`, `apksigner verify` 36.0.0 imzalı (`CN=Ivory Personal, O=PelopsLab, C=TR`).
- **AVD Canlı Doğrulama (`Pixel_Telefon` / `emulator-5554`, `1080x2400`, `420dpi`, `android-36`, `adb install -r` — tüm kontroller PASS):**
  - `Fildişi` (`#f5f2ec`) açık tema soğuk açılış splash & koyu status/nav bar ikonları **PASS**.
  - Ödemeler boş durum (`+ İlk ödemeni ekle` gesture bar üstünde) ve `Görevler` mobil sekme şeridi (`Bekleyen 0 | Sürüyor 0 | Tamamlandı 0` kırpılmasız) **PASS**.
  - LIFO geri tuşu: mobil çekmece (`navOpen`), üst `...` menüsü (`mobileTopMenuOpen`), komut paleti (`palette`), `SidebarFolderMenu` (1. geri tuşu yalnız menü, 2. geri tuşu çekmece) ve `SettingsModal` içi `PersonalSelect` (`TRY (₺)`) **PASS**.
  - `logcat`: `FATAL EXCEPTION`, JS `CONSOLE`, `Uncaught`/`TypeError`/`ReferenceError` yok (**PASS**).

### Android Mobil Uyum & Çevrimdışı Tipografi

Android cihaz ve dar ekran testleri doğrultusunda sistem çubukları, geri tuşu katman yönetimi, dokunmatik araç çubuğu, çevrimdışı yazı tipi listesi ve mobil arayüz iyileştirmeleri tamamlandı.

#### Android Kabuk & Geri Tuşu (`MainActivity.kt`, `themes.xml`, `backLayerStack.ts`)
- **Tema uyumlu sistem çubukları & açılış:** `values/themes.xml`, `values-night/themes.xml`, `values/colors.xml` ve `MainActivity.kt` `theme-tokens.css` ile hizalandı (`#f5f2ec` Fildişi / `#09090b` Mora); zorunlu immersive gizleme kaldırılarak kenardan kenara açık/koyu sistem çubuğu görünümü sağlandı.
- **LIFO geri katman yığını:** `src/personal/backLayerStack.ts` eklendi ve `MainActivity.kt` `OnBackPressedCallback` → `window.__ivoryHandleBackPress()` köprüsü kuruldu; Android geri tuşu ve `Escape` artık önce en üstteki `PersonalSelect`, `SidebarFolderMenu` veya `PersonalDialog` katmanını kapatır.

#### Mobil Yerleşim, Defter Performansı & Dokunma Hedefleri
- **Duyarlı tuval/defter araç çubuğu:** `<= 640px` ekranlarda iki satırlı araç çubuğu (`84px` / dokunmatik `88px`), `pointer: coarse` için `>= 36–40px` dokunma hedefleri ve kısayol ipuçlarının gizlenmesi eklendi; `notebookFitViewport` (`topInset: 96px`) ve `.notebook-page-list` (`top: 88px`) üst boşlukları Wire-O spiral çakışmasını önleyecek şekilde güncellendi.
- **Defter açılış ve çizim performansı:** `staticSpiralRenderer` soğuk açılışta ilk kareyi bloklamadan çizilir (`isStaticSpiralReady`); sayfa çevirme sesi `requestIdleCallback` ile ertelenir; dokunmatik cihazlarda gölge bulanıklığı ve önbellek çözünürlüğü (`1536px` / `1.75x`) optimize edildi; dar ekranda yeni defter varsayılanı tek sayfa (`single`) oldu ve çift sayfa seçildiğinde bilgilendirme notu eklendi.
- **Ödemeler, Görevler, Zihin Ağı & Dil Birliği:** Ödeme tarih alanına native `date` değerini koruyan `GG.AA.YYYY` Türkçe görünüm katmanı ve mobil `Yedeği İndir` sola hizalaması eklendi; Görevler pasif `Ekle` butonu kontrastı ve yatay filtre/sekme kaydırması düzeltildi; Zihin Ağı boş durum canvas/zoom katmanı ve Not/Tuval boş durum ekranları mobilde sadeleştirildi; arayüz metinleri `sen` kipine ve erişilebilirlik etiketlerine (`aria-label`) hizalandı.

#### Tam Çevrimdışı Yazı Tipi Listesi (`src/utils/fonts.ts`)
- Yazı tipi seçicisi (`FontPicker`, `NoteEditor`, `NotebookFontPopover`) yalnızca çevrimdışı yerleşik 3 font (`DM Sans`, `Newsreader`, `Ivory Iosevka`) ve 3 sistem fontuna (`Sistem Sans`, `Sistem Serif`, `Sistem Mono`) sadeleştirildi; eski 30+ Google Fonts ID'si geriye dönük uyumluluk için yerleşik fontlara eşlendi, yeni not varsayılanı `DM Sans` (`sans`) yapıldı.

#### Doğrulama
- `npm run lint` (`oxlint`, canlı): **0 hata**, 188 uyarı.
- `npm run test:unit` (canlı): **58/58** geçti (12 suite).
- **Android APK (`arm64-v8a`):** `npm run android:build:arm64` (`JAVA_HOME=/home/fedora-pc/.local/jdk-21`) + `apksigner` 36.0.0 ile üretildi ve doğrulandı — `18513857` bayt (~18 MB), SHA-256 `c95fcc7df8613733a1b1901435da246212041b37002b3c4b4c07a458a2524de3`, imzalı (`CN=Ivory Personal, O=PelopsLab, C=TR`).
- **AVD Canlı Doğrulama (`Pixel_Telefon` / `emulator-5554`, `1080x2400`, `420dpi`, `android-36`, `adb install -r`):**
  - **PASS:** P0-1 (`Yedeği İndir` sola hizalama), P0-2 (2 satırlı mobil defter araç çubuğu & spiral temizliği), P0-3 (Bağlantılar boş durum canvas/zoom gizleme), P1-1 (dar ekran Tek Sayfa varsayılanı + Çift Sayfa uyarısı), P1-2 (Görevler kontrast/filtre + Profil `pb-1`), P2/P3 (`Odak Başlat`, Tuvaller boş kartı, `sen` dili) ve `logcat` (0 çökme / 0 JS hatası).
  - **Kısmi PASS (atlanan alt durumlar):** P0-4 LIFO geri tuşu (`Ayarlar` ve `Yeni defter` dialogları PASS; `SidebarFolderMenu` ve `Yeni ödeme` içi `PersonalSelect` atlandı); P1-3 açılış/fontlar (Mora `#09090b` splash & sistem çubukları ve 3 yerleşik + 3 sistem fontu PASS; Fildişi `#f5f2ec` açık tema açılış splash'i atlandı).

### Güvenlik & Eşlik Sıkılaştırması

Denetim bulguları doğrultusunda LAN Sync güvenliği, çevrimdışı CSP, güncelleyici yönlendirme politikası, Rust↔TS eşliği ve doküman/worktree temizliği tamamlandı.

#### Güvenlik ve Ağ Sertleştirme (`src-tauri/src/lan.rs`, `src-tauri/src/lib.rs`)
- **LAN Sync v2 fail-closed & HMAC-SHA256:** Eski `X-Ivory-Manual-Sync: 1` kimlik doğrulama atlama yolu kaldırıldı (`401 manual_sync_disabled`). `/api/ivory/v2/sync` şifresiz POST isteklerini (`400 encryption_required`) ve şifreleme hatalarında düz metin yanıtları (`500 encrypt_failed`) reddeder. Düz metin `X-Ivory-Sync-Key` yerine HMAC-SHA256 (`X-Ivory-Timestamp`, `X-Ivory-Nonce`, `X-Ivory-Signature`, ±300 sn saat farkı, 512 kayıtlık replay önbelleği) zorunlu hâle getirildi.
- **Eşleme & DoS sınırları:** `pair-complete` hedef IP/`device_id` bağlı ve tek kullanımlık; `pair-reject` IP doğrulamalı; `pair-request` `serde_json::json!` kaçışlı, IP başına hız sınırlı (2 sn) ve bekleyen istek limitli (global 32, IP başına 4). Bağlantı ve yük sınırları `MAX_CONCURRENT_CONNS = 8`, `MAX_PAYLOAD_BYTES = 32 MiB` olarak daraltıldı.
- **Güncelleyici & dosya güvenliği:** `check_update` / `download_verified` için `updater_redirect_policy()` eklendi (ilk URL yalnızca `https://github.com/thepelops/ivory-personal/`; yönlendirmelerde en fazla 5 HTTPS atlaması ve yalnızca aynı önek veya tam olarak `objects.githubusercontent.com` / `release-assets.githubusercontent.com`). `sanitize_file_name` `/`, `\` ve `..` dizelerini doğrudan reddeder; `USER_AGENT` `"IvoryPersonal/1.0.1"` olarak güncellendi.
- **Planlanan:** `latest.json` için ayrık Ed25519 imza doğrulaması (`TODO(security)`) ve LAN eşleştirmede X25519/ECDH anahtar değişimi çevrimdışı Cargo önbelleğinde ilgili kasalar bulunmadığından (`ed25519-dalek`, `x25519-dalek`) sonraki sürümlere bırakıldı.

#### Çevrimdışı CSP, Rust↔TS Eşlik ve Temizlik
- **Tam çevrimdışı yazı tipleri & CSP:** `src/utils/fonts.ts` içindeki çalışma zamanı Google Fonts CDN `<link>` enjeksiyonu kaldırıldı; `src-tauri/tauri.conf.json` içindeki `style-src`/`font-src` Google Fonts izinleri temizlendi ve `backgroundColor` `#09090b` (Mora) ile hizalandı.
- **`ivory-core` v1.0.1 & TS eşliği:** `crates/ivory-core` (`hmac = "0.12"` `hmac_sha256_hex` / sabit-zamanlı `verify_hmac_sha256_hex` için aktif kullanımda tutuldu). `sync.rs` içine eşit `updated_at` için deterministik/değişmeli SHA-256 tie-breaker eklendi. `lanSync.ts` `computeShortCodeLocal` FNV-1a'dan Rust ile birebir SHA-256 formülüne geçirildi, `isValidIncomingPlan`/`Entry` ID doğrulaması `SAFE_ENTITY_ID_RE` ile sıkılaştırıldı; `src/utils/crypto.ts` `decryptText` içine `.trim()` eklendi.
- **Bağımlılık, Tailwind ve worktree temizliği:** Kullanılmayan `clsx` ve `tailwind-merge` paketleri `package.json` / `package-lock.json` dosyalarından çevrimdışı kaldırıldı. `tailwind.config.js` `theme-tokens.css` (Mora tokenları + `DM Sans` / `Newsreader` / `Ivory Iosevka`) ve `darkMode: ['class', "[data-color-mode='dark']"]` ile hizalandı. Birleştirilmiş 3 worktree (`fix_wire_animation`, `ivory_personal_redesign`, `redesign_ui_planning`) onarılıp kaldırıldı; dal ref'leri ve 7 `backup/*` dalı korundu. `AGENTS.md`, `PROJE_NOTLARI.md`, `SECURITY.md` ve skill dosyaları güncellendi.

#### Doğrulama
- `npm run lint` (`oxlint`): **0 hata**, 188 uyarı.
- `npm run test:unit`: **58/58** geçti (12 suite).
- `npm run build` (`tsc -b && vite build`): **0 hata** (`dist-personal/`).
- `cargo test --manifest-path crates/ivory-core/Cargo.toml`: **22/22** geçti, 0 uyarı.
- `cargo test --manifest-path src-tauri/Cargo.toml`: **17/17** geçti, 0 uyarı.
- `cargo check --manifest-path src-tauri/Cargo.toml`: **0 hata, 0 uyarı**.

## 1.0.0 — 30 Aralık 2026

Ivory Personal'ın ilk kararlı `1.0.0` sürümü (`Android versionCode: 10000`). Arayüz, tasarım sistemi, bağlantılar, ayarlar ve defter motoru baştan aşağı yenilendi.

### Tasarım Sistemi, Yerleşim ve Performans
- **Ortak tasarım primitifleri:** `src/personal/theme-tokens.css` içine merkezi z-index/yarıçap/tipografi ölçekleri ve `src/personal/ui/Primitives.tsx` altında `FormField`, `FormSection`, `SegmentedControl`, `SearchInput`, `ChipFilterGroup` ve `ConfirmDialog` bileşenleri kuruldu.
- **Akışkan masaüstü düzeni:** Tüm ana sekmeler (Başlangıç, Klasör, Defterler, PDF, Ödemeler, Bağlantılar, Profil, Görevler) sidebar dışındaki alanı `28px` kenar payıyla tam doldurur; Notlar yazma sütunu okunabilirlik genişliğini korur.
- **Temizlik ve hız:** Kullanılmayan `src/studio-theme-tokens.css`, `src/utils/themeCatalog.ts` ve `scripts/generate-theme-tokens.mjs` kaldırıldı. LAN fingerprint/wire serileştirmesi önbelleğe alındı; arama indeksi ve Home/spread dönüşümleri memoize edildi; ağır SVG `feTurbulence` / `drop-shadow` yükleri sadeleştirildi.
- **Çevrimdışı yazı tipleri:** `DM Sans` ve `Newsreader` (latin + latin-ext, normal + italic) `.woff2` dosyaları uygulamayla birlikte sunuluyor.

### Modallar, Seçiciler ve 5 Sekmeli Ayarlar
- **Ortak modal sözleşmesi:** `PersonalDialog` boyut ölçeği (`sm 440 / md 540 / lg 720 / xl 1040`), sabit alt buton çubuğu, tek buton dili (`Vazgeç`) ve mobil `100dvh` desteğiyle standartlaştırıldı.
- **`EntityCombobox` ve `ItemActionMenu`:** Türkçe arama, tür rozeti, alt metin, DOM ölçümüyle sıçramasız konumlama, tam klavye gezintisi (`ArrowUp/Down/Home/End`) ve iç kaydırma eklendi.
- **Oluşturma akışları:** Yeni Tuval, Yeni Ödeme / Kayıt (`PaymentPlanDialog`, `RecordPaymentDialog`, `PaymentsView` — hızlı temel alanlar + katlanabilir detaylar) ve `AddPdfDialog` ortak sözleşmeye taşındı.
- **Ayarlar & mini SVG tema kartları:** `920×640px` dengeli pencere, ikonlu 5 sekme (`Görünüm ve Genel`, `Editör ve Defter`, `Ödemeler`, `Veri ve Eşitleme`, `Hakkında`); Notlar arayüzünü yansıtan keskin SVG tema önizlemeleri ve `Sistem` için 50/50 dikey açık/koyu bölünme.

### Bağlantılar Merkezi, Profil ve Tuval Araç Çubuğu
- **Bağlantılar Merkezi (`MindNetworkView`, `LinksDialog`):** Üstten **Liste / Zihin Ağı** çift mod geçişi, canlı tür adet rozetleri (`Not`, `Defter`, `Tuval`, `PDF`), `/bagla` slash komutu (`[[` tetikli), sağ denetçi, kenar türü lejantı, `EntityCombobox` ile hızlı bağ kurma/koparma ve tema/vurgu rengine canlı bağlantı.
- **Profil:** Tek yüzey + `1px` ayraçlı, `tabular-nums` KPI bandı ve 2 sütunlu (`Son 7 gün` SVG grafiği + *Kaldığın yerden devam et* / *Yaklaşan sorumluluklar*) akışkan yerleşim.
- **Tuval araç çubuğu (`CanvasToolbar`):** Dar ekranda kaybolma kısıtı kaldırıldı; sabit **Üst / Sol / Sağ** konum seçicisi, dikey modda kayan orta araç bölümü ve Zen açma şeridine hızlı erişim eklendi.

### Defterler: Lay-Flat Smyth-Sewn, Tek Tel WebGL2 Wire-O ve Editöryal Diyalog
- **Çift sayfa (`Lay-Flat Smyth-Sewn`):** 4'lü jüri kararıyla seçilen düz `z=0` kitap düzeni (`PAGE_GUTTER = 4`, `527px` sütun, `drawSmythSewnThread` iplik dikiş, ince `8px` keten yan kapaklar, 4 katmanlı dış yaprak kalınlığı, incremental `liveInk` ve `620ms` yatay WebGL2 sayfa çevirme).
- **Tek sayfa (`Wire-O` tek tel B2):** `staticSpiralRenderer.ts` ve `pageTurnRenderer.ts` ile boşta ve sayfa çevirme sırasında **tek** WebGL2 3D fırçalanmış çelik spiral tel (`CAMERA_DISTANCE_FACTOR = 4.2`), enerji-korunumlu `mix` specular, delik içi AO, koyu dış kontur ve 18 delikten dışlanmış kâğıt üstü düşen gölge. WebGL2 desteklemeyen cihazlarda otomatik SVG/CSS yedeği.
- **WebGL2 3D çevirme motoru:** `32×16` grid, PNG encode/decode olmadan doğrudan `HTMLCanvasElement` → GPU dokusu, `DEPTH_TEST` Z-buffer oklüzyonu, arka yüz kâğıt dokusu ve `N·L` yumuşak gölge.
- **Yeni Defter Editöryal Atölye:** Kutusuz `820px` tek ayraçlı 2 bölmeli yüzey, çerçevesiz `24px` başlık, saç kılı ayraçlı ayar satırları, canlı 5 düğümlü iplik dikiş / 10'lu çift-halkalı Wire-O SVG önizleme ve kesilmesiz künye.

### Diğer Düzeltmeler
- PDF özel başlık aktarımı (`titleOverride`), 4 MB `slice()` bellek koruması ve `isBusy` kapanma kilidi.
- `FocusSounds` aktif kontrollerde `--accent-button` (WCAG AA) ve mobil ortam sesleri karartma düzeltmesi.
- `CanvasToolbar` `focusgroup` konsol hatası temizlendi; `release` betiklerinde sürüm eşitliği ve stream SHA-256 doğrulamaları sıkılaştırıldı.

### Doğrulama
- `npm run build` (`tsc -b && vite build`), `npm run test:unit` (**54/54**), Playwright Chromium E2E (**35/35**; `personal-ui`, `personal-folders-layout`, `personal-payments`, `personal-notebook-typing`, `personal-mobile-layout`), `console.error: 0`, `pageerror: 0`.

## 0.3.11 (Düzeltme & Doğrulama) — 29 Aralık 2026

- **Yayın güvenliği ve betikler:** Windows `0.3.11` paketi gerçek `Ivory Personal_0.3.11_x64-setup.exe` (`7fbf7bd49672...`) ile yenilendi; `prepare-github-release.mjs` içindeki sürümsüz `fallback: true` kaldırıldı, 3 dosya sürüm eşitlik/semver doğrulaması ve stream tabanlı SHA-256 eklendi, `latest.json` (`linuxAppImage` dahil) ve `ReleaseManifest` eşitlendi. Linux/Windows build betiklerine ön-kontroller eklendi.
- **PDF ve Defterler:** PDF özel başlık aktarımı (`titleOverride`), 4 MB `slice()` bellek koruması, `isBusy` kapanma kilidi ve dokunma hedefi düzeltildi. Portal edilen defter pencerelerine `--nb-paper-*` / `--nb-active-*` tokenları aktarıldı; `NotebookPaperPopover` dış-tıklama, odak yönetimi, tetikleyici hizalama ve mobil perde (`z-index: 259`) sorunları giderildi. `CreateNotebookDialog` önizleme ölçeği ve `+` rozet kontrastı düzeltildi.
- **Kabuk, Profil, Odak Sesleri ve Tuval:** `FocusSounds` aktif kontrolleri `--accent-button` (WCAG AA) ve tasarım radius tokenlarına çekildi, masaüstü dış-tıklama/odak dönüşü eklendi ve metronom `retiringTicks` üst üste binmesi giderildi. `ProfileView` maskotsuz hibrit düzen (7 günlük grafik + *Kaldığın yerden devam et* + birleşik odak KPI) olarak toparlandı. `personal.css` dialog label özgüllüğü, sürüm çakışması ikincil düğme kenarlığı, PDF modunda `<FocusSounds />`, ana sayfa sayaçları, `"Yerel Wi-Fi Eşitleme"` metin birliği, `PersonalSelect` `44px` yüksekliği, `CanvasPopovers` son renkler/a11y ve `.studio-palette` radius tokenları düzeltildi.
- **Çevrimdışı fontlar ve paket temizliği:** `DM Sans` ve `Newsreader` (`latin` + `latin-ext`, normal + italic) `.woff2` dosyaları `public/fonts/` altına eklenerek `personal.html` Google Fonts CDN bağlantıları kaldırıldı. `dist-releases/` (`940 MB → 321 MB`) ve `setup apps/` (`673 MB → 161 MB`) içindeki eski `0.3.4–0.3.10` paketleri temizlendi (~1,13 GB kazanıldı).
- **Test ve doğrulama:** `test:unit` **53/53**, Playwright Chromium E2E (**`personal-ui` 15/15 + `personal-payments` 8/8 = 23/23**), `oxlint` **0 hata** (177 uyarı), `tsc -b && vite build` **0 hata**, `cargo check` ve `bash -n` geçti.

## 0.3.11 — 28 Aralık 2026

- **Genel ve ölçekleme:** Kök yazı boyutu `15px` (`1920px+` ekranlarda `16px`) olarak güncellendi, içerik alanları genişletildi ve küçük etiketler büyütüldü. Global animasyon kilidi kaldırılıp `prefers-reduced-motion` desteğine geçildi.
- **Kabuk, Profil ve Klasörler:** Üst çubuğa aktif bölüm adı eklendi, `Çöp kutusu` `Genel` bölümüne taşındı, alt kısımdaki cihaz etiketi kaldırıldı. Bildirimler tek yüzen toast yapısında (3.5 sn otomatik kapanma ve geri alma) toplandı. Klasör başlığı sadeleştirildi, Profil ekranındaki tamamlanan görev rengi vurgu rengiyle eşitlendi.
- **Defterler:** Kuşaklı kapak yapısı kalın krem sayfa kenarı, `Newsreader` başlık fontu ve ince ayraçla yenilendi. Açık çift sayfa ortası `20px` sade oluğa çevrildi, koyu temadaki siyah önizleme kâğıtları düzeltildi ve tek sayfa spiral dönüş animasyonu deliklere hizalandı. Ayar popover'ları yumuşatılıp animasyon anahtarı güncellendi.
- **Tuval ve PDF:** Yüzen hızlı araç çubuğu sürüklemesi akıcılaştırıldı (`rAF` ve tam piksel hizalama). Seçim imleci `MousePointer2` olarak değiştirildi. Beş kalem ucu yan yana getirildi; silgiye `Nesne` / `Kısmi` modu ve `8 / 16 / 28 / 44px` boyut seçenekleri eklendi. Lazer işaretçi akıcılaştırılıp `Q` ve butonla aç/kapa çalışır hâle getirildi. PDF `"Tek sayfa"` buton rengi yer iminden ayrıldı; Pomodoro yazıları ve onay kutuları düzeltildi.
- **Görevler ve Ödemeler:** Tamamlanan görevlerde vurgu rengi kullanıldı; konfeti yerine sade onay efekti ve geri alma eklendi. Arama, filtre ve sütun içi sıralama eklendi. Ödemeler buton yükseklikleri eşitlendi, dışa aktarıma `.md` ve `.txt` yedek şablonu eklendi.
- **Ayarlar ve Yazı Tipleri:** Ayarlar penceresi büyütüldü, tema önizleme kartları ve tek satır vurgu seçici eklendi, `Tuval` sekmesi kaldırıldı, `Depolama` özetleri zenginleştirildi ve kur girişleri 4 ondalıkla sınırlandı. `FontPicker` tüm 40 fontu koruyarak görünür alan bazlı toplu yüklemeye geçti.
- **Lisans ve depo:** Lisans `GNU GPL-3.0-only` olarak değiştirildi; dokümanlar sadeleştirildi ve derlemede üretilen şemalar Git takibinden çıkarıldı.

## 0.3.10 — 28 Aralık 2026

- Bağımsız görev kayıtları (`kind: 'task'`), hızlı ekleme satırı ve detaylı görev penceresi eklendi; not içi kontrol listeleri panoda görünmeye devam ediyor.
- Üst başlık `Ivory Personal` olarak sadeleştirildi; Profil ekranına haftalık ritim grafiği ve görev/ödeme özet kartları eklendi.
- Defter kapağı, çift sayfa gölgelendirmesi, sayfa çevirme animasyonu ve yumuşatılmış sayfa sesi güncellendi.
- Android için `arm64` hızlı test derleme seçeneği eklendi.

## 0.3.9 — 25 Aralık 2026

- Android'de seçilen PDF dosyalarına kalıcı yazma izni (`content://`) ve doğrudan üzerine kaydetme eklendi.
- PNG, JPEG ve WebP resimler ile çıkartmalar PDF dışa aktarımına dahil edildi.
- Masaüstünde dosya adı `.pdf` uzantısız girildiğinde uzantı otomatik tamamlanıyor.

## 0.3.8 — 25 Aralık 2026

- Çizim, fosforlu, şekil, metin ve Türkçe yapışkan notların ham PDF üzerine kaydedilmesi eklendi (`pdf-lib` + `fontkit`).
- Kayıt bildirimi ve üst çubuktaki çift üç nokta menüsü hatası düzeltildi.

## 0.3.7 — 25 Aralık 2026

- PDF okuma için dengeli / yüksek / ham görüntü kalitesi seçimi ve görünür alan bazlı çizim iyileştirmeleri eklendi.
- Kalemle çizim sırasında sayfa yenileme önceliği düzenlendi.

## 0.3.6 — 25 Aralık 2026

- Android güncelleme akışı tarayıcı üzerinden indirmeye taşındı (`REQUEST_INSTALL_PACKAGES` kaldırıldı).
- Masaüstünde canlı ilerleme göstergeli indirme ve üstten açılan güncelleme şeridi eklendi.

## 0.3.5 — 25 Aralık 2026

- Yerel Wi-Fi eşitlemesi için 6 haneli doğrulama kodlu cihaz eşleme eklendi.
- PDF dosyaları için yerel kopya saklama ve kaynak yol takibi eklendi.

## 0.3.4 — 25 Aralık 2026

- Arama indeksi (SQLite WAL + FTS5), şifreleme, sürüm farkı, eşitleme birleştirme ve ödeme hesapları `crates/ivory-core` Rust çekirdeğine taşındı.
- Mora ↔ Fildişi çift teması, 9 vurgu rengi, `PersonalSelect` açılır listeleri ve yeni marka ikonu eklendi.
- Gereksiz `backdrop-filter: blur` katmanları temizlenerek genel performans iyileştirildi.
