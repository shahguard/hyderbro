import { performance } from 'node:perf_hooks'
import { CosmeticFilterEngine, parseCosmeticRule } from './cosmetic-filter'
import type { CustomRulesManager } from './custom-rules'
import type { FilterListManager } from './filter-list-manager'
import { compileNetworkRule, NetworkFilterEngine } from './network-filter'
import type { ProtectionPolicy } from './protection-policy'
import {
  loadNativeAdblockAddon,
  type NativeAdblockAddon,
  type NativeEngineStats,
} from './rust-adblock-bridge'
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
  redirectUrl: string | null
  source: string
  latencyMs: number
}

export interface CosmeticInjectionPayload {
  css: string
  ruleCount: number
  injectedScript: string
  exceptions: string[]
}

const MAX_COSMETIC_CACHE_ENTRIES = 200

export class FilteringEngine {
  private readonly networkFilter = new NetworkFilterEngine()
  private readonly cosmeticFilter = new CosmeticFilterEngine()
  private readonly cosmeticCache = new Map<string, CosmeticInjectionPayload>()
  private readonly rustAddon: NativeAdblockAddon | null
  private rustEngineId: number | null = null
  private rustRuleCount = 0
  private rustCompileMs = 0
  private compiledAt = 0

  constructor(
    private readonly listManager: FilterListManager,
    private readonly customRules: CustomRulesManager,
    private readonly policy: ProtectionPolicy,
    private readonly sitePermissions: SitePermissionsManager,
  ) {
    this.rustAddon = loadNativeAdblockAddon()
    if (this.rustAddon) {
      this.rustEngineId = this.rustAddon.createEngine()
    }
    this.recompile()
  }

  isRustActive(): boolean {
    return this.rustAddon !== null && this.rustEngineId !== null
  }

  getRustStats(): NativeEngineStats | null {
    if (!this.rustAddon || this.rustEngineId === null) return null
    try {
      return this.rustAddon.getEngineStats(this.rustEngineId)
    } catch {
      return null
    }
  }

  dispose(): void {
    if (this.rustAddon && this.rustEngineId !== null) {
      try {
        this.rustAddon.disposeEngine(this.rustEngineId)
      } catch {}
      this.rustEngineId = null
    }
    this.cosmeticCache.clear()
  }

  recompile(): {
    networkRules: number
    cosmeticRules: number
    compileMs: number
    rustRuleCount: number
  } {
    const t0 = performance.now()
    const netRules: CompiledNetworkRule[] = []
    const cosRules: CosmeticRule[] = []
    const rawLists: string[] = []
    const level = this.policy.getLevel()

    for (const list of this.listManager.listAll()) {
      const enabledForMode =
        level === 'strict'
          ? list.enabled || list.category === 'annoyances'
          : list.enabled
      if (!enabledForMode) continue

      if (list.rawRules.trim()) {
        rawLists.push(list.rawRules)
      }

      if (!this.isRustActive()) {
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
    }

    const customRaw = this.customRules.getActiveRawRules()
    if (customRaw.length > 0) {
      rawLists.push(customRaw.join('\n'))
    }

    if (this.rustAddon && this.rustEngineId !== null) {
      const res = this.rustAddon.loadFilterLists(this.rustEngineId, rawLists)
      if (res.success) {
        this.rustRuleCount = res.ruleCount
        this.rustCompileMs = res.compileMs
      }
    } else {
      for (const raw of customRaw) {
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
    }

    this.cosmeticCache.clear()
    this.compiledAt = Date.now()
    return {
      networkRules: this.isRustActive()
        ? this.rustRuleCount
        : this.networkFilter.getRuleCount(),
      cosmeticRules: this.isRustActive()
        ? this.rustRuleCount
        : this.cosmeticFilter.getRuleCount(),
      compileMs: Number(
        (this.isRustActive()
          ? this.rustCompileMs
          : performance.now() - t0
        ).toFixed(3),
      ),
      rustRuleCount: this.rustRuleCount,
    }
  }

  evaluateRequest(input: {
    siteHost: string
    sourceUrl?: string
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
        redirectUrl: null,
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
        redirectUrl: null,
        source: 'dynamic-firewall',
        latencyMs: Number((performance.now() - t0).toFixed(4)),
      }
    }
    if (dynAction === 'allow') {
      return {
        decision: 'allow',
        category: 'custom',
        matchedRule: `dynamic-allow:${input.siteHost}->${input.requestHost}`,
        redirectUrl: null,
        source: 'dynamic-firewall',
        latencyMs: Number((performance.now() - t0).toFixed(4)),
      }
    }

    // 2. Native Brave adblock-rust engine
    if (this.rustAddon && this.rustEngineId !== null) {
      const sourceUrl =
        input.sourceUrl ||
        (input.siteHost ? `https://${input.siteHost}/` : input.requestUrl)
      const res = this.rustAddon.checkRequest(this.rustEngineId, {
        url: input.requestUrl,
        sourceUrl,
        resourceType: input.resourceType,
      })

      const matched = Boolean(res.matched)
      return {
        decision: matched ? 'block' : 'allow',
        category: inferCategoryFromRule(res.filter, input.requestUrl),
        matchedRule: res.filter ?? res.exception ?? null,
        redirectUrl: res.redirect ?? null,
        source: matched
          ? 'adblock-rust'
          : res.exception
            ? 'adblock-rust-exception'
            : 'none',
        latencyMs: Number((performance.now() - t0).toFixed(4)),
      }
    }

    // 3. TypeScript fallback if native binary is absent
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
      redirectUrl: null,
      source: staticRes.rule?.sourceListId ?? 'none',
      latencyMs: Number((performance.now() - t0).toFixed(4)),
    }
  }

