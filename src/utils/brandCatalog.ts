export interface BrandEntry {
  id: string;
  name: string;
  aliases: string[];
  domain: string;
  accentHex: string;
  monogram: string;
  defaultCategory?: string;
}

/**
 * Lowercases text following Turkish orthography (`İ -> i`, `I -> ı`, `I\u0307 -> i`).
 */
export function trLowercase(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === 'İ') {
      out += 'i';
    } else if (ch === 'I') {
      if (text[i + 1] === '\u0307') {
        i += 1;
        out += 'i';
      } else {
        out += 'ı';
      }
    } else if (ch === '\u0307') {
      continue;
    } else {
      const lower = ch.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
      out += lower;
    }
  }
  return out;
}

/**
 * Returns the Turkish-aware uppercase first initial (`i -> İ`, `ı -> I`).
 */
export function trFirstInitial(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const first = Array.from(trimmed)[0];
  if (first === 'i') return 'İ';
  if (first === 'ı') return 'I';
  return first.toLocaleUpperCase('tr-TR');
}

export const BRAND_CATALOG: BrandEntry[] = [
  // Video & Streaming
  { id: 'netflix', name: 'Netflix', aliases: ['netflix tr'], domain: 'netflix.com', accentHex: '#E50914', monogram: 'N', defaultCategory: 'Dizi & Film' },
  { id: 'youtube-premium', name: 'YouTube Premium', aliases: ['youtube', 'yt premium', 'youtube music'], domain: 'youtube.com', accentHex: '#FF0000', monogram: 'YT', defaultCategory: 'Dizi & Film' },
  { id: 'amazon-prime', name: 'Amazon Prime', aliases: ['prime', 'prime video', 'amazon prime video'], domain: 'amazon.com.tr', accentHex: '#00A8E1', monogram: 'P', defaultCategory: 'Dizi & Film' },
  { id: 'disney-plus', name: 'Disney+', aliases: ['disney', 'disney plus'], domain: 'disneyplus.com', accentHex: '#113CCF', monogram: 'D+', defaultCategory: 'Dizi & Film' },
  { id: 'blutv', name: 'BluTV', aliases: ['blu tv'], domain: 'blutv.com', accentHex: '#1D4ED8', monogram: 'B', defaultCategory: 'Dizi & Film' },
  { id: 'exxen', name: 'Exxen', aliases: ['exxen spor'], domain: 'exxen.com', accentHex: '#F59E0B', monogram: 'EX', defaultCategory: 'Dizi & Film' },
  { id: 'gain', name: 'GAİN', aliases: ['gain', 'gain tv'], domain: 'gain.tv', accentHex: '#E11D48', monogram: 'G', defaultCategory: 'Dizi & Film' },
  { id: 'mubi', name: 'MUBI', aliases: ['mubi go'], domain: 'mubi.com', accentHex: '#001489', monogram: 'M', defaultCategory: 'Dizi & Film' },
  { id: 'max', name: 'Max', aliases: ['hbo max', 'hbo'], domain: 'max.com', accentHex: '#002BE7', monogram: 'MX', defaultCategory: 'Dizi & Film' },
  { id: 'paramount-plus', name: 'Paramount+', aliases: ['paramount', 'paramount plus'], domain: 'paramountplus.com', accentHex: '#0064FF', monogram: 'P+', defaultCategory: 'Dizi & Film' },
  { id: 'crunchyroll', name: 'Crunchyroll', aliases: ['crunchy'], domain: 'crunchyroll.com', accentHex: '#F47521', monogram: 'CR', defaultCategory: 'Dizi & Film' },
  { id: 'digiturk', name: 'Digiturk', aliases: ['bein connect', 'bein', 'tod', 'tod tv'], domain: 'digiturk.com.tr', accentHex: '#6D28D9', monogram: 'DT', defaultCategory: 'TV & Spor' },
  { id: 'd-smart', name: 'D-Smart', aliases: ['dsmart', 'd-smart go'], domain: 'dsmart.com.tr', accentHex: '#EA580C', monogram: 'DS', defaultCategory: 'TV & Spor' },
  { id: 's-sport', name: 'S Sport+', aliases: ['s sport', 'ssport', 's sport plus'], domain: 'ssportplus.com', accentHex: '#DC2626', monogram: 'SS', defaultCategory: 'TV & Spor' },
  { id: 'twitch', name: 'Twitch', aliases: ['twitch turbo'], domain: 'twitch.tv', accentHex: '#9146FF', monogram: 'TW', defaultCategory: 'Dizi & Film' },

  // Music & Audio
  { id: 'spotify', name: 'Spotify', aliases: ['spotify premium', 'spotify duo', 'spotify aile'], domain: 'spotify.com', accentHex: '#1DB954', monogram: 'S', defaultCategory: 'Müzik' },
  { id: 'apple-music', name: 'Apple Music', aliases: ['itunes'], domain: 'music.apple.com', accentHex: '#FA243C', monogram: 'AM', defaultCategory: 'Müzik' },
  { id: 'tidal', name: 'TIDAL', aliases: ['tidal hifi'], domain: 'tidal.com', accentHex: '#0F172A', monogram: 'TD', defaultCategory: 'Müzik' },
  { id: 'deezer', name: 'Deezer', aliases: ['deezer premium'], domain: 'deezer.com', accentHex: '#A238FF', monogram: 'DZ', defaultCategory: 'Müzik' },
  { id: 'audible', name: 'Audible', aliases: ['amazon audible'], domain: 'audible.com', accentHex: '#F8991D', monogram: 'AU', defaultCategory: 'Kitap & Ses' },
  { id: 'storytel', name: 'Storytel', aliases: ['storytel tr'], domain: 'storytel.com', accentHex: '#FF501E', monogram: 'ST', defaultCategory: 'Kitap & Ses' },

  // AI & Assistants
  { id: 'chatgpt-plus', name: 'ChatGPT Plus', aliases: ['chatgpt', 'openai chatgpt', 'chatgpt pro', 'chatgpt team'], domain: 'openai.com', accentHex: '#10A37F', monogram: 'AI', defaultCategory: 'Yapay Zeka' },
  { id: 'claude-pro', name: 'Claude Pro', aliases: ['claude', 'anthropic claude', 'claude max'], domain: 'claude.ai', accentHex: '#D97757', monogram: 'CL', defaultCategory: 'Yapay Zeka' },
  { id: 'gemini', name: 'Google Gemini', aliases: ['gemini', 'gemini advanced', 'google ai'], domain: 'gemini.google.com', accentHex: '#4285F4', monogram: 'GM', defaultCategory: 'Yapay Zeka' },
  { id: 'openai-api', name: 'OpenAI API', aliases: ['openai platform'], domain: 'platform.openai.com', accentHex: '#111827', monogram: 'OA', defaultCategory: 'Yapay Zeka' },
  { id: 'anthropic-api', name: 'Anthropic API', aliases: ['anthropic console', 'claude api'], domain: 'anthropic.com', accentHex: '#C26D4A', monogram: 'AN', defaultCategory: 'Yapay Zeka' },
  { id: 'perplexity', name: 'Perplexity Pro', aliases: ['perplexity'], domain: 'perplexity.ai', accentHex: '#1F7A8C', monogram: 'PX', defaultCategory: 'Yapay Zeka' },
  { id: 'midjourney', name: 'Midjourney', aliases: ['mj'], domain: 'midjourney.com', accentHex: '#1E293B', monogram: 'MJ', defaultCategory: 'Yapay Zeka' },
  { id: 'cursor', name: 'Cursor', aliases: ['cursor pro'], domain: 'cursor.com', accentHex: '#2563EB', monogram: 'CU', defaultCategory: 'Geliştirici' },
  { id: 'github-copilot', name: 'GitHub Copilot', aliases: ['copilot'], domain: 'github.com', accentHex: '#334155', monogram: 'CP', defaultCategory: 'Geliştirici' },

  // Productivity, Design & Dev
  { id: 'adobe-cc', name: 'Adobe Creative Cloud', aliases: ['adobe', 'photoshop', 'premiere', 'lightroom'], domain: 'adobe.com', accentHex: '#FF0000', monogram: 'CC', defaultCategory: 'Tasarım' },
  { id: 'figma', name: 'Figma', aliases: ['figma pro'], domain: 'figma.com', accentHex: '#A259FF', monogram: 'FG', defaultCategory: 'Tasarım' },
  { id: 'canva', name: 'Canva Pro', aliases: ['canva'], domain: 'canva.com', accentHex: '#00C4CC', monogram: 'CV', defaultCategory: 'Tasarım' },
  { id: 'github', name: 'GitHub', aliases: ['github pro'], domain: 'github.com', accentHex: '#24292F', monogram: 'GH', defaultCategory: 'Geliştirici' },
  { id: 'notion', name: 'Notion', aliases: ['notion plus'], domain: 'notion.so', accentHex: '#1F2937', monogram: 'NT', defaultCategory: 'Verimlilik' },
  { id: 'linear', name: 'Linear', aliases: ['linear app'], domain: 'linear.app', accentHex: '#5E6AD2', monogram: 'LN', defaultCategory: 'Verimlilik' },
  { id: 'slack', name: 'Slack', aliases: ['slack pro'], domain: 'slack.com', accentHex: '#4A154B', monogram: 'SL', defaultCategory: 'İletişim' },
  { id: 'zoom', name: 'Zoom', aliases: ['zoom pro'], domain: 'zoom.us', accentHex: '#2D8CFF', monogram: 'ZM', defaultCategory: 'İletişim' },
  { id: 'microsoft-365', name: 'Microsoft 365', aliases: ['office 365', 'ms 365', 'onedrive', 'office'], domain: 'microsoft.com', accentHex: '#0078D4', monogram: 'M3', defaultCategory: 'Verimlilik' },
  { id: 'todoist', name: 'Todoist', aliases: ['todoist pro'], domain: 'todoist.com', accentHex: '#E44332', monogram: 'TD', defaultCategory: 'Verimlilik' },
  { id: 'obsidian', name: 'Obsidian', aliases: ['obsidian sync', 'obsidian publish'], domain: 'obsidian.md', accentHex: '#7C3AED', monogram: 'OB', defaultCategory: 'Verimlilik' },
  { id: 'readwise', name: 'Readwise', aliases: ['readwise reader'], domain: 'readwise.io', accentHex: '#F59E0B', monogram: 'RW', defaultCategory: 'Verimlilik' },
  { id: 'setapp', name: 'Setapp', aliases: ['macpaw setapp'], domain: 'setapp.com', accentHex: '#334155', monogram: 'SA', defaultCategory: 'Verimlilik' },
  { id: 'jetbrains', name: 'JetBrains', aliases: ['intellij', 'webstorm', 'rider', 'pycharm'], domain: 'jetbrains.com', accentHex: '#FE315D', monogram: 'JB', defaultCategory: 'Geliştirici' },

  // Cloud & Infrastructure
  { id: 'apple-icloud', name: 'Apple iCloud+', aliases: ['icloud', 'icloud+', 'apple one'], domain: 'icloud.com', accentHex: '#3B82F6', monogram: 'iC', defaultCategory: 'Bulut Depolama' },
  { id: 'google-one', name: 'Google One', aliases: ['googleone', 'google drive'], domain: 'one.google.com', accentHex: '#4285F4', monogram: 'G1', defaultCategory: 'Bulut Depolama' },
  { id: 'dropbox', name: 'Dropbox', aliases: ['dropbox plus'], domain: 'dropbox.com', accentHex: '#0061FF', monogram: 'DB', defaultCategory: 'Bulut Depolama' },
  { id: 'aws', name: 'AWS', aliases: ['amazon web services'], domain: 'aws.amazon.com', accentHex: '#FF9900', monogram: 'AW', defaultCategory: 'Bulut & Sunucu' },
  { id: 'azure', name: 'Microsoft Azure', aliases: ['azure'], domain: 'azure.microsoft.com', accentHex: '#0078D4', monogram: 'AZ', defaultCategory: 'Bulut & Sunucu' },
  { id: 'google-cloud', name: 'Google Cloud', aliases: ['gcp'], domain: 'cloud.google.com', accentHex: '#34A853', monogram: 'GC', defaultCategory: 'Bulut & Sunucu' },
  { id: 'cloudflare', name: 'Cloudflare', aliases: ['cf', 'cloudflare pro'], domain: 'cloudflare.com', accentHex: '#F38020', monogram: 'CF', defaultCategory: 'Bulut & Sunucu' },
  { id: 'vercel', name: 'Vercel', aliases: ['vercel pro'], domain: 'vercel.com', accentHex: '#171717', monogram: 'VC', defaultCategory: 'Bulut & Sunucu' },
  { id: 'hetzner', name: 'Hetzner', aliases: ['hetzner cloud'], domain: 'hetzner.com', accentHex: '#D50C2D', monogram: 'HZ', defaultCategory: 'Bulut & Sunucu' },
  { id: 'digitalocean', name: 'DigitalOcean', aliases: ['digital ocean', 'do'], domain: 'digitalocean.com', accentHex: '#0080FF', monogram: 'DO', defaultCategory: 'Bulut & Sunucu' },
  { id: 'namecheap', name: 'Namecheap', aliases: ['name cheap'], domain: 'namecheap.com', accentHex: '#DE3723', monogram: 'NC', defaultCategory: 'Alan Adı' },
  { id: 'porkbun', name: 'Porkbun', aliases: ['pork bun'], domain: 'porkbun.com', accentHex: '#EF7873', monogram: 'PB', defaultCategory: 'Alan Adı' },
  { id: 'godaddy', name: 'GoDaddy', aliases: ['go daddy'], domain: 'godaddy.com', accentHex: '#1BDBDB', monogram: 'GD', defaultCategory: 'Alan Adı' },

  // Security, Privacy & VPN
  { id: 'proton', name: 'Proton', aliases: ['proton mail', 'proton vpn', 'proton unlimited', 'proton pass'], domain: 'proton.me', accentHex: '#6D4AFF', monogram: 'PR', defaultCategory: 'Güvenlik' },
  { id: '1password', name: '1Password', aliases: ['onepassword', '1 password'], domain: '1password.com', accentHex: '#1A8CFF', monogram: '1P', defaultCategory: 'Güvenlik' },
  { id: 'bitwarden', name: 'Bitwarden', aliases: ['bit warden'], domain: 'bitwarden.com', accentHex: '#175DDC', monogram: 'BW', defaultCategory: 'Güvenlik' },
  { id: 'tailscale', name: 'Tailscale', aliases: ['tail scale'], domain: 'tailscale.com', accentHex: '#4F46E5', monogram: 'TS', defaultCategory: 'Güvenlik' },
  { id: 'mullvad', name: 'Mullvad VPN', aliases: ['mullvad'], domain: 'mullvad.net', accentHex: '#294D73', monogram: 'MV', defaultCategory: 'Güvenlik' },
  { id: 'nordvpn', name: 'NordVPN', aliases: ['nord vpn'], domain: 'nordvpn.com', accentHex: '#4687FF', monogram: 'NV', defaultCategory: 'Güvenlik' },
  { id: 'expressvpn', name: 'ExpressVPN', aliases: ['express vpn'], domain: 'expressvpn.com', accentHex: '#DA3940', monogram: 'EV', defaultCategory: 'Güvenlik' },

  // Gaming
  { id: 'steam', name: 'Steam', aliases: ['valve steam'], domain: 'steampowered.com', accentHex: '#1B2838', monogram: 'ST', defaultCategory: 'Oyun' },
  { id: 'playstation', name: 'PlayStation Plus', aliases: ['ps plus', 'psn', 'playstation'], domain: 'playstation.com', accentHex: '#00439C', monogram: 'PS', defaultCategory: 'Oyun' },
  { id: 'xbox', name: 'Xbox Game Pass', aliases: ['game pass', 'xbox', 'gamepass'], domain: 'xbox.com', accentHex: '#107C10', monogram: 'XB', defaultCategory: 'Oyun' },
  { id: 'discord', name: 'Discord Nitro', aliases: ['discord', 'nitro'], domain: 'discord.com', accentHex: '#5865F2', monogram: 'DC', defaultCategory: 'Oyun' },
  { id: 'nintendo', name: 'Nintendo Switch Online', aliases: ['nintendo'], domain: 'nintendo.com', accentHex: '#E60012', monogram: 'NS', defaultCategory: 'Oyun' },
  { id: 'ea-play', name: 'EA Play', aliases: ['ea'], domain: 'ea.com', accentHex: '#FF4747', monogram: 'EA', defaultCategory: 'Oyun' },

  // Social, Reading & Education
  { id: 'duolingo', name: 'Duolingo', aliases: ['duolingo super', 'duolingo max'], domain: 'duolingo.com', accentHex: '#58CC02', monogram: 'DL', defaultCategory: 'Eğitim' },
  { id: 'linkedin', name: 'LinkedIn Premium', aliases: ['linkedin'], domain: 'linkedin.com', accentHex: '#0A66C2', monogram: 'IN', defaultCategory: 'Kariyer' },
  { id: 'x-premium', name: 'X Premium', aliases: ['twitter', 'twitter blue', 'x'], domain: 'x.com', accentHex: '#111827', monogram: 'X', defaultCategory: 'Sosyal Medya' },
  { id: 'telegram-premium', name: 'Telegram Premium', aliases: ['telegram'], domain: 'telegram.org', accentHex: '#26A5E4', monogram: 'TG', defaultCategory: 'İletişim' },
  { id: 'patreon', name: 'Patreon', aliases: [], domain: 'patreon.com', accentHex: '#FF424D', monogram: 'PA', defaultCategory: 'İçerik' },
  { id: 'medium', name: 'Medium', aliases: ['medium membership'], domain: 'medium.com', accentHex: '#171717', monogram: 'MD', defaultCategory: 'Okuma' },
  { id: 'substack', name: 'Substack', aliases: [], domain: 'substack.com', accentHex: '#FF6719', monogram: 'SB', defaultCategory: 'Okuma' },
  { id: 'coursera', name: 'Coursera Plus', aliases: ['coursera'], domain: 'coursera.org', accentHex: '#0056D2', monogram: 'CO', defaultCategory: 'Eğitim' },

  // Turkish Telecom & ISP
  { id: 'turkcell', name: 'Turkcell', aliases: ['turkcell fatura', 'paycell'], domain: 'turkcell.com.tr', accentHex: '#FACC15', monogram: 'TC', defaultCategory: 'İnternet & Telefon' },
  { id: 'turk-telekom', name: 'Türk Telekom', aliases: ['turk telekom', 'ttnet', 'avea'], domain: 'turktelekom.com.tr', accentHex: '#0284C7', monogram: 'TT', defaultCategory: 'İnternet & Telefon' },
  { id: 'vodafone', name: 'Vodafone', aliases: ['vodafone tr', 'vodafone net'], domain: 'vodafone.com.tr', accentHex: '#E60000', monogram: 'VF', defaultCategory: 'İnternet & Telefon' },
  { id: 'superonline', name: 'Superonline', aliases: ['turkcell superonline'], domain: 'superonline.net', accentHex: '#0EA5E9', monogram: 'SO', defaultCategory: 'İnternet & Telefon' },
  { id: 'turknet', name: 'TurkNet', aliases: ['turk net', 'turk.net'], domain: 'turk.net', accentHex: '#2563EB', monogram: 'TN', defaultCategory: 'İnternet & Telefon' },
  { id: 'kablonet', name: 'Kablonet', aliases: ['turksat', 'türksat'], domain: 'turksatkablo.com.tr', accentHex: '#1D4ED8', monogram: 'KN', defaultCategory: 'İnternet & Telefon' },

  // Turkish Retail & Delivery
  { id: 'hepsiburada', name: 'Hepsiburada Premium', aliases: ['hepsiburada', 'hb'], domain: 'hepsiburada.com', accentHex: '#FF6000', monogram: 'HB', defaultCategory: 'Alışveriş' },
  { id: 'trendyol', name: 'Trendyol', aliases: ['trendyol plus', 'trendyol pass'], domain: 'trendyol.com', accentHex: '#F27A1A', monogram: 'TY', defaultCategory: 'Alışveriş' },
  { id: 'migros', name: 'Migros', aliases: ['migros sanal market', 'migros one'], domain: 'migros.com.tr', accentHex: '#FF7900', monogram: 'MG', defaultCategory: 'Market' },
  { id: 'getir', name: 'Getir', aliases: ['getirfin', 'getiryemek'], domain: 'getir.com', accentHex: '#5D3EBC', monogram: 'GT', defaultCategory: 'Market' },
  { id: 'yemeksepeti', name: 'Yemeksepeti', aliases: ['yemek sepeti'], domain: 'yemeksepeti.com', accentHex: '#FA0050', monogram: 'YS', defaultCategory: 'Yemek' },

  // Turkish Utilities
  { id: 'igdas', name: 'İGDAŞ', aliases: ['igdas', 'doğalgaz', 'dogalgaz'], domain: 'igdas.istanbul', accentHex: '#0369A1', monogram: 'İG', defaultCategory: 'Fatura' },
  { id: 'bedas', name: 'BEDAŞ', aliases: ['bedas', 'ck boğaziçi', 'elektrik'], domain: 'bedas.com.tr', accentHex: '#D97706', monogram: 'BD', defaultCategory: 'Fatura' },
  { id: 'iski', name: 'İSKİ', aliases: ['iski', 'su faturası'], domain: 'iski.istanbul', accentHex: '#0284C7', monogram: 'İS', defaultCategory: 'Fatura' },
];

