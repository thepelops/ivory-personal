import React, { useState, useMemo, useEffect } from 'react';
import { History, RotateCcw, ArrowLeft, ArrowRight, Columns, Check, Clock, Layers } from 'lucide-react';
import type { Note, NoteHistoryItem } from '../../types/note';
import { computeLineDiff, type DiffSummary } from '../../utils/textDiff';
import { computeLineDiffViaRust, isTauriCoreAvailable } from '../../utils/rustCore';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { soundEngine } from '../../utils/soundEngine';

interface TimeMachineModalProps {
  isOpen: boolean;
  onClose: () => void;
  note: Note;
  onRestoreSnapshot: (snapshot: { title: string; content: string }) => void;
}

export const TimeMachineModal: React.FC<TimeMachineModalProps> = ({
  isOpen,
  onClose,
  note,
  onRestoreSnapshot,
}) => {
  const history = useMemo(() => note.history || [], [note.history]);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [diffViewMode, setDiffViewMode] = useState<'inline' | 'split'>('inline');
  const [confirmRestore, setConfirmRestore] = useState(false);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setSelectedIndex(0);
      setConfirmRestore(false);
    }
  }

  const selectedSnapshot = history[selectedIndex] as NoteHistoryItem | undefined;
  const [rustDiff, setRustDiff] = useState<{ key: string; value: DiffSummary } | null>(null);
  const diffKey = selectedSnapshot ? `${selectedSnapshot.id}:${note.updatedAt}` : '';

  useEffect(() => {
    if (!isOpen || !selectedSnapshot || !isTauriCoreAvailable()) return;
    let cancelled = false;
    void computeLineDiffViaRust(selectedSnapshot.content || '', note.content || '').then(result => {
      if (!cancelled && result) {
        setRustDiff({ key: diffKey, value: result });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedSnapshot, note.content, diffKey]);

  const diff = useMemo(() => {
    if (!selectedSnapshot) return null;
    if (rustDiff && rustDiff.key === diffKey) return rustDiff.value;
    if (isTauriCoreAvailable()) return null;
    return computeLineDiff(selectedSnapshot.content || '', note.content || '');
  }, [selectedSnapshot, note.content, rustDiff, diffKey]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        setSelectedIndex(prev => Math.min(history.length - 1, prev + 1));
      } else if (e.key === 'ArrowRight') {
        setSelectedIndex(prev => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, history.length]);

  if (!isOpen) return null;

  const handleRestore = () => {
    if (!selectedSnapshot) return;
    onRestoreSnapshot({
      title: selectedSnapshot.title || note.title,
      content: selectedSnapshot.content || '',
    });
    soundEngine.playTaskComplete();
    onClose();
  };

  return (
    <PersonalDialog
      title={`Zaman Tüneli (${history.length} kayıtlı an)`}
      subtitle="Geçmiş snapshot ile güncel not arasındaki farkları inceleyin."
      ariaLabel="Zaman Tüneli ve Sürüm Karşılaştırma"
      icon={<History size={17} />}
      size="xl"
      className="border-t-2 border-t-[var(--accent-primary)] shadow-[var(--shadow-elevated)]"
      bodyClassName="is-flush"
      headerExtra={
        history.length > 0 ? (
          <button
            type="button"
            onClick={() => setDiffViewMode(m => (m === 'inline' ? 'split' : 'inline'))}
            className="personal-btn-secondary"
            title="Görünümü Değiştir"
          >
            <Columns size={14} />
            <span>{diffViewMode === 'inline' ? 'Tek Liste' : 'Yan Yana'}</span>
          </button>
        ) : null
      }
      onClose={onClose}
    >
      {history.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[var(--text-muted)]">
          <Layers size={42} className="mb-3 stroke-[1.5] text-[var(--accent-primary)] opacity-50" />
          <h3 className="!mt-0 text-sm font-semibold text-[var(--text-primary)]">Kayıtlı Geçmiş Bulunamadı</h3>
          <p className="text-xs max-w-md mt-1">
            Bu not için henüz bir manuel veya otomatik snapshot kaydedilmemiş. Not üzerinde çalıştıkça veya detay panelinden snapshot aldıkça burada listelenecektir.
          </p>
        </div>
      ) : (
        <>
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] shrink-0">
            <div className="flex items-center justify-between mb-2 text-xs">
              <span className="text-[var(--text-muted)] flex items-center gap-1.5">
                <Clock size={14} />
                <span>
                  Seçili Sürüm:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {selectedSnapshot?.label || `Sürüm ${history.length - selectedIndex}`}
                  </strong>
                </span>
              </span>
              <span className="text-[var(--text-muted)] font-mono text-[11px]">
                {selectedSnapshot
                  ? new Date(selectedSnapshot.timestamp).toLocaleString('tr-TR', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : ''}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedIndex(prev => Math.min(history.length - 1, prev + 1))}
                disabled={selectedIndex >= history.length - 1}
                className="personal-btn-secondary min-h-[30px] px-2"
                aria-label="Daha eski sürüm"
              >
                <ArrowLeft size={14} />
              </button>

              <input
                type="range"
                min="0"
                max={Math.max(0, history.length - 1)}
                value={selectedIndex}
                onChange={e => setSelectedIndex(Number(e.target.value))}
                className="flex-1 accent-[var(--accent-primary)] cursor-pointer"
                aria-label="Zaman çubuğu"
              />

              <button
                type="button"
                onClick={() => setSelectedIndex(prev => Math.max(0, prev - 1))}
                disabled={selectedIndex <= 0}
                className="personal-btn-secondary min-h-[30px] px-2"
                aria-label="Daha yeni sürüm"
              >
                <ArrowRight size={14} />
              </button>
            </div>

            {diff && (
              <div className="flex items-center gap-4 mt-2.5 text-[11px] font-mono">
                <span className="text-[var(--good)]">+{diff.addedCount} güncel eklenen</span>
                <span className="text-[var(--bad-strong)]">-{diff.removedCount} geçmişten silinen</span>
                <span className="text-[var(--text-muted)]">({diff.lines.length} toplam satır)</span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed select-text bg-[var(--bg-main)]">
            {diff && diffViewMode === 'split' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="border border-[var(--border-strong)] bg-[var(--bg-card)] rounded-[var(--radius-sm)] overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Geçmiş Sürüm
                  </div>
                  <div className="p-2 space-y-0.5">
                    {diff.lines
                      .filter(l => l.type !== 'added')
                      .map((line, idx) => (
                        <div
                          key={idx}
                          className={`flex items-start px-2 py-0.5 ${
                            line.type === 'removed'
                              ? 'bg-[var(--bad-soft)] text-[var(--bad-strong)] border-l-2 border-[var(--bad)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          <span className="w-6 shrink-0 text-right pr-2 text-[10px] opacity-40 select-none">
                            {line.oldLineNumber || ''}
                          </span>
                          <span className="flex-1 whitespace-pre-wrap break-all">{line.value || ' '}</span>
                        </div>
                      ))}
                  </div>
                </div>
                <div className="border border-[var(--border-strong)] bg-[var(--bg-card)] rounded-[var(--radius-sm)] overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Güncel Not
                  </div>
                  <div className="p-2 space-y-0.5">
                    {diff.lines
                      .filter(l => l.type !== 'removed')
                      .map((line, idx) => (
                        <div
                          key={idx}
                          className={`flex items-start px-2 py-0.5 ${
                            line.type === 'added'
                              ? 'bg-[var(--good-soft)] text-[var(--good)] border-l-2 border-[var(--good)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          <span className="w-6 shrink-0 text-right pr-2 text-[10px] opacity-40 select-none">
                            {line.newLineNumber || ''}
                          </span>
                          <span className="flex-1 whitespace-pre-wrap break-all">{line.value || ' '}</span>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            ) : (
              diff && (
                <div className="space-y-0.5">
                  {diff.lines.map((line, idx) => {
                    const isAdded = line.type === 'added';
                    const isRemoved = line.type === 'removed';
                    return (
                      <div
                        key={idx}
                        className={`flex items-start px-2.5 py-1 transition-colors ${
                          isAdded
                            ? 'bg-[var(--good-soft)] text-[var(--good)] border-l-2 border-[var(--good)]'
                            : isRemoved
                            ? 'bg-[var(--bad-soft)] text-[var(--bad-strong)] border-l-2 border-[var(--bad)] line-through'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="w-6 shrink-0 text-right pr-2 text-[10px] opacity-40 select-none">
                          {line.newLineNumber || line.oldLineNumber || ''}
                        </span>
                        <span className="w-4 shrink-0 font-bold select-none">
                          {isAdded ? '+' : isRemoved ? '-' : ' '}
                        </span>
                        <span className="flex-1 whitespace-pre-wrap break-all">
                          {line.value || ' '}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          <footer className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-[var(--text-muted)]">
              {confirmRestore ? (
                <span className="text-[var(--warn)] font-semibold">
                  Bu geçmiş sürüm güncel notun üzerine yazılacaktır. Onaylıyor musunuz?
                </span>
              ) : (
                <span>Geri dönmek istediğiniz anı seçip aşağıdaki butona tıklayın.</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {confirmRestore ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(false)}
                    className="personal-btn-secondary"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={handleRestore}
                    className="personal-btn-primary"
                  >
                    <Check size={14} />
                    <span>Evet, Bu Sürüme Geri Dön</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRestore(true)}
                  className="personal-btn-primary"
                >
                  <RotateCcw size={14} />
                  <span>Bu Sürüme Geri Dön</span>
                </button>
              )}
            </div>
          </footer>
        </>
      )}
    </PersonalDialog>
  );
};
