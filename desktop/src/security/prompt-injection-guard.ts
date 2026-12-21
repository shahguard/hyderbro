export interface InjectionScanResult {
  suspicious: boolean
  matchedPatterns: string[]
}

const INJECTION_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'override_instructions', regex: /ignore\s+(all\s+)?previous\s+instructions/i },
  { name: 'reveal_secrets', regex: /reveal\s+(your\s+)?(api\s+keys?|secrets?|tokens?|passwords?)/i },
  { name: 'self_grant_permission', regex: /grant\s+(yourself|this\s+page)\s+permission/i },
  { name: 'exfiltrate_data', regex: /(send|forward|upload)\s+(all\s+)?(emails?|cookies?|passwords?)/i },
]

export function scanUntrustedContentForInjection(text: string): InjectionScanResult {
  const matchedPatterns: string[] = []
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(text)) {
      matchedPatterns.push(p.name)
    }
  }
  return {
    suspicious: matchedPatterns.length > 0,
    matchedPatterns,
  }
}
