import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { BookOpen, FileText, FileUp, Loader2, PenTool, UploadCloud, X } from 'lucide-react';
import type { Folder } from '../../types/note';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FolderPicker } from '../../personal/FolderPicker';
import { FormField } from '../../personal/ui/Primitives';
import type { PreparedLocalPdfWithPath } from '../Canvas/pdfStore';
import './pdf-study.css';

export type PdfDialogFile = File | PreparedLocalPdfWithPath;
export type PdfDialogMode = 'reading' | 'study';

export interface AddPdfDialogSubmitPayload {
  files: PdfDialogFile[];
  title?: string;
  mode: PdfDialogMode;
  folderId: string | null;
}

export interface AddPdfDialogProps {
  /** Ön-seçili PDF dosyaları. Boşsa sürükle-bırak / dosya seçici alanı gösterilir. */
  initialFiles?: PdfDialogFile[];
  folders?: Folder[];
  defaultFolderId?: string | null;
  /** Verilirse klasör seçici gizlenir ve bu klasör zorlanır. */
  lockedFolderId?: string | null;
  /** Tauri native dosya seçici desteği (opsiyonel). */
  onPickNativeFiles?: () => Promise<PdfDialogFile[] | null>;
  busy?: boolean;
  onSubmit: (payload: AddPdfDialogSubmitPayload) => Promise<void> | void;
  onClose: () => void;
}

function stripPdfExtension(name: string): string {
  return name.replace(/\.pdf$/i, '').trim() || 'İsimsiz PDF';
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(Math.max(1, Math.round(bytes / 1024)))} KB`;
  }
  return `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
}

interface PdfPageEstimate {
  count: number;
  estimated: boolean;
}

const MAX_PDF_SCAN_BYTES = 4 * 1024 * 1024;

async function estimatePdfPageCount(item: PdfDialogFile): Promise<PdfPageEstimate | null> {
  try {
    // Büyük dosyalarda belleği yormamak için sadece ilk 4 MB'ı tara.
    const isFile = item instanceof File;
    const totalLength = isFile ? item.size : item.bytes.byteLength;
    if (!totalLength) return null;
    const estimated = totalLength > MAX_PDF_SCAN_BYTES;
    const buffer = isFile
      ? await (estimated ? item.slice(0, MAX_PDF_SCAN_BYTES) : item).arrayBuffer()
      : item.bytes;
    if (!buffer || buffer.byteLength === 0) return null;
    const view = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, MAX_PDF_SCAN_BYTES));
    const text = new TextDecoder('latin1').decode(view);
    const matches = text.match(/\/Type\s*\/Page\b(?!s)/g);
    if (matches && matches.length > 0) return { count: matches.length, estimated };
    const countMatch = text.match(/\/Count\s+(\d+)/);
    if (countMatch) {
      const parsed = Number(countMatch[1]);
      if (Number.isSafeInteger(parsed) && parsed > 0) return { count: parsed, estimated };
    }
    return null;
  } catch {
    return null;
  }
}

