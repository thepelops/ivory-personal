import React, { useState, useEffect, useRef } from 'react';
import { 
  Check, 
  Copy, 
  Trash2, 
  ArrowUpRight, 
  GripVertical, 
  Search, 
  ChevronRight, 
  CheckSquare, 
  Eye,
  EyeOff,
  ArrowDownToLine,
  FilePlus,
  Type,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Lightbulb,
  Code,
  Highlighter,
} from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';
import confetti from 'canvas-confetti';
import type { Note } from '../../types/note';
import { getFontFamily } from '../../utils/fonts';
import { sanitizeHighlightColor } from './inlineFormat';

interface RichDocumentViewProps {
  content: string;
  onChange: (newContent: string) => void;
  allNotes: Note[];
  onSelectNote: (noteId: string) => void;
  onCreateNoteWithTitle?: (title: string) => void;
  fontFamily: string;
  fontSize?: number;
}

interface BlockItem {
  type: 'h1' | 'h2' | 'h3' | 'h4' | 'todo' | 'bullet' | 'numbered' | 'quote' | 'callout' | 'table' | 'code' | 'divider' | 'toggle' | 'paragraph';
  lineIndices: number[];
  rawLines: string[];
  data?: any;
}

export const RichDocumentView: React.FC<RichDocumentViewProps> = ({
  content,
  onChange,
  allNotes,
  onSelectNote,
  onCreateNoteWithTitle,
  fontFamily,
  fontSize,
}) => {
  const [unlinkedPrompt, setUnlinkedPrompt] = useState<string | null>(null);
  const [copiedCodeIndex, setCopiedCodeIndex] = useState<number | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hideCompleted, setHideCompleted] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    };
  }, []);
  const [menuState, setMenuState] = useState<{
    blockIndex: number;
    block: BlockItem;
    top: number;
    left: number;
  } | null>(null);
  const [menuSearch, setMenuSearch] = useState('');
  const [menuSelectedIndex, setMenuSelectedIndex] = useState(0);
  const normalizedMenuSearch = menuSearch
    .trim()
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const menuActions = menuState ? [
    { id: 'highlight', group: 'Eylemler', label: 'Vurguyu değiştir', desc: 'Fosforlu vurguyu aç veya kaldır', keywords: 'vurgu highlight', icon: <Highlighter />, run: () => toggleBlockHighlight(menuState.block) },
    { id: 'duplicate', group: 'Eylemler', label: 'Bloğu çoğalt', desc: 'Aynı bloğu altına ekle', keywords: 'duplicate clone kopya', icon: <Copy />, run: () => duplicateBlock(menuState.block) },
    { id: 'copy', group: 'Eylemler', label: 'Metni kopyala', desc: 'Ham blok metnini panoya kopyala', keywords: 'copy panoya', icon: <Check />, run: () => copyBlockText(menuState.block) },
    { id: 'delete', group: 'Eylemler', label: 'Bloğu sil', desc: 'Bu bloğu tamamen kaldır', keywords: 'delete remove kaldır', icon: <Trash2 />, danger: true, run: () => deleteBlock(menuState.block) },
    { id: 'text', group: 'Dönüştür', label: 'Düz metin', desc: 'Paragraf olarak göster', keywords: 'paragraf text', icon: <Type />, run: () => turnBlockInto(menuState.block, 'text') },
    { id: 'h1', group: 'Dönüştür', label: 'Başlık 1', desc: 'Ana bölüm başlığı', keywords: 'başlık heading h1', icon: <Heading1 />, run: () => turnBlockInto(menuState.block, 'h1') },
    { id: 'h2', group: 'Dönüştür', label: 'Başlık 2', desc: 'Alt bölüm başlığı', keywords: 'başlık heading h2', icon: <Heading2 />, run: () => turnBlockInto(menuState.block, 'h2') },
    { id: 'h3', group: 'Dönüştür', label: 'Başlık 3', desc: 'Küçük başlık', keywords: 'başlık heading h3', icon: <Heading3 />, run: () => turnBlockInto(menuState.block, 'h3') },
    { id: 'todo', group: 'Dönüştür', label: 'Görev', desc: 'Onay kutulu görev', keywords: 'todo checkbox yapılacak', icon: <CheckSquare />, run: () => turnBlockInto(menuState.block, 'todo') },
    { id: 'bullet', group: 'Dönüştür', label: 'Madde listesi', desc: 'Noktalı liste öğesi', keywords: 'bullet liste', icon: <List />, run: () => turnBlockInto(menuState.block, 'bullet') },
    { id: 'numbered', group: 'Dönüştür', label: 'Numaralı liste', desc: 'Sıralı liste öğesi', keywords: 'ordered liste', icon: <ListOrdered />, run: () => turnBlockInto(menuState.block, 'numbered') },
    { id: 'quote', group: 'Dönüştür', label: 'Alıntı', desc: 'Alıntı bloğuna çevir', keywords: 'quote alıntı', icon: <Quote />, run: () => turnBlockInto(menuState.block, 'quote') },
    { id: 'callout', group: 'Dönüştür', label: 'İpucu kutusu', desc: 'Vurgulu bilgi kutusu', keywords: 'fikir tip callout', icon: <Lightbulb />, run: () => turnBlockInto(menuState.block, 'callout') },
    { id: 'code', group: 'Dönüştür', label: 'Kod bloğu', desc: 'Metni kod alanına çevir', keywords: 'code javascript python programlama', icon: <Code />, run: () => turnBlockInto(menuState.block, 'code') },
  ] : [];
  const visibleMenuActions = menuState
    ? menuActions.filter(action => {
        if (action.id === 'highlight') return menuState.block.lineIndices.length === 1 && !['code', 'table', 'toggle', 'divider'].includes(menuState.block.type);
        if (action.id === menuState.block.type) return false;
        if (action.id === 'text' && menuState.block.type === 'paragraph') return false;
        return true;
      })
    : menuActions;
  const filteredMenuActions = normalizedMenuSearch
    ? visibleMenuActions.filter((action) => `${action.label} ${action.desc} ${action.keywords}`
        .toLocaleLowerCase('tr')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes(normalizedMenuSearch))
    : visibleMenuActions;

  useEffect(() => {
    setMenuSelectedIndex(0);
  }, [normalizedMenuSearch, menuState?.blockIndex]);

  const todoStats = React.useMemo(() => {
    const lines = content.split('\n');
    let total = 0;
    let completed = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('- [ ] ')) total++;
      else if (trimmed.startsWith('- [x] ') || trimmed.startsWith('- [X] ')) {
        total++;
        completed++;
      }
    }
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, percent };
  }, [content]);

  const moveCompletedToBottom = () => {
    const lines = content.split('\n');
    const nonDoneLines: string[] = [];
    const doneLines: string[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('- [x] ') || trimmed.startsWith('- [X] ')) {
        doneLines.push(line);
      } else {
        nonDoneLines.push(line);
      }
    }
    const reordered = [...nonDoneLines, ...doneLines].join('\n');
    onChange(reordered);
    soundEngine.playActionChime('high');
  };

  const extractPriority = (rawText: string) => {
    const match = rawText.match(/(?:^|\s)(!(?:1|2|3|yüksek|yuksek|orta|düşük|dusuk|acil|high|med|low))\b/i);
    if (!match) return { priority: null, cleanText: rawText };
    const tag = match[1].toLowerCase();
    let priority: 'high' | 'med' | 'low' = 'low';
    if (['!1', '!yüksek', '!yuksek', '!acil', '!high'].includes(tag)) priority = 'high';
    else if (['!2', '!orta', '!med'].includes(tag)) priority = 'med';
    else priority = 'low';

    const cleanText = rawText
      .replace(match[0], /^\s/.test(match[0]) ? ' ' : '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return { priority, cleanText, rawTag: match[1] };
  };

  const cyclePriority = (lineIndex: number, currentText: string) => {
    const lines = content.split('\n');
    const line = lines[lineIndex];
    if (!line) return;

    const { priority, cleanText } = extractPriority(currentText);
    let nextTag = '';
    if (!priority) nextTag = ' !yüksek';
    else if (priority === 'high') nextTag = ' !orta';
    else if (priority === 'med') nextTag = ' !düşük';
    else nextTag = ''; // remove priority

    // Preserve existing checkbox prefix
    const isChecked = line.trim().startsWith('- [x]') || line.trim().startsWith('- [X]');
    const prefix = isChecked ? '- [x] ' : '- [ ] ';
    lines[lineIndex] = prefix + cleanText + nextTag;
    onChange(lines.join('\n'));
    soundEngine.playActionChime('high');
  };

  useEffect(() => {
    const closeMenu = () => setMenuState(null);
    if (menuState) {
      window.addEventListener('click', closeMenu);
      return () => window.removeEventListener('click', closeMenu);
    }
  }, [menuState]);

  // Parse lines into logical blocks
  const parseBlocks = (): BlockItem[] => {
    const lines = content.split('\n');
    const blocks: BlockItem[] = [];

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      // Code Block
      if (line.trim().startsWith('```')) {
        const startIndex = i;
        const lang = line.trim().slice(3) || 'javascript';
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        const endIndex = Math.min(i, lines.length - 1);
        const hasClosingFence = i < lines.length;
        blocks.push({
          type: 'code',
          lineIndices: Array.from({ length: endIndex - startIndex + 1 }, (_, k) => startIndex + k),
          rawLines: hasClosingFence ? [line, ...codeLines, lines[i]] : [line, ...codeLines],
          data: { lang, code: codeLines.join('\n') }
        });
        i++;
        continue;
      }

      // Toggle List (<details>)
      if (line.trim().startsWith('<details>') || line.trim().startsWith('<details')) {
        const startIndex = i;
        const toggleLines: string[] = [];
        let summaryText = 'Açılır Başlık';
        while (i < lines.length && !lines[i].trim().includes('</details>')) {
          if (lines[i].includes('<summary>')) {
            summaryText = lines[i].replace(/<\/?summary>/g, '').trim();
          } else if (!lines[i].includes('<details>')) {
            toggleLines.push(lines[i]);
          }
          i++;
        }
        if (i < lines.length) i++; // consume </details>
        blocks.push({
          type: 'toggle',
          lineIndices: Array.from({ length: i - startIndex }, (_, k) => startIndex + k),
          rawLines: lines.slice(startIndex, i),
          data: { summary: summaryText, innerContent: toggleLines.join('\n') }
        });
        continue;
      }

      // Table Block
      if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
        const tableLines: string[] = [];
        const lineIndices: number[] = [];
        while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
          tableLines.push(lines[i]);
          lineIndices.push(i);
          i++;
        }

        const headerCells = (tableLines[0] || '').split('|').slice(1, -1).map(c => c.trim());
        const isSeparatorRow = (row: string) => {
          const cells = row.split('|').slice(1, -1).map(c => c.trim());
          return cells.length > 0 && cells.every(c => /^:?-{1,}:?$/.test(c));
        };
        const hasSeparator = tableLines.length > 1 && isSeparatorRow(tableLines[1]);
        const rowLines = hasSeparator ? tableLines.slice(2) : tableLines.slice(1);
        const rows = rowLines.map(r => r.split('|').slice(1, -1).map(c => c.trim()));

        blocks.push({
          type: 'table',
          lineIndices,
          rawLines: tableLines,
          data: { headers: headerCells, rows }
        });
        continue;
      }

      // Checkbox / Todo
      if (line.trim().startsWith('- [ ] ') || line.trim().startsWith('- [x] ') || line.trim().startsWith('- [X] ')) {
        const isChecked = line.trim().startsWith('- [x] ') || line.trim().startsWith('- [X] ');
        const text = line.trim().replace(/^- \[[ xX]\]\s*/, '');
        blocks.push({
          type: 'todo',
          lineIndices: [i],
          rawLines: [line],
          data: { isChecked, text }
        });
        i++;
        continue;
      }

      // Headers
      if (line.startsWith('# ')) {
        blocks.push({ type: 'h1', lineIndices: [i], rawLines: [line], data: { text: line.slice(2).trim() } });
        i++;
        continue;
      }
      if (line.startsWith('## ')) {
        blocks.push({ type: 'h2', lineIndices: [i], rawLines: [line], data: { text: line.slice(3).trim() } });
        i++;
        continue;
      }
      if (line.startsWith('### ')) {
        blocks.push({ type: 'h3', lineIndices: [i], rawLines: [line], data: { text: line.slice(4).trim() } });
        i++;
        continue;
      }
      if (line.startsWith('#### ')) {
        blocks.push({ type: 'h4', lineIndices: [i], rawLines: [line], data: { text: line.slice(5).trim() } });
        i++;
        continue;
      }

      // Numbered List
      if (/^\s*\d+\.\s+/.test(line)) {
        const numMatch = line.match(/^\s*(\d+)\.\s+(.*)$/);
        blocks.push({
          type: 'numbered',
          lineIndices: [i],
          rawLines: [line],
          data: { num: numMatch ? numMatch[1] : '1', text: numMatch ? numMatch[2] : line }
        });
        i++;
        continue;
      }

      // Bullet List
      if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
        blocks.push({
          type: 'bullet',
          lineIndices: [i],
          rawLines: [line],
          data: { text: line.trim().slice(2) }
        });
        i++;
        continue;
      }

      // Quote or Callout
      if (line.trim().startsWith('> ')) {
        const rawQuote = line.trim().slice(2);
        const isTip = rawQuote.includes('💡') || rawQuote.toLowerCase().includes('ipucu');
        const isInfo = rawQuote.includes('ℹ️') || rawQuote.toLowerCase().includes('bilgi');
        const isWarn = rawQuote.includes('⚠️') || rawQuote.toLowerCase().includes('uyari');
        const isSuccess = rawQuote.includes('✅') || rawQuote.toLowerCase().includes('başarı');

        blocks.push({
          type: (isTip || isInfo || isWarn || isSuccess) ? 'callout' : 'quote',
          lineIndices: [i],
          rawLines: [line],
          data: { 
            text: rawQuote, 
            kind: isTip ? 'tip' : isInfo ? 'info' : isWarn ? 'warn' : isSuccess ? 'success' : 'neutral'
          }
        });
        i++;
        continue;
      }

      // Divider
      if (line.trim() === '---') {
        blocks.push({ type: 'divider', lineIndices: [i], rawLines: [line] });
        i++;
        continue;
      }

      // Empty Line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Paragraph
      blocks.push({
        type: 'paragraph',
        lineIndices: [i],
        rawLines: [line],
        data: { text: line }
      });
      i++;
    }

    return blocks;
  };

  const toggleTodo = (blockIndex: number, lineIndex: number, currentChecked: boolean) => {
    const lines = content.split('\n');
    const targetLine = lines[lineIndex];
    if (!targetLine) return;

    if (currentChecked) {
      lines[lineIndex] = targetLine.replace(/^(\s*-\s)\[[xX]\]/, '$1[ ]');
      soundEngine.playActionChime('low');
    } else {
      lines[lineIndex] = targetLine.replace(/^(\s*-\s)\[ \]/, '$1[x]');
      const hasRemainingOpen = lines.some((l) => /^(\s*-\s)\[ \]/.test(l));
      if (!hasRemainingOpen) {
        // Grand celebration: 100% complete!
        confetti({
          particleCount: 90,
          spread: 75,
          origin: { y: 0.55 }
        });
        soundEngine.playCuteChime();
      } else {
        confetti({
          particleCount: 30,
          spread: 50,
          origin: { y: 0.7 }
        });
        soundEngine.playTaskComplete();
      }
    }

    onChange(lines.join('\n'));
  };

  const copyCode = async (codeText: string, blockIdx: number) => {
    try {
      await navigator.clipboard?.writeText(codeText);
      setCopiedCodeIndex(blockIdx);
      soundEngine.playActionChime('high');
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => {
        copyTimeoutRef.current = null;
        setCopiedCodeIndex(null);
      }, 2000);
    } catch {
      // Pano erişimi reddedildiğinde sessizce yoksay
    }
  };

  // Block Transformations (Notion Turn into)
  const turnBlockInto = (block: BlockItem, targetType: string) => {
    const lines = content.split('\n');
    const firstLineIdx = block.lineIndices[0];
    const count = block.lineIndices.length;
    const rawText = block.data?.text || block.rawLines.join('\n');
    const cleanText = rawText.replace(/^(#{1,6}\s*|- \[[ xX]\]\s*|- |\* |\d+\.\s*|> \s*)/, '').trim();

    let replacement: string[] = [];
    switch (targetType) {
      case 'h1': replacement = [`# ${cleanText}`]; break;
      case 'h2': replacement = [`## ${cleanText}`]; break;
      case 'h3': replacement = [`### ${cleanText}`]; break;
      case 'todo': replacement = [`- [ ] ${cleanText}`]; break;
      case 'bullet': replacement = [`- ${cleanText}`]; break;
      case 'numbered': replacement = [`1. ${cleanText}`]; break;
      case 'quote': replacement = [`> ${cleanText}`]; break;
      case 'callout': replacement = [`> 💡 **İpucu:** ${cleanText}`]; break;
      case 'code': replacement = ['```typescript', cleanText, '```']; break;
      case 'text': default: replacement = [cleanText]; break;
    }

    lines.splice(firstLineIdx, count, ...replacement);
    onChange(lines.join('\n'));
    setMenuState(null);
    soundEngine.playActionChime('high');
  };

  const duplicateBlock = (block: BlockItem) => {
    const lines = content.split('\n');
    const lastLineIdx = block.lineIndices[block.lineIndices.length - 1];
    lines.splice(lastLineIdx + 1, 0, ...block.rawLines);
    onChange(lines.join('\n'));
    setMenuState(null);
    soundEngine.playActionChime('high');
  };

  const deleteBlock = (block: BlockItem) => {
    const lines = content.split('\n');
    const firstLineIdx = block.lineIndices[0];
    lines.splice(firstLineIdx, block.lineIndices.length);
    onChange(lines.join('\n'));
    setMenuState(null);
    soundEngine.playActionChime('low');
  };

  const toggleBlockHighlight = (block: BlockItem) => {
    const lines = content.split('\n');
    const firstLineIdx = block.lineIndices[0];
    if (block.lineIndices.length !== 1 || ['code', 'table', 'toggle', 'divider'].includes(block.type)) {
      setMenuState(null);
      return;
    }
    const rawLine = lines[firstLineIdx] || '';
    const prefixMatch = rawLine.match(/^(#{1,4}\s+|- \[[ xX]\]\s+|-\s+|\d+\.\s+|>\s+(?:(?:💡|ℹ️|⚠️|✅)\s+)?(?:\*\*[^*]+:\*\*\s*)?)/);
    const prefix = prefixMatch?.[0] || '';
    const text = rawLine.slice(prefix.length);
    const trimmed = text.trim();
    const fullyEqHighlighted = /^==[\s\S]*==$/.test(trimmed);
    const fullyMarkHighlighted = /^<mark(?:\s+data-hl=["'][a-zA-Z0-9_-]+["'])?>[\s\S]*<\/mark>$/i.test(trimmed);
    const nextText = fullyEqHighlighted
      ? trimmed.slice(2, -2)
      : fullyMarkHighlighted
        ? trimmed.replace(/^<mark[^>]*>/i, '').replace(/<\/mark>$/i, '')
        : `==${text}==`;
    lines[firstLineIdx] = prefix + nextText;
    onChange(lines.join('\n'));
    setMenuState(null);
    soundEngine.playActionChime('high');
  };

  const copyBlockText = async (block: BlockItem) => {
    const text = block.rawLines.join('\n');
    try {
      await navigator.clipboard?.writeText(text);
      soundEngine.playActionChime('high');
    } catch {
      // Pano erişimi reddedildiğinde sessizce yoksay
    }
    setMenuState(null);
  };

  // Helper to parse `[[WikiLinks]]`, `**bold**`, `==highlight==`
  const formatRichInline = (text: string) => {
    const wikiRegex = /\[\[([^\]]+)\]\]/g;
    const parts: React.ReactNode[] = [];
    let lastIdx = 0;
    let match;

    while ((match = wikiRegex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        parts.push(renderBasicFormatting(text.substring(lastIdx, match.index)));
      }

      const linkedTitle = match[1];
      const targetNote = allNotes.find(
        (n) => n.title.toLowerCase().trim() === linkedTitle.toLowerCase().trim()
      );

      parts.push(
        <button
          key={match.index}
          onClick={(e) => {
            e.stopPropagation();
            if (targetNote) {
              onSelectNote(targetNote.id);
              soundEngine.playActionChime('high');
            } else {
              setUnlinkedPrompt(linkedTitle);
            }
          }}
          className="inline-flex items-center gap-1 px-2 py-0.5 mx-0.5 rounded-md font-semibold text-xs border transition-[color,background-color,border-color,transform] hover:scale-102 cursor-pointer"
          style={{
            backgroundColor: targetNote ? 'var(--accent-soft)' : 'var(--bad-soft)',
            borderColor: targetNote ? 'var(--accent-border)' : 'var(--bad-border)',
            color: targetNote ? 'var(--accent-primary)' : 'var(--bad-strong)',
          }}
          title={targetNote ? 'Bağlantılı Sayfayı Aç' : 'Oluşturulmamış Sayfa — Tıklayarak Oluştur'}
        >
          <span>[[{linkedTitle}]]</span>
          <ArrowUpRight className="w-2.5 h-2.5 opacity-70" />
        </button>
      );

      lastIdx = match.index + match[0].length;
    }

    if (lastIdx < text.length) {
      parts.push(renderBasicFormatting(text.substring(lastIdx)));
    }

    return parts;
  };

  // Format markdown: code, links, highlight, strikethrough, underline, bold, and italic
  const renderBasicFormatting = (str: string): React.ReactNode => {
    if (!str) return str;

    // 1. Inline code first so formatting cleanup never mutates code spans
    if (str.includes('`')) {
      const codePieces = str.split(/`([^`]+)`/g);
      if (codePieces.length > 1) {
        return codePieces.map((cp, ci) => {
          if (ci % 2 === 1) {
            return (
              <code key={ci} className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] font-mono text-xs border border-[var(--border-subtle)] text-[var(--text-strong)]">
                {cp}
              </code>
            );
          }
          return renderBasicFormatting(cp);
        });
      }
    }

    // 0. Clean out accidental empty formatting tokens so raw symbols never display in preview
    const cleaned = str
      .replace(/\*\*\s*\*\*/g, '')
      .replace(/__\s*__/g, '')
      .replace(/~~\s*~~/g, '')
      .replace(/==\s*==/g, '')
      .replace(/<\/?u>\s*<\/?u>/g, '');

    if (cleaned !== str) {
      return renderBasicFormatting(cleaned);
    }

    // 2. Links: [text](url) with balanced one-level parentheses support
    const linkRegex = /\[([^\]]+)\]\(((?:https?:\/\/|mailto:|#)(?:[^\s()]|\([^\s()]*\))+)\)/;
    if (linkRegex.test(str)) {
      const match = linkRegex.exec(str);
      if (match) {
        const before = str.slice(0, match.index);
        const linkText = match[1];
        const linkUrl = match[2];
        const after = str.slice(match.index + match[0].length);
        return (
          <>
            {renderBasicFormatting(before)}
            <a
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[var(--accent-primary)] underline underline-offset-2 hover:opacity-80 font-medium"
            >
              {renderBasicFormatting(linkText)}
            </a>
            {renderBasicFormatting(after)}
          </>
        );
      }
    }

    // 3a. Colored / semantic highlight: <mark data-hl="color">text</mark>
    const markHighlightRe = /<mark(?:\s+data-hl=["']([a-zA-Z0-9_-]+)["'])?>([\s\S]*?)<\/mark>/i;
    if (markHighlightRe.test(str)) {
      const match = markHighlightRe.exec(str);
      if (match) {
        const before = str.slice(0, match.index);
        const color = sanitizeHighlightColor(match[1]);
        const core = match[2].trim();
        const after = str.slice(match.index + match[0].length);
        return (
          <>
            {renderBasicFormatting(before)}
            {core ? (
              <mark className="ivory-hl font-medium" data-hl={color}>
                {renderBasicFormatting(core)}
              </mark>
            ) : null}
            {renderBasicFormatting(after)}
          </>
        );
      }
    }

    // 3b. Default highlight: ==text==
    if (str.includes('==')) {
      const hPieces = str.split(/==(.*?)==/g);
      if (hPieces.length > 1) {
        return hPieces.map((p, i) => {
          if (i % 2 === 1) {
            const raw = p;
            const core = raw.trim();
            if (!core) return null;
            return (
              <mark key={i} className="ivory-hl font-medium" data-hl="yellow">
                {renderBasicFormatting(core)}
              </mark>
            );
          }
          return renderBasicFormatting(p);
        });
      }
    }

    // 4. Strikethrough: ~~text~~
    if (str.includes('~~')) {
      const sPieces = str.split(/~~(.*?)~~/g);
      if (sPieces.length > 1) {
        return sPieces.map((p, i) => {
          if (i % 2 === 1) {
            const core = p.trim();
            if (!core) return null;
            return (
              <del key={i} className="line-through opacity-75">
                {renderBasicFormatting(core)}
              </del>
            );
          }
          return renderBasicFormatting(p);
        });
      }
    }

    // 5. Underline: <u>text</u>
    if (/<u\b[^>]*>/i.test(str) && /<\/u>/i.test(str)) {
      const uPieces = str.split(/<u\b[^>]*>(.*?)<\/u>/gi);
      if (uPieces.length > 1) {
        return uPieces.map((p, i) => {
          if (i % 2 === 1) {
            const core = p.trim();
            if (!core) return null;
            return (
              <span key={i} className="underline underline-offset-2">
                {renderBasicFormatting(core)}
              </span>
            );
          }
          return renderBasicFormatting(p);
        });
      }
    }

    // 6. Bold + Italic: ***text*** or ___text___
    const boldItalicRegex = /(\*\*\*|___)(.+?)\1/;
    if (boldItalicRegex.test(str)) {
      const match = boldItalicRegex.exec(str);
      if (match) {
        const before = str.slice(0, match.index);
        const rawInner = match[2];
        const after = str.slice(match.index + match[0].length);
        const leadingSpace = rawInner.match(/^\s*/)?.[0] || '';
        const trailingSpace = rawInner.match(/\s*$/)?.[0] || '';
        const core = rawInner.trim();
        if (!core) {
          return (
            <>
              {renderBasicFormatting(before)}
              {renderBasicFormatting(after)}
            </>
          );
        }
        return (
          <>
            {renderBasicFormatting(before)}
            {leadingSpace}
            <strong className="font-bold text-[var(--text-primary)]" style={{ fontWeight: 700 }}>
              <em className="italic">
                {renderBasicFormatting(core)}
              </em>
            </strong>
            {trailingSpace}
            {renderBasicFormatting(after)}
          </>
        );
      }
    }

    // 7. Bold: **text** or __text__
    const boldRegex = /(\*\*|__)(.+?)\1/;
    if (boldRegex.test(str)) {
      const match = boldRegex.exec(str);
      if (match) {
        const before = str.slice(0, match.index);
        const rawInner = match[2];
        const after = str.slice(match.index + match[0].length);
        const leadingSpace = rawInner.match(/^\s*/)?.[0] || '';
        const trailingSpace = rawInner.match(/\s*$/)?.[0] || '';
        const core = rawInner.trim();
        if (!core) {
          return (
            <>
              {renderBasicFormatting(before)}
              {renderBasicFormatting(after)}
            </>
          );
        }
        return (
          <>
            {renderBasicFormatting(before)}
            {leadingSpace}
            <strong className="font-bold text-[var(--text-primary)]" style={{ fontWeight: 700 }}>
              {renderBasicFormatting(core)}
            </strong>
            {trailingSpace}
            {renderBasicFormatting(after)}
          </>
        );
      }
    }

    // 8. Italic: *text* or _text_
    const italicRegex = /(?<!\*)\*([^*\s][^*]*[^*\s]|[^*\s])\*(?!\*)|(?<!_)_([^_]+)_(?!_)/;
    if (italicRegex.test(str)) {
      const match = italicRegex.exec(str);
      if (match) {
        const before = str.slice(0, match.index);
        const rawInner = match[1] || match[2];
        const after = str.slice(match.index + match[0].length);
        const core = rawInner.trim();
        if (!core) {
          return (
            <>
              {renderBasicFormatting(before)}
              {renderBasicFormatting(after)}
            </>
          );
        }
        return (
          <>
            {renderBasicFormatting(before)}
            <em className="italic">
              {renderBasicFormatting(core)}
            </em>
            {renderBasicFormatting(after)}
          </>
        );
      }
    }

    return str;
  };

  const blocks = parseBlocks();

  const renderBlockContent = (block: BlockItem, idx: number) => {
    if (block.type === 'h1') {
      return (
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight pt-4 pb-2 border-b text-[var(--text-primary)]" style={{ borderColor: 'var(--border-subtle)' }}>
          {formatRichInline(block.data.text)}
        </h1>
      );
    }

    if (block.type === 'h2') {
      return (
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight pt-4 pb-1 text-[var(--text-primary)]">
          {formatRichInline(block.data.text)}
        </h2>
      );
    }

    if (block.type === 'h3') {
      return (
        <h3 className="text-base sm:text-lg font-bold tracking-tight pt-2.5 pb-0.5 text-[var(--text-primary)]">
          {formatRichInline(block.data.text)}
        </h3>
      );
    }

    if (block.type === 'h4') {
      return (
        <h4 className="text-sm sm:text-base font-semibold tracking-tight pt-2 text-[var(--text-secondary)]">
          {formatRichInline(block.data.text)}
        </h4>
      );
    }

    if (block.type === 'todo') {
      const { isChecked, text } = block.data;
      const lineIndex = block.lineIndices[0];
      const { priority, cleanText } = extractPriority(text);

      return (
        <div className="flex items-start gap-2.5 sm:gap-3 py-1 group/todo transition-colors flex-1 min-w-0">
          <button
            type="button"
            onClick={() => toggleTodo(idx, lineIndex, isChecked)}
            aria-label={isChecked ? 'Görevi geri al' : 'Görevi tamamla'}
            aria-pressed={isChecked}
            className={`mt-0.5 rounded-[var(--radius-xs)] border-[1.5px] flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isChecked
                ? 'border-transparent'
                : 'hover:border-[var(--accent-primary)]'
            }`}
            style={{
              width: '22px',
              height: '22px',
              minWidth: '22px',
              minHeight: '22px',
              padding: 0,
              backgroundColor: isChecked ? 'var(--accent-button)' : 'var(--bg-card)',
              color: isChecked ? 'var(--on-accent)' : 'var(--text-primary)',
              borderColor: isChecked ? 'transparent' : 'var(--border-strong)',
            }}
          >
            {isChecked && <Check style={{ width: '14px', height: '14px' }} strokeWidth={2.75} className="animate-scaleIn" />}
          </button>
          <span className={`text-sm sm:text-base leading-relaxed flex-1 transition-[opacity,color] duration-200 break-words ${isChecked ? 'line-through opacity-40 text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
            {formatRichInline(cleanText)}
          </span>

          {/* Interactive Priority Badge */}
          {priority ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                cyclePriority(lineIndex, text);
              }}
              style={{
                fontSize: '10.5px',
                lineHeight: 1,
                fontWeight: 500,
                padding: '4px 7px',
                minHeight: 0,
                letterSpacing: '0.01em',
              }}
              className={`mt-1 self-start inline-flex items-center gap-1 border rounded-[var(--radius-xs)] transition-colors cursor-pointer shrink-0 select-none ${
                priority === 'high'
                  ? 'bg-[var(--bad-soft)] text-[var(--bad-strong)] border-[var(--bad-border)] hover:border-[var(--bad)]'
                  : priority === 'med'
                  ? 'bg-[var(--warn-soft)] text-[var(--warn)] border-[var(--warn-border)] hover:border-[var(--accent-warm)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--accent-border)]'
              }`}
              title="Önceliği Değiştir (Tıkla)"
            >
              <span
                style={{ width: '5px', height: '5px' }}
                className={`rounded-full shrink-0 ${
                  priority === 'high' ? 'bg-[var(--bad-strong)]' : priority === 'med' ? 'bg-[var(--warn)]' : 'bg-[var(--text-muted)]'
                }`}
              />
              <span>{priority === 'high' ? 'Acil' : priority === 'med' ? 'Orta' : 'Düşük'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                cyclePriority(lineIndex, text);
              }}
              style={{
                fontSize: '10.5px',
                lineHeight: 1,
                fontWeight: 400,
                padding: '4px 7px',
                minHeight: 0,
              }}
              className="mt-1 self-start opacity-0 group-hover/todo:opacity-55 hover:!opacity-100 border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-[opacity,color,background-color,border-color] cursor-pointer shrink-0 select-none"
              title="Öncelik Ekle (!1, !2, !3, !acil)"
            >
              + Öncelik
            </button>
          )}
        </div>
      );
    }

    if (block.type === 'numbered') {
      return (
        <div className="flex items-start gap-2.5 my-1 ml-2">
          <span className="font-mono text-xs sm:text-sm font-semibold opacity-60 mt-0.5 min-w-[20px] text-[var(--accent-primary)]">
            {block.data.num}.
          </span>
          <div className="text-sm sm:text-base leading-relaxed text-[var(--text-primary)]">
            {formatRichInline(block.data.text)}
          </div>
        </div>
      );
    }

    if (block.type === 'bullet') {
      return (
        <div className="flex items-start gap-2.5 my-1 ml-2">
          <span className="w-1.5 h-1.5 rounded-full mt-2.5 shrink-0" style={{ backgroundColor: 'var(--accent-primary)' }} />
          <div className="text-sm sm:text-base leading-relaxed text-[var(--text-primary)]">
            {formatRichInline(block.data.text)}
          </div>
        </div>
      );
    }

    if (block.type === 'toggle') {
      return (
        <details className="my-2 p-3 rounded-xl border group/toggle" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}>
          <summary className="font-semibold text-sm sm:text-base cursor-pointer list-none flex items-center gap-2 select-none text-[var(--text-primary)]">
            <ChevronRight className="w-4 h-4 transition-transform group-open/toggle:rotate-90 text-[var(--accent-primary)]" />
            <span>{formatRichInline(block.data.summary)}</span>
          </summary>
          <div className="pt-2 pl-6 text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
            {formatRichInline(block.data.innerContent)}
          </div>
        </details>
      );
    }

    if (block.type === 'callout') {
      return (
        <div 
          className="my-2.5 p-3.5 sm:p-4 rounded-xl border-l-4 transition-colors"
          style={{
            backgroundColor: 'var(--accent-light)',
            borderColor: 'var(--accent-primary)',
          }}
        >
          <div className="text-sm sm:text-base text-[var(--text-primary)] leading-relaxed">
            {formatRichInline(block.data.text)}
          </div>
        </div>
      );
    }

    if (block.type === 'quote') {
      return (
        <div 
          className="my-2.5 p-3.5 sm:p-4 rounded-xl border-l-4 transition-colors italic opacity-90"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
            {formatRichInline(block.data.text)}
          </div>
        </div>
      );
    }

    if (block.type === 'table') {
      const { headers, rows } = block.data;
      return (
        <div className="my-4 overflow-x-auto rounded-xl border shadow-2xs" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-card)' }}>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}>
                {headers.map((h: string, hIdx: number) => (
                  <th key={hIdx} className="px-4 py-2.5 text-xs font-bold font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                    {formatRichInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {rows.map((row: string[], rIdx: number) => (
                <tr key={rIdx} className="hover:bg-[var(--bg-hover)] transition-colors">
                  {row.map((cell: string, cIdx: number) => (
                    <td key={cIdx} className="px-4 py-2.5 text-xs sm:text-sm text-[var(--text-primary)]">
                      {formatRichInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (block.type === 'code') {
      const { lang, code } = block.data;
      return (
        <div className="my-4 border rounded-[var(--radius-sm)] overflow-hidden group relative" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center justify-between px-4 py-2 border-b text-[11px] font-mono opacity-80" style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            <span>{lang || 'code'}</span>
            <button type="button" onClick={() => copyCode(code, idx)} className="flex items-center gap-1 text-[11px] hover:text-[var(--text-primary)] transition-colors cursor-pointer">
              {copiedCodeIndex === idx ? (
                <>
                  <Check className="w-3 h-3 text-[var(--accent-primary)]" />
                  <span>Kopyalandı</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Kopyala</span>
                </>
              )}
            </button>
          </div>
          <pre className="p-4 text-xs sm:text-sm font-mono overflow-x-auto leading-relaxed text-[var(--text-primary)]">
            <code>{code}</code>
          </pre>
        </div>
      );
    }

    if (block.type === 'divider') {
      return <hr className="my-5 border-0 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />;
    }

    return (
      <p
        className="leading-[1.85] text-[var(--text-primary)] my-1 sm:my-1.5"
        style={{ fontSize: fontSize ? `${fontSize}px` : undefined }}
      >
        {formatRichInline(block.data.text)}
      </p>
    );
  };

  const getStats = (block: BlockItem) => {
    const raw = block.rawLines.join(' ');
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    const chars = raw.length;
    return `${words} kelime, ${chars} karakter`;
  };

  return (
    <div
      style={{
        fontFamily: getFontFamily(fontFamily),
        fontSize: `${fontSize || 17}px`,
        ['--doc-font-size' as string]: `${fontSize || 17}px`,
        overflowWrap: 'anywhere',
      }}
      className="studio-rich-document space-y-2.5 sm:space-y-3 text-[var(--text-primary)] leading-relaxed select-text min-w-0 max-w-full break-words relative"
    >
      {/* Live Task Progress Bar */}
      {todoStats.total > 0 && (
        <div 
          className="studio-rich-task-progress mb-5 p-3.5 sm:p-4 border transition-colors select-none"
          style={{ 
            backgroundColor: 'var(--bg-card)', 
            borderColor: 'var(--border-subtle)' 
          }}
        >
          <div className="flex items-center justify-between mb-2.5 gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className={`p-1 border rounded-[var(--radius-xs)] ${todoStats.percent === 100 ? 'bg-[var(--good-soft)] border-[var(--good-border)] text-[var(--good)]' : 'bg-[var(--bg-hover)] border-[var(--border-subtle)] text-[var(--accent-primary)]'}`}>
                <CheckSquare className="w-4 h-4" />
              </span>
              <span className="text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                Görev İlerlemesi
              </span>
              <span className="text-xs font-mono px-2 py-0.5 border border-[var(--border-subtle)] bg-[var(--bg-hover)] text-[var(--text-secondary)] font-semibold">
                {todoStats.completed} / {todoStats.total} ({todoStats.percent}%)
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              {/* Tamamlananları Gizle / Göster */}
              <button
                type="button"
                onClick={() => setHideCompleted(!hideCompleted)}
                className={`px-2.5 py-1 border flex items-center gap-1 font-medium transition-colors cursor-pointer ${
                  hideCompleted 
                    ? 'bg-[var(--bg-active)] text-[var(--accent-primary)] border-[var(--accent-primary)]' 
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)]'
                }`}
                title={hideCompleted ? "Tamamlananları Göster" : "Tamamlananları Gizle"}
              >
                {hideCompleted ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{hideCompleted ? "Tamamlananlar Gizli" : "Tamamlananları Gizle"}</span>
              </button>

              {/* Tamamlananları Sona Taşı */}
              {todoStats.completed > 0 && todoStats.completed < todoStats.total && (
                <button
                  type="button"
                  onClick={moveCompletedToBottom}
                  className="px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center gap-1 font-medium transition-colors cursor-pointer"
                  title="Tamamlanan görevleri listenin en altına taşı"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sona Taşı</span>
                </button>
              )}
            </div>
          </div>

          {/* Progress Bar Track */}
          <div className="w-full h-2 border border-[var(--border-subtle)] bg-[var(--bg-hover)] overflow-hidden relative">
            <div 
              className="h-full transition-[width] duration-500 ease-out"
              style={{ 
                width: `${todoStats.percent}%`,
                backgroundColor: todoStats.percent === 100 ? 'var(--good)' : 'var(--accent-primary)',
              }}
            />
          </div>
        </div>
      )}

      {blocks.map((block, idx) => {
        if (hideCompleted && block.type === 'todo' && block.data?.isChecked) {
          return null;
        }

        return (
          <div key={idx} className="relative group flex items-start pl-11 pr-2 py-0.5 rounded-xl hover:bg-[var(--bg-hover)]/30 transition-colors">
            {/* Rich görünümde tek bağlamsal kontrol: blok menüsü. */}
            <div className="absolute left-1 top-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity select-none z-20">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const menuHeight = 360;
                  const topPos = rect.bottom + menuHeight > window.innerHeight
                    ? Math.max(10, rect.top - menuHeight - 4)
                    : rect.bottom + 4;
                  setMenuState({
                    blockIndex: idx,
                    block,
                    top: topPos,
                    left: Math.max(10, Math.min(window.innerWidth - 270, rect.left)),
                  });
                  setMenuSearch('');
                }}
                className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                title="Bloğu Yönet (Dönüştür, Sil, Çoğalt, Renklendir)"
              >
                <GripVertical className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Block Content */}
            <div className="flex-1 min-w-0">
              {renderBlockContent(block, idx)}
            </div>
          </div>
        );
      })}

      {blocks.length === 0 && (
        <div className="py-12 text-center text-sm opacity-50 text-[var(--text-muted)] italic">
          Boş sayfa. Düşüncelerinizi yazmak için buraya tıklayın...
        </div>
      )}

      {/* Notion Block Context Menu Modal */}
      {menuState && (
        <button className="editor-command-backdrop" aria-label="Menüyü kapat" onClick={() => setMenuState(null)} />
      )}
      {menuState && (
        <div
          className="editor-command-menu editor-block-command-menu"
          role="dialog"
          aria-label="Blok eylemleri"
          style={{
            top: Math.max(12, Math.min(window.innerHeight - 482, menuState.top)),
            left: Math.max(12, Math.min(window.innerWidth - 372, menuState.left)),
            width: Math.min(360, window.innerWidth - 24),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="editor-command-heading">
            <div>
              <strong>Blok eylemleri</strong>
              <small>Dönüştür, kopyala veya düzenle</small>
            </div>
            <kbd>Esc</kbd>
          </div>

          <label className="editor-command-search">
            <Search aria-hidden="true" />
            <input
              id="block-menu-search"
              name="blockMenuSearch"
              aria-label="Blok eylemi ara"
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder="Dönüştür veya eylem ara…"
              autoFocus
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setMenuSelectedIndex(index => filteredMenuActions.length ? (index + 1) % filteredMenuActions.length : 0);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setMenuSelectedIndex(index => filteredMenuActions.length ? (index - 1 + filteredMenuActions.length) % filteredMenuActions.length : 0);
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  filteredMenuActions[menuSelectedIndex]?.run();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setMenuState(null);
                }
              }}
            />
          </label>

          <div className="editor-command-list" role="listbox">
            {filteredMenuActions.length === 0 ? (
              <div className="editor-command-empty">Bu aramayla eşleşen bir eylem yok.</div>
            ) : (() => {
              let lastGroup = '';
              return filteredMenuActions.map((action, index) => {
                const showGroup = !normalizedMenuSearch && action.group !== lastGroup;
                if (showGroup) lastGroup = action.group;
                const selected = index === menuSelectedIndex;
                return (
                  <React.Fragment key={action.id}>
                    {showGroup && <div className="editor-command-group">{action.group}</div>}
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`editor-command-item${selected ? ' is-selected' : ''}${action.danger ? ' is-danger' : ''}`}
                      onMouseEnter={() => setMenuSelectedIndex(index)}
                      onClick={action.run}
                    >
                      <span className="editor-command-icon">{action.icon}</span>
                      <span className="editor-command-copy"><strong>{action.label}</strong><small>{action.desc}</small></span>
                      {selected && <span className="editor-command-enter">↵</span>}
                    </button>
                  </React.Fragment>
                );
              });
            })()}
          </div>

          <div className="editor-command-footer"><span>{getStats(menuState.block)}</span><span>↑↓ gezin · Enter seç</span></div>
        </div>
      )}

      {/* Henüz Oluşturulmamış Wikilink Onay Modalı */}
      {unlinkedPrompt && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--scrim)]"
          onClick={() => setUnlinkedPrompt(null)}
        >
          <div 
            className="w-full max-w-sm border rounded-[var(--radius-sm)] p-5 text-[var(--text-primary)]"
            style={{ 
              backgroundColor: 'var(--bg-card)', 
              borderColor: 'var(--border-strong)',
              borderTopWidth: '2px',
              borderTopColor: 'var(--accent-primary)',
              boxShadow: 'var(--shadow-elevated)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-3">
              <div 
                className="w-9 h-9 border flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)', color: 'var(--accent-primary)' }}
              >
                <FilePlus className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Yeni Sayfa Oluşturulsun mu?</h3>
                <p className="text-xs text-[var(--text-muted)] truncate">Bu bağlantı için henüz bir sayfa bulunmuyor.</p>
              </div>
            </div>

            <div 
              className="p-3 border mb-4 text-xs font-mono"
              style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)' }}
            >
              <span className="text-[var(--text-muted)]">Hedef Başlık: </span>
              <span className="font-semibold text-[var(--accent-primary)]">[[{unlinkedPrompt}]]</span>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnlinkedPrompt(null)}
                className="personal-btn-secondary cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => {
                  const title = unlinkedPrompt;
                  setUnlinkedPrompt(null);
                  if (onCreateNoteWithTitle) {
                    onCreateNoteWithTitle(title);
                  }
                }}
                className="personal-btn-primary cursor-pointer"
              >
                Sayfayı Oluştur
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
