/**
 * Validates post-auth redirect URLs to prevent open-redirect vulnerabilities.
 * Allows relative paths (excluding protocol-relative "//") and manvis.tech / *.manvis.tech.
 */
export function getSafeRedirectUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    const isManvis =
      u.protocol === 'https:' &&
      (host === 'manvis.tech' || host.endsWith('.manvis.tech'));
    const isLocal =
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (host === 'localhost' || host === '127.0.0.1');
    if (isManvis || isLocal) {
      return u.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function isExternalUrl(target: string): boolean {
  return /^https?:\/\//i.test(target);
}
