const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

/** This computer. What goes there never reaches a network. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  return LOOPBACK_HOSTS.has(host)
}

export function getDomainFromUrl(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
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
 * Who else can read what goes to a relay: nobody with `wss:`. With `ws:` everybody on the
 * way, unless the relay runs on this computer. That is allowed, as a relay at home often
 * has no certificate, but the user is told.
 */
export function relayPrivacy(url: string): 'encrypted' | 'this-computer' | 'open' {
  const { protocol, hostname } = new URL(url)
  if (protocol === 'wss:') return 'encrypted'
  return isLoopbackHost(hostname) ? 'this-computer' : 'open'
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

