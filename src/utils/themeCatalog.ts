import type { ThemeType } from '../types/note';
import type { ThemeMode } from '../types/note';

export interface StudioTheme {
  id: ThemeType;
  name: string;
  description: string;
  animal: string;
  welcome: [string, string];
  home: {
    greetings: [string, string, string, string];
    subtitle: string;
    emptyTitle: string;
    emptyDescription: string;
  };
  dark: boolean;
  colors: Record<string, string>;
  mascotPhrases?: readonly string[];
}

function palette(main: string, sidebar: string, card: string, hover: string, border: string, text: string, secondary: string, accent: string, soft: string, button = accent, onButton = '#FFFFFF') {
  const dark = parseInt(main.slice(1, 3), 16) < 128;
  return { 'danger-text': dark ? '#FFB6A8' : '#9C302A', 'status-text': dark ? '#BDEACD' : '#21583B', 'bg-main': main, 'bg-sidebar': sidebar, 'bg-card': card, 'bg-hover': hover, 'border-subtle': border, 'border-strong': secondary, 'text-primary': text, 'text-secondary': secondary, 'text-muted': secondary, 'accent-primary': accent, 'accent-hover': accent, 'accent-light': soft, 'selection-bg': soft, 'accent-button': button, 'on-accent': onButton, 'accent-glow': 'transparent', 'ambient-light': 'none' };
}

function helloKittyPalette(dark = false) {
  return dark
    ? {
        ...palette('#111827', '#162033', '#1B2638', '#24344B', '#324762', '#FFFDFC', '#C6D1DF', '#FF5A70', '#3B202A', '#FF4059', '#2A0C12'),
        'accent-hover': '#FF7184',
        'accent-glow': 'rgba(255, 64, 89, 0.24)',
        'ambient-light': 'radial-gradient(circle at 88% 12%, rgba(255, 64, 89, 0.14), transparent 30%), radial-gradient(circle at 12% 88%, rgba(75, 154, 240, 0.12), transparent 34%), radial-gradient(circle at 72% 80%, rgba(255, 212, 90, 0.07), transparent 26%)',
        'kitty-red': '#FF4059',
        'kitty-blue': '#4B9AF0',
        'kitty-yellow': '#FFD45A',
      }
    : {
        ...palette('#F8FBFF', '#EAF3FF', '#FFFFFF', '#FFF2D7', '#CADCF2', '#2B1115', '#52647D', '#D91F3D', '#FFE4E9', '#D91F3D', '#FFFFFF'),
        'accent-hover': '#BE1731',
        'accent-glow': 'rgba(217, 31, 61, 0.18)',
        'ambient-light': 'radial-gradient(circle at 88% 12%, rgba(245, 35, 67, 0.09), transparent 30%), radial-gradient(circle at 12% 88%, rgba(22, 115, 209, 0.09), transparent 34%), radial-gradient(circle at 72% 80%, rgba(255, 199, 45, 0.08), transparent 26%)',
        'kitty-red': '#F52343',
        'kitty-blue': '#1673D1',
        'kitty-yellow': '#FFC72D',
      };
}

