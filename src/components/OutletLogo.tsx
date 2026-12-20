import React, { useState } from 'react';

interface OutletLogoProps {
  source?: string;
  url?: string;
  size?: number;
  className?: string;
}

export interface OutletBrand {
  domain: string | null;
  label: string;
  bg: string;
  text: string;
  border: string;
}

interface BrandSpec {
  pattern: RegExp;
  domain: string;
  label: string;
  bg: string;
  text: string;
  border?: string;
}

const OUTLET_BRAND_SPECS: BrandSpec[] = [
  { pattern: /\bndtv\b|ndtv\.com/i, domain: 'ndtv.com', label: 'NDTV', bg: '#8E1B16', text: '#FFFFFF', border: '#B91C1C' },
  { pattern: /al\s*jazeera|aljazeera\.com/i, domain: 'aljazeera.com', label: 'Al Jazeera', bg: '#2C1F0E', text: '#FBBF24', border: '#B45309' },
  { pattern: /the\s*hindu|thehindu\.com/i, domain: 'thehindu.com', label: 'The Hindu', bg: '#133D6E', text: '#FFFFFF', border: '#1E40AF' },
  { pattern: /indian\s*express|indianexpress\.com/i, domain: 'indianexpress.com', label: 'Indian Express', bg: '#B91C1C', text: '#FFFFFF', border: '#DC2626' },
  { pattern: /hindustan\s*times|hindustantimes\.com/i, domain: 'hindustantimes.com', label: 'Hindustan Times', bg: '#0077B6', text: '#FFFFFF', border: '#0284C7' },
  { pattern: /\bmint\b|livemint\.com/i, domain: 'livemint.com', label: 'Mint', bg: '#C2410C', text: '#FFFFFF', border: '#EA580C' },
  { pattern: /bar\s*(and|&)\s*bench|barandbench\.com/i, domain: 'barandbench.com', label: 'Bar & Bench', bg: '#4A1D1F', text: '#FFFFFF', border: '#7F1D1D' },
  { pattern: /scroll\.in/i, domain: 'scroll.in', label: 'Scroll.in', bg: '#18181B', text: '#FFFFFF', border: '#3F3F46' },
  { pattern: /\bbbc\b|bbci\.co\.uk|bbc\.com/i, domain: 'bbc.com', label: 'BBC', bg: '#000000', text: '#FFFFFF', border: '#374151' },
  { pattern: /\bdw\b|deutsche\s*welle|dw\.com/i, domain: 'dw.com', label: 'DW News', bg: '#002D5A', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /france\s*24|france24\.com/i, domain: 'france24.com', label: 'France 24', bg: '#0077C8', text: '#FFFFFF', border: '#0284C7' },
  { pattern: /guardian|theguardian\.com/i, domain: 'theguardian.com', label: 'The Guardian', bg: '#052962', text: '#FFFFFF', border: '#1E40AF' },
  { pattern: /\bnpr\b|npr\.org/i, domain: 'npr.org', label: 'NPR', bg: '#1C1917', text: '#FFFFFF', border: '#DC2626' },
  { pattern: /new\s*york\s*times|nytimes\.com/i, domain: 'nytimes.com', label: 'NYTimes', bg: '#121212', text: '#FFFFFF', border: '#3F3F46' },
  { pattern: /financial\s*times|\bft\.com\b/i, domain: 'ft.com', label: 'FT', bg: '#FCD0B1', text: '#1F1E1D', border: '#D9A78A' },
  { pattern: /nikkei|asia\.nikkei\.com/i, domain: 'asia.nikkei.com', label: 'Nikkei Asia', bg: '#0F3A68', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /south\s*china\s*morning\s*post|\bscmp\b|scmp\.com/i, domain: 'scmp.com', label: 'SCMP', bg: '#162C4E', text: '#FFFFFF', border: '#1E40AF' },
  { pattern: /medianama|medianama\.com/i, domain: 'medianama.com', label: 'MediaNama', bg: '#0F172A', text: '#FFFFFF', border: '#334155' },
  { pattern: /inc42|inc42\.com/i, domain: 'inc42.com', label: 'Inc42', bg: '#BE123C', text: '#FFFFFF', border: '#E11D48' },
  { pattern: /rest\s*of\s*world|restofworld\.org/i, domain: 'restofworld.org', label: 'Rest of World', bg: '#18181B', text: '#FEF08A', border: '#52525B' },
  { pattern: /bleepingcomputer/i, domain: 'bleepingcomputer.com', label: 'Bleeping', bg: '#005EA2', text: '#FFFFFF', border: '#0284C7' },
  { pattern: /the\s*record|therecord\.media/i, domain: 'therecord.media', label: 'The Record', bg: '#0F172A', text: '#38BDF8', border: '#0284C7' },
  { pattern: /krebs|krebsonsecurity\.com/i, domain: 'krebsonsecurity.com', label: 'Krebs', bg: '#1F2937', text: '#FFFFFF', border: '#4B5563' },
  { pattern: /breaking\s*defense|breakingdefense\.com/i, domain: 'breakingdefense.com', label: 'Breaking Defense', bg: '#881337', text: '#FFFFFF', border: '#BE123C' },
  { pattern: /defense\s*one|defenseone\.com/i, domain: 'defenseone.com', label: 'Defense One', bg: '#111827', text: '#FFFFFF', border: '#E11D48' },
  { pattern: /\busni\b|usni\.org/i, domain: 'news.usni.org', label: 'USNI News', bg: '#003366', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /war\s*on\s*the\s*rocks|warontherocks\.com/i, domain: 'warontherocks.com', label: 'War on Rocks', bg: '#3B0A0A', text: '#FFFFFF', border: '#7F1D1D' },
  { pattern: /bellingcat/i, domain: 'bellingcat.com', label: 'Bellingcat', bg: '#111827', text: '#FDE047', border: '#374151' },
  { pattern: /the\s*diplomat|thediplomat\.com/i, domain: 'thediplomat.com', label: 'The Diplomat', bg: '#7F1D1D', text: '#FFFFFF', border: '#991B1B' },
  { pattern: /defense\s*news|defensenews\.com/i, domain: 'defensenews.com', label: 'Defense News', bg: '#1E293B', text: '#FFFFFF', border: '#475569' },
  { pattern: /the\s*war\s*zone|\btwz\b|twz\.com/i, domain: 'twz.com', label: 'The War Zone', bg: '#18181B', text: '#F8FAFC', border: '#52525B' },
  { pattern: /gcaptain/i, domain: 'gcaptain.com', label: 'gCaptain', bg: '#0369A1', text: '#FFFFFF', border: '#0284C7' },
  { pattern: /lowy|lowyinstitute\.org/i, domain: 'lowyinstitute.org', label: 'Lowy', bg: '#004B87', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /\bgdacs\b|gdacs\.org/i, domain: 'gdacs.org', label: 'GDACS', bg: '#0284C7', text: '#FFFFFF', border: '#0369A1' },
  { pattern: /\busgs\b|usgs\.gov/i, domain: 'usgs.gov', label: 'USGS', bg: '#14532D', text: '#FFFFFF', border: '#15803D' },
  { pattern: /\bnasa\b|nasa\.gov/i, domain: 'nasa.gov', label: 'NASA', bg: '#0B3D91', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /\bnoaa\b|weather\.gov/i, domain: 'weather.gov', label: 'NOAA NWS', bg: '#003087', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /adsb/i, domain: 'adsb.lol', label: 'ADSB.lol', bg: '#064E3B', text: '#FFFFFF', border: '#047857' },
  { pattern: /department\s*of\s*defense|us\s*dod|defense\.gov/i, domain: 'defense.gov', label: 'US DoD', bg: '#1E3A5F', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /state\s*dept|department\s*of\s*state|state\.gov/i, domain: 'state.gov', label: 'State Dept', bg: '#1B365D', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /\biaea\b|iaea\.org/i, domain: 'iaea.org', label: 'IAEA', bg: '#005596', text: '#FFFFFF', border: '#0284C7' },
  { pattern: /centcom|centcom\.mil/i, domain: 'centcom.mil', label: 'CENTCOM', bg: '#1E3A8A', text: '#FFFFFF', border: '#1D4ED8' },
  { pattern: /hacker\s*news|news\.ycombinator\.com/i, domain: 'news.ycombinator.com', label: 'Hacker News', bg: '#B45309', text: '#FFFFFF', border: '#D97706' },
  { pattern: /reddit/i, domain: 'reddit.com', label: 'Reddit', bg: '#C2410C', text: '#FFFFFF', border: '#EA580C' },
  { pattern: /medium\.com|\bmedium\b/i, domain: 'medium.com', label: 'Medium', bg: '#18181B', text: '#FFFFFF', border: '#3F3F46' },
  { pattern: /bluesky|bsky\.app/i, domain: 'bsky.app', label: 'Bluesky', bg: '#0284C7', text: '#FFFFFF', border: '#0EA5E9' },
];

