import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bold,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Code,
  Copy,
  FileText,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  Info,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Search,
  Strikethrough,
  Table,
  Trash2,
  Type,
  Underline,
} from 'lucide-react';

type CommandGroup = 'Satır' | 'Dönüştür' | 'Yazı' | 'Biçim' | 'Listeler' | 'Bloklar' | 'Ekle';

interface CommandItem {
  id: string;
  label: string;
  group: CommandGroup;
  icon: React.ReactNode;
  desc: string;
  keywords: string[];
  danger?: boolean;
}

interface SlashCommandMenuProps {
  position: { top: number; left: number };
  onSelectCommand: (commandId: string) => void;
  onClose: () => void;
  isLineMode?: boolean;
}

const normalize = (value: string) => value
  .toLocaleLowerCase('tr')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim();

const LINE_ACTIONS: CommandItem[] = [
  { id: 'duplicate', label: 'Satırı çoğalt', group: 'Satır', icon: <Copy />, desc: 'Aynı satırı hemen altına ekle', keywords: ['çoğalt', 'kopya', 'duplicate'] },
  { id: 'copy-line', label: 'Metni kopyala', group: 'Satır', icon: <FileText />, desc: 'Satır metnini panoya kopyala', keywords: ['copy', 'panoya', 'kopyala'] },
  { id: 'move-up', label: 'Yukarı taşı', group: 'Satır', icon: <ArrowUp />, desc: 'Bir önceki satırla yer değiştir', keywords: ['yukarı', 'taşı', 'up'] },
  { id: 'move-down', label: 'Aşağı taşı', group: 'Satır', icon: <ArrowDown />, desc: 'Bir sonraki satırla yer değiştir', keywords: ['aşağı', 'taşı', 'down'] },
  { id: 'delete-line', label: 'Satırı sil', group: 'Satır', icon: <Trash2 />, desc: 'Satırı tamamen kaldır', keywords: ['sil', 'delete', 'kaldır'], danger: true },
];

const LINE_TRANSFORMS: CommandItem[] = [
  { id: 'text', label: 'Düz metin', group: 'Dönüştür', icon: <Type />, desc: 'Biçim işaretlerini temizle', keywords: ['metin', 'paragraf', 'text'] },
  { id: 'h1', label: 'Başlık 1', group: 'Dönüştür', icon: <Heading1 />, desc: 'Ana bölüm başlığı', keywords: ['h1', 'başlık', 'heading'] },
  { id: 'h2', label: 'Başlık 2', group: 'Dönüştür', icon: <Heading2 />, desc: 'Alt bölüm başlığı', keywords: ['h2', 'başlık', 'heading'] },
  { id: 'h3', label: 'Başlık 3', group: 'Dönüştür', icon: <Heading3 />, desc: 'Küçük başlık', keywords: ['h3', 'başlık', 'heading'] },
  { id: 'h4', label: 'Başlık 4', group: 'Dönüştür', icon: <Heading4 />, desc: 'En küçük başlık', keywords: ['h4', 'başlık', 'heading'] },
  { id: 'todo', label: 'Görev', group: 'Dönüştür', icon: <CheckSquare />, desc: 'Onay kutulu görev satırı', keywords: ['todo', 'görev', 'checkbox'] },
  { id: 'bullet', label: 'Madde listesi', group: 'Dönüştür', icon: <List />, desc: 'Noktalı liste öğesi', keywords: ['liste', 'madde', 'bullet'] },
  { id: 'numbered', label: 'Numaralı liste', group: 'Dönüştür', icon: <ListOrdered />, desc: 'Sıralı liste öğesi', keywords: ['numara', 'liste', 'ordered'] },
  { id: 'quote', label: 'Alıntı', group: 'Dönüştür', icon: <Quote />, desc: 'Alıntı bloğuna çevir', keywords: ['alıntı', 'quote'] },
  { id: 'callout-tip', label: 'İpucu kutusu', group: 'Dönüştür', icon: <Lightbulb />, desc: 'Satırı vurgulu ipucuya çevir', keywords: ['ipucu', 'callout', 'fikir'] },
];