  buildCosmeticCss(
    siteHost: string,
    pageUrl?: string,
  ): CosmeticInjectionPayload {
    if (this.policy.isSiteAllowed(siteHost)) {
      return { css: '', ruleCount: 0, injectedScript: '', exceptions: [] }
    }

    const cacheKey = pageUrl || siteHost
    const cached = this.cosmeticCache.get(cacheKey)
    if (cached) {
      return cached
    }

    let payload: CosmeticInjectionPayload
    if (this.rustAddon && this.rustEngineId !== null) {
      const targetUrl = pageUrl || `https://${siteHost}/`
      const cos = this.rustAddon.getCosmeticResources(
        this.rustEngineId,
        targetUrl,
      )
      const selectors = cos.hideSelectors.filter(
        (s) => s && !cos.exceptions.includes(s),
      )
      const css =
        selectors.length > 0
          ? `${selectors.join(', ')} { display: none !important; }`
          : ''
      payload = {
        css,
        ruleCount: selectors.length,
        injectedScript: cos.injectedScript || '',
        exceptions: cos.exceptions,
      }
    } else {
      const fallback = this.cosmeticFilter.buildCssForHost(siteHost)
      payload = {
        css: fallback.css,
        ruleCount: fallback.ruleCount,
        injectedScript: '',
        exceptions: [],
      }
    }

    if (this.cosmeticCache.size >= MAX_COSMETIC_CACHE_ENTRIES) {
      const oldestKey = this.cosmeticCache.keys().next().value
      if (oldestKey !== undefined) {
        this.cosmeticCache.delete(oldestKey)
      }
    }
    this.cosmeticCache.set(cacheKey, payload)
    return payload
  }

  getRuleCounts(): {
    networkRules: number
    cosmeticRules: number
    compiledAt: number
    rustActive: boolean
  } {
    return {
      networkRules: this.isRustActive()
        ? this.rustRuleCount
        : this.networkFilter.getRuleCount(),
      cosmeticRules: this.isRustActive()
        ? this.rustRuleCount
        : this.cosmeticFilter.getRuleCount(),
      compiledAt: this.compiledAt,
      rustActive: this.isRustActive(),
    }
  }
}

function inferCategoryFromRule(
  rule: string | null | undefined,
  requestUrl: string,
): FilterCategory {
  const text = `${rule ?? ''} ${requestUrl}`.toLowerCase()
  if (
    text.includes('analytics') ||
    text.includes('track') ||
    text.includes('pixel') ||
    text.includes('beacon') ||
    text.includes('telemetry')
  ) {
    return 'trackers'
  }
  if (text.includes('malware') || text.includes('phish')) {
    return 'malware'
  }
  if (text.includes('cookie') || text.includes('consent')) {
    return 'annoyances'
  }
  return 'ads'
}

export function isThirdPartyRequest(
  siteHost: string,
  requestHost: string,
): boolean {
  const s = siteHost.toLowerCase()
  const r = requestHost.toLowerCase()
  if (!s || !r) return false
  if (s === r) return false
  const sRoot = s.split('.').slice(-2).join('.')
  const rRoot = r.split('.').slice(-2).join('.')
  return sRoot !== rRoot
}
