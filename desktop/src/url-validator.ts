const ALLOWED_PROTOCOLS = new Set(['https:', 'http:'])

export function validateNavigationUrl(
  rawInput: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return { ok: false, error: 'URL cannot be empty.' }
  }

  const lowerTrimmed = trimmed.toLowerCase()
  if (
    lowerTrimmed === 'glassflow://home' ||
    lowerTrimmed === 'glassflow://settings' ||
    lowerTrimmed === 'glassflow://downloads'
  ) {
    return { ok: true, url: lowerTrimmed }
  }

  const lower = trimmed.toLowerCase()
  for (const dangerous of ['javascript:', 'data:', 'file:', 'vbscript:', 'chrome:', 'about:']) {
    if (lower.startsWith(dangerous)) {
      return { ok: false, error: `Blocked URL scheme: ${dangerous}` }
    }
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return { ok: false, error: 'Invalid URL format.' }
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return { ok: false, error: `Unsupported protocol: ${parsed.protocol}` }
  }
  if (!parsed.hostname) {
    return { ok: false, error: 'URL must include a valid hostname.' }
  }

  return { ok: true, url: parsed.toString() }
}

export function isLocalPrivilegedUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
  } catch {
    return false
  }
}

export function isTrustedShellOrigin(url: string | undefined): boolean {
  if (!url) return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'file:') {
      return url.includes('renderer') || url.includes('index.html')
    }
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    )
  } catch {
    return false
  }
}
