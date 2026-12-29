/**
 * Yerel özellik bayrakları.
 * Bağlantılar (Zihin Ağı) varsayılan olarak açıktır.
 * Yerelde kapatmak için:
 *   - Tarayıcı konsolu: localStorage.setItem('ivory:enable-graph', '0') ve sayfayı yenile
 */
export function isGraphFeatureEnabled(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem('ivory:enable-graph') === '0') {
      return false;
    }
  } catch {
    return true;
  }
  return true;
}
