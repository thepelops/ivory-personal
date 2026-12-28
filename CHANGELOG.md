# Değişiklik Günlüğü (CHANGELOG)

## 2026-12-28 (`v0.3.10`) — Birinci Sınıf Görevler, Editoryal Bez Cilt Defter, Animasyon & Ses Düzeltmeleri

- Uygulama sürümü `0.3.9` → `0.3.10` (`versionCode: 3009 → 3010`) olarak yükseltildi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).
- **Yedek:** `backup/pre-swarm-2026-12-28` git dalı (`v0.3.9`).

### Değişenler

1. **Birinci sınıf Görevler (`kind: 'task'`) ve yeni pano tasarımı** (`model.ts`, `transfer.ts`, `lanSync.ts`, `useWorkspace.ts`, `tasks.ts`, `TasksKanban.tsx`, `CommandPalette.tsx`, `studio.css`, `theme-tokens.css`):
   - `TaskRecord` Revision-DAG varlığı (`title`, `description`, `status`, `dueDate`, `priority`, `linkedNoteId`, `order`, `deleted` tombstone) eklendi; doğrulama, yedekleme ve LAN sync v1/v2 geriye dönük uyumluluğu sağlandı.
   - Başlık **`Görevler`** olarak sadeleştirildi; üstte hızlı ekleme satırı + `Detaylı ekle` (`<PersonalDialog>`) eklendi; eski not `- [ ]` kutuları kaynak etiketiyle görünmeye devam ediyor.
   - Obsidian'da `--good` üzerindeki tik kontrastı (`--on-good`) düzeltildi; boş 3 sütun `items-stretch` ve ortak `min-h-[180px]` ile eşitlendi; mobilde sayaçlı sekme filtresi eklendi.
2. **Sol üst başlık ve birleşik Profil görünümü** (`personal.html`, `personal.css`, `ProfileView.tsx`, `PersonalApp.tsx`):
   - Splash, onboarding ve üst çubuktaki `ivory / personal / Kişisel alan` tekrarı tek temiz **`Ivory Personal`** olarak sadeleştirildi.
   - **`Haftalık Ritmin`** grafiği `Hareketler` ↔ `Odak & Ses` geçişli gerçek çalışma alanı/DAG aktivitesiyle dolduruldu; altına **Görevler & Ödemeler** özet kartları eklendi ve sütun alt hizaları eşitlendi.
3. **Editoryal bez cilt defter, kararlı animasyon ve yumuşak ses** (`BookCover.tsx`, `notebookPaperRenderer.ts`, `NotebookBinding.tsx`, `notebook.css`, `InfiniteCanvas.tsx`, `NotebookReader.tsx`, `PageTurn.tsx`, `soundEngine.ts`):
   - Dokulu keten bez cilt kapak, kör dikiş, dikey `IVORY` sırtı, rafine saten Wire-O tek sayfa ve derin oluklu çift sayfa tasarlandı (`595×842`, `BINDING_Y=14`, `z-index` ve `notebookSurfaceOnly` korundu).
   - `fitNotebook` içindeki `onUpdateViewport(next)` eksikliği giderilerek aralıklı sayfa çevirme animasyonu hatası çözüldü; kuyruklama, eşikli `ResizeObserver` ve varsayılan açık defter anahtarı eklendi.
   - `page-turn-v1.mp3` önbellekli Web Audio hattından (`lowpass`, `DynamicsCompressorNode`, yumuşak fade-in/out, sınırlı `playbackRate`) geçirildi; `AudioContext` 750 ms `close()` pop'u giderildi ve diğer UI sesleri ramp'le yumuşatıldı.
4. **Hızlı 64-bit Android test betiği** (`package.json`, `scripts/build-android-apk.sh`):
   - Tam release akışı bozulmadan `npm run android:build:arm64` ve `--arm64-only` bayrağı eklendi.

## 2026-12-25 (`v0.3.9`) — Android SAF Üzerine Yazma & PDF Resim/Çıkartma Aktarımı

- Uygulama sürümü `0.3.8` → `0.3.9` (`versionCode: 3008 → 3009`) olarak yükseltildi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).

### Değişenler

1. **Android SAF kalıcı okuma ve doğrudan üzerine yazma** ([MainActivity.kt](src-tauri/gen/android/app/src/main/java/com/pelops/ivorypersonal/MainActivity.kt), [directory.ts](src/personal/workspace/directory.ts), [pdfStore.ts](src/components/Canvas/pdfStore.ts), [pdf_storage.rs](src-tauri/src/pdf_storage.rs)):
   - `pickPdfFilesAsync` (`ACTION_OPEN_DOCUMENT` + `takePersistableUriPermission(READ | WRITE)`) ile Android'de seçilen PDF'lerin `content://` URI'si `sourcePath` olarak saklanır (Base64 kullanmadan geçici dosya akışıyla).
   - `writePdfUriAsync` ile `Kaydet` doğrudan orijinal `content://` PDF dosyasının üzerine `rwt`/`wt` akışıyla yazar; eski veya salt okunur URI'lerde bir kez `ACTION_CREATE_DOCUMENT` açıp kalıcı yazma izni alır ve sonraki kayıtlarda sessizce üzerine yazar.
   - `pdf_write_annotated` sonucu artık `annotatedPath` döndürür; Android Kotlin köprüsü büyük PDF'leri dahi WebView belleğini şişirmeden doğrudan diske aktarır.
2. **Resim ve çıkartma (sticker) desteği** ([pdfExport.ts](src/components/Canvas/pdfExport.ts)):
   - PNG/JPEG/WebP resimler (döndürme açısıyla birlikte) ve çıkartmalar ham `.pdf` içine doğrudan gömülür; böylece çizim, imza, fosforlu, şekil, Türkçe metin, yapışkan not, resim ve çıkartmaların tamamı dosyaya işlenir.
3. **Masaüstü dosya uzantı güvenliği & yerel kurulum**:
   - `promptPdfOverwritePath` masaüstünde kullanıcı `.pdf` yazmadan kaydetse bile uzantıyı otomatik ekler.
   - Yerel Linux kurulumu (`~/.local/bin/ivory-personal`) güncel sürüme yükseltilir.

## 2026-12-25 (`v0.3.8`) — Ham PDF Üzerine Kaydetme, Çalışan Kayıt Bildirimi & Üst Bar Temizliği

- Uygulama sürümü `0.3.7` → `0.3.8` (`versionCode: 3007 → 3008`) olarak yükseltildi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).
- **Yedek:** `backup/pre-pdf-save-2026-12-25` git dalı (`v0.3.7`).

### Değişenler

1. **Ham PDF üzerine kaydetme (`pdf-lib` + Rust `pdf_storage`)** ([pdfExport.ts](src/components/Canvas/pdfExport.ts), [pdf_storage.rs](src-tauri/src/pdf_storage.rs), [lib.rs](src-tauri/src/lib.rs)):
   - `Kaydet` (`Ctrl+S`) artık açık olan PDF dosyasındaki çizimleri, fosforluları (`BlendMode.Multiply`), şekilleri (`rectangle`, `circle`, `line`, `arrow`), metinleri ve yapışkan notları (gömülü `LiberationSans-Regular.ttf` ile Türkçe karakter destekli) doğrudan ham PDF dosyasının üzerine atomik olarak yazar.
   - Uygulama içi `<id>.base.pdf` temiz taban kopyası ve `lastExportedHash` takibi eklendi; Ivory kendi yazdığı dosyayı yeniden açtığında çizimler **çift çizilmez** ve silgi/düzenleme tam çalışmaya devam eder.
   - Masaüstü Tauri'de PDF yükleme (`PdfLibrary`, `FolderView`, `PdfStudyWorkspace`) `@tauri-apps/plugin-dialog` ile gerçek `sourcePath` kaydeder; eski `sourcePath`'siz PDF'lerde ilk kayıtta bir kez dosya seçtirilir, sonraki kayıtlarda sessizce aynı dosyanın üzerine yazılır.
