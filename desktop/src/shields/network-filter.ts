import crypto from 'node:crypto'
import type { CompiledNetworkRule, FilterCategory, ResourceKind } from './shields-types'

function parseOptions(optStr: string): {
  thirdPartyOnly: boolean
  resourceTypes?: ResourceKind[]
} {
  const parts = optStr.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean)
  let thirdPartyOnly = false
  const types: ResourceKind[] = []

  for (const p of parts) {
    if (p === 'third-party' || p === '3p') thirdPartyOnly = true
    else if (p === 'script') types.push('script')
    else if (p === 'image') types.push('image')
    else if (p === 'stylesheet') types.push('stylesheet')
    else if (p === 'xmlhttprequest' || p === 'xhr') types.push('xhr')
    else if (p === 'subdocument') types.push('subdocument')
  }

  return {
    thirdPartyOnly,
    resourceTypes: types.length > 0 ? types : undefined,
  }
}

export function compileNetworkRule(
  rawLine: string,
  sourceListId: string,
  category: FilterCategory,
): CompiledNetworkRule | null {
  const line = rawLine.trim()
  if (!line || line.startsWith('!') || line.startsWith('[')) return null
  // Cosmetic & scriptlet rules are handled by CosmeticFilter / ScriptletManager
  if (line.includes('##') || line.includes('#@#') || line.includes('#%#')) return null

  const isException = line.startsWith('@@')
  let body = isException ? line.slice(2) : line
  let thirdPartyOnly = false
  let resourceTypes: ResourceKind[] | undefined

  const dollarIdx = body.lastIndexOf('$')
  if (dollarIdx !== -1) {
    const optStr = body.slice(dollarIdx + 1)
    body = body.slice(0, dollarIdx)
    const parsed = parseOptions(optStr)
    thirdPartyOnly = parsed.thirdPartyOnly
    resourceTypes = parsed.resourceTypes
  }

  if (!body) return null

  // Domain anchor rule: ||example.com^ or ||example.com
  const domainMatch = /^\|\|([a-z0-9.-]+)\^?$/i.exec(body)
  if (domainMatch) {
    return {
      id: crypto.randomUUID(),
      raw: line,
      sourceListId,
      category,
      isException,
      domain: domainMatch[1].toLowerCase(),
      thirdPartyOnly,
      resourceTypes,
    }
  }

  // Substring pattern rule
  return {
    id: crypto.randomUUID(),
    raw: line,
    sourceListId,
    category,
    isException,
    pattern: body.replace(/^\|\|/, '').replace(/\^/g, '').toLowerCase(),
    thirdPartyOnly,
    resourceTypes,
  }
}

export class NetworkFilterEngine {
  private blockDomains = new Map<string, CompiledNetworkRule>()
  private allowDomains = new Map<string, CompiledNetworkRule>()
  private blockPatterns: CompiledNetworkRule[] = []
  private allowPatterns: CompiledNetworkRule[] = []

  rebuild(rules: CompiledNetworkRule[]): void {
    this.blockDomains.clear()
    this.allowDomains.clear()
    this.blockPatterns = []
    this.allowPatterns = []

    for (const r of rules) {
      if (r.domain) {
        if (r.isException) this.allowDomains.set(r.domain, r)
        else if (!this.blockDomains.has(r.domain)) this.blockDomains.set(r.domain, r)
      } else if (r.pattern) {
        if (r.isException) this.allowPatterns.push(r)
        else this.blockPatterns.push(r)
      }
    }
  }

  match(
    requestUrl: string,
    requestHost: string,
    resourceType: ResourceKind,
    isThirdParty: boolean,
  ): { decision: 'allow' | 'block'; rule: CompiledNetworkRule | null } {
    const host = requestHost.toLowerCase()
    const urlLower = requestUrl.toLowerCase()

    // Never block essential top-level document navigation via static network rules
    if (resourceType === 'document') {
      return { decision: 'allow', rule: null }
    }

    // 1. Check domain exceptions first
    const allowDom = this.findMatchingDomainRule(host, this.allowDomains, resourceType, isThirdParty)
    if (allowDom) return { decision: 'allow', rule: allowDom }

    for (const r of this.allowPatterns) {
      if (this.matchesRuleOptions(r, resourceType, isThirdParty) && r.pattern && urlLower.includes(r.pattern)) {
        return { decision: 'allow', rule: r }
      }
    }

    // 2. Check domain block rules (walk domain labels for O(labels) lookup)
    const blockDom = this.findMatchingDomainRule(host, this.blockDomains, resourceType, isThirdParty)
    if (blockDom) return { decision: 'block', rule: blockDom }

    // 3. Check pattern block rules
    for (const r of this.blockPatterns) {
      if (this.matchesRuleOptions(r, resourceType, isThirdParty) && r.pattern && urlLower.includes(r.pattern)) {
        return { decision: 'block', rule: r }
      }
    }

    return { decision: 'allow', rule: null }
  }

  private findMatchingDomainRule(
    host: string,
    map: Map<string, CompiledNetworkRule>,
    resourceType: ResourceKind,
    isThirdParty: boolean,
  ): CompiledNetworkRule | null {
    const parts = host.split('.')
    for (let i = 0; i < parts.length - 1; i++) {
      const candidate = parts.slice(i).join('.')
      const rule = map.get(candidate)
      if (rule && this.matchesRuleOptions(rule, resourceType, isThirdParty)) {
        return rule
      }
    }
    return null
  }

  private matchesRuleOptions(
    rule: CompiledNetworkRule,
    resourceType: ResourceKind,
    isThirdParty: boolean,
  ): boolean {
    if (rule.thirdPartyOnly && !isThirdParty) return false
    if (rule.resourceTypes && !rule.resourceTypes.includes(resourceType)) return false
    return true
  }

  getRuleCount(): number {
    return (
      this.blockDomains.size +
      this.allowDomains.size +
      this.blockPatterns.length +
      this.allowPatterns.length
    )
  }
}
