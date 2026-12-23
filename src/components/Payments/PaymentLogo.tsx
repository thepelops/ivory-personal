import { useEffect, useState } from 'react';
import { getBrandById, trFirstInitial } from '../../utils/brandCatalog';

export interface PaymentLogoProps {
  name: string;
  brandId?: string;
  assetPath?: string;
  mime?: string;
  size?: number;
  readLogoDataUrl?: (assetPath: string, mime: string) => Promise<string | null>;
  className?: string;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function PaymentLogo({
  name,
  brandId,
  assetPath,
  mime,
  size = 36,
  readLogoDataUrl,
  className = '',
}: PaymentLogoProps) {
  const key = assetPath && mime && readLogoDataUrl ? `${assetPath}|${mime}` : '';
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    if (!key || !assetPath || !mime || !readLogoDataUrl) return;
    let cancelled = false;
    readLogoDataUrl(assetPath, mime)
      .then((url) => {
        if (cancelled) return;
        if (url && url.startsWith('data:image/')) {
          setLoaded({ key, url });
        }
      })
      .catch(() => {
        // Fallback to monogram silently.
      });
    return () => {
      cancelled = true;
    };
  }, [assetPath, key, mime, readLogoDataUrl]);

  const dataUrl = loaded && loaded.key === key ? loaded.url : null;
  const brand = getBrandById(brandId);
  const monogram = (brand?.monogram || trFirstInitial(name) || 'Ö').slice(0, 2);
  const fontSize = Math.max(10, Math.round(size * (monogram.length > 1 ? 0.36 : 0.44)));

  if (dataUrl) {
    return (
      <span
        className={`payment-logo is-image ${className}`.trim()}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <img src={dataUrl} alt="" width={size} height={size} draggable={false} />
      </span>
    );
  }

  const accent = brand?.accentHex && HEX_COLOR_RE.test(brand.accentHex) ? brand.accentHex : null;

  return (
    <span
      className={`payment-logo ${className}`.trim()}
      style={{
        width: size,
        height: size,
        fontSize,
        ...(accent
          ? {
              backgroundColor: `${accent}22`,
              borderColor: `${accent}66`,
              color: '#e6e7ea',
            }
          : undefined),
      }}
      aria-hidden="true"
    >
      {monogram}
    </span>
  );
}