2. **Görünür kayıt akışı ve anında flush** ([PersonalApp.tsx](src/personal/PersonalApp.tsx), [PdfStudyWorkspace.tsx](src/components/Pdf/PdfStudyWorkspace.tsx), [personal.css](src/personal/personal.css)):
   - `showSaveToast` düzeltildi: manuel kayıt ve hatalarda toast artık PDF, Defter, Tuval ve Odak modunda da görünür (`PDF ve çalışma alanı kaydediliyor…`, `PDF dosyasına kaydedildi (N değişiklik)` vb.).
   - Kayıt düğmesinde aktif `spinner` / `✓` geri bildirimi eklendi; `Ctrl+S` / `Kaydet`, `PdfStudyWorkspace` içindeki `1.2 sn` debounce'lu çizimleri ve `NoteEditor` taslağını anında flush eder.
3. **Çift üç nokta / "Şimdi kaydet" hatası düzeltildi** ([personal.css](src/personal/personal.css), [PersonalApp.tsx](src/personal/PersonalApp.tsx)):
   - `.personal-top-actions button { display: grid; }` özgüllüğünün `.personal-mobile-more-btn { display: none; }` kuralını ezerek masaüstünde PDF/Defter/Tuval üst çubuğunda üç nokta menüsünü ve içindeki ikinci **Şimdi kaydet** öğesini göstermesi giderildi.
   - Tüm üst bar modlarında `.personal-top-more-group` tutarlı sarmalandı; mobil menüdeki metin **Kaydet** olarak sadeleştirildi.

### Doğrulama

- `npm run test:unit` (`payment-*.test.ts` + `pdf-*.test.ts`): **44/44 geçti** (yeni [pdf-export.test.ts](tests/pdf-export.test.ts) dahil).
- `npm run lint`: **0 hata**.
- `npm run build` (`tsc -b && vite build`): **0 hata** (`3.00s`).
- `cargo check` & `cargo test --lib pdf_storage`: **0 hata, 2/2 geçti**.

## 2026-12-25 (`v0.3.7`) — Akıllı Ham PDF Kalitesi, Bölgesel (Tile) Çizim & Çizim Önceliği Kuralları

- Uygulama sürümü `0.3.6` → `0.3.7` (`versionCode: 3006 → 3007`) olarak yükseltildi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).
- `package.json` `test:unit` komutuna `tests/pdf-quality.test.ts` eklendi.
- **Yedek:** `_yedek/2026-12-25_pdf-ham-kalite/`

### Değişenler

1. **Kalite politika motoru** ([pdfQuality.ts](src/components/Canvas/pdfQuality.ts)):
   - Cihaz bazlı `localStorage` tercihi (`ivory-pdf-quality`: `balanced` / `high` / `raw`, varsayılan `raw` = **Akıllı Ham**) + `ivory:pdf-quality-changed` olayı eklendi; Revision-DAG / LAN Sync şeması kırılmadı.
   - Yüzlerce sayfalık test kitapları (`≥150` sayfa) ve yoğun çizimli sayfalar (`≥150` öğe) için otomatik koruma: komşu ön yükleme yarıçapını `2 → 1` (mobilde `0`), tile taşma payını `%14 → %8` daraltır ve kalem bekleme süresini `1000ms → 1300ms` uzatır.
2. **PDF render motoru** ([pdfClient.ts](src/components/Canvas/pdfClient.ts)):
   - `render()` artık `{ bitmap, actualScale, requestedScale, capped, fullWidth, fullHeight }` döndürür; `maxImageSize: -1` açıkça ayarlandı.
   - `renderRegion()` (`getViewport({ scale, offsetX, offsetY })`) eklendi; yakınlaştırmada dev tam-sayfa bitmap yerine yalnızca ekranda görünen bölge 1:1 vektör/ham çizilir (sayfa döndürme ve CropBox ile uyumlu).
3. **Önbellek & Pen-First Guard** ([pdfWorkspace.ts](src/components/Canvas/pdfWorkspace.ts)):
   - Aktif sayfa `tiles` katmanı, komşuların her zaman dengeli ölçekte (`1.15×–1.5×`) tutulması, `capped` sayfalarda sonsuz yeniden-render önleme ve küçük kaydırmalarda tile yeniden kullanım (`cropContains`) eklendi.
   - `notifyInkInteraction()` kalem/fosforlu/silgi sırasında ham tile, önizleme ve komşu prefetch işlerini anında iptal eder (ilk temel sayfa çizimi korunur).
   - Tile OOM/GPU hatasında `rawFallbackActive` ile güvenli tam-sayfa görünümüne düşülür; bozuk Türkçe hata metni (`PDF sayfası çizilemedi.`) düzeltildi.
4. **Tuval & katman iyileştirmeleri** ([canvasScene.ts](src/components/Canvas/canvasScene.ts), [InfiniteCanvas.tsx](src/components/Canvas/InfiniteCanvas.tsx)):
   - `imageSmoothingQuality = 'high'` ve temel bitmap üstüne pixel-hizalı tile bindirme eklendi.
   - İlk açılıştaki `0.85×` tam-sayfa çift render bug'ı kaldırıldı.
   - Bellek içi sayfa bazlı çizim indeksi (`Map<page, CanvasElement[]>`) eklendi (`erase()` ve `contentCache` yenileme artık tüm kitap yerine sadece aktif sayfayı tarar).
   - Ham modda GPU belleğini 4× katlamamak için yalnızca `pdfCanvas` DPR/bütçesi yükseltildi (masaüstü `6.5 MP / 2.5×`, mobil `3.6 MP / 2.0×`); 1000+ çizimli PDF'lerde undo geçmişi `30 → 20` ile sınırlandı.
5. **Arayüz & kayıt debounce** ([PdfStudyWorkspace.tsx](src/components/Pdf/PdfStudyWorkspace.tsx), [pdf-study.css](src/components/Pdf/pdf-study.css)):
   - **Görünüm → Görüntü Kalitesi** 3'lü seçicisi (`Dengeli` / `Yüksek` / `Akıllı Ham`) ve büyük kitap kuralı bilgi satırı eklendi (yalnızca `theme-tokens.css` token'ları).
   - `canvasElements` kaydı `1200ms` debounce ile birleştirildi; `goToPage`, `togglePageLayout`, `setPdfMode`, `handleClose`, `visibilitychange`, `pagehide`, `beforeunload` ve unmount anında senkron flush edilir.
   - `annotationsByPage` sayımı yalnızca kenar çubuğu açıkken hesaplanır.

### Doğrulama

- `npm run test:unit` (`payment-*.test.ts` + `pdf-quality.test.ts`): **41/41 geçti**.
- Canlı Playwright (Chromium) 200 sayfalık vektörel PDF testi: açılışta `cachePages: 2 / ~15.3 MB / renderStarts: 2`, %400 yakınlaştırmada `tileCount: 1 (~11.4 MB)` net vektör tile, sayfa 88 & 150 geçiş + çizim/silgi sonrası `cachePages: 3 / ~39–43 MB`, **0 konsol hatası**, **0 sayfa hatası**; Obsidian ve Warm Parchment temalarında görsel doğrulandı.
- `./node_modules/.bin/oxlint --quiet` (değişen 7 TS/TSX dosyası): **0 hata** (`76` mevcut uyarı).
- `npm run build` (`tsc -b && vite build`): **0 hata** (`1.93s`).
- Not: `pdfStore.ts` binary IPC / `sourcePath` doldurma (`Seçenek C`) sonraki ayrı adım olarak bırakıldı.

## 2026-12-25 (`v0.3.6`) — Uygulama İçi Güncelleyici İlerleme Çubuğu, Önbellek & Temiz Açıklama

- Uygulama sürümü `0.3.5` → `0.3.6` (`versionCode: 3005 → 3006`) olarak yükseltildi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).
- **Yedek:** `_yedek/2026-12-25_updater-ui-ve-ilerleme/`

