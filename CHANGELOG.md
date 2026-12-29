# Değişiklik Günlüğü

## 1.0.0 — Tek Tel (B2) WebGL2 Wire-O Birleştirme ve Gölgelendirme — 30 Aralık 2026

- **Gerçekten tek tel (idle + animasyon):** Sabit durumdaki SVG tel ile sayfa çevirme animasyonundaki WebGL2 3D tel arasındaki görsel fark ve beyaz patlama sorunu giderildi. Yeni `staticSpiralRenderer.ts` modülü boşta duran `.notebook-binding-front` `<canvas>` katmanını **aynı** `buildSpiralMesh`, shader ve `CAMERA_DISTANCE_FACTOR = 4.2` perspektif matrisiyle (`buildSubRectProjectionMatrix`) on-demand (sürekli rAF döngüsü olmadan) çizer; WebGL2 aktifken `.notebook-binding-rear` SVG yalnız delik içi gölge/duvar katmanlarını render eder (`rearWire` kapalı, çift tel sıfır). WebGL2 yoksa otomatik SVG yedeğine düşer.
- **Fırçalanmış çelik shader & kâğıt üstü gölge:** `pageTurnRenderer.ts` içinde `SPIRAL_FRAG_SRC` enerji-korunumlu `mix` specular, dikey `wire-arch` kavis karartması (`uArchBounds`), delik giriş AO'su ve kalın koyu çelik dış kontur (`smoothstep(0.26, 0.60, ndv)`) ile kalibre edildi; `readWirePalette` 1×1 canvas piksel örnekleme + `parseCssColor` yedeğiyle güçlendirildi. `SPIRAL_SHADOW_*` ile 18 delikten dışlanmış ön-tel düşen gölgesi hem boşta hem çevirme başında eklendi.
- **Saf projeksiyon testleri & doğrulama:** `sceneBounds`, `buildProjectionMatrix`, `buildSubRectProjectionMatrix`, `CAMERA_DISTANCE_FACTOR` ve `DEFAULT_WIRE_PALETTE` `pageTurnGeometry.ts`'e taşınıp `pageTurnRenderer.ts`'ten re-export edildi. `npm run build` exit 0, `npm run test:unit` (**54/54**), Playwright Chromium E2E (**35/35**), koyu (Mora) / açık (Fildişi) / koyu kâğıt stoklarında idle + `p=0.23/0.47/0.52/0.73` canlı kareler (`console.error: 0`, `pageerror: 0`) doğrulandı.

## 1.0.0 — Yeni Defter Editöryal Atölye Diyaloğu — 30 Aralık 2026

- **Notlar tarzı kutusuz yeniden tasarım (`CreateNotebookDialog.tsx` & `create-notebook-dialog.css`):** Kutu/kart yığını kaldırılıp `PersonalDialog` (`size="lg"`, `min(820px, calc(100vw - 32px))`) içinde tek `1px` dikey ayraçlı 2 bölmeli yüzeye geçildi. Sağ bölmede küçük üst-bilgi + canlı tarih, çerçevesiz `24px` bold editoryal başlık inputu ve saç kılı ayraçlarla hizalı özellik satırları (`Yapı`, `Kâğıt`, mini kâğıt kartelalı `Ton`, tek satır `Kapak` + canlı ad, `Klasör`) kuruldu.
- **Yüksek işçilikli canlı SVG önizlemeler:** Çift Sayfa için 5 düğümlü SVG iplik dikişi + `Newsreader` canlı başlık + `— 1 —`/`— 2 —` folio; Tek Sayfa için `linearGradient` fırçalanmış çelik tonlu 10'lu SVG çift-halkalı Wire-O spiral + delik gölgeleri + mikro perforasyon. Altında kesilmesiz 2 satırlı editoryal künye ve footer solunda kısayol ipucu (`Enter ile oluştur · Esc ile kapat`).
- **Doğrulama:** `npm run build` exit 0 (`2.23s`), Playwright Chromium (`personal-ui` **15/15**, `personal-notebook-typing` **7/7**), açık/koyu/Tek/Çift/mobil (`MOBILE_OVERFLOW: false`, `console.error: 0`, `pageerror: 0`) canlı ekran görüntüleri doğrulandı.

## 1.0.0 — Çift Sayfa Lay-Flat Smyth-Sewn İplik Dikişli Tasarım & 620ms Yatay WebGL2 Fiziği — 30 Aralık 2026