export function AddPdfDialog({
  initialFiles = [],
  folders = [],
  defaultFolderId = null,
  lockedFolderId,
  onPickNativeFiles,
  busy = false,
  onSubmit,
  onClose,
}: AddPdfDialogProps) {
  const formId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<PdfDialogFile[]>(initialFiles);
  const [title, setTitle] = useState(() =>
    initialFiles.length === 1 ? stripPdfExtension(initialFiles[0].name) : '',
  );
  const [mode, setMode] = useState<PdfDialogMode>('study');
  const [folderId, setFolderId] = useState<string | null>(lockedFolderId ?? defaultFolderId);
  const [dragOver, setDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [pageEstimate, setPageEstimate] = useState<{ file: PdfDialogFile; info: PdfPageEstimate | null } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isBusy = busy || submitting;
  const totalBytes = files.reduce((sum, item) => sum + (item.size || 0), 0);
  const singleFile = files.length === 1 ? files[0] : null;
  const pageInfo = singleFile && pageEstimate?.file === singleFile ? pageEstimate.info : null;
  const canSubmit = files.length > 0 && !isBusy && (!singleFile || title.trim().length > 0);

  useEffect(() => {
    if (!singleFile) return;
    let active = true;
    void estimatePdfPageCount(singleFile).then(info => {
      if (active) setPageEstimate({ file: singleFile, info });
    });
    return () => {
      active = false;
    };
  }, [singleFile]);

  const applySelectedFiles = (incoming: PdfDialogFile[]) => {
    const valid = incoming.filter(item => {
      const isPdfMime = item instanceof File && item.type === 'application/pdf';
      return isPdfMime || item.name.toLowerCase().endsWith('.pdf');
    });
    if (!valid.length) {
      setErrorMessage('Lütfen geçerli bir PDF (.pdf) dosyası seçin.');
      return;
    }
    setErrorMessage('');
    setFiles(valid);
    if (valid.length === 1) {
      setTitle(stripPdfExtension(valid[0].name));
    } else {
      setTitle('');
    }
  };

  const triggerFilePicker = () => {
    if (isBusy) return;
    if (onPickNativeFiles) {
      setErrorMessage('');
      void onPickNativeFiles()
        .then(nativeFiles => {
          if (nativeFiles === null) {
            inputRef.current?.click();
            return;
          }
          if (nativeFiles.length > 0) applySelectedFiles(nativeFiles);
        })
        .catch(error => {
          setErrorMessage(error instanceof Error ? error.message : 'PDF dosyası açılamadı.');
        });
      return;
    }
    inputRef.current?.click();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setErrorMessage('');
    setSubmitting(true);
    try {
      await onSubmit({
        files,
        title: singleFile ? title.trim() : undefined,
        mode,
        folderId: lockedFolderId ?? folderId,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'PDF eklenemedi.');
      setSubmitting(false);
    }
  };

  return (
    <PersonalDialog
      title="PDF Ekle"
      subtitle={
        files.length === 0
          ? 'Belgeni seç ve çalışma modunu belirle.'
          : files.length === 1
            ? files[0].name
            : `${files.length} PDF dosyası seçildi`
      }
      size="md"
      className="add-pdf-dialog"
      onClose={isBusy ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="personal-btn-secondary" onClick={onClose} disabled={isBusy}>
            Vazgeç
          </button>
          <button type="submit" form={formId} className="personal-btn-primary" disabled={!canSubmit}>
            {isBusy ? (
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <FileUp size={15} aria-hidden="true" />
            )}
            {isBusy ? 'Ekleniyor…' : 'PDF Ekle'}
          </button>
        </>
      }
    >
      <form id={formId} className="pdf-add-form" onSubmit={event => void handleSubmit(event)}>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          aria-label="PDF dosyası seç"
          onChange={event => {
            if (event.currentTarget.files?.length) {
              applySelectedFiles(Array.from(event.currentTarget.files));
            }
            event.currentTarget.value = '';
          }}
        />

        {files.length === 0 ? (
          <button
            type="button"
            className={`pdf-add-dropzone${dragOver ? ' is-drag-over' : ''}`}
            disabled={isBusy}
            onClick={triggerFilePicker}
            onDragOver={event => {
              event.preventDefault();
              if (!dragOver) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={event => {
              event.preventDefault();
              setDragOver(false);
              if (event.dataTransfer.files?.length) {
                applySelectedFiles(Array.from(event.dataTransfer.files));
              }
            }}
          >
            <UploadCloud size={22} aria-hidden="true" />
            <strong>PDF dosyasını sürükleyip bırak</strong>
            <span>veya cihazından seçmek için tıkla</span>
          </button>
        ) : (
          <div className="pdf-add-file-card">
            <span className="pdf-add-file-icon" aria-hidden="true">
              <FileText size={18} />
            </span>
            <div className="pdf-add-file-copy">
              <strong>{singleFile ? singleFile.name : `${files.length} PDF dosyası`}</strong>
              <span className="pdf-add-file-meta">
                <span>{formatFileSize(totalBytes)}</span>
                {singleFile && pageInfo ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{pageInfo.estimated ? `~${pageInfo.count} sayfa (tahmini)` : `${pageInfo.count} sayfa`}</span>
                  </>
                ) : null}
              </span>
            </div>
            <button
              type="button"
              className="pdf-add-file-change"
              disabled={isBusy}
              onClick={triggerFilePicker}
            >
              Değiştir
            </button>
          </div>
        )}

        {errorMessage && (
          <div className="pdf-library-error" role="alert">
            <span>{errorMessage}</span>
            <button type="button" onClick={() => setErrorMessage('')} aria-label="Hatayı kapat">
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        {singleFile && (
          <FormField label="Belge başlığı" htmlFor={`${formId}-title`} required>
            <input
              id={`${formId}-title`}
              type="text"
              value={title}
              maxLength={120}
              placeholder="Örn. Lineer Cebir Ders Notları"
              onChange={event => setTitle(event.target.value)}
              required
            />
          </FormField>
        )}

        <FormField label="Açılış modu">
          <div className="pdf-mode-picker is-grid" role="group" aria-label="PDF açılış modu">
            <button
              type="button"
              className="pdf-mode-option"
              aria-pressed={mode === 'reading'}
              onClick={() => setMode('reading')}
            >
              <span className="pdf-mode-option-icon" aria-hidden="true">
                <BookOpen className="w-5 h-5" />
              </span>
              <span className="pdf-mode-option-copy">
                <strong>Okuma Modu</strong>
                <small>Yalın ve dikkat dağıtmayan kitap okuma deneyimi.</small>
              </span>
            </button>

            <button
              type="button"
              className="pdf-mode-option"
              aria-pressed={mode === 'study'}
              onClick={() => setMode('study')}
            >
              <span className="pdf-mode-option-icon" aria-hidden="true">
                <PenTool className="w-5 h-5" />
              </span>
              <span className="pdf-mode-option-copy">
                <strong>Çalışma Modu</strong>
                <small>Kalem, fosforlu, silgi ve not araçlarıyla çözüm.</small>
              </span>
            </button>
          </div>
        </FormField>

        {folders.length > 0 && lockedFolderId === undefined && (
          <FolderPicker
            folders={folders}
            value={folderId}
            onChange={setFolderId}
            label="Klasör"
          />
        )}
      </form>
    </PersonalDialog>
  );
}