- **`src-tauri/src/lib.rs` (`app_updater`):** Tek parça `response.bytes().await` yerine `response.chunk().await` ile `.part` dosyasına stream indirme ve eşzamanlı SHA-256 doğrulama eklendi (`connect_timeout: 15s`, `read_timeout: 30s`). Her `%2` / `200ms`'de `app-update-progress` eventi (`phase`, `downloadedBytes`, `totalBytes`, `percent`, `message`) yayınlanır. Zaten indirilmiş ve SHA-256'sı tutan paket varsa yeniden indirmeden anında kurulum ekranını açar (Android izin dönüşü).
- **`src/utils/appUpdater.ts`:** `parseUpdateNoteItems()` (markdown/parantez/uzun teknik gürültü temizleyici → en fazla 4 kısa madde), `formatUpdateBytesMb()` ve `onProgress` dinleyicisi eklendi.
- **`src/personal/PersonalApp.tsx`, `src/personal/SettingsModal.tsx`, `src/personal/personal.css`:** Canlı `%` ve `MB / MB` ilerleme çubuğu, başarı/hata renk ayrımı, `Kurulumu Başlat` durumu, temiz madde listesi ve `SettingsModal`'daki sabit `v0.3.3` yerine gerçek `getVersion()` sürüm okuması eklendi.
- **`src-tauri/gen/android/app/src/main/AndroidManifest.xml` & `MainActivity.kt`:** `REQUEST_INSTALL_PACKAGES` izni kaldırıldı (Xiaomi HyperOS güvenlik kilidi/izni engeli ortadan kalktı); GitHub release whitelist'li `openExternalUrl` eklendi. Android güncellemeleri artık doğrudan tarayıcıdan APK indirir.
- **`src-tauri/src/lib.rs` (`open_release_url`) & `src-tauri/src/pdf_storage.rs` (`read_source_or_copy`):** Masaüstü için güvenli harici tarayıcı açma ve `sourcePath` kayıtlı PDF'leri doğrudan ana kaynak yolundan okuyup değiştiyse uygulama kopyasını güncelleyen köprü eklendi (`src/types/note.ts`, `pdfStore.ts`, `pdfWorkspace.ts`).
- **Üst güncelleme şeridi (`PersonalApp.tsx`, `SettingsModal.tsx`, `personal.css`, `appUpdater.ts`):** Tam ekran modal yerine açılışta üstten inen, `×` ile kalıcı kapatılabilen (`localStorage: ivory:dismissed-update-version`), açılır `Detaylar` madde listeli ve `GitHub` bağlantılı şerit eklendi.
- **Yedekler:** `_yedek/2026-12-25_updater-ui-ve-ilerleme/`, `_yedek/2026-12-25_v036-banner-ve-pdf-kaynak/`.
- **Doğrulama:** `src-tauri --lib` **9/9**, `cargo check` **0 hata/uyarı**, `test:unit` **35/35**, `build` **0 hata**, `oxlint` **0 hata**.

## 2026-12-25 (`v0.3.5`) — LocalSend Mantığında Cihaz Eşleme (`lan.rs`) + PDF Ham Kalite ve Disk Kopyası (`pdf_storage.rs`)

- Uygulama sürümü `0.3.4` → `0.3.5` (`versionCode: 3004 → 3005`) olarak yükseltildi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).
- **Yedek:** `_yedek/2026-12-25_lan-sync-ve-pdf-kalite/`

### Kök Nedenler & Değişenler

1. **Cihaz Eşleme & LAN Senkronizasyonu (`src-tauri/src/lan.rs`, `lanSync.ts`, `LanSyncModal.tsx`, `PersonalApp.tsx`, `personal.css`):**
   - **Sabit port & `SO_REUSEADDR`:** Rastgele TCP portu yerine `53318` (çakışırsa `53319..=53333`) + `socket2` ile hem TCP hem UDP soketlerinde `SO_REUSEADDR` eklendi. UDP keşif bind hataları artık yutulmayıp `localLanInfo.discoveryError` olarak UI'da gösteriliyor.
   - **Çok arayüzlü keşif + LocalSend reply + alt ağ fallback:** `/proc/net/fib_trie` ve öncelik sıralamasıyla fiziksel LAN IP'leri Docker/libvirt'ten öne alındı; tüm arayüzlere multicast join + broadcast, `IVORY_SYNC_V2` beacon alındığında anında UDP unicast cevap + HTTP `POST /api/ivory/v2/register`, ve `Tara` sırasında paralel `/24` HTTP `/api/ivory/v2/info` taraması eklendi. `peers` TTL `12s → 45s`.
   - **Kalıcı cihaz eşleme (Pairing & Trust):** 6 haneli doğrulama kodlu `POST /api/ivory/v2/pair-request` → onay/ret → OS CSPRNG (`ivory_core::crypto::generate_random_bytes_hex`) ile 256-bit `pairKey` paylaşımı ve `localStorage` kalıcı `trustedPeers` kaydı eklendi. Eski kırılgan `18s last_seen` kilidi ve UI'sız `ivory_lan_sync_token` tuzağı kaldırıldı.
   - **Çift yönlü şifreli senkronizasyon:** Eşlenmiş cihazlar `/api/ivory/v2/sync` üzerinden AES-256-GCM şifreli veri taşır. `syncedPeerFingerprintsRef` artık `(peerFingerprint, localFingerprint)` çiftini izleyerek yerel değişikliklerin de otomatik push edilmesini sağlar. HTTP gövde okuma `WouldBlock`/`Interrupted` retry'lı ve `Expect: 100-continue` destekli hale getirildi. `fetch_lan_sync_bundle` HTTP durum kodunu doğrular.
   - **Arayüz:** Düzenlenebilir cihaz adı, gelen eşleme isteği onay kartı, `Eşle` / `Eşitle` / `Kaldır` durumları, hata görünürlüğü ve gelişmiş bölümde tek tık kopyalanabilir Fedora `firewalld` komutu eklendi.
2. **PDF Ham Kalite & Uygulama Klasörü Kopyası (`src-tauri/src/pdf_storage.rs`, `pdfClient.ts`, `pdfStore.ts`, `pdfWorkspace.ts`, `InfiniteCanvas.tsx`, `PdfStudyWorkspace.tsx`):**
   - `pdfClient.ts` içindeki `1600px` / `900_000 px` yapay tavan kaldırıldı (masaüstü `8192px` / `24 MP`, mobil/tablet `4096px` / `10 MP` + `imageSmoothingQuality: 'high'`).
   - `InfiniteCanvas.tsx` render ölçeği tavanı `pdfStudyMode: 2.0 → 4.0`, tuval: `1.35 → 3.0`, ilk açılış: `1.75 → 3.5` (en az `1.5`), dışa aktarma: `1.8 → 3.5` yükseltildi; `pdfWorkspace.ts` cache bütçesi masaüstünde `192 MB`, mobilde `64 MB` yapıldı.
   - `src-tauri/src/pdf_storage.rs` ile `<app_data_dir>/pdfs/<id>.pdf` (ve `index.json`) atomik ham PDF kopyalama eklendi (max `120 MB`, path traversal + symlink korumalı). `pdfStore.ts` hem kayıt hem silme hem IndexedDB kaybında otomatik kurtarma yapar; `PdfStudyWorkspace.tsx` açılışta eski PDF'leri otomatik disk klasörüne kopyalar.
3. **Doğrulama:** `ivory-core` **20/20** test, `src-tauri --lib` **9/9** test, `cargo check` **0 hata/uyarı**, `npm run test:unit` **35/35**, `npm run build` (`tsc -b && vite build`) **0 hata**, değiştirilen 8 dosyada `oxlint` **0 hata**.

## 2026-12-25 (`v0.3.4`) — Sürüm Yükseltme, Eski Sürümlerin Kaldırılması & GitHub Yayını

- Uygulama sürümü `0.3.3` → `0.3.4` (`versionCode: 3003 → 3004`) olarak güncellendi (`package.json`, `tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`).
- `README.md`, GitHub depo açıklaması ve etiketleri (topics) **Obsidian ↔ Warm Parchment**, **Kesik Sütun ikonu**, **bağımsız Rust çekirdeği (`crates/ivory-core`)** ve **akıcılık/FPS** değişiklikleriyle güncellendi.
- Eski yerel (`0.3.3`) paketler ve GitHub'daki eski sürümler (`v0.3.3`, `v0.3.0`) kaldırılarak yalnızca **`v0.3.4`** (Linux RPM/AppImage, Windows NSIS, Android imzalı universal APK ve `latest.json`) bırakıldı.

## 2026-12-25 (12. Tur) — Faz 2.3: Ödeme Motoru (`payments.rs`) Rust'a Taşındı + Tüm Platformlar Derlendi

**Yedek:** `_yedek/2026-12-25_faz2-3-payments-rust/`

### Değişenler

