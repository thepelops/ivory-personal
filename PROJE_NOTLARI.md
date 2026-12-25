# Ivory Personal — Proje Notları

> **Proje yolu:** `/home/fedora-pc/Masaüstü/PelopsLab/Ivory Personal`
> **Merkezi arşiv:** `~/Yapay-Zeka-Arsivi/notlar/projeler/ivory-personal.md`

---

## Amaç ve Konsept

Ivory Personal; notlar, defterler, sonsuz tuval, PDF çalışma alanı, görevler, zihin ağı ve ödeme takibini tek yerde birleştiren, çevrimdışı öncelikli kişisel çalışma alanıdır.

**Görsel kimlik / evren:** Gece Defteri uyarlamalı **Obsidian (koyu varsayılan) ↔ Warm Parchment (açık)** çift tema sistemi (`src/personal/theme-tokens.css`):

| Alan | Koyu (Obsidian) | Açık (Warm Parchment) |
| --- | --- | --- |
| Ana zemin | `#09090b` | `#f5f2ec` |
| Kart / Kenarlık | `#111115` / `rgba(255,255,255,0.10)` | `#faf8f4` / `rgba(28,26,34,0.11)` |
| Vurgu (Lavanta) | `#c8bdff` | `#5e4b9c` |
| Sıcak Amber | `#d8b98e` | `#8c6230` |
| Tipografi | `DM Sans` (UI & bold başlık), `Ivory Iosevka` (mono) | aynı |
| Vurgu preset'leri | 9 koyu preset (`lavender`, `crimson`, `terracotta`, `ochre`, `forest`, `teal`, `cobalt`, `plum`, `slate`) — `Ayarlar → Genel → Vurgu rengi` | aynı |
| İmza / Geometri | `2px/4px/8px/10px` keskin köşeler, `border-top: 2px solid var(--accent-primary)` | aynı |

---

## Alınan Kalıcı Tasarım Kararları

- **Sabit Notlar araç çubuğu:** Yüzen kart görünümü yerine üstten kenetlenmiş, gölgesiz, tam genişlik sabit şerit (`position: sticky; top: 0`) kullanılır. Geniş ekranda tek satır, dar/mobil ekranda iki satırlı taşmasız responsive düzen uygulanır.
- **Tekil Ayarlar girişi:** Sağ üstteki çark butonu tüm üst bar varyantlarından kaldırıldı; masaüstünde tek ayarlar girişi sol alt çubuktaki **Ayarlar** öğesidir (mobilde üç nokta menüsünde de yer alır).
- **İkonsuz editoryal modal başlıkları:** `PersonalDialog` başlıklarının solundaki kutulu ikonlar kaldırıldı; üstteki vurgu imza çizgisi ve bold `DM Sans` başlık doğrudan taşır.
- **Düz ve güçlü başlık tipografisi:** İşlemeli `Instrument Serif` kaldırıldı; `--heading` ve geriye dönük `--serif` alias'ı bold `DM Sans` (`700`, popover başlıklarında `600`) olarak tanımlandı.
- **Tema uyumlu özel dropdown (`PersonalSelect`):** Tüm native `<select>` elementleri (`0` kalan) portal tabanlı, klavye erişimli ve temaya tam uyumlu `PersonalSelect` bileşeniyle değiştirildi.
- **9 koyu vurgu rengi preset'i:** `lavender`, `crimson`, `terracotta`, `ochre`, `forest`, `teal`, `cobalt`, `plum`, `slate` preset'leri açık ve koyu temadan bağımsız seçilebilir; serbest renk seçici yoktur.
- **Sade Ödemeler & Cihazları Eşitle:** Ödemeler kartlarındaki tekrarlayan vurgu üst çizgileri kaldırıldı; `Cihazları Eşitle` içindeki sol büyük ikon kutuları temizlendi.
- **Maskotsuz kompakt Profil başlığı:** `ProfileView` üst kartındaki baykuş maskotu kaldırıldı; sol blokta selamlama ve açıklama, sağ blokta `Çalışma sürelerimi hatırla` anahtarı olacak şekilde iki sütunlu kompakt ve keskin (`rounded-lg`) düzene geçildi.
- **Odaklanma modunda tek kontrol:** Sağ üstteki yüzen çıkış butonu kaldırıldı; üst bar odaklanma modunda tüm cihazlarda görünür kalır ve çıkış yalnızca üst bardaki butondan yapılır.
- **Üç nokta menüsü kararmasız:** `.personal-mobile-more-shade` şeffaftır; dışarı tıklayınca kapanır ama ekranı karartmaz.
- **Net defter kapağı hover'ı:** Hover'da `scale()` ve `filter: drop-shadow(...)` kullanılmaz; yalnızca tam piksel `translateY(-4px)` ve `box-shadow` geçişi uygulanır ki yazılar bulanıklaşmasın.
- **Halka hızlı araç çubuğu & Stüdyo Paleti:** Polar koordinatlar tam piksele yuvarlanır, renk noktası halkaları tam piksel (`2px`/`4px`) çizilir; `Stüdyo Paleti` sekmeleri `flex` ile taşmadan ve kesilmeden yerleşir.
- **Cihazları Eşitle (LAN Sync):** Eski yuvarlak Tailwind sınıfları ve çift mor nokta kaldırılıp `.lan-sync-*` sınıflarıyla Obsidian ↔ Warm Parchment token'larına taşındı; `Otomatik eşitle` anahtarı `SettingsModal` ile aynı `.personal-sharp-switch` bileşenini kullanır.

