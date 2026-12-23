# Ivory Personal — Güncelleme Geçmişi & AI Devir Belgesi

> **Son Güncelleme:** `2026-12-19`  
> **Aktif Sürüm:** `v0.2.0` (Android `arm64-v8a` APK v2.4 derlendi ve imzalandı)  
> **Proje Kökü:** `c:\Users\pelops\Desktop\PelopsLab\Ivory Personal`

Bu belge, yapılan tüm teknik değişikliklerin geçmişini ve **yeni bir AI sohbeti başlatıldığında** kaldığımız yerden güvenle devam edilebilmesi için gerekli mimari, derleme ve imzalama bilgilerini içerir.

---

## Yeni AI Oturumu İçin Hızlı Kontrol Listesi

Yeni bir güncellemeye başlamadan önce:
1. Bu dosyadaki son derleme ve mimari notlarını oku.
2. Tasarım dilini koru: **monokrom koyu palet** (`#121212`, `#181818`, `#1c1c1c`, `#343434`, `#d2d4d8`), **keskin köşeli (`border-radius: 0`)** yapı ve `Ivory Iosevka` fontu.
3. Mevcut derleme ve kalite komutlarını doğrula:
   - `cmd /c "npm run build"` (`tsc -b && vite build`) — PowerShell execution policy nedeniyle `cmd /c` ile çalıştır.
   - `cmd /c "npm run lint"` (`oxlint`)
4. **APK güncellenirken aynı sertifikayı kullan** (cihazdaki mevcut uygulamanın üzerine veri kaybetmeden kurulum için):
   - Keystore: `<USER_HOME>/.android/ivory-personal-v2-sideload.keystore`
   - Alias: `ivory-personal` | Store/Key Pass: `ivorypersonal`
   - Sertifika SHA-256: `5b0d27e821c75f41c1a0a7ddf8b756d2c9fbab09768472afcb6f2e27a27d41ec`
   - **Dikkat:** `npx tauri android build --apk --target aarch64` Windows'ta symlink izni olmadığı için `.so` üretip en sonda symlink adımında durur. Çözüm:
     1. Üretilen `<CARGO_TARGET_DIR>/aarch64-linux-android/release/libivory_personal_lib.so` dosyasını `src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a\libivory_personal_lib.so` konumuna kopyala.
     2. `src-tauri\gen\android` içinde `gradlew.bat assembleArm64Release -x rustBuildArm64Release --no-daemon` çalıştır.
     3. `build-tools\36.0.0\zipalign.exe -p -f 4` ve `apksigner.bat sign` ile imzalayıp `setup apps\Ivory Personal Android.apk` dosyasına yaz.
     4. `apksigner.bat verify --verbose --print-certs` ile doğrula.

---

## Güncelleme 6 — `2026-12-19` (18:06) · Defterler Tek Birleşik Toolbar & Kompozisyon Optimizasyonu (v2.4)

**APK Çıktısı:**
- Dosya: `setup apps/Ivory Personal Android.apk`
- Boyut: `15,060,524 bytes` (`14.36 MiB`)
- SHA-256: `31DEEF0128662365CB0EA825BEBBE46437E46A7FE2DFFD2E49ABDE98EAE36FEA`
- İmza: `v2: true`, `v3: true` (`ivory-personal-v2-sideload.keystore`)

- `src/components/Notebook/NotebookReader.tsx`: Üstteki `.notebook-reader-header` barı tamamen kaldırıldı; defter kontrolleri `useMemo` + ref tabanlı sabit `notebookToolbarNav` üzerinden tek araç çubuğuna aktarıldı.
- `src/components/Canvas/CanvasToolbar.tsx` & `src/components/Canvas/InfiniteCanvas.tsx`: Defter modunda en solda **Geri**, yanında açık tek-tık `<` / sayfa etiketi / `>` / `+` (2 sayfa ekle), sağda **Sayfalar** butonu, üç nokta (`⋯`) menüsünde ise **Yazı Tipi** ve **Defter Tipi & Kâğıt** seçenekleri toplandı.
- `src/index.css` & `src/components/Notebook/notebook.css`: `.ivory-canvas-rail` üzerindeki ağır `box-shadow` kaldırıldı, `.notebook-page-text-layer` üzerine `contain: layout style;` eklendi ve `.notebook-paper-popover` konumu/gölgesi güncellendi (`top: 48px; right: 8px;`).

---

## Güncelleme 5 — `2026-12-19` (17:27) · Defter Kalem Değiştirme Hızı & Renk Paleti Kırpılma Düzeltmesi (v2.3.1)

**APK Çıktısı:**
- Dosya: `setup apps/Ivory Personal Android.apk`
- Boyut: `15,060,524 bytes` (`14.36 MiB`)
- SHA-256: `129DD4689996365A14CAD6B78B577B97F807816AB9EB0FADC3D9F8AFCB5A31E7`
- İmza: `v2: true`, `v3: true` (`ivory-personal-v2-sideload.keystore`)