1. **`crates/ivory-core/src/payments.rs` (sıfır yeni crate bağımlılığı):**
   - Howard Hinnant Gregoryen tarih algoritmasıyla `days_in_month`, `is_valid_iso_date`, `days_between_iso`, `advance_period` (anchor day koruyan), `project_plan_dates_in_month` (taksit ve haftalık dahil).
   - `monthly_equivalent_minor`, `convert_minor`, `compute_monthly_burden`, `compute_yearly_summary`, `compute_current_month_progress`, `get_plan_urgency`, `get_home_alert_plan_ids` ve `compute_payment_analytics`.
   - 5 yeni birim testi eklendi (artık yıl, anchor koruma, haftalık/taksit projeksiyonu, cari ay/yıllık özet, aciliyet sıralaması).
2. **`src-tauri/src/lib.rs`:** `core_compute_payment_analytics` komutu `spawn_blocking` ile bağlandı.
3. **Ön yüz köprüsü** ([rustCore.ts](src/utils/rustCore.ts), [PaymentsView.tsx](src/components/Payments/PaymentsView.tsx)): Tauri'de Rust analitiği, web/test ve ilk karede senkron TS fallback (sıfır flicker, race-condition korumalı).
4. **Tüm platform paketleri yeniden derlendi:**
   - **Linux:** RPM (`10.81 MiB`) + yerel `~/.local/bin/ivory-personal`.
   - **Windows (`x86_64` NSIS):** `setup apps/Ivory Personal Setup.exe` (`9.57 MiB`).
   - **Android (imzalı universal APK, `aarch64` + `armv7`):** `setup apps/Ivory Personal Android.apk`.

### Doğrulama

- `cargo test --manifest-path crates/ivory-core/Cargo.toml`: **20/20 geçti**.
- `cargo check --manifest-path src-tauri/Cargo.toml`: **0 hata, 0 uyarı**.
- `npm run lint -- --quiet`: **0 hata** (`162` önceden var olan uyarı).
- `npm run build`: **başarılı** (`1.86s`).
- `npm run test:unit`: **35/35 geçti**.
- Git push **yapılmadı**.

## 2026-12-25 (11. Tur) — Yol A Kararı: Flutter Denemesi Temizliği + Tüm Platformların Performans Sürümüne Eşitlenmesi

### Değişenler

1. **Nihai karar — Yol A (Tauri v2 + `crates/ivory-core`):** Tüm mevcut tasarım ve özellikler sıfır kayıpla korundu.
2. **Temizlik:**
   - Deneme amaçlı `apps/` (`apps/ivory_flutter`) ve `crates/ivory-core-ffi` klasörleri ile `.gitignore` içindeki Flutter satırları kaldırıldı (`crates/ivory-core` ve `src-tauri` eksiksiz korundu; sistemdeki `~/.local/flutter` dokunulmadı).
   - Eski `0.3.0` build artıkları (`bundle/rpm/...0.3.0...`, `bundle/nsis/...0.3.0...`, `setup apps/...0.3.0...`) temizlendi.