- **Jüri kararı & düz `z=0` mimari:** 4 `Gemini Helium (High)` jüri üyesinin oy birliğiyle (35.0/40) Aday 1 (`Lay-Flat Smyth-Sewn`) seçildi. `spreadCurve.ts` silindi; `InfiniteCanvas.tsx`, `canvasScene.ts`, `NotebookReader.tsx` ve `notebook.css` üzerindeki tüm eğri/skew/`rotateY`/`.notebook-spread-lighting` yükü temizlendi (çift sayfada incremental `liveInk` ve `predictedStrokeTail` geri açıldı).
- **Veri modeli & metrikler:** `notebookModel.ts` içinde `PAGE_GUTTER = 4` (`PAGE_OFFSET = 599`, `SPINE_X = 597`; `localElements` sayfa-yerel olduğu için %100 geriye dönük güvenli). `notebookTypography.ts` ile yazı sütunu `527px`'e (`36px` dış, `32px` iç pay) genişledi; çizgiler dikiş merkezinden `30px` uzakta 19 simetrik sütun.
- **İplik dikiş & ince yan kapak:** `notebookPaperRenderer.ts` içinde kurdele ve şiraze kaldırıldı. Ortada `drawSmythSewnThread` (`pitch: 20px`, `10.5px` uzunluk, `2.1px` kalınlık, `0.85px` iğne delikleri, açık/koyu/Matrix tonları, düşük zoom AA) + zero-pop ortak `drawLayFlatEdgeMicroShade` eklendi. Yalnız sol/sağ dış kenarlarda `8px` ince keten kapak ve `3.5px` 4-katmanlı düz sayfa kalınlığı; üst/alt `1px` düz temiz kenar. `CreateNotebookDialog` ve `.type-double` önizlemeleri aynı dile geçirildi.
- **Yatay `620ms` WebGL2 fiziği:** `pageTurnTexture.ts` (`PAGE_TURN_DURATION = 620`), `pageTurnGeometry.ts` (`curlPeak: 0.22`, lag `0.25`, `twist: 0.13`, `bowBell: 0.014`) ve `pageTurnRenderer.ts` (temiz `N·L` ve cast shadow) güncellendi. Tek sayfa Wire-O (`860ms`, `minLipZ = 0`) ve 7 `z-index` invariantı korundu.
- **Doğrulama:** `npm run build` exit 0, `test:unit` (**53/53**), Playwright Chromium (`personal-notebook-typing` **7/7**, `personal-ui` **15/15**), `Yeni defter` önizlemesi, açık/koyu/Matrix kâğıt ve `620ms` yatay WebGL2 çevirme orta karesi (`console.error: 0`, `pageerror: 0`) doğrulandı.

## 1.0.0 — Çift Sayfa Editöryal 3D Tasarım & Tek Sayfa Fiziksel Wire-O Tel Geçişi — 30 Aralık 2026

- **Çift sayfa tek sürekli açık yaprak & fiziksel `N·L` oluk gölgesi:** `notebookPaperRenderer.ts` içindeki yapay `20px` köprü ve iç kenar çift dikey çizgileri (`x=595/615`) kaldırıldı; iki sayfa `traceContinuousSpread` ile tek sürekli path olarak çiziliyor. Kaba kesikli dikiş ve sert iç çerçeve kaldırılıp ince keten kapak, temiz dış yaprak yığını ve kavis arkası ince şiraze eklendi. `spreadCurve.ts` (`SPREAD_ARCH_SPAN = 200`, `SPREAD_ARCH_DEPTH = 0.036`, `spreadSurfaceZ`, `spreadNormalX`, `spreadShadeProfile`), `notebook.css` (`.notebook-spread-lighting` zero-banding `N·L` gölge + `::after` bombe tepesi ışığı, `.notebook-static-sheet` `box-shadow: none`), `notebookTypography.ts` (`58px` iç oluk payı, `rotateY(±3.2deg)`) ve `InfiniteCanvas.tsx` işaretçi ters dönüşümü güncellendi.
- **Tek sayfa fiziksel Wire-O tel geçişi & sıfır çift tel:** `pageTurnGeometry.ts` (`spiralRingMetrics`, `holeY=14`, `centerY=-4`, `radiusY=18`, `radiusZ=16.5`, `minLipZ = 0`), `pageTurnRenderer.ts` (duran SVG ile uyumlu `28×12` tel mesh + `--nb-wire-*` tokenları, `180°` üst kenar feather + `uFoldProgress > 0.72` sönümlenme), `PageTurn.tsx`, `NotebookReader.tsx` ve yeni `page-turn.css` ile WebGL2 çevirme boyunca duran DOM `.notebook-binding` SVG teli gizlenip bitiş/fallback anında sıçramasız geri getiriliyor.
- **Doğrulama:** `npm run build` exit 0, `test:unit` (**53/53**), Playwright Chromium (`personal-notebook-typing` **7/7**, `personal-ui` **15/15**), çift sayfa açık/koyu kâğıt ve tek sayfa `%26 / %48 / %72` canlı kareler (`console.error: 0`, `pageerror: 0`) doğrulandı.

