import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Bookmark, FileText, FileUp, FolderOpen, Loader2, PenTool, X } from 'lucide-react';
import type { Folder, Note } from '../../types/note';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { getFolderColor, IVORY_DRAG_ITEM_MIME } from '../../personal/folderColors';
import { FolderPicker } from '../../personal/FolderPicker';
import { ItemActionMenu } from '../../personal/ItemActionMenu';
import { pickNativePdfFiles, readLocalPdfPreview, type PreparedLocalPdfWithPath } from '../Canvas/pdfStore';
import './pdf-study.css';

export interface PdfLibraryProps {
  pdfNotes: Note[];
  folders?: Folder[];
  defaultFolderId?: string | null;
  onUploadPdf: (file: File, pdfMode?: 'reading' | 'study', folderId?: string | null) => Promise<void> | void;
  onUploadPreparedPdf?: (prepared: PreparedLocalPdfWithPath, pdfMode?: 'reading' | 'study', folderId?: string | null) => Promise<void> | void;
  onOpenPdf: (id: string) => void;
  onUpdatePdf?: (id: string, changes: Partial<Note>) => void;
  onManageLinks?: (note: Note) => void;
  onRenamePdf?: (note: Note) => void;
  onDeletePdf: (id: string) => void;
  busy?: boolean;
}

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short' }).format(new Date(ts));
  } catch {
    return '';
  }
}

const PdfCardThumbnail: React.FC<{ note: Note }> = ({ note }) => {
  const pdfMeta = note.localPdfs?.[0];
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfMeta) return;
    let active = true;
    let objectUrl: string | null = null;
    void readLocalPdfPreview(pdfMeta.id, pdfMeta.contentHash || pdfMeta.id, 1)
      .then(blob => {
        if (!active || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pdfMeta?.id, pdfMeta?.contentHash]);

  return (
    <div className="pdf-card-thumb">
      {previewUrl ? (
        <img src={previewUrl} alt="" loading="lazy" />
      ) : (
        <div className="pdf-card-thumb-fallback" aria-hidden="true">
          <FileText className="w-8 h-8 opacity-60" />
          <span className="text-[10px] tracking-widest uppercase">PDF</span>
        </div>
      )}
      {pdfMeta?.pageCount ? (
        <span className="pdf-card-thumb-badge">{pdfMeta.pageCount} sayfa</span>
      ) : null}
      <span className={`pdf-card-mode-badge${(note.pdfMode ?? 'study') === 'reading' ? ' is-reading' : ' is-study'}`}>
        {(note.pdfMode ?? 'study') === 'reading' ? 'Okuma' : 'Test'}
      </span>
    </div>
  );
};