3. **Tüm platformlar 9. Tur performans sürümüyle (animasyonsuz + yüzen widget FPS + `ivory-core`) eşitlendi:**
   - **Windows (`x86_64` NSIS):** `setup apps/Ivory Personal Setup.exe` (`9.55 MiB`).
   - **Android (imzalı universal APK, `aarch64` + `armv7`):** `setup apps/Ivory Personal Android.apk` (`29M`, `JAVA_HOME=$HOME/.local/jdk-21` + `NDK 27.2.12479018`).
   - **Linux:** RPM (`10.78 MiB`) ve `~/.local/bin/ivory-personal` (`15M`, 9. Tur'da güncellenmişti).

### Doğrulama

- `cargo test --manifest-path crates/ivory-core/Cargo.toml`: **15/15 geçti**.
- `cargo check --manifest-path src-tauri/Cargo.toml`: **0 hata, 0 uyarı**.
- `npm run lint -- --quiet`: **0 hata** (`162` önceden var olan uyarı).
- `npm run build`: **başarılı** (`2.41s`).
- `npm run test:unit`: **35/35 geçti**.
- Git push **yapılmadı**.

## 2026-12-25 (10. Tur) — Faz 3.1: Flutter SDK + `crates/ivory-core-ffi` + `apps/ivory_flutter` v2.0 Temeli

### Değişenler

1. **Flutter SDK kurulumu:** `~/.local/flutter` (root gerektirmez), **Flutter 3.50.4 (stable) / Dart 3.14.4**. `flutter doctor` → Linux + Android SDK 36.0.0 hazır; `~/.bashrc` PATH yedeği `~/Yapay-Zeka-Arsivi/yedekler/sistem/2026-12-25_flutter-path/` altına alındı.
2. **C-ABI Rust köprüsü (`crates/ivory-core-ffi`)** ([Cargo.toml](crates/ivory-core-ffi/Cargo.toml), [lib.rs](crates/ivory-core-ffi/src/lib.rs))
   - `ivory_free_string`, `ivory_open_db`, `ivory_sync_notes`, `ivory_search_notes`, `ivory_compute_diff`, `ivory_hash_password`, `ivory_encrypt_text`, `ivory_decrypt_text` (`catch_unwind` + JSON zarfı).
   - Release kütüphane: `crates/ivory-core-ffi/target/release/libivory_core_ffi.so` (`2.9M`).
3. **WebView'suz Flutter v2.0 uygulaması (`apps/ivory_flutter/`)** *(mevcut Tauri uygulamasına dokunulmadan yan yana)*
   - [ivory_ffi.dart](apps/ivory_flutter/lib/core/ivory_ffi.dart): `Isolate.run` ile UI thread'ini hiç bloklamayan Rust FFI istemcisi.
   - [ivory_theme.dart](apps/ivory_flutter/lib/theme/ivory_theme.dart): Obsidian ↔ Warm Parchment + 9 vurgu preset'i + `Duration.zero` sayfa geçişi + `NoSplash`.
   - [radial_fast_toolbar.dart](apps/ivory_flutter/lib/widgets/radial_fast_toolbar.dart): `ValueNotifier<Offset>` + `RepaintBoundary` ile 180 Hz GPU yüzen hızlı araç çubuğu (sürüklerken 0 parent rebuild; yalnızca kendi açılma animasyonu açık).
   - [main.dart](apps/ivory_flutter/lib/main.dart): Kabuk, canlı Rust SQLite WAL + FTS5 arama, çizilebilir `CustomPainter` tuval ve canlı Rust AES-256-GCM/PBKDF2 doğrulama kartı.
   - [CMakeLists.txt](apps/ivory_flutter/linux/CMakeLists.txt): `libivory_core_ffi.so` bundle `lib/` içine otomatik kopyalanır.
4. **`.gitignore`:** `apps/ivory_flutter/build/` ve `apps/ivory_flutter/.dart_tool/` eklendi.

### Doğrulama

- `cargo test --manifest-path crates/ivory-core-ffi/Cargo.toml`: **1/1 uçtan uca FFI testi geçti**.
- `flutter analyze --no-fatal-infos`: **0 hata, 0 uyarı** (3 Flutter 3.50 `material.dart` deprecation `info`).
- `flutter test`: **1/1 geçti**.
- `flutter build linux --release`: **başarılı** (`apps/ivory_flutter/build/linux/x64/release/bundle/ivory_flutter` + `lib/libivory_core_ffi.so`).
- Git push **yapılmadı**.

## 2026-12-24 (9. Tur) — Performans Modu (Animasyon Kapatma) + Yüzen Widget Sürükleme FPS Düzeltmesi

**Yedek:** `_yedek/2026-12-24_animasyon-ve-widget-fps/`

### Değişenler

1. **Genel UI animasyonları/geçişleri kapatıldı** ([theme-tokens.css](src/personal/theme-tokens.css), [RichDocumentView.tsx](src/components/Editor/RichDocumentView.tsx))
   - Tüm genel CSS animasyon/transition kuralları sıfırlandı; **yalnızca `.radial-fast-wrap` (PDF/Defter/Tuval yüzen hızlı araç çubuğu)** ve yükleniyor spinner'ları (`.animate-spin`, `.ivory-spin`, `.lan-sync-spin`, `.studio-sound-loading`) açık bırakıldı.
   - `RichDocumentView.tsx` içindeki son kalan `backdrop-blur-xs` ve `animate-in fade-in duration-150` sınıfları kaldırıldı.
2. **Yüzen hızlı araç çubuğu sürükleme gecikmesi/düşük FPS düzeltildi** ([FloatingFastToolbar.tsx](src/components/Canvas/FloatingFastToolbar.tsx), [index.css](src/index.css))
   - `clampCoords` içine `round` parametresi eklendi; sürükleme sırasında tam sayıya yuvarlama kapatılarak pürüzsüz sub-pixel hareket sağlandı, bırakınca (`pointerup`) ve resize'da tam piksele oturtuluyor.
   - WebKitGTK'da 1–2 kare gecikme ve 60 Hz kilitlenmesi yaratan `requestAnimationFrame` ertelemesi kaldırılıp `event.preventDefault()` + doğrudan senkron `translate3d(...)` uygulandı.
   - `.radial-fast-wrap` içine `isolation: isolate;` eklendi; sürükleme anında gizli 16 alt öğe `visibility: hidden` yerine `display: none` ile kompozitörden tamamen çıkarıldı.
3. **Yerel Linux ikilisi güncellendi:** `Ivory Personal-0.3.3-1.x86_64.rpm` (`10.78 MiB`) ve `~/.local/bin/ivory-personal` yeniden derlenip kuruldu.

### Doğrulama

- `npm run lint -- --quiet`: **0 hata** (`162` önceden var olan uyarı).
- `npm run build`: **başarılı** (`1.85s`).
- `npm run test:unit`: **35/35 geçti**.
- Git push **yapılmadı**.

## 2026-12-24 (8. Tur) — Tüm Platform Paket Derlemeleri (Faz 1 + Faz 2.1 + Faz 2.2)

- **Linux:** `Ivory Personal-0.3.3-1.x86_64.rpm` (`10.78 MiB`), `Ivory Personal_0.3.3_amd64.AppImage` (`108.21 MiB`) ve yerel KDE kurulumu (`~/.local/bin/ivory-personal`, `15M`, 5 boyut `hicolor` simgesi) güncellendi.
- **Windows (`x86_64` NSIS):** `Ivory Personal_0.3.3_x64-setup.exe` / `setup apps/Ivory Personal Setup.exe` (`9.55 MiB`).
- **Android (imzalı universal APK, `aarch64` + `armv7`):** `setup apps/Ivory Personal Android.apk` ve `dist-releases/Ivory Personal Android.apk` (`29M`, `JAVA_HOME=$HOME/.local/jdk-21` + `NDK 27.2.12479018` ile derlenip `apksigner` ile imzalandı).
- Tüm paketler `crates/ivory-core` (SQLite WAL/FTS5, LCS diff, AES-256-GCM/PBKDF2, LWW sync) ve blur/`transition-all` temizliği dahil güncel kodu içerir.
- Git push **yapılmadı**.

## 2026-12-24 (7. Tur) — Faz 2.2: `crates/ivory-core` Kriptografi (`crypto.rs`) ve LWW Sync (`sync.rs`)

**Yedek:** `_yedek/2026-12-24_faz2-2-crypto-sync/`

### Değişenler

1. **`crates/ivory-core` saf Rust kripto ve sync modülleri** ([Cargo.toml](crates/ivory-core/Cargo.toml), [crypto.rs](crates/ivory-core/src/crypto.rs), [sync.rs](crates/ivory-core/src/sync.rs))
   - Sıfır C bağımlılıklı `aes-gcm`, `pbkdf2`, `hmac`, `sha2`, `base64`, `rand`, `serde_json` eklendi (Linux/Windows/Android uyumlu).
   - `crypto.rs`: `src/utils/crypto.ts` ile **%100 byte-uyumlu** `hash_password`, `encrypt_text`, `decrypt_text`, `encrypt_batch`, `decrypt_batch` (`[salt(16) || iv(12) || ct+tag]`, base64). Gerçek Node Web Crypto Türkçe vektörüyle birim testte doğrulandı.
   - `sync.rs`: `merge_lww_records` (silme tombstone korumalı, kayıt sırası koruyan LWW birleştirme) ve `verify_logo_asset_sha256` (`assets/<64-hex>.<ext>` path traversal korumalı doğrulama).
2. **`src-tauri` async komutları** ([lib.rs](src-tauri/src/lib.rs))
   - `spawn_blocking` ile `core_hash_password`, `core_encrypt_text`, `core_decrypt_text`, `core_encrypt_batch`, `core_decrypt_batch`, `core_merge_lww` komutları eklendi.
3. **Ön yüz köprüsü (Node unit test uyumlu)** ([rustCore.ts](src/utils/rustCore.ts), [crypto.ts](src/utils/crypto.ts))
   - `crypto.ts` statik `@tauri-apps/api/core` importu yapmadan `window.__TAURI_INTERNALS__.invoke` üzerinden Rust çekirdeğine bağlanır; yanlış şifrede çift PBKDF2 yapmadan doğrudan hata fırlatır, web/Node ortamında Web Crypto fallback'ini korur.

### Doğrulama

- `cargo test --manifest-path crates/ivory-core/Cargo.toml`: **15/15 geçti** (gerçek Web Crypto çapraz uyumluluk vektörü dahil).
- `cargo check --manifest-path src-tauri/Cargo.toml`: **0 hata, 0 uyarı**.
- `npm run lint -- --quiet`: **0 hata** (162 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`2.33s`).
- `npm run test:unit`: **35/35 geçti**.
- Git push **yapılmadı**.

## 2026-12-24 (6. Tur) — Faz 2.1: `crates/ivory-core` (Rust + SQLite WAL + FTS5 + Diff) ve `transition-all` Temizliği

**Yedek:** `_yedek/2026-12-24_faz2-1-ivory-core/`

### Değişenler

1. **Tauri'den bağımsız Rust çekirdek crate'i (`crates/ivory-core`) oluşturuldu**
   - [Cargo.toml](crates/ivory-core/Cargo.toml): `serde` + `rusqlite` (`bundled`, PC + Android uyumlu).
   - [diff.rs](crates/ivory-core/src/diff.rs): Düz `Vec<u32>` DP tablolu LCS satır diff (`compute_line_diff`).
   - [search.rs](crates/ivory-core/src/search.rs): Türkçe karakter katlama (`fold_turkish`), ek kökleyici (`stem_token`), çevrimdışı eş anlamlı genişletme (`expand_tokens`), `semantic_score` ve güvenli FTS5 sorgu üretici (`build_fts_query`).
   - [store.rs](crates/ivory-core/src/store.rs): **SQLite WAL + FTS5** yerel indeks (`IvoryIndexDb`). Kilitli notların düz metin içeriği SQLite'a **yazılmaz**, çöpteki notlar indekslenmez.
2. **`src-tauri` entegrasyonu** ([Cargo.toml](src-tauri/Cargo.toml), [lib.rs](src-tauri/src/lib.rs))
   - `core_bridge::CoreSearchState` (`Arc<Mutex<Option<IvoryIndexDb>>>`) eklendi; veritabanı `app_data_dir()/ivory-core-index.sqlite3` yolunda lazy açılır.
   - `core_sync_search_index`, `core_search_notes`, `core_compute_diff` async komutları `spawn_blocking` ile UI thread'ini bloklamadan bağlandı.
3. **Ön yüz köprüsü ve güvenli web fallback** ([rustCore.ts](src/utils/rustCore.ts), [PersonalApp.tsx](src/personal/PersonalApp.tsx), [CommandPalette.tsx](src/components/CommandPalette.tsx), [TimeMachineModal.tsx](src/components/Editor/TimeMachineModal.tsx))
   - `PersonalApp.tsx`: Tauri ortamında `ws.notes` değişikliklerini `450ms` debounce ile `core_sync_search_index`'e gönderir.
   - `CommandPalette.tsx`: Tauri ortamında Rust FTS5 + Türkçe semantik sonuçları kullanır; web/test ortamında senkron TS araması fallback olarak kalır.
   - `TimeMachineModal.tsx`: Tauri ortamında diff'i Rust thread'inde hesaplar; web/test ortamında `computeLineDiff` fallback olarak kalır.
4. **Kalan Tailwind `transition-all` temizliği**
   - `RichDocumentView.tsx` (7), `TasksKanban.tsx` (2), `FocusSounds.tsx` (4), `ProfileView.tsx` (2) olmak üzere 15 `transition-all` sınıfı ucuz hedef özelliklere (`transition-colors`, `transition-[width]`, `transition-[opacity,color,...]`) çekildi.
5. **`.gitignore` güncellemesi:** `crates/*/target/` eklendi.

### Doğrulama

- `cargo test --manifest-path crates/ivory-core/Cargo.toml`: **9/9 geçti** (`0.00s`).
- `cargo check --manifest-path src-tauri/Cargo.toml`: **0 hata, 0 uyarı**.
- `grep -rn "transition-all" src/`: **0 eşleşme**.
- `npm run lint -- --quiet`: **0 hata** (162 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`1.73s`).
- `npm run test:unit`: **35/35 geçti**.
- Git push **yapılmadı**.

## 2026-12-24 (5. Tur) — Faz 0 + Atık Temizliği + Faz 1 (GPU & Akıcılık Optimizasyonu)

**Yedek:** `_yedek/2026-12-24_faz0-faz1-akicilik-temizlik/`

### Değişenler

1. **Faz 0 — Mimari Yol Haritası** ([MIMARI_PLAN.md](MIMARI_PLAN.md), [PROJE_NOTLARI.md](PROJE_NOTLARI.md))
   - Kademeli **Rust Çekirdek Önce (`crates/ivory-core`: SQLite WAL + FTS5 + şifreleme + diff + ödeme + LAN Sync)** ve opsiyonel **Faz 3 (Flutter v2.0)** yol haritası kalıcı olarak dokümante edildi.
2. **Atık ve ölü dosya temizliği**
   - 0 referanslı ölü bileşen `src/components/FontPreview.tsx` silindi (yedeklendi).
   - Eski tek seferlik AI plan/spec artıkları (`docs/superpowers/` ve boşalan `docs/`) ile geçici Playwright çıktı klasörü (`test-results/`) kaldırıldı.
3. **Faz 1A — Tüm `backdrop-filter: blur(...)` katmanları kaldırıldı (72 kural/prop)**
   - Linux WebKitGTK ve Android WebView'da geçişlerde ve sürüklemede GPU/CPU'yu boğan blur efektleri tüm CSS (`personal.css`, `index.css`, `studio.css`, `pdf-study.css`, `notebook.css`) ve TSX inline stillerinden (`CanvasPopovers.tsx`, `CanvasToolbar.tsx`, `SlashCommandMenu.tsx`, `WikiLinkAutocomplete.tsx`, `MindNetworkView.tsx`, `CommandPalette.tsx`) kaldırıldı.
   - [theme-tokens.css](src/personal/theme-tokens.css) içindeki `--chrome`, `--header-glass-top` ve `--header-glass-bottom` token'ları ile `notebook.css` / `pdf-study.css` yüzeyleri opaklaştırılarak metin okunaklılığı korundu.
4. **Faz 1B — Yüzen hızlı araç çubuğu (`FloatingFastToolbar`) optimizasyonu** ([FloatingFastToolbar.tsx](src/components/Canvas/FloatingFastToolbar.tsx), [index.css](src/index.css))
   - Sürükleme sırasındaki `dragging` React state'i kaldırılıp `is-dragging` sınıfı doğrudan `wrapRef` DOM üzerinden yönetildi; `setIsOpen(false)` / `setColorArcOpen(false)` yalnızca açıkken tetikleniyor.
   - `.radial-fast-wrap.is-dragging` altında gizli halka/araç/renk alt elemanlarına `visibility: hidden` eklendi.

### Doğrulama

- `grep -rn "backdrop-filter:\s*blur\|backdropFilter:" src/`: **0 eşleşme**.
- `npm run lint -- --quiet` (`oxlint`): **0 hata** (162 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`1.81s`).
- `npm run test:unit`: **35/35 geçti**.
- Git push **yapılmadı**.

## 2026-12-24 (4. Tur) — "Kesik Sütun (`i` Monogramı)" İkon ve Logo Yenilemesi

**Yedek:** `_yedek/2026-12-24_ikon-logo-yenileme/`

### Değişenler

1. **Tek kaynak SVG master seti ve üretim betiği** ([ivory-mark.svg](public/brand/ivory-mark.svg), [favicon.svg](public/favicon.svg), [generate-brand-icons.mjs](scripts/generate-brand-icons.mjs))
   - Obsidian mat zemin (`#16161d → #09090b`), sağ üst köşesi 45° kesikli Fildişi sütun (`#f2eee7`) ve Sıcak Amber (`#d8b98e`) üst odak şeridinden oluşan **Kesik Sütun (`i` Monogramı)** oluşturuldu.
   - `src-tauri/icons/source/` altında `ivory-app-icon.svg`, `ivory-android-fg.svg`, `ivory-android-monochrome.svg` ve `icon-manifest.json` kalıcı kaynak olarak eklendi.
   - Playwright Chromium ile kayıpsız `1024×1024` PNG'ler ve `512×512` `public/brand/ivory-logo.png` üretilip `./node_modules/.bin/tauri icon src-tauri/icons/source/icon-manifest.json` ile tüm platform hedefleri (Linux/Windows/macOS PNG, `.ico`, `.icns`, Windows Store tile'ları, iOS ve Android adaptive + monochrome) yenilendi.
   - `src-tauri/gen/android/app/src/main/res/` çıktısı (`#0D0D11` arka plan + `<monochrome>` dahil) `src-tauri/icons/android/` içine senkronlandı.
