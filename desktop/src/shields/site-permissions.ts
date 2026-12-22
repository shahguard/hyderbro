import crypto from 'node:crypto'
import type { DynamicFirewallRule, DynamicRuleAction, ResourceKind } from './shields-types'

export class SitePermissionsManager {
  private rules: DynamicFirewallRule[] = []

  addRule(input: {
    originHost: string
    destinationHost: string
    resourceType?: ResourceKind | '*'
    action: DynamicRuleAction
    temporary?: boolean
  }): DynamicFirewallRule {
    const origin = input.originHost.toLowerCase().trim() || '*'
    const dest = input.destinationHost.toLowerCase().trim() || '*'
    const rType = input.resourceType ?? '*'

    // Replace existing rule for same tuple
    this.rules = this.rules.filter(
      (r) => !(r.originHost === origin && r.destinationHost === dest && r.resourceType === rType),
    )

    const rule: DynamicFirewallRule = {
      id: crypto.randomUUID(),
      originHost: origin,
      destinationHost: dest,
      resourceType: rType,
      action: input.action,
      temporary: input.temporary,
    }
    this.rules.push(rule)
    return { ...rule }
  }

  removeRule(id: string): boolean {
    const before = this.rules.length
    this.rules = this.rules.filter((r) => r.id !== id)
    return this.rules.length !== before
  }

  clearTemporary(): void {
    this.rules = this.rules.filter((r) => !r.temporary)
  }

  listRules(originHost?: string): DynamicFirewallRule[] {
    if (!originHost) return this.rules.map((r) => ({ ...r }))
    const norm = originHost.toLowerCase()
    return this.rules
      .filter((r) => r.originHost === '*' || r.originHost === norm)
      .map((r) => ({ ...r }))
  }

  evaluate(
    originHost: string,
    destinationHost: string,
    resourceType: ResourceKind,
  ): DynamicRuleAction | null {
    const o = originHost.toLowerCase()
    const d = destinationHost.toLowerCase()

    // Most specific match wins: exact origin + exact dest + exact type
    const scored = this.rules
      .filter((r) => {
        const oMatch = r.originHost === '*' || o === r.originHost || o.endsWith(`.${r.originHost}`)
        const dMatch = r.destinationHost === '*' || d === r.destinationHost || d.endsWith(`.${r.destinationHost}`)
        const tMatch = r.resourceType === '*' || r.resourceType === resourceType
        return oMatch && dMatch && tMatch
      })
      .map((r) => ({
        rule: r,
        score:
          (r.originHost !== '*' ? 4 : 0) +
          (r.destinationHost !== '*' ? 2 : 0) +
          (r.resourceType !== '*' ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score)

    return scored[0]?.rule.action ?? null
  }
}
