import crypto from 'node:crypto'

export interface CustomFilterRuleEntry {
  id: string
  raw: string
  enabled: boolean
  createdAt: string
}

export class CustomRulesManager {
  private rules: CustomFilterRuleEntry[] = []

  list(): CustomFilterRuleEntry[] {
    return this.rules.map((r) => ({ ...r }))
  }

  addRule(raw: string): CustomFilterRuleEntry {
    const trimmed = raw.trim()
    if (!trimmed) throw new Error('Custom rule cannot be empty.')
    const entry: CustomFilterRuleEntry = {
      id: crypto.randomUUID(),
      raw: trimmed,
      enabled: true,
      createdAt: new Date().toISOString(),
    }
    this.rules.push(entry)
    return { ...entry }
  }

  setEnabled(id: string, enabled: boolean): CustomFilterRuleEntry {
    const r = this.rules.find((x) => x.id === id)
    if (!r) throw new Error(`Custom rule not found: ${id}`)
    r.enabled = enabled
    return { ...r }
  }

  removeRule(id: string): boolean {
    const before = this.rules.length
    this.rules = this.rules.filter((r) => r.id !== id)
    return this.rules.length !== before
  }

  importText(text: string): number {
    let added = 0
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim()
      if (!t || t.startsWith('!')) continue
      this.addRule(t)
      added++
    }
    return added
  }

  exportText(): string {
    return this.rules.filter((r) => r.enabled).map((r) => r.raw).join('\n')
  }

  search(query: string): CustomFilterRuleEntry[] {
    const q = query.trim().toLowerCase()
    if (!q) return this.list()
    return this.rules.filter((r) => r.raw.toLowerCase().includes(q)).map((r) => ({ ...r }))
  }

  getActiveRawRules(): string[] {
    return this.rules.filter((r) => r.enabled).map((r) => r.raw)
  }
}
