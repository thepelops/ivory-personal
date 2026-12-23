import { useEffect, useMemo, useRef, useState } from 'react';
import type { Note } from '../../types/note';
import { renderPagePreview } from './pagePreview';

type Cache = Map<string, { page: Note | undefined; url: string }>;
export function PageThumbnail({
  page,
  book,
  number,
  active,
  fontVersion = 0,
  onSelect,
  cache,
}: {
  page?: Note;
  book: Note;
  number: number;
  active: boolean;
  fontVersion?: number;
  onSelect: () => void;
  cache: Cache;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ page?: Note; key: string; url: string } | null>(null);
  const paper = useMemo(
    () => ({
      font: book.font,
      notebookPaper: book.notebookPaper,
      notebookPaperColor: book.notebookPaperColor,
      notebookRuleColor: book.notebookRuleColor,
      notebookFontSize: book.notebookFontSize,
      notebookTextColor: book.notebookTextColor,
      notebookCustomFontId: book.notebookCustomFontId,
      notebookCustomFontName: book.notebookCustomFontName,
      notebookCustomFontFamily: book.notebookCustomFontFamily,
    }),
    [
      book.font,
      book.notebookPaper,
      book.notebookPaperColor,
      book.notebookRuleColor,
      book.notebookFontSize,
      book.notebookTextColor,
      book.notebookCustomFontId,
      book.notebookCustomFontName,
      book.notebookCustomFontFamily,
    ],
  );
  const key = `${number}:${book.font}:${book.notebookPaper}:${book.notebookPaperColor}:${book.notebookRuleColor}:${book.notebookFontSize}:${book.notebookTextColor}:${book.notebookCustomFontId}:${fontVersion}`;
  useEffect(() => {
    const observer = new IntersectionObserver(entries => setVisible(entries[0].isIntersecting), {
      root: ref.current?.closest('.notebook-page-list') || null,
      rootMargin: '80px',
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const cached = cache.get(key);
    if (cached && cached.page === page) {
      cache.delete(key);
      cache.set(key, cached);
      queueMicrotask(() => {
        if (!cancelled) setPreview({ page, key, url: cached.url });
      });
      return;
    }
    const frame = requestAnimationFrame(() => {
      void renderPagePreview(page, paper).then(result => {
        if (cancelled) return;
        cache.set(key, { page, url: result });
        while (cache.size > 48) cache.delete(cache.keys().next().value!);
        setPreview({ page, key, url: result });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [visible, page, key, cache, paper]);
  const url = visible && preview?.page === page && preview?.key === key ? preview.url : '';
  return (
    <button
      ref={ref}
      className={`notebook-thumbnail${active ? ' is-active' : ''}`}
      aria-label={`Sayfa ${number} aç`}
      aria-current={active ? 'page' : undefined}
      onClick={onSelect}
    >
      <span className="notebook-thumbnail-paper">{url && <img src={url} alt="" />}</span>
      <span>Sayfa {number}</span>
    </button>
  );
}