export function resolveOutletBrand(source?: string, url?: string): OutletBrand {
  let host: string | null = null;
  if (url) {
    try {
      const parsed = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
      if (parsed && parsed.includes('.')) host = parsed;
    } catch {
      // Ignore malformed URLs
    }
  }

  for (const spec of OUTLET_BRAND_SPECS) {
    if ((host && spec.pattern.test(host)) || (source && spec.pattern.test(source))) {
      return {
        domain: host || spec.domain,
        label: spec.label,
        bg: spec.bg,
        text: spec.text,
        border: spec.border || spec.bg
      };
    }
  }

  const fallbackLabel = source?.trim() || host || 'OSINT Wire';
  return {
    domain: host,
    label: fallbackLabel,
    bg: '#1E293B',
    text: '#F8FAFC',
    border: '#334155'
  };
}

function getMonogram(source?: string): string {
  if (!source) return 'OS';
  const words = source.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export const OutletLogo: React.FC<OutletLogoProps> = ({
  source = 'Source',
  url,
  size = 15,
  className = ''
}) => {
  const [failed, setFailed] = useState(false);
  const { domain } = resolveOutletBrand(source, url);

  if (!domain || failed) {
    return (
      <span
        className={`inline-flex items-center justify-center font-mono font-bold text-[9px] leading-none tracking-tighter shrink-0 ${className}`}
        style={{ width: size, height: size }}
        title={source}
        aria-label={source}
      >
        {getMonogram(source)}
      </span>
    );
  }

  const iconSrc = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;

  return (
    <img
      src={iconSrc}
      alt={source}
      title={source}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-contain bg-transparent rounded-[3px] shrink-0 ${className}`}
      style={{ width: size, height: size }}
    />
  );
};