## 1.0.0 — Çift Sayfa Sessiz Editöryal 3D Bombeli Oluk — 29 Aralık 2026

- **Ortak 3D bombe eğrisi (`spreadCurve.ts`):** Çift sayfa ciltli defterde ortadaki cilt kırılımına (`SPINE_X = 605`) doğru $C^2$ yumuşak kıvrımlı `flatToSpreadPoint` / `spreadToFlatPoint` dönüşümleri eklendi (saf, import-free modül).
- **Kâğıt, kapak, çizgiler ve yumuşak ışık/gölge:** `notebookPaperRenderer.ts` üst/alt kâğıt kenarlarını, `ruled`/`grid`/`dots` çizgilerini ve alt yaprak yığınını 3D kavisle büktü; şiraze ve organik oluk köprüsü eklendi. `NotebookReader.tsx` ve `notebook.css` içinde sert dikiş çizgisi ve düz alt DOM `box-shadow` kaldırılıp hem yazıların hem çizimlerin üstünden geçen `.notebook-spread-lighting` (multiply gölge + ayrı `::after` bombe tepesi ışığı) eklendi.
- **Çizim ve yazı 3D uyumu:** `canvasScene.ts` ve `InfiniteCanvas.tsx` çift sayfa çizim noktalarını (kalem, kurşunkalem, fosforlu) ve şekil/metin/görsel dönüşümlerini bombeye birebir oturttu; `screenToCanvas` ters dönüşümle kalem ucunu tam yüzeye kilitledi. `notebookTypography.ts`, `NotebookPageEditor.tsx` ve `notebookPageTextCanvas.ts` iç olukta Sessiz Editöryal Pay (Safe Zone) bıraktı ve metin katmanına CSS 3D `perspective(1700px) rotateY(±2.8deg)` uyguladı.
- **Doğrulama:** `npm run build`, `test:unit` (**53/53**), `personal-notebook-typing.spec.ts` (**7/7**) ve `personal-ui.spec.ts` (**15/15**) geçti; canlı açık kâğıt ekran görüntüsünde (`console.error: 0`, `pageerror: 0`) eğrisel kâğıt, metin, kalem çizgisi ve oluk gölgesi doğrulandı.

## 1.0.0 — Faz 4 (Defter Sayfa Tasarımı & WebGL2 3D Z-Buffer Sayfa Çevirme Motoru) — 29 Aralık 2026

- **Duran defter sayfası tasarımı ve GPU katman ölçeklemesi:** `NotebookBinding.tsx` içindeki tüm sabit hex/rgb/rgba renkler kaldırılıp CSS tokenlarına (`--nb-wire-*`, `--nb-hole-*`) bağlandı; spiral delik çevresine temas gölgesi ve zımba kenar kalınlığı eklendi. `NotebookReader.tsx` ve `notebook.css` ile Tek Sayfa yaprak yığını/bombeli spiral derinliği, Çift Sayfa dış yığın ve orta oluk/dikiş gölgesi ile GPU `transform: scale(zoom)` ölçeklemesi eklendi.
- **WebGL2 3D Z-buffer sayfa çevirme motoru:** `pageTurnTexture.ts` PNG encode/decode yükü kaldırılıp doğrudan `HTMLCanvasElement` → GPU dokusuna geçildi. `pageTurnGeometry.ts` (`32×16` vertex grid, yay uzunluğu korumalı kıvrım, `hingeZ = 0` menteşe sabitleme ve twin-loop 3D spiral tel mesh), `pageTurnRenderer.ts` (`WebGLPaperTurnRenderer`, `DEPTH_TEST` / `gl.LEQUAL`, `gl_FrontFacing` ön/arka yüz, `discard` delik şeffaflığı, `N·L` kâğıt ışığı, temas gölgesi) ve `PageTurn.tsx` (CSS 3D fallback destekli) yenilendi.
- **Doğrulama:** `npm run build`, `tsc -b --noEmit`, `test:unit` (**53/53**), tüm Playwright E2E spec'leri (**35/35**; `personal-notebook-typing.spec.ts` **7/7**) geçti.

