# Değişiklik Günlüğü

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