- `src/index.css`: `.ivory-ink-wells` dikey boşluğu (`height: 100%; padding: 6px 6px; box-sizing: border-box; gap: 6px;`) ve `max-width: min(280px, 44vw)` güncellenerek yuvarlak renk presetlerinin ve aktif/düzenleme halkalarının üst/alttan kesilmesi düzeltildi.
- `src/components/Canvas/InfiniteCanvas.tsx`: Kalem/araç tercih kaydı (`localStorage.setItem`) `180ms` debounce edilip yalnızca değişen anahtarlar yazılıyor; `NotebookPageEditor` callback'leri `useCallback` ile sabitlendi.
- `src/components/Notebook/NotebookPageEditor.tsx`: Bileşen `React.memo` ile sarılarak defterde kalem değiştirirken gereksiz yeniden render önlendi.

---

## Güncelleme 4 — `2026-12-19` · 120 FPS Yumuşak Kalem Motoru, Özelleştirilebilir Renk Presetleri, 5 Dk Oto-Kayıt, 20/15 Dk Anlık Kopya, Birleşik 42px Üst Barlar & Ortam Sesleri (v2.3)

**APK Çıktısı:**
- Dosya: `setup apps/Ivory Personal Android.apk`
- Boyut: `15,060,524 bytes` (`14.36 MiB`)
- SHA-256: `38CF40A2CE780F8B40938FB1B6824398DB5A541982CFA9BD24970454F941A1D3`
- İmza: `v2: true`, `v3: true` (`ivory-personal-v2-sideload.keystore`, sertifika SHA-256: `5b0d27e821c75f41c1a0a7ddf8b756d2c9fbab09768472afcb6f2e27a27d41ec`)

### A. 120 FPS Yumuşak Kalem Motoru & Yeni Fosforlu Kalem
- `src/components/Canvas/canvasScene.ts` & `src/components/Canvas/InfiniteCanvas.tsx`:
  - `pointerDown` önbellekli `containerRectRef.current` kullanıyor; `pointerMove` uzamsal eşiği `>= Math.max(0.4, 0.8 / zoom)` olarak sadeleştirildi.
  - `stabilizeStrokePoints` gecikmeli ileri EMA yerine uçları sabit tutan simetrik 3 noktalı çekirdeğe `(0.25, 0.5, 0.25)` geçirildi.
  - `fineliner` (`alpha: 1`) ve `ballpoint` (`alpha: 0.90`) her zaman yerel GPU `ctx.stroke()` + `quadraticCurveTo` + yuvarlak uç/birleşim ile çiziliyor.
  - Değişken genişlikli şeritler (`fountain`, `brush`, `pencil`) 3 noktalı `hw` yumuşatma, adaptif alt bölümleme, `quadraticCurveTo` dış hat, keskin dönüş (`dot < 0.3`) koruması ve dairesel `arc()` uçlarla iyileştirildi.
  - `LiveInkRenderer` ara yüzey tuvali (`this.surface`) kaldırıldı; canlı yarı saydam kalemler CSS `mixBlendMode` (`multiply` / `normal`) ve `opacity` ile O(1) artımlı çiziliyor. Kaydedilmiş çizimler `WeakMap` üzerinde `Path2D` önbelleğiyle tek seferde (`ctx.stroke(path)`) ve tekil O(1) commit ile tuvale aktarılıyor.

### B. Özelleştirilebilir Renk Presetleri
- `src/components/Canvas/colorPresets.ts` *(YENİ)*: `DEFAULT_PRESET_SLOTS`, `MAX_PRESET_SLOTS` (`8`), `loadPresetSlots()` / `savePresetSlots()` (`ivory-canvas-preset-slots`).
- `src/components/Canvas/CanvasToolbar.tsx`, `src/components/Canvas/CanvasPopovers.tsx`, `src/components/Canvas/FloatingFastToolbar.tsx`, `src/components/Canvas/InfiniteCanvas.tsx`, `src/index.css`: Sabit `RAIL_QUICK_COLORS` yerine düzenlenebilir dairesel preset yuvaları (`+` ile ekleme, aktif yuvaya tıklayınca düzenleme/silme başlığı) eklendi; yüzen hızlı araç çubuğu öncelikle `presetSlots` kullanıyor; kalınlık kaydırıcıları `PEN_KIND_CALIBRATION[penKind]` sınırlarına bağlandı.

### C. 5 Dk Oto-Kayıt, 20/15 Dk Anlık Kopya, Klasör & Vurgu Rengi
- **5 Dk periyodik oto-kayıt:** `src/components/Editor/NoteEditor.tsx` içinde 400ms debounce yerine sıfırlanmayan `300_000ms` zamanlayıcıya geçildi; yazarken kayıt bildirimi yanıp sönmüyor, kapanış/gizleme/`beforeunload`/`pagehide`/`Ctrl+S`/not geçişinde `ws.drain()` ile anında kaydediliyor. `src/personal/useWorkspace.ts` arka plan eşitleme aralığı `60_000ms` yapıldı.
- **Anlık kopyalar (20 adet / 15 dk):** `src/personal/workspace/compact.ts`, `src/personal/PersonalApp.tsx`, `src/components/Editor/NoteInspector.tsx`: `MAX_NOTE_SNAPSHOTS = 20`, `AUTO_SNAPSHOT_INTERVAL_MS = 15 * 60 * 1000`, `MAX_INLINE_HISTORY = 20`; optimize metni `20'den` olarak güncellendi.
- **Klasör oluşturma & odak:** `src/components/Editor/NoteInspector.tsx` içine satır içi `+ Yeni klasör` eklendi ve `"Klasörsüz"` değeri `null` olarak normalize edildi; `src/personal/PersonalApp.tsx` kenar çubuğu klasörlerini `parentId: null` ile oluşturuyor; `src/utils/useDialog.ts` diyalog açılışında `[autofocus]`/girdi alanlarını önceliklendiriyor.
- **Görünür vurgu rengi (`accentColor`):** `NoteInspector.tsx` içine tekrar tıklayıp kapatma ve `Rengi kaldır` butonu eklendi; `NoteEditor.tsx`, `studio.css`, `PersonalApp.tsx`, `personal.css` üzerinde `.has-accent` sol şerit ve `.personal-list-accent-dot` ile görünür kılındı.

