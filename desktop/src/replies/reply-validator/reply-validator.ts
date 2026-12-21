const SECRET_LEAK_PATTERN = /\b(sk-[a-zA-Z0-9_-]{8,}|or-[a-zA-Z0-9_-]{8,}|Bearer\s+[a-zA-Z0-9._-]{8,})\b/i

export function validateReplyDraft(
  text: string,
  channel: 'x' | 'facebook' | 'instagram' | 'webmail',
): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  const trimmed = text.trim()
  if (!trimmed) errors.push('Reply text cannot be empty.')
  if (SECRET_LEAK_PATTERN.test(trimmed)) {
    errors.push('Reply appears to contain a secret or API token.')
  }
  if (channel === 'x' && trimmed.length > 280) {
    errors.push(`X reply exceeds 280 character limit (${trimmed.length}).`)
  }
  return { valid: errors.length === 0, errors }
}
