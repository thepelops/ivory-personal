/**
 * Yerel özellik bayrakları.
 * Bağlantılar (Zihin Ağı) geliştirme aşamasında olduğu için varsayılan olarak kapalıdır.
 * Yerelde açmak için:
 *   - Tarayıcı konsolu: localStorage.setItem('ivory:enable-graph', '1') ve sayfayı yenile
 *   - veya derleme/geliştirme: VITE_ENABLE_GRAPH=true npm run dev
 */
export function isGraphFeatureEnabled(): boolean {
  if (import.meta.env.VITE_ENABLE_GRAPH === 'true') return true;
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem('ivory:enable-graph') === '1';
  } catch {
    return false;
  }
}
