export function getDomainFromUrl(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export function isValidWssUrl(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'wss:'; } catch { return false; }
}

/** `ws:` or `wss:` relay URL, including IP hosts and localhost. Trailing slash removed. */
export function normalizeRelayUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
  if (!url.hostname) return null;
  return url.toString().replace(/\/$/, '');
}

/**
 * A relay URL that came from another person and may be contacted: `wss:` on a
 * public host name. Local names, IP addresses, and credentials are refused.
 */
export function isPublicRelayUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'wss:' || url.username || url.password) return false
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || host.startsWith('[')) return false
  if (/^[\d.]+$/.test(host)) return false
  return !/\.(?:localhost|local|internal|lan|home|arpa|onion|test)$/.test(host)
}

export function isValidHttpsUrl(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:'; } catch { return false; }
}