### D. Birleşik 42px Üst Barlar, Minimalist Sayfa Seçiciler & Ortam Sesleri
- `src/components/Pdf/PdfStudyWorkspace.tsx`, `src/components/Pdf/pdf-study.css`, `src/components/Notebook/NotebookReader.tsx`, `src/components/Notebook/notebook.css`: Alt gezinme çubukları (`pdf-study-nav`, `notebook-navigation`) kaldırıldı; üst bardaki sayfa rozetleri tıklanabilir açılır pencereye (önceki/sonraki, sayfa atlama, yer imi veya `+ 2 sayfa ekle`) dönüştürüldü.
- `src/personal/PersonalApp.tsx`, `src/personal/personal.css`, `src/styles/studio.css`, `src/index.css`: Ana üst bar, not editörü, tuval rayı, PDF ve defter üst barları `42px` (`pointer: coarse` için `44px`), `#181818` zemin ve `#343434` alt çizgiyle birleştirildi; ana üst barda arama kutusu 3 sütunlu ızgarada ortalandı.
- `src/components/FocusSounds.tsx`: Monokrom koyu paletle `Ortam` | `Ritim` sekmeli yapı, "Şimdi Çalıyor" kartı, 2×2 ortam ızgarası (`Yağmur`, `Şömine`, `Orman`, `Sınav Odası`), sade ses kaydırıcısı, segmentli metronom ton seçicisi ve kapalı `Ses kaynakları` altbilgisiyle yenilendi.

---

## Güncelleme 3 — `2026-12-19` (16:10) · PDF Donması, Pinch-to-Zoom, Grafit Kalem Motoru, Baykuş Maskotlu Profil, FPS & UX Yenilemesi (v2.2)

**APK Çıktısı:**
- Dosya: `setup apps/Ivory Personal Android.apk`
- Boyut: `15,052,332 bytes` (`14.36 MiB`)
- SHA-256: `8DB83E3AEBDB2B405B75CECD51A98C373949A5FC9B33B41DD1CED918A549DCBA`
- İmza: `v2: true`, `v3: true` (`ivory-personal-v2-sideload.keystore`)

### A. PDF Tek/Çift Sayfa Donması, İki Parmak Pinch-to-Zoom & Hover Noktası
- **PDF tek/çift sayfa donma & odak kilidi düzeltildi:**
  - `src/personal/PersonalApp.tsx`: `applyNotePatch` / `pendingPatchesRef` ref-tabanlı güncelleme birleştirmesiyle ardışık `onUpdateNote` çağrılarının birbirinin `canvasViewport` / `pdfLastPage` alanını ezmesi önlendi.
  - `src/components/Pdf/PdfStudyWorkspace.tsx`: `handleActivePdfPageChange` `useCallback` + ref'lerle sabitlendi; `togglePageLayout` buton odağını kaldırıp tuval konteynerine odağı geri veriyor.
  - `src/components/Canvas/pdfWorkspace.ts`: `setView` içine `spread` parametresi eklendi; `evict()` çift sayfa modunda hem `page` hem `page + 1` sayfalarını tahliyeden koruyor.
  - `src/components/Canvas/InfiniteCanvas.tsx`: `requestDraw()` bağımlılıklarına `pdfPageLayout` eklendi; tam çözünürlüklü bitmap hazırken gereksiz 180ms yeniden çizim zamanlayıcısı kapatıldı; `finishGesture`, `onPointerCancel` ve `onLostPointerCapture` başında `touchesRef`/`capturedRef` temizleniyor.
- **İki parmakla pinch-to-zoom düzeltildi:**
  - `src/components/Canvas/InfiniteCanvas.tsx` & `src/components/Canvas/canvasScene.ts`: Avuç içi eşiği gerçekçi boyuta (`> 58px` veya alan `> 2800`) yükseltildi. Touch pointer'ları `touchesRef` içine her zaman kaydediliyor; avuç içi reddi, `stylusOnlyDraw` ve 300ms'ye indirilen kalem soğuma süresi yalnızca tek parmak çizimi engelliyor (2 parmak pinch hemen başlıyor). `onLostPointerCapture` aktif `pinch` jestini iptal etmiyor; defter kenar boşluğu kontrolü touch pointer'larını silmiyor.
