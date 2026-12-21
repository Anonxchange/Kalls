import type { BrandAccentColor } from '../types';

export interface BrandThemeConfig {
  id: BrandAccentColor;
  label: string;
  swatchHex: string;
  primaryBg: string;
  primaryHover: string;
  primaryText: string;
  softBg: string;
  softText: string;
  softHover: string;
  borderSoft: string;
  iconText: string;
  ringFocus: string;
  badgeBg: string;
}

export const BRAND_THEMES: Record<BrandAccentColor, BrandThemeConfig> = {
  teal: {
    id: 'teal',
    label: 'Relaytone Lime',
    swatchHex: '#c9ff5c',
    primaryBg: 'bg-[#c9ff5c] border border-[#140f45]/12',
    primaryHover: 'hover:bg-[#befa4b]',
    primaryText: 'text-[#140f45]',
    softBg: 'bg-[#5b3df5]/[0.08]',
    softText: 'text-[#140f45]',
    softHover: 'hover:bg-[#5b3df5]/[0.13]',
    borderSoft: 'border-[#5b3df5]/20',
    iconText: 'text-[#5b3df5]',
    ringFocus: 'focus:ring-[#5b3df5]/25 focus:border-[#5b3df5]',
    badgeBg: 'bg-[#140f45] text-[#c9ff5c]',
  },
  indigo: {
    id: 'indigo',
    label: 'Indigo',
    swatchHex: '#5b3df5',
    primaryBg: 'bg-[#5b3df5]',
    primaryHover: 'hover:bg-[#4c2fe0]',
    primaryText: 'text-white',
    softBg: 'bg-[#5b3df5]/[0.08]',
    softText: 'text-[#4327d1]',
    softHover: 'hover:bg-[#5b3df5]/[0.14]',
    borderSoft: 'border-[#5b3df5]/22',
    iconText: 'text-[#5b3df5]',
    ringFocus: 'focus:ring-[#5b3df5]/25 focus:border-[#5b3df5]',
    badgeBg: 'bg-[#5b3df5] text-white',
  },
  blue: {
    id: 'blue',
    label: 'Royal Blue',
    swatchHex: '#2563eb',
    primaryBg: 'bg-blue-600',
    primaryHover: 'hover:bg-blue-700',
    primaryText: 'text-white',
    softBg: 'bg-blue-50',
    softText: 'text-blue-800',
    softHover: 'hover:bg-blue-100',
    borderSoft: 'border-blue-200',
    iconText: 'text-blue-600',
    ringFocus: 'focus:ring-blue-500/25 focus:border-blue-600',
    badgeBg: 'bg-blue-600 text-white',
  },
  emerald: {
    id: 'emerald',
    label: 'Teal Mint',
    swatchHex: '#00b8a9',
    primaryBg: 'bg-[#00a89a]',
    primaryHover: 'hover:bg-[#009487]',
    primaryText: 'text-white',
    softBg: 'bg-[#00b8a9]/[0.10]',
    softText: 'text-[#006b62]',
    softHover: 'hover:bg-[#00b8a9]/[0.16]',
    borderSoft: 'border-[#00b8a9]/28',
    iconText: 'text-[#008f83]',
    ringFocus: 'focus:ring-[#00b8a9]/25 focus:border-[#00a89a]',
    badgeBg: 'bg-[#00a89a] text-white',
  },
  violet: {
    id: 'violet',
    label: 'Violet',
    swatchHex: '#7c3aed',
    primaryBg: 'bg-violet-600',
    primaryHover: 'hover:bg-violet-700',
    primaryText: 'text-white',
    softBg: 'bg-violet-50',
    softText: 'text-violet-800',
    softHover: 'hover:bg-violet-100',
    borderSoft: 'border-violet-200',
    iconText: 'text-violet-600',
    ringFocus: 'focus:ring-violet-500/25 focus:border-violet-600',
    badgeBg: 'bg-violet-600 text-white',
  },
  rose: {
    id: 'rose',
    label: 'Coral Rose',
    swatchHex: '#f43f6e',
    primaryBg: 'bg-rose-600',
    primaryHover: 'hover:bg-rose-700',
    primaryText: 'text-white',
    softBg: 'bg-rose-50',
    softText: 'text-rose-800',
    softHover: 'hover:bg-rose-100',
    borderSoft: 'border-rose-200',
    iconText: 'text-rose-600',
    ringFocus: 'focus:ring-rose-500/25 focus:border-rose-600',
    badgeBg: 'bg-rose-600 text-white',
  },
  amber: {
    id: 'amber',
    label: 'Amber',
    swatchHex: '#d97706',
    primaryBg: 'bg-amber-600',
    primaryHover: 'hover:bg-amber-700',
    primaryText: 'text-white',
    softBg: 'bg-amber-50',
    softText: 'text-amber-900',
    softHover: 'hover:bg-amber-100',
    borderSoft: 'border-amber-200',
    iconText: 'text-amber-700',
    ringFocus: 'focus:ring-amber-500/25 focus:border-amber-600',
    badgeBg: 'bg-amber-600 text-white',
  },
  slate: {
    id: 'slate',
    label: 'Midnight Ink',
    swatchHex: '#140f45',
    primaryBg: 'bg-[#140f45]',
    primaryHover: 'hover:bg-[#221b69]',
    primaryText: 'text-white',
    softBg: 'bg-[#140f45]/[0.07]',
    softText: 'text-[#140f45]',
    softHover: 'hover:bg-[#140f45]/[0.12]',
    borderSoft: 'border-[#140f45]/18',
    iconText: 'text-[#140f45]',
    ringFocus: 'focus:ring-[#140f45]/20 focus:border-[#140f45]',
    badgeBg: 'bg-[#140f45] text-white',
  },
};

export const BRAND_THEME_LIST: BrandThemeConfig[] = Object.values(BRAND_THEMES);

export function getBrandTheme(color?: string | null): BrandThemeConfig {
  if (color && color in BRAND_THEMES) {
    return BRAND_THEMES[color as BrandAccentColor];
  }
  return BRAND_THEMES.teal;
}

export function getBrandInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'RT';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

export function normalizeClientSubdomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function isValidRasterLogoDataUrl(url?: string | null): boolean {
  if (!url) return false;
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(url.trim());
}

/**
 * Updates browser tab title and favicon so each user sees their own brand in the browser chrome.
 */
export function applyDocumentBranding(
  brandName?: string | null,
  logoUrl?: string | null,
  accentColor?: BrandAccentColor | string | null,
): void {
  if (typeof document === 'undefined') return;
  const cleanBrand = (brandName || '').trim();
  document.title = cleanBrand
    ? `${cleanBrand} — Relaytone Voice & SMS Portal`
    : 'Relaytone — AI Voice Agents, Browser Calls & Global SMS';

  let faviconHref = '';
  if (isValidRasterLogoDataUrl(logoUrl)) {
    faviconHref = logoUrl!.trim();
  } else {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const theme = getBrandTheme(accentColor);
        ctx.fillStyle = cleanBrand ? theme.swatchHex : '#140f45';
        ctx.beginPath();
        ctx.roundRect(0, 0, 64, 64, 14);
        ctx.fill();
        ctx.fillStyle = cleanBrand ? '#140f45' : '#c9ff5c';
        ctx.font = 'bold 28px "Manrope", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getBrandInitials(cleanBrand || 'RT'), 32, 34);
        faviconHref = canvas.toDataURL('image/png');
      }
    } catch {
      // Ignore canvas failure in restricted contexts
    }
  }

  if (faviconHref) {
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/png';
    link.href = faviconHref;
  }
}
