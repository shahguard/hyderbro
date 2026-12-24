import fs from 'node:fs'
import path from 'node:path'
import type { ResourceManager } from '../browser/resource-manager/resource-manager'
import type { AuditLogger } from '../security/audit/audit-log'
import { CustomRulesManager } from './custom-rules'
import { FilterListManager } from './filter-list-manager'
import { FilteringEngine, isThirdPartyRequest } from './filtering-engine'
import { ProtectionPolicy } from './protection-policy'
import { ShieldsRequestInspector } from './request-inspector'
import type { ProtectionLevel, ResourceKind } from './shields-types'
import { SitePermissionsManager } from './site-permissions'
import { ShieldsStatisticsManager } from './statistics-manager'

interface PersistedShieldsState {
  globalEnabled: boolean
  level: ProtectionLevel
  blockThirdPartyCookies: boolean
  exceptions: string[]
  customRules: string[]
  disabledListIds: string[]
}

export class ShieldsManager {
  readonly policy = new ProtectionPolicy()
  readonly sitePermissions = new SitePermissionsManager()
  readonly stats = new ShieldsStatisticsManager()
  readonly inspector = new ShieldsRequestInspector()
  readonly customRules = new CustomRulesManager()
  readonly listManager: FilterListManager
  readonly engine: FilteringEngine

  constructor(
    private readonly stateFilePath?: string,
    private readonly resourceManager?: ResourceManager,
    private readonly audit?: AuditLogger,
    fetchImpl?: typeof fetch,
  ) {
    this.listManager = new FilterListManager(fetchImpl)
    if (this.stateFilePath) {
      this.loadState()
    }
    this.engine = new FilteringEngine(
      this.listManager,
      this.customRules,
      this.policy,
      this.sitePermissions,
    )
  }

  evaluateNetworkRequest(input: {
    siteUrl: string
    requestUrl: string
    resourceType: ResourceKind
  }): { cancel: boolean; redirectURL?: string; matchedRule: string | null } {
    const siteHost = extractHost(input.siteUrl)
    const requestHost = extractHost(input.requestUrl)
    if (!requestHost || requestHost === 'localhost' || requestHost === '127.0.0.1') {
      return { cancel: false, matchedRule: null }
    }

    const res = this.engine.evaluateRequest({
      siteHost: siteHost || requestHost,
      sourceUrl: input.siteUrl,
      requestUrl: input.requestUrl,
      requestHost,
      resourceType: input.resourceType,
    })

    const isThirdParty = isThirdPartyRequest(siteHost || requestHost, requestHost)
    this.inspector.record({
      siteHost: siteHost || requestHost,
      requestUrl: input.requestUrl,
      requestDomain: requestHost,
      resourceType: input.resourceType,
      isThirdParty,
      decision: res.decision,
      matchedRule: res.matchedRule,
      source: res.source,
    })

    if (res.decision === 'block') {
      this.stats.recordBlocked(siteHost || requestHost, res.category)
      if (res.redirectUrl) {
        return {
          cancel: false,
          redirectURL: res.redirectUrl,
          matchedRule: res.matchedRule,
        }
      }
      return { cancel: true, matchedRule: res.matchedRule }
    }

    return { cancel: false, matchedRule: null }
  }

  getCosmeticCssForSite(siteUrl: string): { css: string; ruleCount: number } {
    const res = this.getCosmeticResourcesForPage(siteUrl)
    return { css: res.css, ruleCount: res.ruleCount }
  }

  getCosmeticResourcesForPage(siteUrl: string): {
    css: string
    ruleCount: number
    injectedScript: string
    exceptions: string[]
  } {
    const siteHost = extractHost(siteUrl)
    if (!siteHost) return { css: '', ruleCount: 0, injectedScript: '', exceptions: [] }
    const res = this.engine.buildCosmeticCss(siteHost, siteUrl)
    if (res.ruleCount > 0) {
      this.stats.recordCosmeticApplied(siteHost, res.ruleCount)
    }
    return res
  }

  dispose(): void {
    this.engine.dispose()
  }

  setGlobalEnabled(enabled: boolean): void {
    this.policy.setGlobalEnabled(enabled)
    this.saveState()
  }

  setLevel(level: ProtectionLevel): void {
    this.policy.setLevel(level)
    this.engine.recompile()
    this.saveState()
  }

  setSiteException(siteHost: string, allowed: boolean): void {
    this.policy.setSiteException(siteHost, allowed)
    this.saveState()
    this.audit?.record({
      actor: 'user',
      action: allowed ? 'shields.site_allowed' : 'shields.site_protected',
      target: siteHost,
      outcome: 'succeeded',
      severity: 'info',
    })
  }

  addCustomRule(raw: string) {
    const added = this.customRules.addRule(raw)
    this.engine.recompile()
    this.saveState()
    return added
  }

  removeCustomRule(id: string): boolean {
    const ok = this.customRules.removeRule(id)
    if (ok) {
      this.engine.recompile()
      this.saveState()
    }
    return ok
  }

  setListEnabled(id: string, enabled: boolean) {
    const updated = this.listManager.setEnabled(id, enabled)
    this.engine.recompile()
    this.saveState()
    return updated
  }

  getSiteSummary(siteUrl: string) {
    const host = extractHost(siteUrl) || 'unknown'
    return {
      host,
      globalEnabled: this.policy.isGlobalEnabled(),
      siteProtected: !this.policy.isSiteAllowed(host),
      level: this.policy.getLevel(),
      stats: this.stats.getSiteStats(host),
      ruleCounts: this.engine.getRuleCounts(),
      rustEngine: {
        active: this.engine.isRustActive(),
        crateVersion: '0.13.11',
        stats: this.engine.getRustStats(),
      },
      resourceMode: this.resourceManager?.getMode() ?? 'balanced',
    }
  }

  private loadState(): void {
    if (!this.stateFilePath || !fs.existsSync(this.stateFilePath)) return
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf8')) as Partial<PersistedShieldsState>
      if (typeof parsed.globalEnabled === 'boolean') this.policy.setGlobalEnabled(parsed.globalEnabled)
      if (parsed.level) this.policy.setLevel(parsed.level)
      if (typeof parsed.blockThirdPartyCookies === 'boolean') {
        this.policy.setBlockThirdPartyCookies(parsed.blockThirdPartyCookies)
      }
      if (Array.isArray(parsed.exceptions)) this.policy.loadExceptions(parsed.exceptions)
      if (Array.isArray(parsed.customRules)) {
        this.customRules.importText(parsed.customRules.join('\n'))
      }
      if (Array.isArray(parsed.disabledListIds)) {
        for (const id of parsed.disabledListIds) {
          try { this.listManager.setEnabled(id, false) } catch {}
        }
      }
    } catch {
      // Keep defaults
    }
  }

  private saveState(): void {
    if (!this.stateFilePath) return
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true })
      const state: PersistedShieldsState = {
        globalEnabled: this.policy.isGlobalEnabled(),
        level: this.policy.getLevel(),
        blockThirdPartyCookies: this.policy.shouldBlockThirdPartyCookies(),
        exceptions: this.policy.listExceptions(),
        customRules: this.customRules.getActiveRawRules(),
        disabledListIds: this.listManager.listAll().filter((l) => !l.enabled).map((l) => l.id),
      }
      fs.writeFileSync(this.stateFilePath, JSON.stringify(state, null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}