2. **Uygulama içi logo, favicon ve splash** ([IvoryLogo.tsx](src/components/IvoryLogo.tsx), [personal.html](personal.html), [personal.css](src/personal/personal.css))
   - `IvoryLogo` ve `personal.html` splash SVG'si yeni geometriyle değiştirildi; `<link rel="icon">` ile SVG ve PNG favicon eklendi.
   - Görsel doğrulamada yakalanan `.personal-mark { color: var(--accent-primary) }` çakışması `var(--text-strong)` olarak düzeltildi; böylece sütun fildişi/mürekkep, üst şerit ise aktif vurgu renginde (9 preset uyumlu) görünüyor.
3. **Linux masaüstü ikon senkronizasyonu** ([build-linux-fedora.sh](scripts/build-linux-fedora.sh))
   - `install-kde-user.sh` şablonu yalnızca `128x128` yerine `32x32`, `64x64`, `128x128`, `256x256` ve `512x512` boyutlarının tamamını ve `~/.local/share/icons/ivory-personal.png` dosyasını kuracak şekilde güncellendi.
   - Canlı `~/.local/share/icons/hicolor/` boyutları (6/6 SHA256 eşleşmesi) yenilendi ve eski çift `Ivory Personal.desktop` dosyası kaldırıldı (yedekli).

### Doğrulama

- `bash -n scripts/build-linux-fedora.sh`: geçti.
- `npm run lint` (`oxlint`): **0 hata** (162 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`dist-personal`, `favicon.svg`, `brand/ivory-logo.png`, `brand/ivory-mark.svg` doğrulandı).
- `npm run test:unit`: **35/35 geçti**.
- `diff -rq src-tauri/icons/android src-tauri/gen/android/app/src/main/res`: tüm `mipmap-*` ve `ic_launcher_background.xml` birebir eşit.
- Playwright + `read_file` görsel kontrolü: `icon.png`, `128x128.png`, `32x32.png`, Android adaptive/foreground, koyu/açık splash ve koyu/açık uygulama içi üst bar logosu incelendi.

### Paket Derlemeleri ve Ek Temizlik (Aynı Tur)

- **Pürüzsüz legacy Android yuvarlak ikonu:** `src-tauri/icons/source/ivory-android-round.svg` eklendi; [generate-brand-icons.mjs](scripts/generate-brand-icons.mjs) ile `mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi` `ic_launcher_round.png` dosyaları tam daire zeminde yeniden üretilip hem `gen/android/.../res` hem `icons/android` içine yazıldı (`xxxhdpi` görsel olarak doğrulandı).
- **Kullanılmayan baykuş görseli temizlendi:** `public/brand/ivory-owl.png` önce `_yedek/2026-12-24_ikon-logo-yenileme/public/brand/` altına yedeklendi, ardından silindi (`dist-personal/brand/` içinde yalnızca `ivory-logo.png` ve `ivory-mark.svg` kaldı).
- **Tüm platform paketleri yeniden derlendi:**
  - **Linux:** `Ivory Personal-0.3.3-1.x86_64.rpm` (`10.16 MiB`), `Ivory Personal_0.3.3_amd64.AppImage` (`107.64 MiB`) + `./dist-releases/install-kde-user.sh` ile `/home/fedora-pc/.local/bin/ivory-personal` ve 5 boyut `hicolor` simgesi güncellendi.
  - **Windows:** `Ivory Personal_0.3.3_x64-setup.exe` / `setup apps/Ivory Personal Setup.exe` (`9.02 MiB`).
  - **Android:** `app-universal-release.apk` ve imzalı `Ivory Personal Android.apk` (`26M`, `JAVA_HOME=$HOME/.local/jdk-21` ile derlenip `apksigner` ile imzalandı).