export const STUDIO_THEMES: StudioTheme[] = [
  { id: 'ivory', name: 'Ivory', description: 'Küçük fikirlerin sıcak yuvası.', animal: 'Peçeli baykuş', welcome: ['Aklındaki soruyu getir,', 'birlikte kanatlandıralım.'], home: {
    greetings: ['Günaydın, meraklı dostum', 'Bugün neler öğreniyoruz?', 'Akşamın sessizliğine hoş geldin', 'Gece nöbetinde sana yer ayırdım'],
    subtitle: 'Ben burada sessizce bekliyorum. Bir düşünce bırak, gerisini birlikte keşfederiz.',
    emptyTitle: 'İlk fikrine bir yuva açalım', emptyDescription: 'Aklında uçuşan bir düşünce var mı? Bir satır yaz, birlikte bakalım.'
  }, dark: false, colors: palette('#FBF8F3', '#F5EFE6', '#FFFFFF', '#F0E8DB', '#E5DCCF', '#332D28', '#706354', '#89532F', '#F9E8D8') },
  { id: 'noir', name: 'Vesper', description: 'Gecenin sessizliğinde düşün.', animal: 'Uykulu kedi', welcome: ['Şöyle rahatça kıvrıl,', 'fikirler usulca gelsin.'], home: {
    greetings: ['Günaydın… Biraz daha esneyelim mi?', 'Mırıl mırıl, hoş geldin', 'Akşam oldu, rahat köşemiz hazır', 'Uykum var ama sana eşlik ederim'],
    subtitle: 'Acele etmeyelim. Sen bir satır yaz, ben mırıltımla sana eşlik edeyim.',
    emptyTitle: 'Bir cümle yaz, sonra kıvrılalım', emptyDescription: 'Bu sıcacık köşeye ilk notunu bırak. Kısacık olsa da olur.'
  }, dark: true, colors: palette('#171D2B', '#1C2434', '#242E40', '#303C51', '#3C4960', '#F7F2E9', '#BCC5D5', '#F0CEA2', '#3D3540', '#F0CEA2', '#292434') },
  { id: 'nordic', name: 'Aeri', description: 'Düşüncelerine biraz ferahlık.', animal: 'Kutup ayısı', welcome: ['Derin bir nefes al,', 'birlikte yolu açalım.'], home: {
    greetings: ['Günaydın, tertemiz bir sayfa hazır', 'Gel, biraz soluklanalım', 'Akşam serinliği iyi geldi', 'Her yer sessiz, ben yanındayım'],
    subtitle: 'Kocaman patilerimle yanındayım. Düşüncelerini sakince toparlayabiliriz.',
    emptyTitle: 'Taze karda ilk izimizi bırakalım', emptyDescription: 'Sayfa bomboş, yerimiz bol. Aklına gelen ilk düşünceyle başlayabilirsin.'
  }, dark: false, colors: palette('#F4F9FC', '#EAF3F9', '#FFFFFF', '#E2EEF7', '#D4E3EF', '#25384A', '#556B80', '#28628E', '#DDEEF9') },
  { id: 'sage', name: 'Sylva', description: 'Fikirlerin burada filizlenir.', animal: 'Yapraklı kurbağa', welcome: ['Minik bir fikir ek,', 'birlikte büyütelim.'], home: {
    greetings: ['Günaydın, yapraklarda çiy var', 'Göletin kenarında yerin hazır', 'Akşam serinliğinde bir mola', 'Gölet uyudu, fikirler hâlâ uyanık'],
    subtitle: 'Göletin kenarında yerimiz hazır. Bir satır yaz, ilk filizi beraber görelim.',
    emptyTitle: 'İlk fikir tohumunu buraya ek', emptyDescription: 'Küçücük bir not yeter. Ben biraz sabırla büyümesine eşlik ederim.'
  }, dark: false, colors: palette('#F5F8F2', '#ECF2E6', '#FEFFFC', '#E5EEDC', '#D5DFCB', '#2D3A2A', '#5C6F53', '#42623A', '#DFEBCF') },
  { id: 'sienna', name: 'Sienna', description: 'Merakına sıcak bir patika aç.', animal: 'Kızıl tilki', welcome: ['Bir fikrin kokusunu aldım,', 'peşine düşelim mi?'], home: {
    greetings: ['Günaydın, keşfe hazır mısın?', 'Yeni bir fikrin izini sürelim mi?', 'Akşam oldu, keşif bitmedi', 'Herkes uyudu, merakımız uyanık'],
    subtitle: 'Kulaklarım dik, merakım yerinde. Aklındakini yaz, birlikte yeni bir patika bulalım.',
    emptyTitle: 'İlk ipucunu buraya bırak', emptyDescription: 'Bir notla iz açalım. Küçük bir fikir bizi hiç beklemediğimiz bir yere götürebilir.'
  }, dark: false, colors: palette('#FFF8F3', '#F8EADF', '#FFFCF9', '#F5E1D4', '#E7CFC0', '#432E27', '#7D5B4D', '#A34E32', '#FAE2D3') },
  { id: 'kitty', name: 'Roselle', description: 'Yumuşak, çiçekli ve sakin bir köşe.', animal: 'Çiçekli tavşan', welcome: ['Biraz yavaşla,', 'kendine güzel bir yer aç.'], home: {
    greetings: ['Günaydın, çiçekler yeni açtı', 'Küçük bir mola için buradayım', 'Akşamın yumuşaklığına hoş geldin', 'Gece sessiz, ben yanındayım'],
    subtitle: 'Acele etmeden ilerleyelim. Bir düşünce bırak, çiçeklerin arasında ona güzel bir yer bulalım.',
    emptyTitle: 'İlk fikrine küçük bir çiçek açalım', emptyDescription: 'Bir cümleyle başla. Minik fikirler de zamanla güzelce büyür.'
  }, dark: false, colors: palette('#FCF5F7', '#F7EAEE', '#FFFCFD', '#F4E1E8', '#E8CCD7', '#493039', '#805C6B', '#A34768', '#F8DDE7') },
  { id: 'aurelle', name: 'Aurelle', description: 'Gününe küçük bir güneş bırak.', animal: 'Ördek yavrusu', welcome: ['Vak vak, hadi başlayalım,', 'güne bir ışık bırakalım.'], home: {
    greetings: ['Vak vak! Günaydın, güneş geldi', 'Biraz neşe, biraz da fikir!', 'Güneş battı, neşemiz burada', 'Şşşt… Geceye minik bir not bırakalım'],
    subtitle: 'Küçük bir notla suya ilk halkayı çizelim. Ben neşemle yanındayım.',
    emptyTitle: 'Vak vak! İlk notumuz nerede?', emptyDescription: 'Minicik bir fikirle suya dalalım. Gerisi halka halka gelir.'
  }, dark: false, colors: palette('#FFFCF3', '#FFF8E6', '#FFF5D6', '#F8EDCA', '#E7D9B5', '#40372B', '#756341', '#80601E', '#F8EDCA', '#F1D891', '#40372B') },
  { id: 'hello-kitty', name: 'Kitty', description: 'Hello Kitty ile tatlı, neşeli bir çalışma alanı.', animal: 'Hello Kitty', welcome: ['Merhaba! Kurdelen hazır,', 'fikrini birlikte süsleyelim.'], home: {
    greetings: ['Günaydın! Hello Kitty yeni güne hazır', 'Merhaba! Bugün ne yazıyoruz?', 'Akşam oldu, kurdelem hâlâ yerinde', 'Gece sessiz, fikirlerimiz uyanık'],
    subtitle: 'Biraz pembe, biraz neşe, bolca fikir. Aklındakini bırak; Hello Kitty bu sayfayı seninle paylaşsın.',
    emptyTitle: 'İlk notuna küçük bir kurdele takalım', emptyDescription: 'Tek bir cümle yeter. Hello Kitty yanında; gerisi yavaşça gelir.'
  }, dark: false, colors: helloKittyPalette(), mascotPhrases: [
    'Hello! Bugünün fikrini yazalım mı?', 'Küçük bir not da kocaman bir başlangıçtır.', 'Kurdelem hazır, ben de hazırım!',
    'Bir cümle yaz, sonra birlikte süsleriz.', 'Bugün seni gülümseten şeyi saklayalım.', 'Fikirlerine biraz pembe neşe bıraktım.',
    'Bir mola, bir not, sonra devam.', 'Aklındakini anlat; burası senin sayfan.', 'Tatlı fikirler de ciddi fikirler kadar değerli.',
    'Bugünün küçük başarısını unutma.', 'Birlikte düzenleyince her şey daha kolay.', 'Yeni sayfa, yeni başlangıç. 🎀'
  ] },
];