export const PdfLibrary: React.FC<PdfLibraryProps> = ({
  pdfNotes,
  folders = [],
  defaultFolderId = null,
  onUploadPdf,
  onUploadPreparedPdf,
  onOpenPdf,
  onUpdatePdf,
  onManageLinks,
  onRenamePdf,
  onDeletePdf,
  busy = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadingLocal, setUploadingLocal] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [pendingPdfFiles, setPendingPdfFiles] = useState<(File | PreparedLocalPdfWithPath)[] | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(defaultFolderId);

  const isBusy = busy || uploadingLocal;
  const folderMap = useMemo(() => new Map(folders.map(f => [f.id, f])), [folders]);

  const sortedNotes = useMemo(
    () =>
      pdfNotes
        .filter(item => !item.isTrashed)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    [pdfNotes],
  );

  const handleFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length || isBusy) return;
    const valid = files.filter(file => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));
    if (!valid.length) {
      setErrorMessage('Lütfen geçerli bir PDF (.pdf) dosyası seçin.');
      return;
    }
    setErrorMessage('');
    setSelectedFolderId(defaultFolderId);
    setPendingPdfFiles(valid);
  };

  const confirmUploadWithMode = async (mode: 'reading' | 'study') => {
    if (!pendingPdfFiles?.length || isBusy) return;
    const filesToUpload = pendingPdfFiles;
    const targetFolder = selectedFolderId;
    setPendingPdfFiles(null);
    setErrorMessage('');
    setUploadingLocal(true);
    try {
      for (const item of filesToUpload) {
        if (item instanceof File) {
          await onUploadPdf(item, mode, targetFolder);
        } else if (onUploadPreparedPdf) {
          await onUploadPreparedPdf(item, mode, targetFolder);
        } else {
          const fallbackFile = new File([item.bytes], item.name, { type: 'application/pdf' });
          await onUploadPdf(fallbackFile, mode, targetFolder);
        }
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'PDF yüklenemedi.');
    } finally {
      setUploadingLocal(false);
    }
  };

  const triggerPicker = () => {
    if (isBusy) return;
    if (onUploadPreparedPdf) {
      setErrorMessage('');
      void pickNativePdfFiles(true)
        .then(nativeFiles => {
          if (nativeFiles === null) {
            fileInputRef.current?.click();
            return;
          }
          if (nativeFiles.length > 0) {
            setSelectedFolderId(defaultFolderId);
            setPendingPdfFiles(nativeFiles);
          }
        })
        .catch(error => {
          setErrorMessage(error instanceof Error ? error.message : 'PDF dosyası açılamadı.');
        });
      return;
    }
    fileInputRef.current?.click();
  };

  return (
    <section
      className={`pdf-library${dragOver ? ' is-drag-over' : ''}`}
      aria-label="PDF Kütüphanesi"
      onDragOver={event => {
        if (Array.from(event.dataTransfer.items || []).some(item => item.kind === 'file')) {
          event.preventDefault();
          if (!dragOver) setDragOver(true);
        }
      }}
      onDragLeave={event => {
        if (event.currentTarget === event.target || !event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragOver(false);
        }
      }}
      onDrop={event => {
        event.preventDefault();
        setDragOver(false);
        if (event.dataTransfer.files?.length) {
          void handleFiles(event.dataTransfer.files);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        aria-label="PDF dosyası seç"
        onChange={event => {
          if (event.currentTarget.files?.length) {
            void handleFiles(event.currentTarget.files);
          }
          event.currentTarget.value = '';
        }}
      />

      <div className="pdf-library-inner">
        <header className="pdf-library-header">
          <div>
            <h1>
              PDF&apos;ler
              <span className="personal-heading-count">{sortedNotes.length} PDF</span>
            </h1>
            <p>PDF belgelerinizi yükleyin, kalemle işaretleyin, yer imi ekleyin ve çalışın.</p>
          </div>
          <button
            type="button"
            className="pdf-upload-primary"
            disabled={isBusy}
            onClick={triggerPicker}
          >
            {isBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <FileUp className="w-4 h-4" aria-hidden="true" />}
            <span>{isBusy ? 'Yükleniyor…' : 'PDF Yükle'}</span>
          </button>
        </header>

        {errorMessage && (
          <div className="pdf-library-error" role="alert">
            <span>{errorMessage}</span>
            <button type="button" onClick={() => setErrorMessage('')} aria-label="Hatayı kapat">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {sortedNotes.length > 0 ? (
          <>
            <div className="pdf-library-caption">
              <span>Sürükle &amp; bırak veya PDF Yükle ile yeni belge ekle</span>
            </div>

            <div className="pdf-library-grid">
              {sortedNotes.map(note => {
                const pdfMeta = note.localPdfs?.[0];
                const title = note.title || pdfMeta?.name || 'İsimsiz PDF';
                const pageCount = pdfMeta?.pageCount || 1;
                const lastPage = Math.max(1, Math.min(pageCount, note.pdfLastPage || 1));
                const bookmarkCount = note.pdfBookmarks?.length || 0;
                const assignedFolder = note.folderId ? folderMap.get(note.folderId) : undefined;
                const folderColor = getFolderColor(assignedFolder);

                return (
                  <article
                    key={note.id}
                    className="pdf-card"
                    draggable
                    onDragStart={event => {
                      event.dataTransfer.setData(IVORY_DRAG_ITEM_MIME, note.id);
                      event.dataTransfer.setData('text/plain', note.id);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                  >
                    <button
                      type="button"
                      className="pdf-card-preview-btn"
                      onClick={() => onOpenPdf(note.id)}
                      aria-label={`${title} PDF belgesini aç`}
                    >
                      <PdfCardThumbnail note={note} />
                      <div className="pdf-card-body">
                        <strong className="pdf-card-title" title={title}>{title}</strong>
                        <div className="pdf-card-meta">
                          <span className="pdf-card-meta-item">
                            Sayfa {lastPage} / {pageCount}
                          </span>
                          {bookmarkCount > 0 && (
                            <span className="pdf-card-meta-item" title={`${bookmarkCount} yer imi`}>
                              <Bookmark className="w-3 h-3" aria-hidden="true" />
                              {bookmarkCount}
                            </span>
                          )}
                          {note.updatedAt ? (
                            <span className="pdf-card-meta-item ml-auto">{formatDate(note.updatedAt)}</span>
                          ) : null}
                        </div>
                        {assignedFolder && (
                          <span className="personal-item-folder-chip" style={folderColor ? { ['--folder-accent' as string]: folderColor } : undefined}>
                            <FolderOpen size={11} style={folderColor ? { color: folderColor } : undefined} />
                            <span>{assignedFolder.name}</span>
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="pdf-card-actions">
                      <button
                        type="button"
                        className="pdf-card-open"
                        onClick={() => onOpenPdf(note.id)}
                      >
                        <span>{(note.pdfMode ?? 'study') === 'reading' ? 'Okumaya devam et' : 'Çalışmaya devam et'}</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

                      <ItemActionMenu
                        itemTitle={title}
                        folders={folders}
                        currentFolderId={note.folderId || null}
                        onMoveToFolder={nextFolderId => onUpdatePdf?.(note.id, { folderId: nextFolderId })}
                        onManageLinks={onManageLinks ? () => onManageLinks(note) : undefined}
                        onRename={onRenamePdf ? () => onRenamePdf(note) : undefined}
                        onDelete={() => onDeletePdf(note.id)}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <div className="pdf-library-empty">
            <div className="pdf-library-empty-icon" aria-hidden="true">
              <FileText className="w-6 h-6" />
            </div>
            <h2>Henüz PDF yüklenmedi</h2>
            <p>
              Ders notlarınızı, test kitapçıklarınızı veya makalelerinizi yükleyin; kalemle çözün,
              gece filtresiyle okuyun ve yer imleriyle takip edin.
            </p>
            <button
              type="button"
              className="pdf-upload-primary"
              disabled={isBusy}
              onClick={triggerPicker}
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <FileUp className="w-4 h-4" aria-hidden="true" />}
              <span>{isBusy ? 'Yükleniyor…' : 'PDF Yükle'}</span>
            </button>
          </div>
        )}
      </div>

      {pendingPdfFiles && pendingPdfFiles.length > 0 && (
        <PersonalDialog
          title="PDF'i hangi modda açmak istersiniz?"
          subtitle={
            pendingPdfFiles.length === 1
              ? pendingPdfFiles[0].name
              : `${pendingPdfFiles.length} PDF dosyası seçildi`
          }
          icon={<FileUp size={17} />}
          size="sm"
          onClose={() => setPendingPdfFiles(null)}
        >
          {folders.length > 0 && !defaultFolderId && (
            <div style={{ marginBottom: 14 }}>
              <FolderPicker
                folders={folders}
                value={selectedFolderId}
                onChange={setSelectedFolderId}
                label="Kaydedilecek klasör"
              />
            </div>
          )}
          <div className="pdf-mode-picker">
            <button
              type="button"
              className="pdf-mode-option"
              onClick={() => void confirmUploadWithMode('reading')}
            >
              <span className="pdf-mode-option-icon" aria-hidden="true">
                <BookOpen className="w-5 h-5" />
              </span>
              <span className="pdf-mode-option-copy">
                <strong>Kitap Okuma Modu</strong>
                <small>Yalın, dikkat dağıtmayan kitap okuma deneyimi. Araç çubukları gizlenir.</small>
              </span>
            </button>

            <button
              type="button"
              className="pdf-mode-option"
              onClick={() => void confirmUploadWithMode('study')}
            >
              <span className="pdf-mode-option-icon" aria-hidden="true">
                <PenTool className="w-5 h-5" />
              </span>
              <span className="pdf-mode-option-copy">
                <strong>Test Kitabı / Çalışma Modu</strong>
                <small>Kalem, fosforlu, silgi ve çalışma araçlarıyla test çözme &amp; not alma.</small>
              </span>
            </button>
          </div>
          <p className="pdf-mode-picker-hint">
            Bu seçimi daha sonra üst çubuktaki Görünüm menüsünden istediğiniz zaman değiştirebilirsiniz.
          </p>
        </PersonalDialog>
      )}
    </section>
  );
};