## 2026-12-24 (3. Tur) — Görevler, Okuma Modu, Bağlantılar Bayrağı, Profil Panosu & GitHub Kimlik Güncellemesi

**Yedek:** `_yedek/2026-12-24_ui-profil-gorevler-github/`

### Değişenler

1. **Notlar okuma modu görev satırı dengelendi** ([RichDocumentView.tsx](src/components/Editor/RichDocumentView.tsx))
   - Tik kutusu `22×22px` net kare kutuya büyütüldü; `aria-label` ve `aria-pressed` eklendi.
   - Öncelik rozeti (`Acil` / `Orta` / `Düşük`) ve `+ Öncelik` düğmesi `personal.css` içindeki katmansız `button { font: inherit }` kuralına takılmaması için net inline tipografiyle (`10.5px`, `lineHeight: 1`, `padding: 4px 7px`, `20.5px` yükseklik) zarifleştirildi; nabız animasyonu kaldırıldı.
2. **Görevler / Kanban yenilendi** ([TasksKanban.tsx](src/components/Kanban/TasksKanban.tsx))
   - Yuvarlak ikonlar yerine `20×20px` kare onay kutuları (boş kare / sürüyor iç kare / yeşil tikli kare) kullanıldı.
   - Görev başlığı `14.5px`, açıklama `12.5px`, kaynak not bağlantısı `11px` olarak büyütüldü.
   - Pointer Events tabanlı hem PC hem mobil sürükle-bırak (`GripVertical` tutamak + mobilde `180ms` basılı tutma, hedef sütunda *"Buraya bırak"* vurgusu ve takip eden hayalet kart) eklendi.
3. **Bağlantılar özelliği bayrak arkasına alındı** ([featureFlags.ts](src/personal/featureFlags.ts), [PersonalApp.tsx](src/personal/PersonalApp.tsx), [personal.css](src/personal/personal.css))
   - `isGraphFeatureEnabled()` varsayılan `false` olarak eklendi; menüde `Bağlantılar · Yakında` olarak pasif görünür, kod silinmez (`localStorage.setItem('ivory:enable-graph', '1')` veya `VITE_ENABLE_GRAPH=true` ile yerelde açılabilir).
   - `NoteEditor`, `NoteInspector`, `CommandPalette`, `FolderView`, `NotebookLibrary`, `PdfLibrary` ve not listesi aksiyonları bu bayrağa bağlandı.
4. **Odak görünümü üst bar ikonu güncellendi** ([PersonalApp.tsx](src/personal/PersonalApp.tsx))
   - Tüm üst bar varyantlarında ve mobil menüde `Focus` ikonu yerine tam ekran / genişletme hissini doğrudan veren `Maximize2` (kapatırken `Minimize2`) kullanıldı.