export const getStudioTheme = (id?: string): StudioTheme => STUDIO_THEMES.find(theme => theme.id === (id === 'terminal' ? 'sienna' : id)) || STUDIO_THEMES[0];

// Preserve the original appearance of preferences saved before variants existed.
export function resolveThemeMode(id?: string, mode?: ThemeMode): ThemeMode {
  return mode === 'light' || mode === 'dark' ? mode : getStudioTheme(id).dark ? 'dark' : 'light';
}

const alternatePalettes: Record<ThemeType, Record<string, string>> = {
  ivory: palette('#201B17', '#28211C', '#302822', '#3D3229', '#514236', '#F6EFE5', '#CCBBA7', '#E5B68C', '#493529', '#E5B68C', '#302218'),
  noir: palette('#F5F6FA', '#EAEFF6', '#FFFFFF', '#E2E8F1', '#D1D9E5', '#292F40', '#59647A', '#70502D', '#F3E5D3', '#70502D', '#FFFFFF'),
  nordic: palette('#16222D', '#1C2B38', '#243443', '#2E4152', '#41566A', '#EDF5FC', '#B3CADD', '#92C9EF', '#2B455B', '#92C9EF', '#183047'),
  sage: palette('#1B241C', '#222E23', '#2B382B', '#354535', '#4A5D46', '#EDF5E7', '#BCCCAC', '#B5D59B', '#3A4D31', '#B5D59B', '#24351E'),
  sienna: palette('#291C18', '#32231D', '#3D2A23', '#4A3329', '#624638', '#FFF0E5', '#D9B9A4', '#F1B18D', '#563829', '#F1B18D', '#3B2419'),
  kitty: palette('#281C24', '#32232C', '#3D2A35', '#493440', '#624653', '#FFF0F5', '#D8B6C4', '#EEA9C5', '#573644', '#EEA9C5', '#351E29'),
  aurelle: palette('#242016', '#2D281B', '#373021', '#443B27', '#5B4F32', '#FFF6DC', '#D7C59B', '#EFD38B', '#504326', '#EFD38B', '#352A15'),
  'hello-kitty': helloKittyPalette(true),
};

