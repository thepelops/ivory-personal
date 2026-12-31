import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Eye, EyeOff, RotateCcw, Search, Star, X } from 'lucide-react';
import { FONT_OPTIONS, ensureFont, ensureFonts, getFontOption, readFavoriteFonts, toggleFavoriteFont } from '../utils/fonts';
import type { NoteFont } from '../types/note';

const categories = ['Tümü', 'Favoriler', 'Sade', 'Kitap', 'Kod'];
const sample = 'Küçük bir fikir, güzel bir başlangıç.\nBugün öğrendiklerim ve yarın için düşündüklerim. 0123456789';
const normalize = (value: string) => value.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

export function FontPicker({ value, onChange }: { value: NoteFont; onChange: (font: NoteFont) => void }) {
  const id = useId();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Tümü');
  const [preview, setPreview] = useState(sample);
  const [showPreview, setShowPreview] = useState(true);
  const [favorites, setFavorites] = useState<NoteFont[]>(() => readFavoriteFonts());
  const selected = getFontOption(value);
  const legacy = !FONT_OPTIONS.some(font => font.id === value);

  useEffect(() => {
    const sync = () => setFavorites(readFavoriteFonts());
    window.addEventListener('ivory:favorite-fonts-changed', sync);
    return () => window.removeEventListener('ivory:favorite-fonts-changed', sync);
  }, []);

  const visible = useMemo(() => FONT_OPTIONS.filter(font =>
    (category === 'Tümü' || (category === 'Favoriler' ? favorites.includes(font.id) : font.category === category))
    && normalize(`${font.label} ${font.category} ${font.character} ${font.description}`).includes(normalize(query.trim()))
  ), [category, query, favorites]);

  useEffect(() => { ensureFont(value); }, [value]);

  useEffect(() => {
    const container = gridRef.current;
    if (!container || visible.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') {
      ensureFonts(visible.slice(0, 12).map(font => font.id));
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        const nextIds: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const fontId = (entry.target as HTMLElement).dataset.fontId;
          if (fontId) nextIds.push(fontId);
          observer.unobserve(entry.target);
        }
        if (nextIds.length > 0) ensureFonts(nextIds);
      },
      { rootMargin: '180px 0px', threshold: 0.01 },
    );

    container.querySelectorAll<HTMLElement>('[data-font-id]').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [visible]);

  return <section className="studio-font-picker" aria-labelledby={`${id}-title`}>
    <div className="studio-font-header">
      <span className="min-w-0 flex-1">
        <strong id={`${id}-title`}>Yeni notların yazı tipi</strong>
        <small className="break-words">Seçili: <span style={{ fontFamily: selected.family }}>{selected.label}</span> · {legacy ? 'Önceki seçim' : selected.category}</small>
      </span>
      <div className="studio-font-header-actions">
        {showPreview && preview !== sample && (
          <button
            type="button"
            className="studio-font-preview-toggle"
            onClick={() => setPreview(sample)}
            title="Örnek metni sıfırla"
          >
            <RotateCcw size={13} aria-hidden="true" />
            Sıfırla
          </button>
        )}
        <button
          type="button"
          className="studio-font-preview-toggle"
          onClick={() => setShowPreview(v => !v)}
          aria-expanded={showPreview}
        >
          {showPreview ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
          {showPreview ? 'Önizlemeyi gizle' : 'Dene'}
        </button>
      </div>
    </div>
    {showPreview && (
      <div className="studio-font-preview">
        <div className="studio-font-preview-heading"><label htmlFor={`${id}-preview`}>Kendi metninle dene</label><span aria-live="polite">{selected.label} · {legacy ? 'Önceki seçim' : selected.category}</span></div>
        <textarea id={`${id}-preview`} value={preview} onChange={event => setPreview(event.target.value)} maxLength={500} rows={2} style={{ fontFamily: selected.family }} spellCheck={false}/>
        <small style={{ fontFamily: selected.family }}>Türkçe karakterler: Çç Ğğ Iı İi Öö Şş Üü</small>
        {legacy && <p className="studio-font-legacy">Bu yazı tipi yeni listede yer almıyor. Başka birini seçene kadar önceki seçimin korunur.</p>}
      </div>
    )}
    <div className="studio-font-search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Yazı tipi ara" placeholder="Yazı tipi ara…" value={query} onChange={event => setQuery(event.target.value)} title="Yazı tipi ara"/>{query && <button type="button" aria-label="Aramayı temizle" onClick={() => setQuery('')}><X size={16}/></button>}</div>
    <div className="studio-font-filters" role="group" aria-label="Yazı tipi kategorileri">{categories.map(item => <button type="button" key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item === 'Favoriler' && favorites.length > 0 ? `Favoriler (${favorites.length})` : item}</button>)}</div>
    <p className="studio-font-count" role="status">{visible.length} yazı tipi</p>
    <div ref={gridRef} className="studio-font-grid" role="radiogroup" aria-label="Varsayılan yazı tipi">
      {visible.map(font => {
        const isFav = favorites.includes(font.id);
        return <label key={font.id} data-font-id={font.id} className={`studio-font-card${value === font.id ? ' is-selected' : ''}`}>
          <input type="radio" name={`${id}-font`} value={font.id} checked={value === font.id} tabIndex={value === font.id || (!visible.some(option => option.id === value) && font === visible[0]) ? 0 : -1} onFocus={() => ensureFont(font.id)} onChange={() => onChange(font.id)} aria-label={font.label}/>
          <span className="studio-font-card-heading min-w-0">
            <strong className="min-w-0 truncate" style={{ fontFamily: font.family }}>{font.label}</strong>
            <span className="studio-font-card-actions shrink-0">
              <button
                type="button"
                tabIndex={-1}
                className={`studio-font-fav-btn${isFav ? ' is-fav' : ''}`}
                title={isFav ? 'Favori fontlardan çıkar' : 'Favori fontlara ekle'}
                aria-label={isFav ? `${font.label} favorilerden çıkar` : `${font.label} favorilere ekle`}
                onClick={e => { e.preventDefault(); e.stopPropagation(); setFavorites(toggleFavoriteFont(font.id)); }}
              >
                <Star size={14} className={isFav ? 'fill-current' : ''} />
              </button>
              {value === font.id && <Check className="studio-font-check" size={16} aria-hidden="true"/>}
            </span>
          </span>
          <span className="studio-font-card-style">{font.bundled ? `${font.category} · Yerleşik` : `${font.category} · Sistem`}</span>
        </label>;
      })}
    </div>
    {!visible.length && <div className="studio-font-empty"><p>{category === 'Favoriler' ? 'Henüz favori font eklemedin. Fontların yanındaki yıldız ikonuna tıklayarak ekleyebilirsin.' : 'Bu aramada yazı tipi bulunamadı.'}</p><button type="button" onClick={() => { setQuery(''); setCategory('Tümü'); }}>Tüm yazı tiplerini göster</button></div>}
  </section>;
}
