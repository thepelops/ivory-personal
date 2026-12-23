import type { Note, NoteHistoryItem, CanvasElement } from '../types/note';
import { encryptText, decryptText } from './crypto';

export async function encryptNoteHistory(
  history: NoteHistoryItem[] | undefined,
  password: string
): Promise<NoteHistoryItem[] | undefined> {
  if (!history?.length) return history;
  return Promise.all(
    history.map(async (hist) => ({
      ...hist,
      title: await encryptText(hist.title || '', password),
      content: await encryptText(hist.content || '', password),
      encrypted: true,
    }))
  );
}

/**
 * Bir notu ve tüm geçmiş/tuval içeriklerini parola ile AES-256-GCM şifreler.
 */
export async function lockNote(note: Note, password: string): Promise<Note> {
  const encryptedContent = await encryptText(note.content, password);

  const encryptedHistory = await encryptNoteHistory(note.history, password);

  let encryptedCanvas = note.canvasElements;
  if (note.canvasElements && note.canvasElements.length > 0) {
    encryptedCanvas = await Promise.all(
      note.canvasElements.map(async (el) => {
        if (!el.content && !el.imageData) return el;
        return {
          ...el,
          ...(el.content ? { content: await encryptText(el.content, password) } : {}),
          ...(el.imageData ? { imageData: await encryptText(el.imageData, password) } : {}),
        };
      })
    );
  }

  return {
    ...note,
    content: encryptedContent,
    history: encryptedHistory,
    canvasElements: encryptedCanvas,
    isLocked: true,
    passwordHash: undefined,
    updatedAt: Date.now(),
  };
}

/**
 * Kilitli bir notun içeriğini, geçmişini ve tuval öğelerini çözer.
 */
export async function unlockNote(
  note: Note,
  password: string
): Promise<{
  decryptedContent: string;
  decryptedHistory?: NoteHistoryItem[];
  decryptedCanvas?: CanvasElement[];
}> {
  // passwordHash işaretli kayıtlar, AES-GCM kilitlemeden önceki legacy formattır:
  // parola LockModal'da hash ile doğrulanır ve içerik düz metin olarak saklanmıştır.
  const decryptedContent = note.passwordHash ? note.content : await decryptText(note.content, password);

  let decryptedHistory = note.history;
  if (note.history && note.history.length > 0) {
    decryptedHistory = await Promise.all(
      note.history.map(async (h) => {
        if (h.encrypted === false || (note.passwordHash && h.encrypted !== true)) {
          return { ...h, encrypted: false };
        }
        try {
          const t = h.title ? await decryptText(h.title, password) : '';
          const c = h.content ? await decryptText(h.content, password) : '';
          return { ...h, title: t, content: c, encrypted: false };
        } catch {
          throw new Error('Sürüm geçmişi çözülemedi. Veri bozulmuş veya farklı bir parolayla şifrelenmiş olabilir.');
        }
      })
    );
  }

  let decryptedCanvas = note.canvasElements;
  if (note.canvasElements && note.canvasElements.length > 0) {
    decryptedCanvas = await Promise.all(
      note.canvasElements.map(async (el) => {
        if (note.passwordHash) {
          return el;
        }
        let content = el.content;
        let imageData = el.imageData;
        if (content) {
          try {
            content = await decryptText(content, password);
          } catch {
            throw new Error('Tuval metin içeriği çözülemedi. Veri bozulmuş veya farklı bir parolayla şifrelenmiş olabilir.');
          }
        }
        if (imageData && !imageData.startsWith('data:')) {
          try {
            imageData = await decryptText(imageData, password);
          } catch {
            throw new Error('Tuval görsel verisi çözülemedi. Veri bozulmuş veya farklı bir parolayla şifrelenmiş olabilir.');
          }
        }
        return { ...el, content, imageData };
      })
    );
  }

  return {
    decryptedContent,
    decryptedHistory,
    decryptedCanvas,
  };
}