## 1.0.0 — Faz 3 (Bağlantılar Merkezi, Profil Yenilemesi & Tuval Toolbar) — 29 Aralık 2026

- **Bağlantılar Merkezi:** `MindNetworkView.tsx` + yeni `mind-network.css` ve `LinksDialog.tsx` yenilendi. Üstte `Liste / Zihin Ağı` çift mod geçişi (`SegmentedControl`), gerçek `{totalNodes} düğüm · {totalLinks} bağlantı` başlığı, `SearchInput` + canlı adet rozetli tür filtre çipleri (`Tümü`, `Not`, `Defter`, `Tuval`, `PDF`), Liste modunda `EntityCombobox` ile hızlı bağ kurma / kaynak rozetli satırlar, Zihin Ağı modunda boş durum (`İlk Bağlantıyı Kur`) ve kenar türü lejantı eklendi.
- **Profil yenilemesi:** `ProfileView.tsx` iç içe kart yığınından çıkarılıp tek yüzey + ince `1px` ayraçlı, `tabular-nums` KPI bandı ve 2 sütunlu (`Son 7 gün` SVG grafiği + `Kaldığın yerden devam et` / `Yaklaşan sorumluluklar`) tam genişlik düzenine çekildi.
- **Tuval araç çubuğu (`CanvasToolbar`):** Dar ekran kısıtı (`canDockVertically`) kaldırıldı; `Üst` / `Sol` / `Sağ` sabit 3'lü konum seçici, dikey modda sabit baş/son + kayan orta bölüm, Zen açma şeridinde 4 buton (`.ivory-rail-reveal-bar`) eklendi. Chromium'da `console.error` üreten `focusgroup="toolbar wrap"` özniteliği temizlendi ve `800×700` dikey `Sol` dock üst boşluğu düzeltildi.
- **Doğrulama:** `npm run build`, `tsc -b --noEmit`, `test:unit` (**53/53**), Chromium E2E (**28/28**), `console.error: 0` ve `pageerror: 0` geçti.

## 1.0.0 — Faz 2 (Ortak Modal Sözleşmesi, EntityCombobox, Oluşturma Akışları & Ayarlar SVG Tema Kartları) — 29 Aralık 2026

- **Ortak modal, seçici ve menü sözleşmesi:** `PersonalDialog` boyut ölçeği (`sm`/`md`/`lg`/`xl`), sabit `footer` ve mobil tam ekran özgüllük kuralı (`100dvh`) netleştirildi; deprecated `icon` prop'u kaldırıldı. `PersonalSelect` Türkçe arama, portal ölçümü ve klavye/ARIA ile güçlendirildi ve `EntityCombobox` eklendi. `ItemActionMenu` tam klavye gezintisi ve sıçramasız ilk kare konumlamaya geçti.
- **Ayarlar penceresi ve mini SVG tema kartları:** 5 dengeli, ikonlu sekmeye (`Görünüm ve Genel`, `Editör ve Defter`, `Ödemeler`, `Veri ve Eşitleme`, `Hakkında`) geçildi; masaüstünde `920×640` ve mobilde tam ekran `390×844` düzeni sağlandı. `Sistem`/`Açık`/`Koyu` kartlarında tam boy keskin SVG önizlemeler (`183×98px`, `Sistem` 50/50 dikey bölünme) ve canlı vurgu rengi yansıtması eklendi.
- **Oluşturma akışları:** `CreateNotebookDialog` tek sayfa spiral ve çift sayfa ciltli canlı önizleme, 5 tek satır kâğıt rengi, hizalı `+` özel renk butonu ve `NotebookLibrary` `paperColor` bağlantısıyla yenilendi. `Yeni not` / `Yeni tuval` (`createPrompt`), `PaymentPlanDialog` (hızlı 3 alan + katlanabilir `Detaylar`), `RecordPaymentDialog`, `PaymentsView` diyalogları ve `AddPdfDialog` ortak `FormField` / `SegmentedControl` / `Vazgeç` sözleşmesine çekildi.
- **E2E ve doğrulama:** `personal-ui`, `personal-folders-layout`, `personal-payments` ve `personal-mobile-layout` spec'leri Faz 2 rol/başlık sözleşmesine güncellendi (`npm run build`, `tsc -b --noEmit`, `test:unit` **53/53**, Chromium E2E **28/28**).

