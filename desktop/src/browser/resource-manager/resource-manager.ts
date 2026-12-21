import os from 'node:os'

export type ResourceMode = 'balanced' | 'performance' | 'low-memory'

export interface ResourcePolicy {
  mode: ResourceMode
  maxActiveTabs: number
  idleSuspendMs: number
  observationCacheMaxEntries: number
  observationCacheMaxBytes: number
  autoSuspendUnderLowFreeMemBytes: number
}

export interface TabLifecycleInfo {
  id: string
  url: string
  isActive: boolean
  suspended: boolean
  lastActiveAt: number
  hasActiveDownload: boolean
  isPlayingMedia: boolean
  hasActiveUpload: boolean
  hasApprovedWorkflow: boolean
}

export interface ResourceMetrics {
  mode: ResourceMode
  timestamp: string
  rssBytes: number
  heapUsedBytes: number
  heapTotalBytes: number
  systemFreeBytes: number
  systemTotalBytes: number
  cpuPercentEstimate: number
  totalTabs: number
  activeTabs: number
  suspendedTabs: number
  observationCacheEntries: number
  observationCacheBytes: number
}

const POLICIES: Record<ResourceMode, ResourcePolicy> = {
  performance: {
    mode: 'performance',
    maxActiveTabs: 12,
    idleSuspendMs: 20 * 60 * 1000,
    observationCacheMaxEntries: 48,
    observationCacheMaxBytes: 24 * 1024 * 1024,
    autoSuspendUnderLowFreeMemBytes: 512 * 1024 * 1024,
  },
  balanced: {
    mode: 'balanced',
    maxActiveTabs: 6,
    idleSuspendMs: 8 * 60 * 1000,
    observationCacheMaxEntries: 24,
    observationCacheMaxBytes: 12 * 1024 * 1024,
    autoSuspendUnderLowFreeMemBytes: 1024 * 1024 * 1024,
  },
  'low-memory': {
    mode: 'low-memory',
    maxActiveTabs: 3,
    idleSuspendMs: 2 * 60 * 1000,
    observationCacheMaxEntries: 10,
    observationCacheMaxBytes: 4 * 1024 * 1024,
    autoSuspendUnderLowFreeMemBytes: 1536 * 1024 * 1024,
  },
}

export class ResourceManager {
  private mode: ResourceMode
  private lastCpuUsage = process.cpuUsage()
  private lastCpuSampleTime = Date.now()

  constructor(initialMode?: ResourceMode) {
    if (initialMode) {
      this.mode = initialMode
    } else {
      // Default to low-memory on <= 8 GiB hosts
      this.mode = os.totalmem() <= 8.5 * 1024 * 1024 * 1024 ? 'low-memory' : 'balanced'
    }
  }

  getMode(): ResourceMode {
    return this.mode
  }

  setMode(mode: ResourceMode): ResourcePolicy {
    this.mode = mode
    return this.getPolicy()
  }

  getPolicy(): ResourcePolicy {
    return { ...POLICIES[this.mode] }
  }

  isTabProtected(tab: TabLifecycleInfo): boolean {
    return (
      tab.isActive ||
      tab.hasActiveDownload ||
      tab.isPlayingMedia ||
      tab.hasActiveUpload ||
      tab.hasApprovedWorkflow
    )
  }

  selectTabsToSuspend(tabs: TabLifecycleInfo[], now = Date.now(), systemFreeBytes = os.freemem()): string[] {
    const policy = POLICIES[this.mode]
    const liveTabs = tabs.filter((t) => !t.suspended)
    const underMemoryPressure = systemFreeBytes < policy.autoSuspendUnderLowFreeMemBytes

    const candidates = liveTabs
      .filter((t) => !this.isTabProtected(t))
      .sort((a, b) => a.lastActiveAt - b.lastActiveAt)

    const toSuspend: string[] = []
    let remainingLive = liveTabs.length

    for (const tab of candidates) {
      const idleDuration = now - tab.lastActiveAt
      const exceedsIdle = idleDuration >= policy.idleSuspendMs
      const exceedsTabCap = remainingLive > policy.maxActiveTabs
      const pressureEvict = underMemoryPressure && idleDuration >= Math.min(policy.idleSuspendMs, 30_000)

      if (exceedsIdle || exceedsTabCap || pressureEvict) {
        toSuspend.push(tab.id)
        remainingLive--
      }
    }

    return toSuspend
  }

  findDuplicateTabs(tabs: TabLifecycleInfo[]): Array<{ url: string; tabIds: string[] }> {
    const byUrl = new Map<string, string[]>()
    for (const t of tabs) {
      const norm = t.url.replace(/#.*$/, '')
      const list = byUrl.get(norm) ?? []
      list.push(t.id)
      byUrl.set(norm, list)
    }
    return Array.from(byUrl.entries())
      .filter(([, ids]) => ids.length > 1)
      .map(([url, tabIds]) => ({ url, tabIds }))
  }

  sampleMetrics(
    tabs: TabLifecycleInfo[],
    cacheStats: { entries: number; totalBytes: number },
  ): ResourceMetrics {
    const mem = process.memoryUsage()
    const now = Date.now()
    const elapsedMs = Math.max(1, now - this.lastCpuSampleTime)
    const cpuDelta = process.cpuUsage(this.lastCpuUsage)
    this.lastCpuUsage = process.cpuUsage()
    this.lastCpuSampleTime = now

    const cpuTimeMs = (cpuDelta.user + cpuDelta.system) / 1000
    const cpuCores = Math.max(1, os.cpus().length)
    const cpuPercentEstimate = Number(
      Math.min(100, (cpuTimeMs / (elapsedMs * cpuCores)) * 100).toFixed(2),
    )

    const suspendedTabs = tabs.filter((t) => t.suspended).length

    return {
      mode: this.mode,
      timestamp: new Date().toISOString(),
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
      systemFreeBytes: os.freemem(),
      systemTotalBytes: os.totalmem(),
      cpuPercentEstimate,
      totalTabs: tabs.length,
      activeTabs: tabs.length - suspendedTabs,
      suspendedTabs,
      observationCacheEntries: cacheStats.entries,
      observationCacheBytes: cacheStats.totalBytes,
    }
  }
}