- **Takılan hover noktası kaldırıldı:**
  - `src/components/Canvas/InfiniteCanvas.tsx`: Kalem havadayken not/tuval üzerinde çizilen ve tüm `draw()` hattını tetikleyen `hoverRef` dairesi kaldırıldı (`stylusDetectedRef` ve `penActiveAtRef` avuç içi reddi için korundu).

### B. Kalem Motoru, Grafit Kurşun Kalem, İkonlar, Slotlar & Yüzen Widget
- **Birleşik değişken genişlikli şerit motoru & gerçek grafit kurşun kalem:**
  - `src/components/Canvas/canvasScene.ts`: Segment bazlı `beginPath() + stroke()` (yuvarlak uç çakışmasından doğan benek/noktacık ve FPS düşüşü) yerine tüm kalemlerde tek `ctx.fill()` ile çizilen `buildVariableWidthRibbon` şerit poligonu kullanıldı. Kurşun kalem için 24 renkle sınırlı `128×128` önbellekli **grafit kağıt-dişi (`CanvasPattern`)** eklendi; eğimde doğal gölgeleme yapıyor. `fineliner`, `ballpoint`, `fountain` (gerçek kaligrafi açısı), `brush` (geniş dinamik aralık) ve `highlighter` (hızlı kesik uçlu şerit) ayrıştırıldı.
- **Daha ince varsayılan kalınlıklar & kalem başına hafıza:**
  - `src/components/Canvas/InfiniteCanvas.tsx`, `src/components/Canvas/CanvasPopovers.tsx`, `src/components/Canvas/CanvasToolbar.tsx`, `src/components/Canvas/FloatingFastToolbar.tsx`: `penWidthsByKind` eklendi (`fineliner: 1.2`, `ballpoint: 1.5`, `pencil: 1.8`, `fountain: 2.0`, `brush: 3.2`, fosforlu varsayılan `14`); slider `0.5–12` (`step=0.25`); toolbar/widget presetleri `1.2 / 2.2 / 4.0` ve `8 / 14 / 22` olarak güncellendi.
- **Slot 1 çift tıklama → Slot 2'ye atlama hatası çözüldü:**
  - `src/components/Canvas/CanvasToolbar.tsx`: `penMenuSlot` (`primary` | `pencil` | `fountain`) ve `lastPrimaryKind` eklendi; popover ilgili slotun butonuna hizalanıyor. Tablet/masaüstünde Slot 1'de yalnızca `fineliner` / `ballpoint` / `brush` listeleniyor; Slot 2 (Kurşun) ve Slot 3 (Dolma) çift tıklanınca tür listesi gizlenip doğrudan o kalemin ayarları açılıyor.
- **Monokrom kalem ikonları, yuvarlak presetler & anlık widget hover:**
  - `src/components/Canvas/CanvasNibIcons.tsx`: Sarı/altın/ağır krom kalemler yerine koyu `#181818` raya uyan sade, zarif monokrom mimari kalem silüetleri çizildi (yalnızca uç/yaka rengi mürekkebi yansıtır).
  - `src/index.css`: Boyut presetleri ve butonları yuvarlak (`border-radius: 50% !important`) yapıldı; `.ivory-nib-svg` üzerindeki ağır `drop-shadow` kaldırıldı; yüzen widget geçişleri `0.15s` ve `4ms` kademeye indirildi.
  - `src/components/Canvas/FloatingFastToolbar.tsx`: `45ms` kalem hover gecikmesi kaldırıldı; kalem yaklaştığı anda (`0ms`) açılıyor.

### C. Tuval & Genel Uygulama FPS Optimizasyonları
- `src/components/Canvas/canvasScene.ts`: Binlerce `ctx.arc()` çizen nokta ızgarası tek `CanvasPattern` karosu + `fillRect`'e çevrildi; tam ekran `soft-light`/`multiply` grain geçişi ve PDF/yapışkan notlardaki pahalı `shadowBlur` kaldırıldı.
- `src/components/Canvas/InfiniteCanvas.tsx`: `wheel` pan/zoom React `setViewport`/kayıt çağrıları 140ms debounce edildi; capture-phase `scroll` dinleyicisi hedef kontrolü + rAF ile kısıtlandı ve `getComputedStyle` scroll dışına alındı; kare başına `dataset.*Draws` DOM yazımları kaldırıldı.
- `src/personal/PersonalApp.tsx` & `src/personal/personal.css`: Liste/sayaç/filtre hesaplamaları `useMemo` ile önbelleklendi; `Intl.DateTimeFormat` örnekleri modül düzeyine alındı; `keydown` `useEffect` bağımlılığı eklendi; LAN eşitleme bildirimi 400ms debounce edildi; `backdrop-filter: blur(18px)` ve `:has(.personal-list)` kaldırıldı (`.has-list`); liste satırlarına `content-visibility: auto` + `contain` eklendi.

