import React, { useState } from 'react';
import { Lock, Unlock, KeyRound, ShieldAlert } from 'lucide-react';
import { hashPassword, encryptText, decryptText } from '../../utils/crypto';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { soundEngine } from '../../utils/soundEngine';

interface LockModalProps {
  immutableHistory?: boolean;
  isOpen: boolean;
  onClose: () => void;
  isCurrentlyLocked: boolean;
  noteContent?: string;
  expectedHash?: string;
  onSuccessLock: (encryptedContent: string, password: string) => void;
  onSuccessUnlock: (decryptedContent: string, password: string) => void;
}

export const LockModal: React.FC<LockModalProps> = ({
  immutableHistory = false,
  isOpen,
  onClose,
  isCurrentlyLocked,
  noteContent,
  expectedHash,
  onSuccessLock,
  onSuccessUnlock,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!password.trim()) {
      setError('Lütfen bir parola girin.');
      return;
    }

    if (isCurrentlyLocked) {
      if (expectedHash) {
        const enteredHash = await hashPassword(password);
        if (enteredHash === expectedHash) {
          soundEngine.playActionChime('high');
          onSuccessUnlock(noteContent || '', password);
          onClose();
        } else {
          setError('Hatalı parola! Lütfen tekrar deneyin.');
          soundEngine.playActionChime('low');
        }
      } else {
        try {
          const decrypted = await decryptText(noteContent || '', password);
          soundEngine.playActionChime('high');
          onSuccessUnlock(decrypted, password);
          onClose();
        } catch {
          setError('Hatalı parola! Lütfen tekrar deneyin.');
          soundEngine.playActionChime('low');
        }
      }
    } else {
      if (password !== confirmPassword) {
        setError('Parolalar eşleşmiyor.');
        return;
      }
      try {
        const encrypted = await encryptText(noteContent || '', password);
        soundEngine.playTaskComplete();
        onSuccessLock(encrypted, password);
        onClose();
      } catch (err) {
        setError('Not şifrelenirken bir hata oluştu: ' + (err as Error).message);
      }
    }
  };

  return (
    <PersonalDialog
      title={isCurrentlyLocked ? 'Not Kilidini Aç' : 'Notu Parola ile Kilitle'}
      ariaLabel="Not kilidi"
      icon={isCurrentlyLocked ? <KeyRound size={17} /> : <Lock size={17} />}
      size="sm"
      className={error ? 'animate-shake' : ''}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {isCurrentlyLocked ? (
          <p className="!mt-0 text-xs text-[var(--text-secondary)]">
            Bu not şifreli kilit altında. İçeriği görüntülemek ve düzenlemek için parolanızı girin.
          </p>
        ) : (
          <div className="space-y-2.5">
            <div className="personal-alert">
              <span>
                {immutableHistory
                  ? 'Gizlilik Koruması: Not içeriği parolanızla şifrelenir. Önceki dosya sürümleri düz metin kalabilir.'
                  : 'Gizlilik Koruması: Not içeriği ve kaydedilmiş tüm sürüm geçmişi (history) parolanızla şifrelenir. Kilidi açtığınızda eski sürümleri geri yüklemeye devam edebilirsiniz.'}
              </span>
            </div>
            <div className="personal-alert is-warning">
              <span>
                <strong>Önemli Uyarı:</strong> Parolanızı unutursanız şifrelenen içeriğe ve geçmişe bir daha{' '}
                <u>asla erişilemez ve geri kurtarılamaz</u>. Sıfırlama veya kurtarma anahtarı bulunmamaktadır.
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="personal-alert is-error" role="alert">
            <ShieldAlert size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <input
          type="text"
          name="username"
          id="lock-username"
          autoComplete="username"
          defaultValue="local_user"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
        />

        <label htmlFor="lock-password-input">
          <span>{isCurrentlyLocked ? 'Parola' : 'Yeni Kilit Parolası'}</span>
          <input
            id="lock-password-input"
            name="lockPassword"
            type="password"
            autoComplete={isCurrentlyLocked ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError('');
            }}
            placeholder="••••••••"
            autoFocus
            style={{ borderColor: error ? 'var(--danger-text)' : undefined }}
          />
        </label>

        {!isCurrentlyLocked && (
          <label htmlFor="lock-confirm-password-input">
            <span>Parolayı Onayla</span>
            <input
              id="lock-confirm-password-input"
              name="lockConfirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="••••••••"
              style={{ borderColor: error ? 'var(--danger-text)' : undefined }}
            />
          </label>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="personal-btn-secondary"
          >
            İptal
          </button>
          <button
            type="submit"
            className="personal-btn-primary"
          >
            {isCurrentlyLocked ? <Unlock size={14} /> : <Lock size={14} />}
            <span>{isCurrentlyLocked ? 'Kilidi Aç' : 'Kilitle'}</span>
          </button>
        </div>
      </form>
    </PersonalDialog>
  );
};