const INSERT_COMMANDS: CommandItem[] = [
  { id: 'text', label: 'Düz metin', group: 'Yazı', icon: <Type />, desc: 'Yeni paragraf', keywords: ['metin', 'paragraf', 'text'] },
  { id: 'h1', label: 'Başlık 1', group: 'Yazı', icon: <Heading1 />, desc: 'Ana bölüm başlığı', keywords: ['h1', 'başlık', 'heading'] },
  { id: 'h2', label: 'Başlık 2', group: 'Yazı', icon: <Heading2 />, desc: 'Alt bölüm başlığı', keywords: ['h2', 'başlık', 'heading'] },
  { id: 'h3', label: 'Başlık 3', group: 'Yazı', icon: <Heading3 />, desc: 'Küçük başlık', keywords: ['h3', 'başlık', 'heading'] },
  { id: 'h4', label: 'Başlık 4', group: 'Yazı', icon: <Heading4 />, desc: 'En küçük başlık', keywords: ['h4', 'başlık', 'heading'] },

  { id: 'todo', label: 'Görev', group: 'Listeler', icon: <CheckSquare />, desc: 'Onay kutulu görev', keywords: ['todo', 'görev', 'checkbox'] },
  { id: 'bullet', label: 'Madde listesi', group: 'Listeler', icon: <List />, desc: 'Noktalı liste', keywords: ['liste', 'madde', 'bullet'] },
  { id: 'numbered', label: 'Numaralı liste', group: 'Listeler', icon: <ListOrdered />, desc: 'Sıralı liste', keywords: ['numara', 'liste', 'ordered'] },

  { id: 'quote', label: 'Alıntı', group: 'Bloklar', icon: <Quote />, desc: 'Vurgulu alıntı bloğu', keywords: ['alıntı', 'quote'] },
  { id: 'callout-tip', label: 'İpucu', group: 'Bloklar', icon: <Lightbulb />, desc: 'Fikir ve ipucu kutusu', keywords: ['ipucu', 'callout', 'fikir'] },
  { id: 'callout-info', label: 'Bilgi', group: 'Bloklar', icon: <Info />, desc: 'Açıklayıcı bilgi kutusu', keywords: ['bilgi', 'info', 'callout'] },
  { id: 'callout-warn', label: 'Uyarı', group: 'Bloklar', icon: <AlertCircle />, desc: 'Dikkat gerektiren not', keywords: ['uyarı', 'warning', 'callout'] },
  { id: 'callout-success', label: 'Tamamlandı', group: 'Bloklar', icon: <CheckCircle2 />, desc: 'Başarı veya sonuç kutusu', keywords: ['tamamlandı', 'başarı', 'success'] },
  { id: 'toggle', label: 'Açılır bölüm', group: 'Bloklar', icon: <GripVertical />, desc: 'Açılıp kapanabilen içerik', keywords: ['toggle', 'açılır', 'details'] },
  { id: 'code', label: 'Kod bloğu', group: 'Bloklar', icon: <Code />, desc: 'Çok satırlı kod alanı', keywords: ['kod', 'code', 'programlama'] },
  { id: 'table', label: 'Tablo', group: 'Bloklar', icon: <Table />, desc: '3 sütunlu başlangıç tablosu', keywords: ['tablo', 'table', 'grid'] },
  { id: 'divider', label: 'Ayırıcı', group: 'Bloklar', icon: <Minus />, desc: 'Bölümleri ayıran çizgi', keywords: ['ayırıcı', 'çizgi', 'divider'] },

  { id: 'link-note', label: 'Not Bağla', group: 'Ekle', icon: <Link2 />, desc: 'Başka bir nota [[bağlantı]] ekle', keywords: ['bagla', 'bağlantı', 'link', 'not', 'wiki'] },
  { id: 'date', label: 'Bugünün tarihi', group: 'Ekle', icon: <Calendar />, desc: 'Geçerli tarihi ekle', keywords: ['tarih', 'bugün', 'date'] },
  { id: 'bold', label: 'Kalın metin', group: 'Biçim', icon: <Bold />, desc: 'Kalın vurgulu metin (**kalın**)', keywords: ['kalın', 'bold', 'b'] },
  { id: 'italic', label: 'İtalik metin', group: 'Biçim', icon: <Italic />, desc: 'Eğik yazı (*italik*)', keywords: ['italik', 'italic', 'eğik', 'i'] },
  { id: 'underline', label: 'Altı çizili metin', group: 'Biçim', icon: <Underline />, desc: 'Altı çizili metin (<u>metin</u>)', keywords: ['altı çizili', 'underline', 'u'] },
  { id: 'strike', label: 'Üstü çizili metin', group: 'Biçim', icon: <Strikethrough />, desc: 'Üstü çizili metin (~~metin~~)', keywords: ['üstü çizili', 'strikethrough', 'strike', 's'] },
  { id: 'highlight', label: 'Vurgulu metin', group: 'Biçim', icon: <Highlighter />, desc: 'Fosforlu metin başlangıcı', keywords: ['vurgu', 'highlight', 'fosfor'] },
];