export function getStudioThemeVariant(id?: string, mode?: ThemeMode): StudioTheme {
  const theme = getStudioTheme(id);
  const dark = resolveThemeMode(id, mode) === 'dark';
  return dark === theme.dark ? theme : { ...theme, dark, colors: alternatePalettes[theme.id] };
}
const SHARED_MASCOT_PHRASE = 'Birlikte g\u00fczel fikirler.';
export const GENERIC_MASCOT_PHRASES = ['Bugün küçük bir not, yarın büyük bir fikir.', 'Bir cümleyle başlayalım mı?', 'Fikirlerin burada güvende.', 'Küçük adımlar da yol alır.', 'Bu sayfa sana ait.', 'Bir nefes al, sonra bir satır yaz.', SHARED_MASCOT_PHRASE];
const companionPhrases: Record<ThemeType, readonly string[]> = {
  ivory: [
    'Sessizce yanında bekliyorum.', 'Birlikte yeni bir sayfa açalım.', 'Minik bir fikir kanatlanmaya hazır.', 'Bugün hangi düşüncenin peşindeyiz?', 'Notların için yumuşak bir yuva hazırladım.', 'Bir satır daha, sonra küçük bir mola.', 'Merak ettiğin şeyi buraya yazabilirsin.', 'Her güzel keşif bir soruyla başlar.', 'Aklındaki fikir hiç de küçük değil.', 'Biraz düşünelim, cevabı buluruz.',
    'Sayfaların arasında güzel bir fikir saklı.', 'Bugün kendine ne öğretmek istersin?', 'Düşüncelerini nazikçe sıraya koyalım.', 'İlham sessizce kondu, fark ettin mi?', 'Bir not al, sonra rahatça uç.', 'Yavaş yavaş da olsa ilerliyorsun.', 'Kelimeler burada güvende.', 'Günün en güzel fikrini kaçırmayalım.', 'Bir soru, koca bir dünyanın kapısıdır.', 'Ben buradayım, sen düşünmeye devam et.',
    'Küçük bir notu bile önemserim.', 'Yeni bir şey öğrenmeye hazır mısın?', 'Düşüncelerine biraz kanat verelim.', 'Mola vermek de akıllıca bir seçim.', 'Bugün zihninde neler uçuşuyor?', 'Fikrini yaz, gerisi yavaşça gelir.', 'Her sayfada yeni bir keşif var.', 'Kendine güven, güzel düşünüyorsun.', 'Birlikte sakin sakin ilerleyelim.', 'Güzel bir fikir için doğru yerdesin.'
  ],
  sienna: [
    'Burnuma yeni bir fikir kokusu geldi!', 'Bugün hangi fikrin izini sürelim?', 'Kulaklarım dik, seni dinliyorum.', 'Şu düşüncenin peşine düşelim mi?', 'Bir ipucu bırak, gerisini buluruz.', 'Kuyruğumu topladım, keşfe hazırım.', 'Bu patika nereye çıkıyor dersin?', 'Aklındaki soruyu bir koklayalım.', 'Küçük bir pati izi de yol gösterir.', 'Bir dakika… Burada ilginç bir şey var!',
    'Notunu saklayalım, izini kaybetmeyelim.', 'Bir fikrin peşindeyken zaman uçuyor.', 'Şu köşeye de baksak mı?', 'Bugün daha önce denemediğin ne var?', 'Bir soru daha sor, yolu açalım.', 'Bazen en güzel fikir yan patikadadır.', 'Aha! İki düşünce arasında bir iz buldum.', 'Bir not, bir ipucu; tam bana göre.', 'Aklına geleni yaz, sonra keşfe devam.', 'Pusulam merakım; seninki ne?',
    'Bir mola verelim, sonra taze burunla döneriz.', 'Bugün hangi küçük keşif seni şaşırttı?', 'Bu fikrin devamında ne saklı acaba?', 'Hızlı koşmak şart değil, etrafa da bakalım.', 'Kaybolursak notlarımızdan yolu buluruz.', 'Bunu denemeden merakım dinmeyecek!', 'Yeni bir sayfa, keşfedilmemiş bir patika.', 'İlk adımı at, ben izini takip ederim.', 'Fikrin biraz çılgın mı? Anlat bakalım!', 'Birlikte bulduğumuz yolu buraya çizelim.'
  ],
  noir: [
    'Önce bir esneyelim, sonra yazarız.', 'Bu köşe tam kıvrılıp düşünmelik.', 'Mırıl mırıl, fikirler de geliyor.', 'Acele yok, gece daha yeni başladı.', 'Bir cümle yazıp biraz kestirebiliriz.', 'Sessizlikte güzel fikirler saklanır.', 'Ben nöbetteyim, sen rahatça düşün.', 'Şu an sıcak bir mola iyi giderdi.', 'Gözler yarı kapalı, zihin açık.', 'Fikrini bırak, ben üstüne kıvrılırım.',
    'Bugün kendine biraz yumuşak davran.', 'Pati kadar küçük bir adım da yeter.', 'Geceye bir not bırakalım mı?', 'Düşünceler usulca yerine otursun.', 'Kahveni al, ben battaniyeyi buldum.', 'Aklına geleni mırıldanır gibi yaz.', 'Biraz dinlenmek tembellik sayılmaz.', 'Karanlıkta bile fikirler parlar.', 'Bu sayfa sıcacık bir yuva gibi.', 'Ben uyumuyorum, sadece gözlerim dinleniyor.',
    'Önce rahatla; cümleler kaçmıyor.', 'Minik bir not, sonra patili mola.', 'Fikirlerin gece vardiyasında.', 'Bugünü yumuşak bir cümleyle kapat.', 'Kendine ayırdığın vakit kıymetli.', 'Şöyle güzelce kıvrıl ve düşün.', 'Bir satır bile bugüne yeter.', 'İçinden geçeni sakince yazabilirsin.', 'Pencereden ay bakıyor, ben de buradayım.', 'Huzurla yaz, mırıltım sana eşlik etsin.'
  ],
  nordic: [
    'Zihnine serin ve ferah bir alan aç.', 'Bir nefes al, yeni bir sayfa başlat.', 'Düşüncelerin karda iz bıraksın.', 'Yavaşlamak bazen en iyi yol.', 'Bugün içini ısıtan şeyi not et.', 'Küçük adımlarla buzları kırarız.', 'Yeni fikirlere genişçe yer var.', 'Sessiz bir kış sabahı gibi düşün.', 'Aklındaki düğümü sakince çözelim.', 'Bir yudum su, bir güzel fikir.',
    'Her nefes yeni bir başlangıçtır.', 'Serin hava, taze düşünceler getirir.', 'Kendine karşı nazik ol, dostum.', 'Bugün neyi keşfetmek istersin?', 'Zihnindeki bulutlar dağılsın.', 'Biraz alan açınca fikirler rahatlar.', 'Acele etme; kar taneleri de yavaş iner.', 'Bu sayfa sana nefes aldırabilir.', 'Güzel düşünceler sessizce büyür.', 'En uzun yol bile bir adımla başlar.',
    'Dışarısı soğuksa içinden ışık yak.', 'Fikrini yaz, gerisini birlikte düşünürüz.', 'Bir mola verip yeniden başlayabilirsin.', 'Bugün kendin için küçük bir şey yap.', 'Taze bir bakış her şeyi değiştirebilir.', 'Notların kar gibi temiz bir başlangıç.', 'Düşüncelerine sakin bir göl bulalım.', 'Güçlü olmak hep hızlı olmak değildir.', 'Yeni güne berrak bir fikir bırak.', 'Burada zihnin için bolca yer var.'
  ],
  sage: [
    'Bugün hangi fikri toprağa ekelim?', 'Her satır küçük bir filiz olabilir.', 'Düşüncelerin burada kök salsın.', 'Biraz sabırla her şey yeşerir.', 'Aklındaki tohumu bana anlat.', 'Minik bir adım, taze bir başlangıç.', 'Bugün neyi büyütmek istersin?', 'Fikirlerine güneşli bir pencere açtım.', 'Mola zamanı; yapraklar da dinlenir.', 'Küçük notların büyük dallar verir.',
    'İlhamın suya kavuşmuş gibi canlansın.', 'Önce bir tohum, sonra koca bir orman.', 'Kendine büyümen için zaman tanı.', 'Aklındaki düşünceye nazikçe yaklaş.', 'Yeni bir fikir göletimize düştü!', 'Bugün hangi güzel şeyi fark ettin?', 'Dallarımızı yeni fikirlere uzatalım.', 'Yavaş büyümek de büyümektir.', 'Bir cümle yaz, filizini görelim.', 'Her mevsimin kendine göre güzelliği var.',
    'Bu sayfada fikirlerin serbestçe açsın.', 'Derin bir nefes, taze bir yaprak.', 'Kendine iyi bak; köklerin güçlensin.', 'Biraz merak, bolca güneş yeter.', 'Küçük başarılarını da sulamayı unutma.', 'Düşüncelerin gölette halka halka yayılsın.', 'Güzel şeyler bazen usulca filizlenir.', 'Hayalini anlat, ona yer açalım.', 'Bugün yeşeren bir şeyi not et.', 'Beraber büyütmek için buradayım.'
  ],
  kitty: [
    'Kendine bugün çok nazik davran.', 'Yeni fikirlerin çiçek açsın.', 'Bir sayfa, tatlı bir başlangıç.', 'Bugün seni ne gülümsetti?', 'Yavaşça yaz, aceleye hiç gerek yok.', 'Bu çiçek sana küçük bir merhaba.', 'Kalbine iyi geleni not edelim.', 'Minik bir mutluluk da kocaman sayılır.', 'Düşüncelerini sevgiyle karşılıyorum.', 'Kendine güzel bir cümle armağan et.',
    'Biraz dinlen, sonra yeniden açarız.', 'Bugün hangi rengin içini ısıtıyor?', 'Fikirlerin tomurcuk gibi bekliyor.', 'Kendinle gurur duyman için bir neden bul.', 'Tatlı bir başlangıç için buradayım.', 'Bir not yaz, yanına çiçek çizelim.', 'İçinden geçenleri yumuşakça bırak.', 'Güzel şeyler küçük anlarda saklı.', 'Kalbinin sesini duymaya vakit ayır.', 'Bugün kendine küçük bir iyilik yap.',
    'Her yeni sayfa yeniden açan bir çiçek.', 'Hayallerini renk renk anlatalım.', 'Nazik sözler de kök salar.', 'Senin hızın, senin güzel ritmin.', 'Bir gülümseme bile başlangıç olabilir.', 'Aklındaki güzelliğe biraz yer aç.', 'Küçük mutluluklarını burada sakla.', 'İçindeki bahar hiç kaybolmasın.', 'Bugün kendine teşekkür etmeyi unutma.', 'Birlikte tatlı tatlı ilerleyelim.'
  ],
  'hello-kitty': [
    'Hello! Bugünün fikrini yazalım mı?', 'Küçük bir not da kocaman bir başlangıçtır.', 'Kurdelem hazır, ben de hazırım!', 'Bir cümle yaz, sonra birlikte süsleriz.', 'Bugün seni gülümseten şeyi saklayalım.', 'Fikirlerine biraz pembe neşe bıraktım.', 'Bir mola, bir not, sonra devam.', 'Aklındakini anlat; burası senin sayfan.', 'Tatlı fikirler de ciddi fikirler kadar değerli.', 'Bugünün küçük başarısını unutma.', 'Birlikte düzenleyince her şey daha kolay.', 'Yeni sayfa, yeni başlangıç. 🎀'
  ],
  aurelle: [
    'Gününe küçük bir güneş bırakalım.', 'Minik bir fikirle başlayabiliriz.', 'Bugünün güzel anını sakla.', 'Bir satır da güneş ışığı için.', 'Haydi düşüncelerimizi yüzdürelim!', 'Küçük dalgalar güzel izler bırakır.', 'Yeni sayfan ışıl ışıl hazır.', 'Bugün seni ne mutlu etti?', 'Güne güzel bir notla merhaba de.', 'Biraz su, biraz güneş, bolca fikir.',
    'Aklındaki düşünce suya düşen ışık gibi.', 'Hadi, güzel bir şeyler karalayalım.', 'Her gün yeni bir gölet keşfi.', 'Gülümsemen günümü aydınlattı.', 'Bir fikir yüzeye çıkmak üzere!', 'Bugün kendine de vakit ayır.', 'Sakin sular derin düşünceler taşır.', 'Güzel anları küçük notlarda yüzdür.', 'Biraz neşe her sayfaya yakışır.', 'Güneş tepede, ilham yanında.',
    'Kendine güven, kanatların hazır.', 'Yeni bir güne tatlı bir başlangıç yap.', 'Düşüncelerin halka halka yayılsın.', 'Bugünün ışığını içine sakla.', 'Ördek adımları da hedefe varır.', 'Aklına düşeni hemen not edelim.', 'Bir kahkaha, bir de güzel fikir!', 'Bu sayfa neşene eşlik etsin.', 'Yarın için bugünden bir ışık bırak.', 'Haydi, gününü güzel bir cümleyle kapat.'
  ],
};
// Future catalog entries can supply dialogue or use the neutral fallback.
STUDIO_THEMES.forEach(theme => {
  theme.mascotPhrases = [...(theme.mascotPhrases ?? companionPhrases[theme.id]), SHARED_MASCOT_PHRASE];
});
export type MascotPose = 'welcome' | 'focus' | 'celebrate' | 'task';
const kittyMascotPaths: Record<MascotPose, string> = {
  welcome: '/kitty/kitty-welcome-v2.png',
  focus: '/kitty/kitty-focus-v2.png',
  celebrate: '/kitty/kitty-celebrate-v2.png',
  task: '/kitty/kitty-task-v2.png',
};
export const mascotPath = (id: string, pose: MascotPose = 'welcome') => id === 'hello-kitty' ? kittyMascotPaths[pose] : `/mascots/studio/${getStudioTheme(id).name.toLowerCase()}-${pose}.png`;

// An open notebook that also reads as a pair of wings, shared by every theme.
export const IVORY_GLYPH = '<path d="M256 159c-44-35-100-49-159-36v231c61-12 111 2 159 35 48-33 98-47 159-35V123c-59-13-115 1-159 36Z" fill="none" stroke="currentColor" stroke-width="24" stroke-linejoin="round"/><path d="M256 159v230m-111-206c26 1 47 7 66 17m-66 43c26 1 47 7 66 17m156-77c-26 1-47 7-66 17m66 43c-26 1-47 7-66 17" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round"/>';
export function themeIconSvg(id: string, size = 512): string {
  const theme = getStudioTheme(id);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512"><rect width="512" height="512" rx="124" fill="${theme.colors['accent-button']}"/><g color="${theme.colors['on-accent']}">${IVORY_GLYPH}</g></svg>`;
}