## 1.0.0 — Faz 1 (Tasarım Sistemi, Akışkan Yerleşim & Performans Temizliği) — 29 Aralık 2026

- **Tasarım tokenları ve ortak UI primitifleri:** `src/personal/theme-tokens.css` içine merkezi `z-index` ve tipografi ölçekleri eklendi. `src/personal/ui/Primitives.tsx` ve `primitives.css` altında `FormField`, `FormSection`, `SegmentedControl`, `SearchInput`, `ChipFilterGroup` ve `ConfirmDialog` primitifleri oluşturuldu.
- **Ölü kod/tema dosyaları ve CSS temizliği:** `src/studio-theme-tokens.css`, `src/utils/themeCatalog.ts` ve `scripts/generate-theme-tokens.mjs` kaldırıldı; `package.json`, `playwright.config.ts`, `src/utils/storage.ts`, `src/components/Graph/graphThemes.ts`, `MindNetworkView.tsx` ve `src/personal/personal.css` referansları temizlendi.
- **Android sürüm kodu:** `src-tauri/tauri.conf.json` içinde `bundle.android.versionCode: 10000` tanımlandı.
- **Akışkan tam genişlik masaüstü yerleşimi ve filtre sadeleştirmesi:** Başlangıç, Klasör, Defterler, PDF'ler, Ödemeler ve Profil görünümlerinde `max-width` kısıtları kaldırılıp tam genişlik akışa (`padding: 28px`) geçildi. `.paper-grain` SVG gürültü filtresi kaldırıldı; `.mascot-art` ve defter tek sayfa gölgeleri sadeleştirildi.
- **Performans optimizasyonları:** `PersonalApp.tsx` içinde LAN fingerprint/wire payload önbelleklemesi, `useMemo` arama indeksi (`normalizeSearchText`) ve `embeddedOpenTaskCount` memoizasyonu eklendi. `InfiniteCanvas.tsx` spread eşleme hesapları memoize edildi.
- **Test ve doğrulama güncellemeleri:** `playwright.config.ts` temizlendi; `tests/personal-folders-layout.spec.ts` (**2/2**), `personal-mobile-layout.spec.ts` ve `personal-notebook-typing.spec.ts` içindeki eski seçiciler güncellendi. `npm run build`, `tsc -b --noEmit` ve `test:unit` (**53/53**) geçti.

## 1.0.0 (Hazırlık) — 29 Aralık 2026

- **Bağlantılar (Zihin Ağı):** `Bağlantılar` ekranı varsayılan olarak açıldı; arayüz sadeleştirildi (arama, Tümü/Bağlantılılar, boş durum rehberi ve ikincil ayar paneli) ve tüm renkleri Mora ↔ Fildişi + 9 vurgu rengine canlı bağlandı. Not düzenleyicide `[[` yanında `/bagla` komutu eklendi.
- **Tuval, renk seçici ve Pomodoro:** Masaüstünde kalem araç çubuğunu **Üst (yatay) / Sol (dikey) / Sağ (dikey)** konumuna alma seçeneği eklendi. Renk seçicideki kaydırma çubuğu gizlenip alan sıkılaştırıldı. PDF Pomodoro/kronometre penceresi büyük sayaç, net sekme ve hazır sürelerle ferahlatıldı.
- **Defter fiziği:** Çift sayfalı deftere ortadan bombelenen yumuşak ışık/gölge oluğu ve tek sayfalı deftere telin içinden geçiş hissini artıran pürüzsüz hareket/oklüzyon eklendi; tel önizleme renkleri temaya bağlandı.
- **Ayarlar, pencereler ve ses:** Ayarlar sol menüsündeki ikonlar kaldırılıp sade tipografik menüye geçildi. Görevler son tarih yazısı/ikonu vurgu rengine alındı. Klasör ve ödeme pencereleri ortak alt buton düzeniyle toparlandı; eşitleme penceresindeki eski ikon kodu temizlendi. Yazı tipi kart başlıkları küçültüldü (`13px` / mobil `12.5px`). Telefonda ortam sesleri açılınca arka plan kararması kaldırıldı.
- **Sürüm ve doğrulama:** Sürüm `1.0.0` (`versionCode: 10000`) yapıldı; `test:unit` **53/53**, Playwright E2E **23/23**, `oxlint` **0 hata**, `build` **0 hata** ve `cargo check` geçti. *(GitHub'daki eski sürümler yeni 1.0 kurulum dosyaları yüklendikten sonra temizlenecek.)*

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
