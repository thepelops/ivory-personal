import type { Note } from '../types/note';

/**
 * Normalized synonym graph for local semantic expansion.
 * Maps common conceptual synonyms bidirectionally without calling external APIs.
 */
const SYNONYMS: Record<string, string[]> = {
  araba: ['arac', 'tasit', 'otomobil', 'yakit', 'benzin', 'motor'],
  arac: ['araba', 'tasit', 'otomobil', 'yakit'],
  pasta: ['kek', 'borek', 'tatli', 'tarif', 'firin', 'pisir', 'yemek'],
  kek: ['pasta', 'tatli', 'tarif', 'firin', 'pisir'],
  yemek: ['tarif', 'mutfak', 'kahvalti', 'aksam', 'ogle', 'pisir', 'lezzet'],
  para: ['butce', 'finans', 'nakit', 'fiyat', 'maliyet', 'harcama', 'gider', 'gelir'],
  butce: ['para', 'finans', 'hesap', 'harcama', 'gider', 'gelir', 'masraf'],
  kod: ['yazilim', 'program', 'gelistirici', 'developer', 'script', 'kodlama'],
  yazilim: ['kod', 'program', 'uygulama', 'app', 'developer', 'script'],
  gorev: ['todo', 'yapilacak', 'is', 'kanban', 'madde', 'checklist'],
  hata: ['sorun', 'problem', 'bug', 'aksaklik', 'cozum'],
  guvenlik: ['sifre', 'parola', 'kilit', 'crypto', 'gizli', 'koruma'],
  sifre: ['parola', 'kilit', 'guvenlik', 'pin', 'key'],
  not: ['defter', 'sayfa', 'karalama', 'metin', 'yazi'],
  kitap: ['defter', 'okuma', 'roman', 'sayfa', 'kutuphane'],
};

/**
 * Folds Turkish diacritics into ASCII lowercase.
 */
export function foldTurkish(text: string): string {
  return text
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
}

/**
 * Light Turkish suffix stemmer.
 */
function stemToken(token: string): string {
  if (token.length <= 3) return token;

  const suffixes = [
    'lerden', 'lardan', 'lerinin', 'larının',
    'lerin', 'ların', 'lerde', 'larda', 'lere', 'lara',
    'den', 'dan', 'ten', 'tan',
    'nin', 'nın', 'nun', 'nün',
    'in', 'ın', 'un', 'ün',
    'de', 'da', 'te', 'ta',
    'ye', 'ya', 'e', 'a',
    'i', 'ı', 'u', 'ü',
    'lik', 'lık', 'luk', 'lük',
    'ler', 'lar',
    'ci', 'cı', 'cu', 'cü',
  ];

  for (const s of suffixes) {
    if (token.endsWith(s) && token.length - s.length >= 3) {
      return token.slice(0, -s.length);
    }
  }

  return token;
}

/**
 * Tokenizes and expands words with synonyms and stems.
 */
export function getExpandedTokens(text: string): Set<string> {
  const clean = foldTurkish(text);
  const rawTokens = clean.split(/\s+/).filter(Boolean);
  const result = new Set<string>();

  for (const raw of rawTokens) {
    result.add(raw);
    const stem = stemToken(raw);
    result.add(stem);

    // Expand synonyms
    const syns = SYNONYMS[raw] || SYNONYMS[stem];
    if (syns) {
      for (const s of syns) {
        result.add(s);
        result.add(stemToken(s));
      }
    }
  }

  return result;
}

/**
 * Computes semantic similarity score between query and document text (0 to 1).
 */
export function semanticScore(query: string, documentText: string): number {
  if (!query || !documentText) return 0;

  const queryTokens = getExpandedTokens(query);
  const docTokens = getExpandedTokens(documentText);

  if (queryTokens.size === 0 || docTokens.size === 0) return 0;

  let matches = 0;
  for (const q of queryTokens) {
    if (docTokens.has(q)) {
      matches += 1.5;
    } else {
      // Partial prefix match
      for (const d of docTokens) {
        if (d.startsWith(q) || q.startsWith(d)) {
          matches += 0.8;
          break;
        }
      }
    }
  }

  // Jaccard-like score with weight
  const score = matches / Math.sqrt(queryTokens.size * docTokens.size);
  return Math.min(1, score);
}

export interface SemanticSearchResult {
  note: Note;
  score: number;
  highlightSnippets: string[];
}

/**
 * Ranks all notes by semantic relevance to a query.
 */
export function rankNotesSemantically(query: string, notes: Note[]): SemanticSearchResult[] {
  if (!query.trim()) return [];

  const results: SemanticSearchResult[] = [];

  for (const note of notes) {
    if (note.isTrashed) continue;

    // Check title (heavier weight) and content
    const titleScore = semanticScore(query, note.title);
    const contentText = note.isLocked ? '' : note.content;
    const contentScore = semanticScore(query, contentText);
    const tagsScore = semanticScore(query, (note.tags || []).join(' '));

    const totalScore = titleScore * 0.5 + contentScore * 0.35 + tagsScore * 0.15;

    if (totalScore > 0.12) {
      // Create a contextual preview snippet
      const cleanContent = contentText.slice(0, 100).replace(/\n/g, ' ');
      results.push({
        note,
        score: totalScore,
        highlightSnippets: cleanContent ? [cleanContent] : [],
      });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}