### D. Oval Ekran Köşeleri, Sol Menü, Yüzen Kayıt Hapı, Maskotlu Profil, Eşitleme & Ayarlar
- **Android oval ekran köşesi koruması:**
  - `src-tauri/gen/android/app/src/main/java/com/pelops/ivorypersonal/MainActivity.kt` & `values-night/themes.xml`: `RoundedCorner` yarıçaplarına göre üst/alt `radius / 2` ve sol/sağ `radius / 3` güvenli boşluk (`maxOf(insets, extra)`) eklendi; `values-night/themes.xml` koyu sistem çubuğu ve cutout ayarlarıyla dolduruldu.
  - `src/personal/personal.css`: Tablet/telefon (`pointer: coarse`, `max-width: 1180px`) modunda dış keskin kenarlık ve üst inset çizgisi kaldırıldı.
- **Sol menü & Profil konumu:**
  - `src/personal/PersonalApp.tsx` & `src/personal/personal.css`: **Profil** öğesi **Başlangıç** öğesinin hemen altına (2. sıra) taşındı. Sol menü boşlukları sıkılaştırıldı; `.personal-nav` sabitlenip yalnızca `.personal-folders` alanı kaydırılabilir yapıldı (klasör yokken gereksiz scrollbar çıkmıyor).
- **Alt bar kaldırıldı → yüzen kayıt bildirimi:**
  - `src/personal/PersonalApp.tsx` & `src/personal/personal.css`: Kalıcı `.personal-statusbar` ve 3. ızgara satırı kaldırıldı. Sağ altta yalnızca kayıt sürerken, hata oluştuğunda ("Kaydı yeniden dene") veya kayıt yeni bittiğinde (~2.2 sn) görünüp kaybolan `.personal-save-toast` eklendi.
- **Baykuş maskotlu Çalışma Özeti (Profil):**
  - `public/brand/ivory-owl.png` *(YENİ)*: `#181818` zemine tam uyumlu, fildişi-grafit monokrom baykuş maskot illüstrasyonu.
  - `src/components/ProfileView.tsx`: Soğuk kurumsal rapor görünümünden çıkarılıp baykuş maskotlu samimi karşılama kartı, erişilebilir toggle switch, 3 günlük alışkanlık kartı, tıklanabilir kütüphane rafı ve sıcak haftalık ritim grafiği ile yenilendi.
- **Yakındaki Cihazlarla Eşitle (`LanSyncModal.tsx`):**
  - Tüm Tauri `invoke` / props işlevleri korunarak sade monokrom "Bu Cihaz" kartı, toggle anahtar, radar/sonar halkalı boş durum ve temiz cihaz kartlarıyla son kullanıcı düzeyine taşındı.
