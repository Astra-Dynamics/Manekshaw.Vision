import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://fahbbsdgurtwmfjhtxkh.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const SHARED_SESSION_COOKIE = 'sb_manvis_session';
export const SHARED_THEME_COOKIE = 'manvis_theme';
const COOKIE_CHUNK_SIZE = 3200;
const LEGACY_STORAGE_KEY = 'sb-fahbbsdgurtwmfjhtxkh-auth-token';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseAnonKey !== 'your_supabase_anon_public_key_here' &&
  !supabaseAnonKey.includes('placeholder')
);

function getCookieDomainAttr(): string {
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname.toLowerCase();
  if (host === 'manvis.tech' || host.endsWith('.manvis.tech')) {
    return '; Domain=.manvis.tech';
  }
  return '';
}

function getSecureAttr(): string {
  if (typeof window === 'undefined') return '';
  return window.location.protocol === 'https:' ? '; Secure' : '';
}

function readCookieMap(): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof document === 'undefined' || !document.cookie) return map;
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
  }
  return map;
}

function clearChunkedCookie(name: string): void {
  if (typeof document === 'undefined') return;
  const domain = getCookieDomainAttr();
  const base = `${domain}; Path=/; SameSite=Lax; Max-Age=0`;
  document.cookie = `${name}=${base}`;
  for (let i = 0; i < 10; i++) {
    document.cookie = `${name}.${i}=${base}`;
  }
}

function writeChunkedCookie(name: string, value: string): void {
  if (typeof document === 'undefined') return;
  clearChunkedCookie(name);
  const encoded = encodeURIComponent(value);
  const attrs = `${getCookieDomainAttr()}; Path=/; SameSite=Lax${getSecureAttr()}; Max-Age=2592000`;
  if (encoded.length <= COOKIE_CHUNK_SIZE) {
    document.cookie = `${name}=${encoded}${attrs}`;
    return;
  }
  let idx = 0;
  for (let pos = 0; pos < encoded.length; pos += COOKIE_CHUNK_SIZE) {
    document.cookie = `${name}.${idx}=${encoded.slice(pos, pos + COOKIE_CHUNK_SIZE)}${attrs}`;
    idx += 1;
  }
}

function readChunkedCookie(name: string): string | null {
  const cookies = readCookieMap();
  let encoded = cookies.get(name) || '';
  if (!encoded) {
    for (let i = 0; i < 10; i++) {
      const chunk = cookies.get(`${name}.${i}`);
      if (chunk === undefined) break;
      encoded += chunk;
    }
  }
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

export function setSharedThemeCookie(theme: 'dark' | 'light'): void {
  if (typeof document === 'undefined') return;
  const attrs = `${getCookieDomainAttr()}; Path=/; SameSite=Lax${getSecureAttr()}; Max-Age=31536000`;
  document.cookie = `${SHARED_THEME_COOKIE}=${encodeURIComponent(theme)}${attrs}`;
}

export function getSharedThemeCookie(): 'dark' | 'light' | null {
  const val = readCookieMap().get(SHARED_THEME_COOKIE);
  if (val === 'light' || val === 'dark') return val;
  return null;
}

const crossSubdomainStorage = {
  getItem(key: string): string | null {
    const fromCookie = readChunkedCookie(SHARED_SESSION_COOKIE);
    if (fromCookie) return fromCookie;
    try {
      const fromLocal = window.localStorage.getItem(key) || window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (fromLocal) {
        // Promote existing manvis.tech localStorage session into shared .manvis.tech cookie
        writeChunkedCookie(SHARED_SESSION_COOKIE, fromLocal);
        return fromLocal;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  },
  setItem(key: string, value: string): void {
    writeChunkedCookie(SHARED_SESSION_COOKIE, value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore storage errors
    }
  },
  removeItem(key: string): void {
    clearChunkedCookie(SHARED_SESSION_COOKIE);
    try {
      window.localStorage.removeItem(key);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  },
};

// Always export a valid client instance with a placeholder fallback if keys are not set yet
export const supabase = createClient(
  supabaseUrl,
  isSupabaseConfigured ? supabaseAnonKey : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.placeholder',
  {
    auth: {
      storageKey: SHARED_SESSION_COOKIE,
      storage: crossSubdomainStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: 'individual' | 'admin';
  created_at?: string;
  updated_at?: string;
}
