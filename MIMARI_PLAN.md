# Ivory Personal — Mimari Dönüşüm ve Performans Planı

> **Oluşturulma:** 2026-12-24
> **Hedef:** Hiçbir özelliği kaybetmeden **daha düşük RAM/CPU kullanımı**, **gecikmesiz ekran geçişleri**, **akıcı yüzen araçlar/tuval** ve **PC (Linux/Windows) + Android için tek ortak Rust çekirdeği (`ivory-core`)**.

---

## Temel Karar: Kademeli "Rust Çekirdek Önce" Stratejisi

Direkt sıfırdan Flutter veya saf Rust GUI'ye atlamak yerine **emek kaybı sıfır** olan 3 fazlı yol benimsendi:

```mermaid
flowchart LR
    F0["Faz 0: Yedek & Plan"] --> F1["Faz 1: Atık Temizliği & Acil UI/GPU Akıcılık"]
    F1 --> F2["Faz 2: crates/ivory-core (Rust + SQLite WAL + FTS5)"]
    F2 --> K{"Performans & RAM Tatmin Etti mi?"}
    K -- "Evet" --> DONE["Tauri v2 + Rust Çekirdek (%0 özellik kaybı)"]
    K -- "WebView'u tamamen atalım" --> F3["Faz 3 (Opsiyonel): Flutter + hazır ivory-core"]
```

### Neden Bu Sıra?
- **Sıfır boşa giden emek:** İleride Flutter'a geçilse bile önce `ivory-core` Rust çekirdeğinin yazılması gerekir; Faz 2'deki işin %100'ü doğrudan taşınır.
- **Sıfır özellik kaybı:** Mevcut Obsidian ↔ Warm Parchment teması, 3D sayfa çevirmeli Defter, Sonsuz Tuval, PDF çalışma alanı, Zengin Editör ve Kanban kesintisiz korunur.
- **En hızlı somut kazanç:** Linux WebKitGTK ve Android WebView'u boğan `backdrop-filter: blur`, gereksiz React re-render'ları ve JS ana iş parçacığı yükleri hemen temizlenir.

---

## Faz 0 — Yedek & Baz Durum
- `_yedek/2026-12-24_faz0-faz1-akicilik-temizlik/` yedeği alındı.
- Bu yol haritası (`MIMARI_PLAN.md`) ve `PROJE_NOTLARI.md` indeksi oluşturuldu.

## Faz 1 — Proje Atık Temizliği + Acil UI/GPU Akıcılık *(Bu tur)*
- **Temizlik:**
  - Referansı olmayan ölü bileşen (`src/components/FontPreview.tsx`) silindi.
  - Eski tek seferlik AI plan/spec artıkları (`docs/superpowers/`) ve geçici Playwright çıktı klasörü (`test-results/`) temizlendi.
  - `oxlint` ile kullanılmayan import/değişken taraması yapıldı.
- **GPU & Geçiş Akıcılığı:**
  - Tüm CSS ve TSX inline `backdrop-filter: blur(...)` / `-webkit-backdrop-filter: blur(...)` katmanları kaldırıldı; yüzeyler keskin, opak ve okunaklı token zeminlere (`--bg-card`, `--chrome`) çekildi.
  - Yüzen hızlı araç çubuğunda (`FloatingFastToolbar`) sürükleme sırasındaki gereksiz React state re-render'ları kaldırıldı (`is-dragging` sınıfı doğrudan DOM ref üzerinden yönetiliyor); sürüklenirken gizli alt düğmeler kompozitörden çıkarıldı (`visibility: hidden`).
  - Sık etkileşimli öğelerdeki maliyetli `transition: all` kuralları ucuz özelliklere (`background-color`, `border-color`, `color`, `opacity`, `transform`) daraltıldı.