5. **Profil sayfası Editoryal Çalışma Panosu olarak yeniden tasarlandı** ([ProfileView.tsx](src/components/ProfileView.tsx), [PersonalApp.tsx](src/personal/PersonalApp.tsx))
   - Bütünleşik üst kart (imza vurgu üst çizgisi, günün tarihi, selamlama, `Çalışma sürelerimi hatırla` anahtarı ve 3'lü metrik şeridi).
   - 2 sütunlu bento düzen: solda CSS değişkenlerine bağlanmış 7 günlük ritim grafiği, sağda 2×2 kütüphane karoları ve `Kaldığın Yerden Devam Et` (son 3 çalışma) + hızlı aksiyonlar.
6. **GitHub kimlik ve doküman güncellemesi (kod push edilmedi)** ([README.md](README.md), [SECURITY.md](SECURITY.md))
   - `README.md`, `SECURITY.md`, repo About açıklaması ve `v0.3.3` release notları AI-slop'suz, Türkçe öncelikli + altına İngilizce olacak şekilde güncellendi; `Bağlantılar` *Yakında* bölümüne alındı.
   - Geçici worktree ile yalnızca `README.md` ve `SECURITY.md` dosyaları `origin/main` dalına `3cf0308` olarak gönderildi; yerel UI değişiklikleri push edilmedi.

### Doğrulama

- `npm run lint` (`oxlint`): **0 hata** (162 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`dist-personal`, 2.27s).
- `npm run test:unit`: **35/35 geçti**.
- Playwright + Chromium görsel doğrulama (koyu ve açık tema, `1440×900`, `1280×820`, `390×844`):
  - Okuma modu görev satırı ölçümleri: öncelik rozeti `48.9×20.5px / 10.5px`, tik kutusu `22×22px`.
  - Kanban sürükle-bırak testi (`Yapılacaklar` → `Tamamlananlar`): `3 → 2` ve `1 → 2` olarak başarıyla güncellendi.
  - `Bağlantılar · Yakında` menü öğesi `disabled: true`.
- GitHub doğrulama: `gh repo view`, `gh release view v0.3.3`, `git log origin/main` ile sadece dokümanların güncellendiği teyit edildi.

## 2026-12-24 — UI/UX Düzeltmeleri ve Cihazları Eşitle Yeniden Tasarımı

**Yedek:** `_yedek/2026-12-24_ui-duzeltmeleri/`

### Değişenler

1. **Notlar araç çubuğu sabit ve responsive yapıldı** ([studio.css](src/studio.css))
   - `.studio-document-toolbar-host` yüzen yapıdan `position: sticky; top: 0` tam genişlik sabit şeride çevrildi; `box-shadow`, `backdrop-filter`, `margin` ve `border-radius` kaldırıldı.
   - Çakışan `@container` ve `@media` kuralları tek hiyerarşide temizlendi (`>960px` tek satır, `<=960px` kompakt, `<=820px` ikon odaklı, `<=720px` iki satır taşmasız, `<=480px` mobil rahat font görünümü).
2. **Defterler hover yazı bulanıklığı giderildi** ([notebook.css](src/components/Notebook/notebook.css))
   - `.notebook-cover:hover .notebook-volume` üzerindeki `scale(1.008)` ve `filter: drop-shadow(...)` kaldırılıp tam piksel `translateY(-4px)` ile `.notebook-cover-face` üzerinde `box-shadow` geçişine taşındı; kapak ve sırt yazıları hover sırasında net kalıyor.
3. **Halka hızlı araç çubuğu renk noktası subpixel bozukluğu düzeltildi** ([FloatingFastToolbar.tsx](src/components/Canvas/FloatingFastToolbar.tsx), [index.css](src/index.css))
   - Polar koordinatlar `Math.round(...)` ile tam piksele yuvarlandı.
   - `.radial-fast-color-dot` ve `.radial-fast-sw[aria-pressed="true"] i` halkaları `3.5px` yerine tam piksel `4px` yapıldı, koyu renkler için ince iç kenarlık eklendi; `.radial-fast-core` kenarlığı `2px` olarak sabitlendi.
4. **Stüdyo Paleti sekme taşması çözüldü** ([index.css](src/index.css), [CanvasPopovers.tsx](src/components/Canvas/CanvasPopovers.tsx))
   - Popover genişliği `min(320px, calc(100vw - 24px))` olarak ferahlatıldı.
   - `.studio-palette-tabs` esnek `flex` yerleşimine geçirildi; 4 sekme (`Mürekkep`, `Koyu Tuval`, `Kâğıt`, `Fosforlu`) kesilmeden ve taşmadan görünüyor (`<=340px` için 2×2 fallback). Başlık yanındaki tekrarlı aktif sekme etiketi kaldırıldı.
5. **Cihazları Eşitle menüsü yeniden tasarlandı** ([LanSyncModal.tsx](src/components/Modals/LanSyncModal.tsx), [personal.css](src/personal/personal.css))
   - Eski yuvarlak Tailwind sınıfları, kaba laptop kutusu, çift mor nokta ve devasa boş radar halkaları kaldırıldı.
   - Obsidian ↔ Warm Parchment token'larıyla `.lan-sync-*` sınıfları oluşturuldu: sade `Bu Cihaz` kartı, `--good` tonunda durum rozeti, `SettingsModal` ile birebir aynı `.personal-sharp-switch` toggle, kompakt `Yakındaki Cihazlar` boş/liste durumu ve keskin `Gelişmiş / Manuel Bağlantı` akordeonu.
   - Görsel doğrulama sırasında yakalanan `.personal-dialog p` spesifiklik çakışması (`.lan-sync-empty-title`, `.lan-sync-empty-desc`, `.lan-sync-autosync-desc`, `.lan-sync-token-addr`) `margin: 0` ile düzeltildi.
6. **Modal başlık ikonları kaldırıldı** ([PersonalDialogs.tsx](src/personal/PersonalDialogs.tsx), [personal.css](src/personal/personal.css))
   - `PersonalDialog` başlığındaki kutulu `.personal-dialog-icon` kaldırılarak temiz editoryal başlık + alt başlık düzenine geçildi.
7. **Üç nokta menüsünde ekran kararması kaldırıldı** ([personal.css](src/personal/personal.css))
   - `.personal-mobile-more-shade` arka planı `transparent` yapıldı.
8. **Odaklanma modunda çift çıkış butonu kaldırıldı** ([PersonalApp.tsx](src/personal/PersonalApp.tsx), [personal.css](src/personal/personal.css))
   - Sağ üstteki yüzen `.personal-focus-exit` butonu ve CSS kuralları temizlendi; üst bar tüm cihazlarda odaklanma modunda da görünür bırakıldı.
9. **Sağ üst çark kaldırılıp sol alt öğe "Ayarlar" yapıldı** ([PersonalApp.tsx](src/personal/PersonalApp.tsx), [personal.css](src/personal/personal.css))
   - 4 üst bar varyantından `.personal-top-btn-settings` ve masaüstünde boşa düşen ayraç temizlendi; sol alttaki `Pencere ayarları` öğesi `Settings` ikonu ve `Ayarlar` etiketiyle güncellendi.

### Doğrulama

- `npm run lint` (`oxlint`): **0 hata** (161 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`dist-personal`, 1.89s).
- `npm run test:unit`: **35/35 geçti**.
- Playwright + Chromium görsel doğrulama (açık ve koyu tema, `1440×900`, `768×1024`, `390×844`, `360×780`): tüm hedeflenen ekran görüntüleri alınıp incelendi; taşma, bulanıklık, halka bozukluğu, sekme kesilmesi, kararma veya çift buton sorunu kalmadı.

## 2026-12-24 (2. Tur) — Tipografi, Özel Dropdown, 9 Vurgu Preset'i, Sadeleştirme & Yeni Maskot

**Yedek:** `_yedek/2026-12-24_tipografi-renk-maskot/`

### Değişenler

1. **Başlık fontu `Instrument Serif` → bold `DM Sans`** ([personal.html](personal.html), [theme-tokens.css](src/personal/theme-tokens.css), [personal.css](src/personal/personal.css), [studio.css](src/studio.css), [notebook.css](src/components/Notebook/notebook.css), [pdf-study.css](src/components/Pdf/pdf-study.css), [payments.css](src/components/Payments/payments.css))
   - Google Fonts'tan `Instrument Serif` kaldırıldı, `DM Sans` ağırlıkları `400..800` yapıldı.
   - `--heading` ve `--serif: var(--heading)` tanımlanarak ana başlıklar `700`, küçük popover başlıkları `600` yapıldı.
2. **Özel tema uyumlu dropdown (`PersonalSelect`)** ([PersonalSelect.tsx](src/components/PersonalSelect.tsx), [PersonalSelect.css](src/components/PersonalSelect.css), [useDialog.ts](src/utils/useDialog.ts))
   - Portal tabanlı, klavye erişimli, Obsidian ↔ Warm Parchment tam uyumlu özel dropdown eklendi.
   - Proje genelindeki **13 native `<select>`** elementinin tamamı değiştirildi (`0` native `<select>` kaldı).
   - Görsel doğrulamada yakalanan `useDialog.ts` `Escape` capture çakışması düzeltildi (açık dropdown varken `Esc` yalnızca dropdown'u kapatır).
3. **Ayarlardan seçilebilir 9 koyu vurgu rengi preset'i** ([themeMode.ts](src/utils/themeMode.ts), [theme-tokens.css](src/personal/theme-tokens.css), [SettingsModal.tsx](src/personal/SettingsModal.tsx), [personal.css](src/personal/personal.css))
   - `Lavanta`, `Bordo`, `Kiremit`, `Eskitme Altın`, `Orman`, `Petrol`, `Gece Mavisi`, `Mürdüm`, `Arduvaz` — açık ve koyu temada ayrı kalibre edilmiş tok tonlarla `Ayarlar → Genel → Vurgu rengi` 3×3 ızgarasında sunuluyor.
4. **Ödemeler vurgu sadeleştirmesi** ([payments.css](src/components/Payments/payments.css))
   - Tekrarlayan kart üst çizgileri ve ikincil hover vurguları nötr token'lara taşındı; vurgu rengi yalnızca aktif sekme, birincil aksiyonlar ve focus durumlarında kaldı.
5. **Yerel Cihazları Eşitle sadeleştirmesi** ([LanSyncModal.tsx](src/components/Modals/LanSyncModal.tsx), [personal.css](src/personal/personal.css))
   - Sol büyük kare ikon kutuları (`.lan-sync-device-badge`, `.lan-sync-empty-icon`) kaldırıldı; ortalanmış minimal boş durum ve sade satır hiyerarşisine geçildi.
6. **Pomodoro & Kronometre üst bar taşma düzeltmesi** ([pdf-study.css](src/components/Pdf/pdf-study.css))
   - Büyük `26px` sayaç stili `.pdf-timer-popover .pdf-timer-readout` kapsamına alındı; üst bar tetikleyicisine kompakt `12px` inline stil eklendi (`btnRect.height: 30px`, topbar `44px` içinde tam oturuyor).
7. **Yeni baykuş maskotu** ([ivory-owl.png](public/brand/ivory-owl.png))
   - Yerleşik görsel üretim aracıyla fildişi tüyler, kehribar gözler, açık defter + pirinç uçlu dolma kalem ve nötr dumanlı arduvaz vignette arka planlı yeni illüstrasyon üretilip `512×512 PNG` olarak eklendi.

### Doğrulama

- `grep "<select" src/` → **0 native `<select>`** kaldı.
- `npm run lint` (`oxlint`): **0 hata** (161 önceden var olan uyarı).
- `npm run build` (`tsc -b && vite build`): **başarılı** (`dist-personal`, 1.78s).
- `npm run test:unit`: **35/35 geçti**.
- Playwright + Chromium görsel doğrulama: Koyu+Bordo, Açık+Orman, özel dropdown, Ödemeler, sade Cihazları Eşitle, Profil yeni maskot ve PDF `25:00` üst bar yakın çekimi incelendi.
- Tauri release derlemesi ile `/home/fedora-pc/.local/bin/ivory-personal` güncelleniyor.

## 2026-12-24 (3. Tur) — Profil Maskotunun Kaldırılması

- [ProfileView.tsx](src/components/ProfileView.tsx): Üst karttaki baykuş maskotu kaldırıldı; kart keskin (`rounded-lg`), kompakt iki sütunlu düzene çevrildi (solda selamlama + açıklamalar, sağda `Çalışma sürelerimi hatırla` anahtarı; mobilde dikey yığın).
- Doğrulama: `oxlint` 0 hata / 0 uyarı, `tsc -b && vite build` başarılı (`1.77s`), Playwright ile koyu/açık/mobil ekran görüntüleri incelendi, Tauri release binary güncelleniyor.
- [personal.css](src/personal/personal.css): `.personal-theme-segment` içindeki `padding: 4px` ve `gap: 4px` kaldırıldı, `overflow: hidden` ve butonlar arası `1px` ayırıcı eklendi; seçili tema seçeneği (`Sistem`/`Açık`/`Koyu`) kendi kutusunu kenarlardan sıfır boşlukla tamamen dolduruyor.