export const LEGACY_LOGO_ID_MAP: Record<string, string> = {
  youtube: 'youtube-premium',
  chatgpt: 'chatgpt-plus',
  claude: 'claude-pro',
  icloud: 'apple-icloud',
  disney: 'disney-plus',
  prime: 'amazon-prime',
  adobe: 'adobe-cc',
  googleone: 'google-one',
  microsoft: 'microsoft-365',
  ms365: 'microsoft-365',
  office365: 'microsoft-365',
  steam: 'steam',
  xbox: 'xbox',
  playstation: 'playstation',
  psplus: 'playstation',
  discord: 'discord',
  canva: 'canva',
  turktelekom: 'turk-telekom',
  ssport: 's-sport',
  dsmart: 'd-smart',
  x: 'x-premium',
  telegram: 'telegram-premium',
  applemusic: 'apple-music',
};

const BRAND_BY_ID = new Map<string, BrandEntry>(BRAND_CATALOG.map((b) => [b.id, b]));

export function getBrandById(id: string | undefined): BrandEntry | undefined {
  if (!id) return undefined;
  const normalized = trLowercase(id.trim());
  return BRAND_BY_ID.get(normalized) ?? BRAND_BY_ID.get(LEGACY_LOGO_ID_MAP[normalized]);
}

function isIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Extracts and validates a clean ASCII hostname from user input (URL or domain).
 * Rejects localhost, IP literals, non-ASCII, non-http(s) schemes, and invalid characters.
 */
export function extractDomainFromInput(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;

  // Reject explicit non-http(s) schemes like javascript:, data:, file:, ftp:
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(raw);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    // Allow host:port only when the part before ':' looks like a dotted hostname
    if (scheme !== 'http' && scheme !== 'https') {
      if (!raw.startsWith(`${schemeMatch[1]}:`) || !scheme.includes('.')) {
        return null;
      }
    }
  }

  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let hostname: string;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    hostname = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }

  if (hostname.startsWith('www.')) {
    hostname = hostname.slice(4);
  }
  if (!hostname || hostname.length > 253) return null;
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return null;
  }
  if (hostname.startsWith('[') || isIpv4(hostname)) return null;
  if (!hostname.includes('.')) return null;

  const labels = hostname.split('.');
  if (labels.some((label) => !HOST_LABEL_RE.test(label))) return null;
  const tld = labels[labels.length - 1];
  if (tld.length < 2 || /^\d+$/.test(tld)) return null;

  return hostname;
}

/**
 * Resolves a service name, alias, or URL/domain to a curated brand entry and domain.
 */
export function resolveBrandAndDomain(input: string): {
  brand: BrandEntry | null;
  domain: string | null;
  inferred: boolean;
} {
  const trimmed = input.trim();
  if (!trimmed) return { brand: null, domain: null, inferred: false };

  // 1. Direct URL/domain check
  const extracted = extractDomainFromInput(trimmed);
  if (extracted) {
    const exactDomainMatch = BRAND_CATALOG.find(
      (b) => b.domain === extracted || extracted.endsWith(`.${b.domain}`),
    );
    if (exactDomainMatch) {
      return { brand: exactDomainMatch, domain: extracted, inferred: false };
    }
    return { brand: null, domain: extracted, inferred: false };
  }

  // 2. Exact catalog id / legacy id / name match
  const lowered = trLowercase(trimmed);
  const directById = getBrandById(lowered);
  if (directById) {
    return { brand: directById, domain: directById.domain, inferred: true };
  }

  const exactName = BRAND_CATALOG.find((b) => trLowercase(b.name) === lowered);
  if (exactName) {
    return { brand: exactName, domain: exactName.domain, inferred: false };
  }

  // 3. Exact alias match
  const exactAlias = BRAND_CATALOG.find((b) => b.aliases.some((a) => trLowercase(a) === lowered));
  if (exactAlias) {
    return { brand: exactAlias, domain: exactAlias.domain, inferred: true };
  }

  // 4. Token / substring fallback for longer service names (e.g. "Netflix Aile Planı")
  if (lowered.length >= 3) {
    const matches = BRAND_CATALOG.filter((b) => {
      const bName = trLowercase(b.name);
      return lowered.includes(bName) || b.aliases.some((a) => {
        const la = trLowercase(a);
        return la.length >= 3 && lowered.includes(la);
      });
    });
    if (matches.length > 0) {
      matches.sort((a, b) => b.name.length - a.name.length);
      const best = matches[0];
      return { brand: best, domain: best.domain, inferred: true };
    }
  }

  return { brand: null, domain: null, inferred: false };
}
