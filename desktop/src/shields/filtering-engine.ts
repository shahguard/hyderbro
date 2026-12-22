import { performance } from 'node:perf_hooks'
import { CosmeticFilterEngine, parseCosmeticRule } from './cosmetic-filter'
import type { CustomRulesManager } from './custom-rules'
import type { FilterListManager } from './filter-list-manager'
import { compileNetworkRule, NetworkFilterEngine } from './network-filter'
import type { ProtectionPolicy } from './protection-policy'
import type {
  CompiledNetworkRule,
  CosmeticRule,
  FilterCategory,
  ResourceKind,
} from './shields-types'
import type { SitePermissionsManager } from './site-permissions'

export interface FilteringDecision {
  decision: 'allow' | 'block'
  category: FilterCategory
  matchedRule: string | null
  source: string
  latencyMs: number
}

export class FilteringEngine {
  private readonly networkFilter = new NetworkFilterEngine()
  private readonly cosmeticFilter = new CosmeticFilterEngine()
  private compiledAt = 0

  constructor(
    private readonly listManager: FilterListManager,
    private readonly customRules: CustomRulesManager,
    private readonly policy: ProtectionPolicy,
    private readonly sitePermissions: SitePermissionsManager,
  ) {
    this.recompile()
  }

  recompile(): { networkRules: number; cosmeticRules: number; compileMs: number } {
    const t0 = performance.now()
    const netRules: CompiledNetworkRule[] = []
    const cosRules: CosmeticRule[] = []
    const level = this.policy.getLevel()

    for (const list of this.listManager.listAll()) {
      const enabledForMode =
        level === 'strict'
          ? list.enabled || list.category === 'annoyances'
          : list.enabled
      if (!enabledForMode) continue

      for (const line of list.rawRules.split(/\r?\n/)) {
        const net = compileNetworkRule(line, list.id, list.category)
        if (net) {
          netRules.push(net)
          continue
        }
        const cos = parseCosmeticRule(line, list.id)
        if (cos) cosRules.push(cos)
      }
    }

    for (const raw of this.customRules.getActiveRawRules()) {
      const net = compileNetworkRule(raw, 'custom-rules', 'custom')
      if (net) {
        netRules.push(net)
        continue
      }
      const cos = parseCosmeticRule(raw, 'custom-rules')
      if (cos) cosRules.push(cos)
    }

    this.networkFilter.rebuild(netRules)
    this.cosmeticFilter.rebuild(cosRules)
    this.compiledAt = Date.now()
    return {
      networkRules: this.networkFilter.getRuleCount(),
      cosmeticRules: this.cosmeticFilter.getRuleCount(),
      compileMs: Number((performance.now() - t0).toFixed(3)),
    }
  }

  evaluateRequest(input: {
    siteHost: string
    requestUrl: string
    requestHost: string
    resourceType: ResourceKind
  }): FilteringDecision {
    const t0 = performance.now()

    if (this.policy.isSiteAllowed(input.siteHost)) {
      return {
        decision: 'allow',
        category: 'custom',
        matchedRule: null,
        source: 'site-exception',
        latencyMs: Number((performance.now() - t0).toFixed(4)),
      }
    }

    // 1. Dynamic per-site firewall override (uBO-style)
    const dynAction = this.sitePermissions.evaluate(
      input.siteHost,
      input.requestHost,
      input.resourceType,
    )
    if (dynAction === 'block') {
      return {
        decision: 'block',
        category: 'custom',
        matchedRule: `dynamic:${input.siteHost}->${input.requestHost}`,
        source: 'dynamic-firewall',
        latencyMs: Number((performance.now() - t0).toFixed(4)),
      }
    }
    if (dynAction === 'allow') {
      return {
        decision: 'allow',
        category: 'custom',
        matchedRule: `dynamic-allow:${input.siteHost}->${input.requestHost}`,
        source: 'dynamic-firewall',
        latencyMs: Number((performance.now() - t0).toFixed(4)),
      }
    }

    // 2. Static compiled network rules
    const isThirdParty = isThirdPartyRequest(input.siteHost, input.requestHost)
    const staticRes = this.networkFilter.match(
      input.requestUrl,
      input.requestHost,
      input.resourceType,
      isThirdParty,
    )

    return {
      decision: staticRes.decision,
      category: staticRes.rule?.category ?? 'ads',
      matchedRule: staticRes.rule?.raw ?? null,
      source: staticRes.rule?.sourceListId ?? 'none',
      latencyMs: Number((performance.now() - t0).toFixed(4)),
    }
  }

  buildCosmeticCss(siteHost: string): { css: string; ruleCount: number } {
    if (this.policy.isSiteAllowed(siteHost)) {
      return { css: '', ruleCount: 0 }
    }
    return this.cosmeticFilter.buildCssForHost(siteHost)
  }

  getRuleCounts(): { networkRules: number; cosmeticRules: number; compiledAt: number } {
    return {
      networkRules: this.networkFilter.getRuleCount(),
      cosmeticRules: this.cosmeticFilter.getRuleCount(),
      compiledAt: this.compiledAt,
    }
  }
}

export function isThirdPartyRequest(siteHost: string, requestHost: string): boolean {
  const s = siteHost.toLowerCase()
  const r = requestHost.toLowerCase()
  if (!s || !r) return false
  if (s === r) return false
  const sRoot = s.split('.').slice(-2).join('.')
  const rRoot = r.split('.').slice(-2).join('.')
  return sRoot !== rRoot
}
