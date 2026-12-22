import crypto from 'node:crypto'
import { scrubNetworkUrl } from '../browser/network/network-observer'
import type { RequestInspectionEntry, ResourceKind } from './shields-types'

export class ShieldsRequestInspector {
  private readonly entries: RequestInspectionEntry[] = []

  constructor(private readonly maxEntries = 250) {}

  record(input: {
    siteHost: string
    requestUrl: string
    requestDomain: string
    resourceType: ResourceKind
    isThirdParty: boolean
    decision: 'allow' | 'block'
    matchedRule: string | null
    source: string
  }): RequestInspectionEntry {
    const rec: RequestInspectionEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      siteHost: input.siteHost,
      requestUrl: scrubNetworkUrl(input.requestUrl),
      requestDomain: input.requestDomain,
      resourceType: input.resourceType,
      isThirdParty: input.isThirdParty,
      decision: input.decision,
      matchedRule: input.matchedRule,
      source: input.source,
    }
    this.entries.push(rec)
    if (this.entries.length > this.maxEntries) {
      this.entries.shift()
    }
    return rec
  }

  list(siteHost?: string, limit = 100): RequestInspectionEntry[] {
    const filtered = siteHost
      ? this.entries.filter((e) => e.siteHost.toLowerCase() === siteHost.toLowerCase())
      : this.entries
    return filtered.slice(-limit).reverse().map((e) => ({ ...e }))
  }

  clear(): void {
    this.entries.length = 0
  }
}
