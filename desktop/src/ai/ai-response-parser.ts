export interface ParsedStructuredAction {
  type: 'click' | 'type' | 'select' | 'scroll' | 'navigate' | 'wait'
  target?: string
  value?: string
  url?: string
  reason?: string
}

const ALLOWED_ACTION_TYPES = new Set(['click', 'type', 'select', 'scroll', 'navigate', 'wait'])

export class AIResponseParser {
  parseText(raw: string): string {
    return raw.trim()
  }

  /**
   * Parses structured action arrays from AI output and rejects arbitrary JS or unknown action types.
   */
  parseActionPlan(raw: string): { ok: boolean; actions: ParsedStructuredAction[]; error?: string } {
    const match = /\[[\s\S]*\]|\{[\s\S]*\}/.exec(raw.trim())
    if (!match) {
      return { ok: false, actions: [], error: 'No JSON action payload found in response.' }
    }

    try {
      const parsed = JSON.parse(match[0]) as unknown
      const arr = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { actions?: unknown[] }).actions))
          ? (parsed as { actions: unknown[] }).actions
          : null

      if (!arr) {
        return { ok: false, actions: [], error: 'Response JSON did not contain an actions array.' }
      }

      const actions: ParsedStructuredAction[] = []
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue
        const obj = item as Record<string, unknown>
        const type = String(obj.type ?? '').toLowerCase()
        if (!ALLOWED_ACTION_TYPES.has(type)) {
          return { ok: false, actions: [], error: `Rejected unsupported action type: ${type}` }
        }
        actions.push({
          type: type as ParsedStructuredAction['type'],
          target: typeof obj.target === 'string' ? obj.target : undefined,
          value: typeof obj.value === 'string' ? obj.value : undefined,
          url: typeof obj.url === 'string' ? obj.url : undefined,
          reason: typeof obj.reason === 'string' ? obj.reason : undefined,
        })
      }

      return { ok: true, actions }
    } catch (err) {
      return {
        ok: false,
        actions: [],
        error: `Invalid JSON in AI response: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }
}