- **Bağlantılar (Zihin Ağı) özellik bayrağı arkasında:** `src/personal/featureFlags.ts` (`isGraphFeatureEnabled()`) varsayılan olarak `false` döner; menüde `Bağlantılar · Yakında` olarak pasif görünür, kod silinmez. Yerelde açmak için `localStorage.setItem('ivory:enable-graph', '1')` veya `VITE_ENABLE_GRAPH=true npm run dev`.
- **Editoryal Çalışma Panosu (Profil):** `ProfileView` bütünleşik üst kart (tarih, selamlama, anahtar ve 3'lü metrik şeridi) + 2 sütunlu bento düzeninde (solda CSS token'larına bağlı 7 günlük ritim grafiği, sağda 2×2 kütüphane karoları ve `Kaldığın Yerden Devam Et` listesi) yeniden kuruldu.
- **Görevler / Kanban etkileşimi:** Keskin kare onay kutuları (`20×20px`), büyütülmüş görev yazısı (`14.5px`) ve PC + mobil destekli pointer-event sürükle-bırak (tutamak veya mobilde basılı tutma ile doğrudan sütunlar arası taşıma) eklendi.
- **Türkçe öncelikli GitHub kimliği:** Repo açıklaması, `README.md`, `SECURITY.md` ve `v0.3.3` sürüm notları AI-slop'suz, sakin ve net bir tonla **Türkçe öncelikli + altına İngilizce** yapısına geçirildi.
- **Marka İkonu & Logo ("Kesik Sütun `i` Monogramı"):** Eski stok belge+kalem ikonu yerine %100 SVG master tabanlı yeni imza benimsendi — 45° sağ üst kesikli fildişi/mürekkep sütun (`currentColor`) + üst yatay odak şeridi (`var(--accent-primary)` / launcher'da Sıcak Amber `#d8b98e`). Tek kaynak boru hattı: `public/brand/ivory-mark.svg`, `public/favicon.svg`, `src-tauri/icons/source/*.svg` → `scripts/generate-brand-icons.mjs` → `tauri icon` (masaüstü PNG, Windows `.ico`/Store, macOS `.icns`, `ios/`, Android adaptive + monochrome) ve Linux `hicolor` (32/64/128/256/512).

---

## Güncel Durum (2026-12-24)

- **Faz 0 + Atık Temizliği + Faz 1 + Faz 2.1 + Faz 2.2 tamamlandı:**
  - `MIMARI_PLAN.md` eklendi; ölü `FontPreview.tsx`, `docs/superpowers/` (`docs/`) ve `test-results/` temizlendi; 72 `backdrop-filter: blur` ve 15 Tailwind `transition-all` kaldırıldı; `FloatingFastToolbar` sürükleme re-render'ları kaldırıldı.
  - **`crates/ivory-core` (Tauri'den bağımsız Rust çekirdek):** SQLite WAL + FTS5 Türkçe/eş anlamlı arama (`store.rs`, `search.rs`), düz tablolu LCS diff (`diff.rs`), Web Crypto ile %100 byte-uyumlu AES-256-GCM/PBKDF2 şifreleme (`crypto.rs`) ve LWW sync + SHA-256 logo doğrulama (`sync.rs`) hazır (`15/15` Rust testi geçti).
  - `src-tauri` üzerinden `spawn_blocking` ile `PersonalApp`, `CommandPalette`, `TimeMachineModal` ve `crypto.ts` köprüleri bağlandı (Node/web fallback korunuyor).
  - Doğrulama: `cargo check` 0 hata/uyarı, `oxlint` 0 hata, `build` geçti (`2.33s`), `test:unit` 35/35 geçti.
  - **Tüm platform paketleri derlendi:** Linux RPM (`10.78 MiB`) + AppImage (`108.21 MiB`) + yerel kurulum (`~/.local/bin/ivory-personal`, `15M`), Windows NSIS (`9.55 MiB`), Android imzalı universal APK (`29M`, `aarch64` + `armv7`).
  - **Performans Modu (9. Tur):** Genel UI animasyon/transition'lar kapatıldı (yalnızca `.radial-fast-wrap` ve spinner'lar açık), `RichDocumentView` son `backdrop-blur-xs` kaldırıldı, `FloatingFastToolbar` sürükleme FPS'i düzeltildi (`rAF` ertelemesi kaldırıldı, sub-pixel + `display: none` + `isolation: isolate`), yerel Linux ikilisi güncellendi.
  - **Nihai karar — Yol A (11. Tur):** Mevcut Tauri v2 + `crates/ivory-core` (Rust) ile devam. Flutter denemesi (`apps/`, `crates/ivory-core-ffi`) ve eski `0.3.0` artıkları temizlendi.
  - **Faz 2.3 (12. Tur — Ödeme Motoru Rust'ta):** `crates/ivory-core/src/payments.rs` (0 yeni crate; tarih/recurrence/kur/cari ay/yıllık özet/aciliyet), `core_compute_payment_analytics` (`spawn_blocking`) ve `PaymentsView.tsx` köprüsü (TS fallback korunarak) eklendi.
  - **`v0.3.4` GitHub Yayını (2026-12-25):** Sürüm `0.3.4` (`versionCode 3004`) yapıldı; `README.md` ve depo bilgileri güncellendi; eski yerel/GitHub sürümleri (`v0.3.3`, `v0.3.0`) kaldırılıp yalnızca `v0.3.4` (Linux RPM/AppImage, Windows NSIS, Android APK, `latest.json`) yayınlandı.
  - **14. Tur (Acil Güncelleme — LocalSend Eşleme + PDF Ham Kalite/Kopya, `v0.3.5`):** `src-tauri/src/lan.rs` ve `src-tauri/src/pdf_storage.rs` ile GitHub `v0.3.5` yayınlandı.
  - **15. Tur (`v0.3.6` — İzinsiz Android Tarayıcı Güncellemesi, Üst Şerit & PDF Kaynak Yolu):** `REQUEST_INSTALL_PACKAGES` izni kaldırıldı, Android'de doğrudan tarayıcıdan APK indirme (`openExternalUrl`), masaüstünde canlı `%` / `MB` stream indirme + `open_release_url` eklendi. Tam ekran güncelleme modalı yerine üstten açılan, `×` ile kalıcı kapatılabilir şerit (`Detaylar` + `GitHub`) getirildi. `SettingsModal` sabit `v0.3.3` yerine `getVersion()` okur. `pdf_storage.rs` `read_source_or_copy` ile `sourcePath` kayıtlı PDF'leri doğrudan ana kaynaktan okuyup değiştiyse yerel kopyayı günceller.
  - **16. Tur (Akıllı Ham PDF Kalitesi + Çizim Önceliği):** `pdfQuality.ts` politika motoru (`balanced` / `high` / `raw`, cihaz bazlı `localStorage: ivory-pdf-quality`), `pdfClient.ts` gerçek `actualScale` + `renderRegion` (viewport tile) çizimi, `pdfWorkspace.ts` aktif sayfa ham / komşular dengeli / Pen-First Guard (`notifyInkInteraction`) / `capped` sonsuz döngü koruması, `InfiniteCanvas.tsx` bellek içi sayfa bazlı çizim indeksi + `pdfCanvas` ayrı DPR bütçesi + `0.85×` çift render temizliği, `canvasScene.ts` `imageSmoothingQuality = 'high'` + tile bindirme ve `PdfStudyWorkspace.tsx` `Görünüm → Görüntü Kalitesi` seçicisi + `1.2 sn` çizim kayıt debounce (zorunlu flush'lı) tamamlandı.
  - **17. Tur (`v0.3.8` — Ham PDF Üzerine Kaydetme, Kayıt Bildirimi & Çift Menü Düzeltmesi):** `pdf-lib` + `@pdf-lib/fontkit` ile `pdfExport.ts` (çizim/fosforlu/şekil/metin/Türkçe yapışkan not), `pdf_storage.rs` (`read_path_file`, `write_annotated_pdf`, `.base.pdf` temiz taban + `lastExportedHash` ile çift çizim önleme), masaüstünde `sourcePath` kaydı, PDF/Defter/Tuval/Odak modlarında görünür kayıt toast'ı + buton spinner'ı + anında flush ve masaüstünde sızan üç nokta / çift **Şimdi kaydet** CSS özgüllük hatası düzeltildi.
  - **18. Tur (`v0.3.9` — Android SAF Üzerine Yazma & Resim/Çıkartma Aktarımı):** `MainActivity.kt` (`pickPdfFilesAsync`, `writePdfUriAsync`, `deleteTempFile` — `ACTION_OPEN_DOCUMENT` / `ACTION_CREATE_DOCUMENT` + `rwt` stream), `pdf_storage.rs` (`annotatedPath`), `pdfExport.ts` (döndürülmüş PNG/JPEG/WebP resimler + çıkartmalar), masaüstü `.pdf` uzantı tamamlama ve yerel Linux kurulum güncellemesi tamamlandı.
- **Sıradaki adım:** Gerçek cihazlarda (Linux, Windows, Android) büyük test kitabı PDF'leriyle uçtan uca üzerine yazma doğrulaması.
- **GitHub durumu:** Yalnızca dokümanlar (`README.md`, `SECURITY.md` → commit `3cf0308`), repo About açıklaması ve `v0.3.3` release notları güncellendi. Yerel UI/Rust değişiklikleri kullanıcı onayı beklenmeden **push edilmedi**.
- Yedekler: `_yedek/2026-12-24_ui-duzeltmeleri/`, `_yedek/2026-12-24_tipografi-renk-maskot/`, `_yedek/2026-12-24_ui-profil-gorevler-github/`, `_yedek/2026-12-24_ikon-logo-yenileme/`, `_yedek/2026-12-24_faz0-faz1-akicilik-temizlik/`, `_yedek/2026-12-24_faz2-1-ivory-core/`, `_yedek/2026-12-24_faz2-2-crypto-sync/` (`.gitignore` içinde kayıtlı).

---

## Doküman İndeksi

| Dosya | İçerik |
| --- | --- |
| [CHANGELOG.md](CHANGELOG.md) | Tarih sıralı değişiklik ve doğrulama kaydı |
| [MIMARI_PLAN.md](MIMARI_PLAN.md) | Kademeli Rust çekirdek (`ivory-core`), performans ve opsiyonel Flutter yol haritası |
| [src/personal/theme-tokens.css](src/personal/theme-tokens.css) | Tek kaynak çift tema tasarım değişkenleri |
