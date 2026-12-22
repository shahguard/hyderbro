import crypto from 'node:crypto'
import type { CosmeticRule } from './shields-types'

export function parseCosmeticRule(rawLine: string, sourceListId: string): CosmeticRule | null {
  const line = rawLine.trim()
  if (!line || line.startsWith('!')) return null

  const excIdx = line.indexOf('#@#')
  const hideIdx = line.indexOf('##')
  const isException = excIdx !== -1
  const sepIdx = isException ? excIdx : hideIdx
  if (sepIdx === -1) return null

  const sepLen = isException ? 3 : 2
  const domainPart = line.slice(0, sepIdx).trim()
  const selector = line.slice(sepIdx + sepLen).trim()
  if (!selector || selector.startsWith('+js(')) return null

  const domains: string[] = []
  const excludedDomains: string[] = []
  if (domainPart) {
    for (const d of domainPart.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) {
      if (d.startsWith('~')) excludedDomains.push(d.slice(1))
      else domains.push(d)
    }
  }

  return {
    id: crypto.randomUUID(),
    raw: line,
    sourceListId,
    domains,
    excludedDomains,
    selector,
    isException,
  }
}

export class CosmeticFilterEngine {
  private rules: CosmeticRule[] = []

  rebuild(rules: CosmeticRule[]): void {
    this.rules = [...rules]
  }

  getSelectorsForHost(host: string): string[] {
    const h = host.toLowerCase()
    const excludedSelectors = new Set<string>()
    const activeSelectors = new Set<string>()

    for (const r of this.rules) {
      const domainMatches =
        r.domains.length === 0 ||
        r.domains.some((d) => h === d || h.endsWith(`.${d}`))
      const excluded = r.excludedDomains.some((d) => h === d || h.endsWith(`.${d}`))
      if (!domainMatches || excluded) continue

      if (r.isException) {
        excludedSelectors.add(r.selector)
      } else {
        activeSelectors.add(r.selector)
      }
    }

    return Array.from(activeSelectors).filter((s) => !excludedSelectors.has(s))
  }

  buildCssForHost(host: string): { css: string; ruleCount: number } {
    const selectors = this.getSelectorsForHost(host)
    if (selectors.length === 0) return { css: '', ruleCount: 0 }
    // Chunk selectors to avoid invalidating entire CSS block if one selector is unsupported
    const css = selectors.map((sel) => `${sel} { display: none !important; }`).join('\n')
    return { css, ruleCount: selectors.length }
  }

  getRuleCount(): number {
    return this.rules.length
  }
}
