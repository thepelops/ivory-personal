import type { CanvasElement, Note } from '../../types/note';
import { resolveNotebookFont } from '../../utils/fonts';
import { renderScene } from '../Canvas/canvasScene';
import { PAGE_HEIGHT, PAGE_WIDTH } from './notebookModel';
import { getSharedPaperTexture, loadSharedPaperTexture } from './notebookPaperRenderer';
import { DEFAULT_NOTEBOOK_FONT_SIZE } from './notebookTypography';
import { PAGE_TURN_MAX_WIDTH } from './pageTurnTexture';

export type PaperAppearance = Pick<
  Note,
  | 'font'
  | 'notebookPaper'
  | 'notebookPaperColor'
  | 'notebookRuleColor'
  | 'notebookCoverColor'
  | 'notebookPageCount'
  | 'notebookFontSize'
  | 'notebookTextColor'
  | 'notebookCustomFontId'
  | 'notebookCustomFontName'
  | 'notebookCustomFontFamily'
>;

export async function renderPageCanvas(
  page: Note | undefined,
  book: PaperAppearance,
  width = 298,
  signal?: AbortSignal,
  appearance?: {
    zoom: number;
    pageNumber: number;
    singlePage: boolean;
    side?: 'left' | 'right';
    images?: ReadonlyMap<string, CanvasImageSource>;
    pageText?: { content?: string; richContent?: string };
  },
): Promise<HTMLCanvasElement> {
  const readiness: Promise<unknown>[] = [
    Promise.race([
      loadSharedPaperTexture(),
      new Promise<void>(resolve => setTimeout(resolve, 150)),
    ]),
  ];
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    readiness.push(
      Promise.race([
        document.fonts.ready,
        new Promise<void>(resolve => setTimeout(resolve, 250)),
      ]),
    );
  }
  await Promise.all(readiness);
  signal?.throwIfAborted();

  const canvas = document.createElement('canvas');
  canvas.width = Math.min(PAGE_TURN_MAX_WIDTH, Math.max(1, Math.round(width)));
  canvas.height = Math.round((canvas.width * PAGE_HEIGHT) / PAGE_WIDTH);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Page preview unavailable');

  const pageNumber = appearance?.pageNumber || page?.notebookPageNumber || 1;
  const textEntry = appearance?.pageText ?? (page ? { content: page.content, richContent: page.notebookRichContent } : undefined);
  const notebookPageTexts =
    textEntry && (textEntry.content || textEntry.richContent)
      ? new Map([[pageNumber, textEntry]])
      : undefined;
  const resolvedFont = resolveNotebookFont(book);

  const images = new Map<string, CanvasImageSource>();
  const options = {
    viewport: { zoom: canvas.width / PAGE_WIDTH, panX: 0, panY: 0 },
    dpr: 1,
    width: canvas.width,
    height: canvas.height,
    textColor: '#272320',
    images,
    paperTexture: getSharedPaperTexture(),
    stickyParents: page?.canvasElements,
    notebookRenderZoom: appearance?.zoom,
    notebookCoverColor: book.notebookCoverColor,
    notebookTotalPages: book.notebookPageCount || 2,
    notebookSurfaceOnly: true,
    notebookStart: pageNumber,
    notebookPageSide: appearance?.singlePage === false ? appearance.side : ('single' as const),
    notebookRegions: [{ pageNumber, x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT }],
    notebookPages: [
      {
        x: 0,
        y: 0,
        width: PAGE_WIDTH,
        height: PAGE_HEIGHT,
        paper: book.notebookPaper || 'ruled',
        paperColor: book.notebookPaperColor || '#FFFEFA',
        ruleColor: book.notebookRuleColor || '#D6D9E0',
      },
    ],
    notebookPageTexts,
    notebookTypography: {
      fontFamily: resolvedFont.family,
      fontSize: book.notebookFontSize || DEFAULT_NOTEBOOK_FONT_SIZE,
      fontScale: resolvedFont.scale,
      textColor: book.notebookTextColor,
    },
  };

  try {
    renderScene(ctx, [], { ...options, layer: 'background' });
    let pending: CanvasElement[] = [];
    let drewPageText = false;
    const flush = () => {
      if (pending.length) {
        renderScene(ctx, pending, {
          ...options,
          layer: 'content',
          notebookPageTexts: drewPageText ? undefined : notebookPageTexts,
        });
        drewPageText = true;
        pending = [];
      }
    };
    // Preserve z-order, but decode/draw/release only one image at a time.
    for (const element of page?.canvasElements || []) {
      signal?.throwIfAborted();
      if (element.type !== 'image' || !element.imageData) {
        pending.push(element);
        continue;
      }
      flush();
      const prepared = appearance?.images?.get(element.imageData);
      if (prepared) {
        images.set(element.imageData, prepared);
        renderScene(ctx, [element], {
          ...options,
          layer: 'content',
          notebookPageTexts: drewPageText ? undefined : notebookPageTexts,
        });
        drewPageText = true;
        images.delete(element.imageData);
        continue;
      }
      const image = new Image();
      const abort = () => {
        image.src = '';
      };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        image.src = element.imageData;
        await image.decode();
        signal?.throwIfAborted();
        const bitmap =
          typeof createImageBitmap === 'function'
            ? await createImageBitmap(image, {
                resizeWidth: Math.max(1, Math.min(canvas.width, Math.ceil((element.width || PAGE_WIDTH) * options.viewport.zoom))),
                resizeHeight: Math.max(1, Math.min(canvas.height, Math.ceil((element.height || PAGE_HEIGHT) * options.viewport.zoom))),
                resizeQuality: 'medium',
              }).catch(() => image)
            : image;
        images.set(element.imageData, bitmap);
        if (bitmap !== image) image.src = '';
      } catch {
        signal?.throwIfAborted();
      } finally {
        signal?.removeEventListener('abort', abort);
      }
      signal?.throwIfAborted();
      renderScene(ctx, [element], {
        ...options,
        layer: 'content',
        notebookPageTexts: drewPageText ? undefined : notebookPageTexts,
      });
      drewPageText = true;
      const bitmap = images.get(element.imageData);
      if (typeof ImageBitmap !== 'undefined' && bitmap instanceof ImageBitmap) bitmap.close();
      image.src = '';
      images.clear();
    }
    signal?.throwIfAborted();
    flush();
    if (!drewPageText && notebookPageTexts) {
      renderScene(ctx, [], { ...options, layer: 'content' });
    }
    return canvas;
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  } finally {
    for (const image of images.values()) {
      if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
      else if (image instanceof HTMLImageElement) image.src = '';
    }
    images.clear();
  }
}

export async function renderPagePreview(page: Note | undefined, book: PaperAppearance): Promise<string> {
  const canvas = await renderPageCanvas(page, book);
  try {
    return canvas.toDataURL();
  } finally {
    canvas.width = canvas.height = 0;
  }
}
