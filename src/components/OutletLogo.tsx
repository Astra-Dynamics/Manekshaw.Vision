import React, { useState } from 'react';

interface OutletLogoProps {
  source?: string;
  url?: string;
  size?: number;
  className?: string;
}

const OUTLET_DOMAIN_MAP: Array<[RegExp, string]> = [
  [/al jazeera/i, 'aljazeera.com'],
  [/\bndtv\b/i, 'ndtv.com'],
  [/the hindu/i, 'thehindu.com'],
  [/indian express/i, 'indianexpress.com'],
  [/hindustan times/i, 'hindustantimes.com'],
  [/\bmint\b|livemint/i, 'livemint.com'],
  [/bar and bench|bar & bench/i, 'barandbench.com'],
  [/scroll\.in/i, 'scroll.in'],
  [/\bbbc\b/i, 'bbc.com'],
  [/\bdw\b|deutsche welle/i, 'dw.com'],
  [/france 24|france24/i, 'france24.com'],
  [/guardian/i, 'theguardian.com'],
  [/\bnpr\b/i, 'npr.org'],
  [/new york times|nytimes/i, 'nytimes.com'],
  [/financial times|\bft\.com\b/i, 'ft.com'],
  [/nikkei/i, 'asia.nikkei.com'],
  [/south china morning post|\bscmp\b/i, 'scmp.com'],
  [/medianama/i, 'medianama.com'],
  [/inc42/i, 'inc42.com'],
  [/rest of world/i, 'restofworld.org'],
  [/bleepingcomputer/i, 'bleepingcomputer.com'],
  [/the record/i, 'therecord.media'],
  [/krebs/i, 'krebsonsecurity.com'],
  [/breaking defense/i, 'breakingdefense.com'],
  [/defense one/i, 'defenseone.com'],
  [/\busni\b/i, 'news.usni.org'],
  [/war on the rocks/i, 'warontherocks.com'],
  [/bellingcat/i, 'bellingcat.com'],
  [/the diplomat/i, 'thediplomat.com'],
  [/defense news/i, 'defensenews.com'],
  [/war zone|\btwz\b/i, 'twz.com'],
  [/gcaptain/i, 'gcaptain.com'],
  [/lowy/i, 'lowyinstitute.org'],
  [/\bgdacs\b/i, 'gdacs.org'],
  [/\busgs\b/i, 'usgs.gov'],
  [/\bnasa\b/i, 'nasa.gov'],
  [/\bnoaa\b/i, 'weather.gov'],
  [/adsb/i, 'adsb.lol'],
  [/department of defense|us dod/i, 'defense.gov'],
  [/state dept|department of state/i, 'state.gov'],
  [/\biaea\b/i, 'iaea.org'],
  [/centcom/i, 'centcom.mil'],
  [/hacker news/i, 'news.ycombinator.com'],
  [/reddit/i, 'reddit.com'],
  [/medium/i, 'medium.com'],
  [/bluesky|bsky/i, 'bsky.app'],
];

function resolveOutletDomain(source?: string, url?: string): string | null {
  if (url) {
    try {
      const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
      if (host && host.includes('.')) {
        return host;
      }
    } catch {
      // Fallback to source name map
    }
  }
  if (source) {
    for (const [pattern, domain] of OUTLET_DOMAIN_MAP) {
      if (pattern.test(source)) return domain;
    }
  }
  return null;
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
  const domain = resolveOutletDomain(source, url);

  if (!domain || failed) {
    return (
      <span
        className={`inline-flex items-center justify-center font-mono font-bold text-[9px] leading-none tracking-tighter text-[var(--text-secondary)] shrink-0 ${className}`}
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
