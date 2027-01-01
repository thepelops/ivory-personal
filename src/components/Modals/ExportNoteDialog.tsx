import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileCode2, FileText, Lock, ShieldAlert, Unlock } from 'lucide-react';
import type { Note } from '../../types/note';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FormField, SegmentedControl } from '../../personal/ui/Primitives';
import { decryptText, hashPassword } from '../../utils/crypto';
import {
  downloadTextFile,
  exportNotesBatch,
  formatNoteForExport,
  sanitizeExportFilename,
  serializeEncryptedNoteEnvelope,
  type BatchLockedMode,
} from '../../utils/noteExport';

export type ExportNoteFormat = 'md' | 'txt' | 'ivorynote';

export interface ExportNoteDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Tekil not dışa aktarımı. `notes` verilirse toplu mod çalışır. */
  note?: Note;
  /** Toplu dışa aktarım için not listesi. */
  notes?: Note[];
  /** Başarılı indirme sonrası bildirim için isteğe bağlı geri çağırım. */
  onExported?: (summary: { count: number; skipped: number; encrypted: boolean; format: ExportNoteFormat }) => void;
}

export function ExportNoteDialog({
  isOpen,
  onClose,
  note,
  notes,
  onExported,
}: ExportNoteDialogProps) {
  const targetNotes = useMemo(() => {
    if (notes && notes.length > 0) return notes;
    if (note) return [note];
    return [];
  }, [note, notes]);

  const isBatch = targetNotes.length > 1;
  const hasLockedNotes = targetNotes.some(n => n.isLocked);
  const allAesLocked = targetNotes.every(n => n.isLocked && !n.passwordHash);
  const singleNote = !isBatch ? targetNotes[0] : undefined;

  const [format, setFormat] = useState<ExportNoteFormat>(hasLockedNotes ? 'ivorynote' : 'md');
  const [includeFrontmatter, setIncludeFrontmatter] = useState(true);
  const [lockedMode, setLockedMode] = useState<BatchLockedMode>('encrypted');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen || targetNotes.length === 0) return null;

  const needsPasswordForEncrypted =
    (format === 'ivorynote' || (hasLockedNotes && lockedMode === 'encrypted')) && !allAesLocked;
  const needsPasswordForDecrypt =
    format !== 'ivorynote' && hasLockedNotes && lockedMode === 'decrypt';
  const showPasswordInput = needsPasswordForEncrypted || needsPasswordForDecrypt;

  const formatOptions = [
    { value: 'md' as const, label: 'Markdown (.md)', icon: <FileCode2 size={14} /> },
    { value: 'txt' as const, label: 'Düz metin (.txt)', icon: <FileText size={14} /> },
    { value: 'ivorynote' as const, label: 'Şifreli zarf (.ivorynote)', icon: <Lock size={14} /> },
  ];

  const lockedModeOptions = isBatch
    ? [
        { value: 'encrypted' as const, label: 'Şifreli zarf', icon: <Lock size={13} /> },
        { value: 'decrypt' as const, label: 'Açık aktar', icon: <Unlock size={13} /> },
        { value: 'skip' as const, label: 'Atla' },
      ]
    : [
        { value: 'encrypted' as const, label: 'Şifreli zarf', icon: <Lock size={13} /> },
        { value: 'decrypt' as const, label: 'Açık aktar', icon: <Unlock size={13} /> },
      ];

  const handleClose = () => {
    if (busy) return;
    setPassword('');
    setError('');
    onClose();
  };

  const handleExport = async () => {
    setError('');
    if (showPasswordInput && !password.trim()) {
      setError('Lütfen devam etmek için parolanızı girin.');
      return;
    }

    setBusy(true);
    try {
      if (!isBatch && singleNote) {
        const title = singleNote.title?.trim() || 'Adsız Not';

        if (format === 'ivorynote') {
          const content = await serializeEncryptedNoteEnvelope(singleNote, {
            format: 'ivorynote',
            password: needsPasswordForEncrypted ? password : undefined,
            alreadyLockedNote: singleNote.isLocked && !singleNote.passwordHash ? singleNote : undefined,
          });
          downloadTextFile(
            sanitizeExportFilename(title, 'ivorynote'),
            content,
            'application/json;charset=utf-8',
          );
          onExported?.({ count: 1, skipped: 0, encrypted: true, format });
          setPassword('');
          onClose();
          return;
        }

        if (singleNote.isLocked) {
          if (lockedMode === 'encrypted') {
            const content = await serializeEncryptedNoteEnvelope(singleNote, {
              format: 'md',
              password: singleNote.passwordHash ? password : undefined,
              alreadyLockedNote: !singleNote.passwordHash ? singleNote : undefined,
            });
            downloadTextFile(
              sanitizeExportFilename(title, 'md'),
              content,
              'text/markdown;charset=utf-8',
            );
            onExported?.({ count: 1, skipped: 0, encrypted: true, format: 'md' });
            setPassword('');
            onClose();
            return;
          }

          let plainContent: string;
          if (singleNote.passwordHash) {
            const enteredHash = await hashPassword(password);
            if (enteredHash !== singleNote.passwordHash) {
              setError('Hatalı parola. Lütfen tekrar deneyin.');
              return;
            }
            plainContent = singleNote.content;
          } else {
            try {
              plainContent = await decryptText(singleNote.content, password);
            } catch {
              setError('Şifre çözülemedi. Lütfen parolanızı kontrol edin.');
              return;
            }
          }

          const decryptedNote: Note = {
            ...singleNote,
            content: plainContent,
            isLocked: false,
            passwordHash: undefined,
          };
          const content = formatNoteForExport(decryptedNote, {
            format,
            includeFrontmatter: format === 'md' ? includeFrontmatter : false,
          });
          downloadTextFile(
            sanitizeExportFilename(title, format),
            content,
            format === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8',
          );
          onExported?.({ count: 1, skipped: 0, encrypted: false, format });
          setPassword('');
          onClose();
          return;
        }

        const content = formatNoteForExport(singleNote, {
          format,
          includeFrontmatter: format === 'md' ? includeFrontmatter : false,
        });
        downloadTextFile(
          sanitizeExportFilename(title, format),
          content,
          format === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8',
        );
        onExported?.({ count: 1, skipped: 0, encrypted: false, format });
        setPassword('');
        onClose();
        return;
      }

      // Toplu dışa aktarım
      const result = await exportNotesBatch(targetNotes, {
        format,
        includeFrontmatter: format === 'md' ? includeFrontmatter : false,
        lockedMode,
        password: showPasswordInput ? password : undefined,
      });

      if (result.errors.length > 0 && result.files.length === 0) {
        setError(result.errors[0].error);
        return;
      }

      for (const file of result.files) {
        downloadTextFile(file.filename, file.content, file.mimeType);
      }

      onExported?.({
        count: result.files.length,
        skipped: result.skipped.length,
        encrypted: result.files.some(f => f.encrypted),
        format,
      });
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dışa aktarım sırasında bir hata oluştu.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PersonalDialog
      title={isBatch ? `${targetNotes.length} Notu Dışa Aktar` : 'Notu Dışa Aktar'}
      subtitle={
        isBatch
          ? hasLockedNotes
            ? 'Seçimde kilitli notlar var. Dışa aktarım biçimini ve kilit davranışını belirle.'
            : 'Seçili notları istediğin dosya biçiminde indir.'
          : singleNote?.title?.trim() || 'Adsız Not'
      }
      size={hasLockedNotes ? 'md' : 'sm'}
      onClose={handleClose}
      footer={
        <>
          <button
            type="button"
            className="personal-btn-secondary"
            onClick={handleClose}
            disabled={busy}
          >
            Vazgeç
          </button>
          <button
            type="button"
            className="personal-btn-primary"
            onClick={handleExport}
            disabled={busy}
          >
            <Download size={14} aria-hidden="true" />
            <span>{busy ? 'Hazırlanıyor…' : 'Dışa Aktar'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--bad-soft)',
              borderColor: 'var(--bad-border)',
              color: 'var(--bad-strong)',
            }}
          >
            <ShieldAlert size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <FormField label="Dosya biçimi">
          <SegmentedControl
            ariaLabel="Dışa aktarım biçimi"
            size="sm"
            value={format}
            onChange={next => {
              setFormat(next);
              setError('');
            }}
            options={formatOptions}
          />
        </FormField>

        {format === 'md' && (
          <label
            className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer select-none"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <input
              type="checkbox"
              checked={includeFrontmatter}
              onChange={e => setIncludeFrontmatter(e.target.checked)}
              style={{
                width: 16,
                height: 16,
                minWidth: 16,
                flex: '0 0 16px',
                margin: '2px 0 0 0',
                accentColor: 'var(--accent-primary)',
              }}
            />
            <span className="flex flex-col gap-0.5" style={{ flex: 1, minWidth: 0 }}>
              <span className="text-[13px] font-medium">
                Üst bilgi (font, boyut, etiketler) dahil et
              </span>
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                YAML frontmatter ekler; notu Ivory&apos;ye geri aktarırken görünüm ayarları korunur.
              </span>
            </span>
          </label>
        )}

        {hasLockedNotes && format !== 'ivorynote' && (
          <FormField
            label="Kilitli not davranışı"
            hint={
              lockedMode === 'encrypted'
                ? 'Dışarıda okunamaz, Ivory’de parolayla açılır.'
                : lockedMode === 'decrypt'
                  ? 'İçerik çözülecek ve diskte şifresiz olarak kaydedilecek.'
                  : 'Kilitli notlar dışa aktarım dışında bırakılır.'
            }
          >
            <SegmentedControl
              ariaLabel="Kilitli not davranışı"
              size="sm"
              value={lockedMode}
              onChange={next => {
                setLockedMode(next);
                setError('');
              }}
              options={lockedModeOptions}
            />
          </FormField>
        )}

        {format === 'ivorynote' && (
          <div
            className="flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Lock size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Dışarıda okunamaz, Ivory&apos;de parolayla açılır.{' '}
              {allAesLocked && 'Mevcut şifreli içerik tekrar çözülmeden güvenle zarflanır.'}
            </span>
          </div>
        )}

        {needsPasswordForDecrypt && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--warn-soft)',
              borderColor: 'var(--warn-border)',
              color: 'var(--warn)',
            }}
          >
            <AlertTriangle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>Çıkan dosya diskte şifresiz saklanacak.</span>
          </div>
        )}

        {showPasswordInput && (
          <FormField
            label={needsPasswordForDecrypt ? 'Not parolası' : 'Şifreleme parolası'}
            htmlFor="export-note-password"
            hint="Parola cihazda saklanmaz."
          >
            <input
              id="export-note-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={e => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="••••••••"
              className="w-full rounded-lg border px-3 py-2 text-[13.5px]"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: error ? 'var(--bad-border)' : 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </FormField>
        )}
      </div>
    </PersonalDialog>
  );
}
