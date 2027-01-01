import type { CSSProperties, ReactNode } from 'react';

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

/**
 * Ortak boş durum (empty state) bileşeni.
 * Tüm görünümlerde tutarlı tipografi, sakin hizalama ve `theme-tokens.css`
 * değişkenleri ile sıfır bulanıklık / sıfır ham hex renk garantisi sunar.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className = '',
}: EmptyStateProps) {
  const rootStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    width: '100%',
    minHeight: compact ? '160px' : 'clamp(240px, 40vh, 380px)',
    padding: compact ? '24px 16px' : '40px 24px',
    gap: compact ? '10px' : '14px',
    borderRadius: 'var(--radius-lg)',
    color: 'var(--text-primary)',
  };

  const iconStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-secondary)',
    opacity: 0.92,
  };

  const copyStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '6px',
    maxWidth: compact ? '300px' : '380px',
  };

  const titleStyle: CSSProperties = {
    margin: 0,
    fontSize: compact ? 'var(--text-sm)' : 'var(--text-base)',
    fontWeight: 600,
    lineHeight: 1.4,
    letterSpacing: '-0.01em',
    color: 'var(--text-primary)',
  };

  const descriptionStyle: CSSProperties = {
    margin: 0,
    fontSize: compact ? 'var(--text-xs)' : 'var(--text-sm)',
    lineHeight: 1.55,
    color: 'var(--text-muted)',
  };

  const actionStyle: CSSProperties = {
    marginTop: compact ? '4px' : '6px',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
  };

  return (
    <div
      role="status"
      className={`ivory-empty-state ${compact ? 'is-compact' : ''} ${className}`.trim()}
      style={rootStyle}
    >
      <div className="ivory-empty-state-icon" style={iconStyle} aria-hidden="true">
        {icon}
      </div>
      <div className="ivory-empty-state-copy" style={copyStyle}>
        <h3 className="ivory-empty-state-title" style={titleStyle}>
          {title}
        </h3>
        {description ? (
          <p className="ivory-empty-state-description" style={descriptionStyle}>
            {description}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="ivory-empty-state-action" style={actionStyle}>
          {action}
        </div>
      ) : null}
    </div>
  );
}
