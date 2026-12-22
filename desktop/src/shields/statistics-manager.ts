import type { FilterCategory, SiteShieldsStats } from './shields-types'

export class ShieldsStatisticsManager {
  private readonly bySite = new Map<string, SiteShieldsStats>()
  private totalBlocked = 0

  private ensureSite(host: string): SiteShieldsStats {
    const norm = host.toLowerCase() || 'unknown'
    let entry = this.bySite.get(norm)
    if (!entry) {
      entry = {
        host: norm,
        totalBlocked: 0,
        adsBlocked: 0,
        trackersBlocked: 0,
        malwareBlocked: 0,
        annoyancesBlocked: 0,
        cosmeticRulesApplied: 0,
      }
      this.bySite.set(norm, entry)
    }
    return entry
  }

  recordBlocked(siteHost: string, category: FilterCategory): void {
    const s = this.ensureSite(siteHost)
    s.totalBlocked++
    this.totalBlocked++
    if (category === 'ads') s.adsBlocked++
    else if (category === 'trackers') s.trackersBlocked++
    else if (category === 'malware') s.malwareBlocked++
    else if (category === 'annoyances') s.annoyancesBlocked++
  }

  recordCosmeticApplied(siteHost: string, count: number): void {
    if (count <= 0) return
    const s = this.ensureSite(siteHost)
    s.cosmeticRulesApplied += count
  }

  getSiteStats(siteHost: string): SiteShieldsStats {
    return { ...this.ensureSite(siteHost) }
  }

  getTotalBlocked(): number {
    return this.totalBlocked
  }

  resetSite(siteHost: string): void {
    this.bySite.delete(siteHost.toLowerCase())
  }
}