export const SlashCommandMenu: React.FC<SlashCommandMenuProps> = ({
  position,
  onSelectCommand,
  onClose,
  isLineMode = false,
}) => {
  const [search, setSearch] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [prevLineMode, setPrevLineMode] = useState(isLineMode);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  if (prevLineMode !== isLineMode) {
    setPrevLineMode(isLineMode);
    setSelectedIndex(0);
  }

  const commands = useMemo(() => isLineMode ? [...LINE_ACTIONS, ...LINE_TRANSFORMS] : INSERT_COMMANDS, [isLineMode]);
  const query = normalize(search.replace(/^\/+/, ''));
  const filtered = useMemo(() => query
    ? commands.filter(command => normalize(`${command.id} ${command.label} ${command.desc} ${command.keywords.join(' ')}`).includes(query))
    : commands,
  [commands, query]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-command-index="${selectedIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex(index => filtered.length ? (index + 1) % filtered.length : 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex(index => filtered.length ? (index - 1 + filtered.length) % filtered.length : 0);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = filtered[selectedIndex];
      if (command) onSelectCommand(command.id);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  const menuWidth = Math.min(360, Math.max(280, window.innerWidth - 24));
  const menuHeight = Math.min(470, Math.max(220, window.innerHeight - 24));
  const maxLeft = Math.max(12, window.innerWidth - menuWidth - 12);
  const left = Math.min(Math.max(12, position.left), maxLeft);
  const top = Math.min(Math.max(12, position.top), Math.max(12, window.innerHeight - menuHeight - 12));
  let lastGroup: CommandGroup | null = null;

  return (
    <>
      <button className="editor-command-backdrop" aria-label="Menüyü kapat" onClick={onClose} />
      <div
        className="editor-command-menu"
        role="dialog"
        aria-label={isLineMode ? 'Satır eylemleri' : 'Blok ekle'}
        style={{
          top,
          left,
          width: menuWidth,
          backgroundColor: 'var(--chrome)',
          borderColor: 'var(--border-strong)',
          borderTopWidth: '2px',
          borderTopColor: 'var(--accent-primary)',
          boxShadow: 'var(--shadow-elevated)',
        }}
        onClick={event => event.stopPropagation()}
      >
        <div className="editor-command-heading">
          <div>
            <strong>{isLineMode ? 'Satır eylemleri' : 'Blok ekle'}</strong>
            <small>{isLineMode ? 'Taşı, dönüştür veya düzenle' : 'Yazı yapısını hızlıca oluştur'}</small>
          </div>
          <kbd>Esc</kbd>
        </div>

        <label className="editor-command-search">
          <Search aria-hidden="true" />
          <input
            ref={inputRef}
            aria-label={isLineMode ? 'Satır eylemi ara' : 'Komut ara'}
            value={search}
            onChange={event => {
              setSearch(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={isLineMode ? 'Eylem veya dönüşüm ara…' : 'Başlık, görev, tablo…'}
            aria-controls="editor-command-list"
            aria-activedescendant={filtered[selectedIndex] ? `editor-command-${filtered[selectedIndex].id}` : undefined}
          />
        </label>

        <div ref={listRef} id="editor-command-list" className="editor-command-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="editor-command-empty">Bu aramayla eşleşen bir seçenek yok.</div>
          ) : filtered.map((command, index) => {
            const showGroup = !query && command.group !== lastGroup;
            if (showGroup) lastGroup = command.group;
            const selected = index === selectedIndex;
            return (
              <React.Fragment key={command.id}>
                {showGroup && <div className="editor-command-group">{command.group}</div>}
                <button
                  id={`editor-command-${command.id}`}
                  data-command-index={index}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`editor-command-item${selected ? ' is-selected' : ''}${command.danger ? ' is-danger' : ''}`}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => onSelectCommand(command.id)}
                >
                  <span className="editor-command-icon">{command.icon}</span>
                  <span className="editor-command-copy"><strong>{command.label}</strong><small>{command.desc}</small></span>
                  {selected && <span className="editor-command-enter">↵</span>}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <div className="editor-command-footer"><span>↑↓ gezin</span><span>Enter seç</span><span>{isLineMode ? 'Satıra uygular' : '/ ile tekrar aç'}</span></div>
      </div>
    </>
  );
};
