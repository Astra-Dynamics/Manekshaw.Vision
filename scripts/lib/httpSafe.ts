import dns from 'node:dns/promises';
import net from 'node:net';

export const USER_AGENT = 'ManekshawVisionBot/1.0 (+https://manvis.tech)';
export const MAX_REDIRECTS = 3;
export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 3 * 1024 * 1024; // 3 MB

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return -1;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export function isBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;

  if (normalized.startsWith('::ffff:')) {
    return isBlockedIp(normalized.slice(7));
  }

  if (net.isIPv4(normalized)) {
    const n = ipv4ToInt(normalized);
    if (n < 0) return true;
    const inRange = (cidrBase: string, prefix: number) => {
      const base = ipv4ToInt(cidrBase);
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      return (n & mask) === (base & mask);
    };
    return (
      inRange('0.0.0.0', 8) ||
      inRange('10.0.0.0', 8) ||
      inRange('100.64.0.0', 10) ||
      inRange('127.0.0.0', 8) ||
      inRange('169.254.0.0', 16) ||
      inRange('172.16.0.0', 12) ||
      inRange('192.0.0.0', 24) ||
      inRange('192.168.0.0', 16) ||
      inRange('198.18.0.0', 15) ||
      inRange('224.0.0.0', 4) ||
      inRange('240.0.0.0', 4)
    );
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    const firstHextet = parseInt(normalized.split(':')[0] || '0', 16);
    if (!Number.isFinite(firstHextet)) return true;
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

export async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`Blocked host: ${host}`);
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error(`Blocked private/reserved IP: ${host}`);
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records.length) {
    throw new Error(`DNS resolution failed for ${host}`);
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error(`Blocked DNS target IP ${rec.address} for ${host}`);
    }
  }
  return parsed;
}

export interface SafeFetchOptions {
  etag?: string;
  lastModified?: string;
  accept?: string;
  retries?: number;
  timeoutMs?: number;
  userAgent?: string;
}

export interface SafeFetchResponse {
  ok: boolean;
  status: number;
  notModified: boolean;
  finalUrl: string;
  body: string;
  contentType: string;
  etag?: string;
  lastModified?: string;
}

async function readBodyWithCap(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error(`Response exceeded ${maxBytes} bytes cap`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 1500;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(Math.max(secs * 1000, 500), 6000);
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(dateMs - Date.now(), 500), 6000);
  }
  return 1500;
}

export async function safeFetchText(
  rawUrl: string,
  opts: SafeFetchOptions = {}
): Promise<SafeFetchResponse> {
  const maxRetries = opts.retries ?? 1;
  const timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let currentUrl = rawUrl;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const parsed = await assertSafeUrl(currentUrl);
        const headers: Record<string, string> = {
          'User-Agent': opts.userAgent ?? USER_AGENT,
          Accept:
            opts.accept ??
            'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
          'Accept-Language': 'en-US,en;q=0.9',
        };
        if (opts.etag) headers['If-None-Match'] = opts.etag;
        if (opts.lastModified) headers['If-Modified-Since'] = opts.lastModified;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(parsed.toString(), {
            method: 'GET',
            headers,
            redirect: 'manual',
            signal: controller.signal,
          });

          if (res.status === 304) {
            return {
              ok: true,
              status: 304,
              notModified: true,
              finalUrl: parsed.toString(),
              body: '',
              contentType: res.headers.get('content-type') || '',
              etag: res.headers.get('etag') || opts.etag,
              lastModified: res.headers.get('last-modified') || opts.lastModified,
            };
          }

          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (!loc) {
              throw new Error(`Redirect ${res.status} missing Location header`);
            }
            if (hop === MAX_REDIRECTS) {
              throw new Error(`Exceeded max redirects (${MAX_REDIRECTS})`);
            }
            currentUrl = new URL(loc, parsed).toString();
            continue;
          }

          if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
            const waitMs =
              res.status === 429
                ? parseRetryAfterMs(res.headers.get('retry-after'))
                : 1000 * (attempt + 1);
            await new Promise((r) => setTimeout(r, waitMs));
            throw new Error(`Transient HTTP ${res.status}`);
          }

          const body = await readBodyWithCap(res, MAX_RESPONSE_BYTES);
          return {
            ok: res.ok,
            status: res.status,
            notModified: false,
            finalUrl: parsed.toString(),
            body,
            contentType: res.headers.get('content-type') || '',
            etag: res.headers.get('etag') || undefined,
            lastModified: res.headers.get('last-modified') || undefined,
          };
        } finally {
          clearTimeout(timer);
        }
      }
      throw new Error(`Exceeded max redirects (${MAX_REDIRECTS})`);
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