- **Ayarlar açıklamaları & başlangıç ses hatası düzeltmesi:**
  - `src/personal/PersonalApp.tsx`: **Geniş yazı alanı** ve **Arayüz sesleri** ayarlarına anlaşılır açıklamalar eklendi; **Notları Optimize Et** altına neyin temizlendiği ve nelerin (notlar, çizimler, PDF'ler, kilitli notlar, eşitleme geçmişi) *asla* silinmediği net biçimde yazıldı. Uygulama açılışında `sound-settings` yüklenirken `soundEngine.setUiSoundsEnabled(...)` senkronize edilerek yeniden başlatma bug'ı düzeltildi.

---

## Güncelleme 2 — `2026-12-19` (15:37) · Stylus, Performans, PDF, Profil ve UX Yenilemesi (v2.1)

**APK Çıktısı:**
- Dosya: `setup apps/Ivory Personal Android.apk`
- Boyut: `14,896,684 bytes` (`14.21 MiB`)
- SHA-256: `6B6FE4CDBF3E4B30C30828A40B4842587F4D5C036E7D726C9B1AA444333D612F`
- İmza: `v2: true`, `v3: true` (`ivory-personal-v2-sideload.keystore`)

### A. Kritik Hata Düzeltmeleri ve Performans
- **Tuvalde geri gidememe hatası:**
  - `src/personal/PersonalApp.tsx`: Android geri tuşu (`backAction.current`) artık `view === 'canvas' && activeId` durumunda hem `activeId` hem `mobileEditor` değerlerini sıfırlıyor; `selectView` de her sekme geçişinde `activeId` değerini `null` yapıyor.
  - `src/components/Canvas/CanvasToolbar.tsx`: `railHidden === true` (Zen) modunda bile sol üstte `[← Geri | Rayı Göster]` (`.ivory-rail-reveal-bar`) her zaman erişilebilir; `canvas-bar` sınıfı `.ivory-canvas-rail` üzerinden kaldırıldı ve telefonlarda menü butonu açıldı.
- **Tam ekran tuşunun ekranı %99 karartması:**
  - `src/personal/personal.css`: `.personal-app.personal-focused` özgüllüğü yükseltildi (`!important` grid kuralları), böylece `@media (pointer: coarse)` ve `max-width: 767px` kuralları `.personal-main` alanını üstte 46–50px şeride sıkıştırmıyor.
  - `src/personal/PersonalApp.tsx`: `.personal-focus-exit` çıkış butonu `<main className="personal-main">` üstüne taşındı; artık tüm ekranlarda görünür (`42×42px` dokunmatik hedef).
- **Tablet kalem & defter donmaları:**
  - `src/components/Canvas/InfiniteCanvas.tsx`: `pointermove` ve `draw()` sıcak yolundan `getBoundingClientRect()`, `getComputedStyle()` ve 3× `JSON.stringify` katman anahtarları kaldırıldı; değerler `ResizeObserver` / `MutationObserver` ile önbelleğe alınıyor. Aktif serbest çizimler (`g.kind === 'draw'`) yalnızca `liveCanvasRef` üzerinde `requestAnimationFrame` ile çiziliyor. Defter metin katmanı (`pageTextLayerRef`) ve cilt stilleri sadece görünüm (`panX`/`panY`/`zoom`) değiştiğinde güncelleniyor.
  - `src/components/Canvas/CanvasToolbar.tsx`: `useRovingToolbar` `useEffect` kancasına bağımlılık dizisi eklendi (her render'da DOM taraması durduruldu).
  - `src/personal/personal.css`: `max-width: 1180px` ve `pointer: coarse` ortamlarında `backdrop-filter` kapatıldı.
- **300 sayfalık PDF donması & 15 sn widget takılması:**
  - `src/components/Canvas/pdfWorkspace.ts`: `FULL_RADIUS` `10` → `2` (5 sayfalık çalışma penceresi), `FULL_CACHE_BYTES` → `32MB`, `PREVIEW_MEMORY_PAGES` → `9`. Ön yüklemeler arasına `requestIdleCallback` / `60ms` boşluk ve etkileşim soğuma süresi (`400ms`) eklendi. Açılıştaki 300 sayfalık toplu `schedulePreviewSweep` kapatıldı; önizlemeler ihtiyaç anında üretiliyor.
  - `src/components/Canvas/pdfClient.ts`: Daha küçük `scanDimensions` grupları (4 sayfa, `32ms` bekleme) ve kooperatif dilimleme (`4ms` ön plan / `16ms` arka plan).
  - `src/components/Canvas/pdfStore.ts`: Tekil (singleton) IndexedDB bağlantısı yeniden kullanılıyor. Ayrıca `pruneOrphanPdfPreviews(validPdfIds)` dışa aktarıldı.
  - `src/components/Canvas/InfiniteCanvas.tsx`: `setPdfStateTick` yalnızca aktif sayfanın durumu değiştiğinde tetikleniyor; arka plan ön yüklemeleri React yeniden çizimi yapmıyor. `FloatingFastToolbar` `React.memo` ile sarıldı ve callback'leri `useCallback` ile sabitlendi.
  - `src/components/Pdf/PdfStudyWorkspace.tsx`: 300 sayfalık önizleme kenar çubuğu sanallaştırıldı (görünür pencere `±6` satır).
- **Yüzen Widget (`FloatingFastToolbar`) kalem hover desteği:**
  - `src/components/Canvas/FloatingFastToolbar.tsx`: `.radial-fast-core` üzerinde `pointerType === 'pen' && buttons === 0` hover algısı (`45ms` niyet koruması) eklendi; aktif çizimde (`buttons !== 0`) açılmıyor; kalem çıkış toleransı `350ms` yapıldı.
  - `src/index.css`: Açık renk halkası için `.radial-fast-wrap[data-open="true"][data-arc-open="true"]::after` alanı `inset: -136px` olarak genişletildi.
- **Gerçek avuç içi reddi (Palm Rejection):**
  - `src/components/Canvas/InfiniteCanvas.tsx`: Geniş temas (`width > 18 || height > 18 || width * height > 320`) koşulsuz reddediliyor. `pointerleave`/`pointercancel` üzerinde `penActiveAtRef` sıfırlanmıyor (`1500ms` soğuma). Oturumda kalem algılandığında (`stylusDetectedRef`) tek parmak otomatik kaydırmaya geçiyor, kalemden sonraki `900ms` boyunca yanlış avuç pinch engelleniyor ve `140ms` içindeki yanlış avuç çizgisi kalem değdiğinde geri alınıyor.
- **Pürüzsüz lazer işaretçisi:**
  - `src/components/Canvas/InfiniteCanvas.tsx`: Minimum mesafe filtresi (`>= 1.5 / zoom`) ve coalesced zaman damgası enterpolasyonu eklendi.
  - `src/components/Canvas/canvasScene.ts`: Segment bazlı yuvarlak uçların (`lineCap: round`) oluşturduğu beneklenme kaldırıldı; yerine tek parça, uca doğru incelen parlayan şerit poligonu (dış kırmızı hale + beyaz sıcak çekirdek) çiziliyor.

### B. Kalem Sanatı, İkonlar, Kalibrasyon ve Kağıt Dokuları
- `src/components/Canvas/CanvasNibIcons.tsx`: 7 kalem ucu (`FinelinerNib`, `PencilNib`, `FountainNib`, `BrushNib`, `BallpointNib`, `HighlighterNib`, `EraserBlock`) `#181818` koyu ray üzerinde net görünecek parlak metalik/fildişi/sedir/altın degrade ve `visibleNibInk(hex)` parlaklık korumasıyla yeniden çizildi. Kafa karıştıran `LassoIcon` kaldırıldı; `ShapesRulerIcon` çakışmasız hale getirildi; `PdfSinglePageIcon` ve `PdfSpreadPagesIcon` eklendi.
- `src/components/Canvas/CanvasToolbar.tsx`: `LassoIcon` yerine `<MousePointer />` kullanıldı; fosforlu boyut ön ayarları `10 / 18 / 28` olarak eşitlendi.
- `src/components/Canvas/FloatingFastToolbar.tsx`: `ShapeAssistIcon` çakışmasız 4 kadranlı geometrik SVG ile yenilendi.
- `src/components/Canvas/CanvasPopovers.tsx` & `src/components/Canvas/canvasScene.ts`: `PEN_KIND_CALIBRATION` eklendi; basınç eğrileri (`soft: p^0.62`, `balanced: p^0.85`, `firm: p^1.45`), fosforlu `multiply` (`0.32` açık kağıt / `source-over 0.36` koyu kağıt) ve gerçek `strokeSmoothing === 2` uzamsal EMA (`0.55`) yumuşatması uygulandı.
- `src/components/Notebook/notebookPaperRenderer.ts` & `src/components/Canvas/canvasScene.ts`: 256×256 prosedürel kağıt dokusu `WeakMap` tabanlı `CanvasPattern` olarak önbelleklendi; çizgi/ızgara hizaları cihaz yarım pikseline oturtuldu; nokta ızgarası tek `beginPath()`/`fill()` çağrısına indirildi; defter yayılımı `drawCachedNotebookSpread` ile offscreen önbelleğe alındı.
- `src/index.css`: `.canvas-bar:not(.ivory-canvas-rail)` ile eski kural çakışması çözüldü; `.ivory-nib-svg` opaklığı `0.90` ve gölgesi belirginleştirildi.

### C. Arayüz, Not Editörü, Inspector ve Animasyonlar
- `src/components/Editor/NoteEditor.tsx` & `src/studio.css`: Üst üste binen `.note-editor-header.is-document` barı ve `.studio-document-editor-hint` kaldırıldı; tüm araç çubuğu kontrolleri `--ed-bar-h` (`32px` masaüstü / `36px` dokunmatik) eşit yüksekliğe alındı; 4 mod tek `Görsel ▾` menüsünde, tablet/telefonda font+boyut tek `Iosevka · 17px ▾` tetikleyicisinde toplandı.
- `src/components/Editor/NoteInspector.tsx`: Panel `340px` genişliğe çıkarıldı, minimum yazı boyutu `12px` yapıldı; teknik terimler sadeleştirilip **"Not Özeti"** (kelime, tahmini okuma süresi, paragraf, göreli tarih) kartına dönüştürüldü; ham emojiler yerine Lucide ikonları kullanıldı; tekrar eden dev font/boyut ızgarası kaldırıldı; anlık kopya, dışa aktarma, vurgu rengi (`28×28px`) ve klasör seçimi öne çıkarıldı.
- `src/personal/PersonalApp.tsx` & `src/personal/personal.css`:
  - Telefonda (`<=767px`) `.personal-statusbar` gizlenip çiftlenen alt safe-area boşluğu kaldırıldı; diyaloglar tam genişlik alt sheet oldu.
  - Ana ekrana `2px` vurgu çizgisi, zamana duyarlı selamlama, **"Kaldığın yerden devam et"** kartı, 2×2 (mobil) / 4 sütun (masaüstü) hızlı oluşturma ve mobilde göreli tarih eklendi.
  - GPU hızlandırmalı `--ease-out-expo` geçişleri (`translate3d`, `opacity`), çekmece kayması ve `@keyframes ivory-pop-in` eklendi; `transition: all` kaldırıldı; `prefers-reduced-motion` korundu.

### D. Öğrenci Profili, Pomodoro, LocalSend Eşitleme ve Ayarlar
- `src/types/note.ts`: `AppViewType` birleşimine `'profile'` eklendi.
- `src/utils/studyStats.ts` *(YENİ)*: `'study-stats-v1'` anahtarıyla tek kompakt JSON özet deposu (son 14 günle sınırlı `days`, `totalStudyMin`, `totalFocusAudioMin`, `pomodoroSessions`, `streakDays`, `recordStudyTime`).
- `src/components/ProfileView.tsx` *(YENİ)*: Sol menüden açılan **Profil** ekranı (not/tuval/defter/PDF/kelime sayısı, çalışma & ortam sesi süresi, günlük seri ve 7 günlük köşeli aktivite grafiği).
- `src/personal/PersonalApp.tsx`: Ortam sesi dinleme süresini tek noktadan 60 sn'de bir kaydeden `focusAudio.getSnapshot()` izleyicisi eklendi; Ayarlar'da `<FontPicker>` varsayılan kapalı hale getirildi.
- `src/personal/workspace/compact.ts` *(YENİ)*: **"Notları Optimize Et"** aracı — sahipsiz PDF önizlemelerini (`pruneOrphanPdfPreviews`), boş çizim stroke'larını ve kilitli olmayan notlardaki 5'ten eski satır içi geçmiş kayıtlarını güvenle temizler (CRDT `records/*` yapısına dokunmaz).
- `src/components/Modals/LanSyncModal.tsx`: 3 sekmeli karmaşık arayüz **LocalSend tarzı** tek ekranlı Wi-Fi radarına indirildi (**Ağı Tara** + yakındaki cihaza dokun); manuel IP ve eski kod/PIN akışı **Gelişmiş / Manuel Kod** açılır bölümüne alındı.
- `src/components/Pdf/PdfStudyWorkspace.tsx` & `src/components/Pdf/pdf-study.css`:
  - Tek/iki sayfa ikonları `PdfSinglePageIcon` / `PdfSpreadPagesIcon` ile değiştirildi.
  - Ana süreye (`25:00`) tıklayarak doğrudan özel dakika (`1..180`) girme özelliği eklendi.
  - Altına *"Sürenin kaydedilmesini istiyor musun?"* ve *"Bu süreler profilinde kaydedilecek, motive amaçlı."* seçeneği eklendi.
  - Tablet PDF popover taşması düzeltildi (`min(312px)`, `minmax(0, 1fr)`, kısa etiketler: `Kitap` / `Test Kitabı`, `Normal` / `Sepya` / `Gece`).

---

## Güncelleme 1 — `2026-12-19` (06:31) · Android Depolama Kasası, Köşeli Evrensel UI & PDF Modları (v2.0)

**APK Çıktısı (sonradan v2.1 ile üzerine yazıldı):**
- Boyut: `14,888,492 bytes` (`14.20 MiB`)
- SHA-256: `998C5D83128F65271AF7898D49C07443BB70ECE6C2B09ABBF3AC9AEF5C6E81B4`

### Özet Değişiklikler
- **Android depolama hatası çözüldü:** `MainActivity.kt` içindeki 3 Kotlin↔TS köprü hatası (`exists` vs `found`, callback adı/JSON biçimi ve `saveBackupAsync` argüman sırası/dönüş anahtarı) düzeltildi; `clearPersistedDirectory()` eklendi.
- **Otomatik Dahili Uygulama Kasası:** `src-tauri/src/lib.rs` içine `vault_read`, `vault_write`, `vault_list`, `vault_list_workspaces` Rust komutları eklendi (atomik yazma + path-traversal/symlink koruması). `src/personal/workspace/directory.ts`, `engine.ts` ve `useWorkspace.ts` güncellenerek Android'de sıfır sürtünmeli **"Cihaz kasası aktif"** modu kuruldu.
- **Köşeli Evrensel UI & Ivory Architectural Rail:** `CanvasToolbar.tsx` 44px yüksekliğinde köşeli üst raya dönüştürüldü, `FloatingFastToolbar.tsx` dar ekranlara ölçeklendi, `NoteEditor.tsx` mobil araç çubuğu tek satıra indirildi.
- **Defter (Notebook) klavye & dokunmatik iyileştirmeleri:** `NotebookFontPopover.tsx` otomatik klavye odaklanması yalnızca masaüstü fareye (`pointer: fine`) sınırlandı; `notebook.css` dokunmatik hedefleri `40–44px` yapıldı ve alt sheet görünümü eklendi; `InfiniteCanvas.tsx` `fitNotebook()` genişlik korumasıyla klavye açılınca defterin küçülmesi engellendi.
- **PDF Modları & taşma düzeltmeleri:** `src/types/note.ts`, `PdfLibrary.tsx`, `PdfStudyWorkspace.tsx`, `pdf-study.css` içine **Kitap Okuma Modu (`reading`)** ve **Test Kitabı / Çalışma Modu (`study`)** seçicisi eklendi; `FocusSounds.tsx`, `FontPicker.tsx` ve `LanSyncModal.tsx` mobil/tablet taşmaları giderildi.

---

## Ortam ve Araç Zinciri Notları

- **Kurulu minimum araçlar:** Rust `1.100.1` (`stable-x86_64-pc-windows-gnu` minimal), `aarch64-linux-android` hedefi, OpenJDK `21.0.13.0.2+1`, Android SDK (`compileSdk 36`, `targetSdk 35`, `minSdk 26`), NDK `27.2.12479018`.
- **Geçici araçlar:** `w64devkit`, `gnu-dlltool` ve `ivory-shims` derleme sonrası temizlendi.
- **Windows PC (`.exe`) notu:** Sistemde MSVC `link.exe` / Visual Studio Build Tools kurulu olmadığı için Windows masaüstü `.exe` derlemesi henüz güncellenmedi; güncel `setup apps/Ivory Personal Setup.exe` eski (`2026-11-23`) sürümdür. PC derlemesi alınacağında Visual Studio Build Tools (C++) kurulmalıdır.
- **Eski dokümanlar:** `setup apps/docs/BUILD_NOTES.md` dosyası `2026-11-23` tarihli önceki build notlarını içerir.

---

## Sonraki Olası Adımlar

1. Android tablet ve telefonda v2.1 APK'sını gerçek kullanımda test edip geri bildirim toplamak (özellikle avuç içi reddi, kalem hover mesafesi, lazer akıcılığı, 300 sayfalık PDF ve Profil ekranı).
2. `setup apps/Ivory Personal Setup.exe` masaüstü sürümünü aynı değişikliklerle yeniden derleyip yayınlamak.
3. Gerekirse `src/utils/studyStats.ts` için Profil ekranında sıfırlama/dışa aktarma veya hedef belirleme özelliği eklemek.
4. `oxlint` çıktısındaki eski `react-hooks/exhaustive-deps` ve `react(refs)` uyarılarını (şu an **0 hata**, 108 uyarı) kademeli olarak temizlemek.