## Faz 2 — `crates/ivory-core` (Rust Ortak Çekirdek) *(Devam ediyor)*
PC ve Android'in ortak kullanacağı, Tauri'den tamamen bağımsız Rust kütüphanesi:
- **Faz 2.1 — Tamamlandı (2026-12-24):**
  - `crates/ivory-core` oluşturuldu (`rusqlite` bundled + `serde`).
  - `src/store.rs`: **SQLite WAL + FTS5** yerel arama indeksi (`notes_meta` + `notes_fts`); kilitli notların içeriği veritabanına **asla** düz metin yazılmaz, çöpteki notlar indekslenmez.
  - `src/search.rs`: Türkçe karakter katlama, hafif ek kökleyici, eş anlamlı genişletme ve güvenli FTS5 sorgu üretici.
  - `src/diff.rs`: `textDiff.ts` ile birebir uyumlu, düz bellek tablolu LCS satır diff motoru.
  - `src-tauri/src/lib.rs`: `core_sync_search_index`, `core_search_notes`, `core_compute_diff` komutları `spawn_blocking` ile UI thread'ini hiç bloklamadan bağlandı.
  - `src/utils/rustCore.ts`: `PersonalApp.tsx` (debounced 450ms senkron), `CommandPalette.tsx` (FTS5 arama) ve `TimeMachineModal.tsx` (async diff) köprüleri web fallback'i korunarak entegre edildi.
  - Faz 1'den kalan 4 TSX dosyasındaki (`RichDocumentView`, `TasksKanban`, `FocusSounds`, `ProfileView`) 15 Tailwind `transition-all` sınıfı temizlendi (`0` eşleşme).
- **Faz 2.2 — Tamamlandı (2026-12-24):**
  - `src/crypto.rs`: Saf Rust **PBKDF2-HMAC-SHA256 (100k) + AES-256-GCM** ve `hash_password` (gerçek Web Crypto vektörüyle **%100 byte-uyumlu** doğrulandı; `encrypt_batch`/`decrypt_batch` dahil).
  - `src/sync.rs`: **LWW merge** (silme tombstone korumalı, sıra koruyan) ve **SHA-256 logo asset doğrulama** (path traversal korumalı).
  - `src-tauri/src/lib.rs`: `core_hash_password`, `core_encrypt_text`, `core_decrypt_text`, `core_encrypt_batch`, `core_decrypt_batch` ve `core_merge_lww` komutları `spawn_blocking` ile bağlandı.
  - `src/utils/crypto.ts`: Node unit test uyumluluğunu bozmadan (`__TAURI_INTERNALS__.invoke` kontrolü) Tauri'de Rust çekirdeğini, web/Node'da Web Crypto fallback'ini kullanır.
- **Faz 2.3 — Tamamlandı (2026-12-25):**
  - `src/payments.rs`: Sıfır dış crate bağımlılıklı Gregoryen tarih/recurrence (`days_in_month`, `advance_period`, `project_plan_dates_in_month`), kur çevrimi (`convert_minor`), `compute_monthly_burden`, `compute_current_month_progress`, `compute_yearly_summary`, `get_plan_urgency` ve `compute_payment_analytics`.
  - `src-tauri/src/lib.rs`: `core_compute_payment_analytics` async `spawn_blocking` komutu eklendi.
  - `src/utils/rustCore.ts` & `src/components/Payments/PaymentsView.tsx`: Tauri'de Rust analitiği, web/test ortamında ve ilk karede senkron TS fallback (sıfır flicker).

## Faz 3 — Flutter Denemesi İptal & Nihai Karar *(2026-12-25)*
- **Karar:** **Yol A — Mevcut Tauri v2 + `crates/ivory-core` (Rust)** ile devam edilecek.
- **Gerekçe:** Mevcut ~60 bin satırlık arayüz ve tüm özelliklerin sıfır kayıpla korunması öncelikli; Flutter prototipi (`apps/ivory_flutter`) ve C-ABI köprüsü (`crates/ivory-core-ffi`) yalnızca teknik doğrulama olarak denendi ve proje kökünden temizlendi *(isteğe bağlı gelecekte tekrar açılabilir, sistemdeki `~/.local/flutter` dokunulmadı)*.
- **Son durum:** Linux (RPM + `~/.local/bin/ivory-personal`), Windows (NSIS Setup) ve Android (imzalı universal APK) paketlerinin tamamı **Faz 1 + Faz 2.1 + Faz 2.2 (`ivory-core`) + Performans Modu (animasyonsuz + yüzen widget FPS)** sürümüne eşitlendi.
- **Sıradaki geliştirme odağı (isteğe bağlı):** Ödeme motoru (`paymentCore`) ve ana veri katmanının `crates/ivory-core` içine taşınması (Faz 2.3).

---

## Doğrulama Kriterleri (Faz 1)
- `grep -rn "backdrop-filter:\s*blur\|backdropFilter:" src/` → 0 eşleşme
- `npm run lint` → 0 hata
- `npm run build` → 0 hata (`tsc -b && vite build`)
- `npm run test:unit` → 35/35 geçer
