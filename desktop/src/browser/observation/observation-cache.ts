import type { PageObservation } from './types'

export interface CachedObservationEntry {
  tabId: string
  url: string
  fingerprint: string
  observation: PageObservation
  approxBytes: number
  cachedAt: number
}

export class ObservationCache {
  private readonly entries = new Map<string, CachedObservationEntry>()
  private totalBytes = 0

  constructor(
    private maxEntries = 24,
    private maxBytes = 12 * 1024 * 1024,
  ) {}

  setLimits(maxEntries: number, maxBytes: number): void {
    this.maxEntries = Math.max(1, maxEntries)
    this.maxBytes = Math.max(256 * 1024, maxBytes)
    this.evictIfNeeded()
  }

  get(tabId: string, url: string, fingerprint: string): PageObservation | null {
    const entry = this.entries.get(tabId)
    if (!entry) return null
    if (entry.url !== url || entry.fingerprint !== fingerprint) {
      return null
    }
    // Refresh LRU order
    this.entries.delete(tabId)
    this.entries.set(tabId, entry)
    return entry.observation
  }

  set(tabId: string, fingerprint: string, observation: PageObservation): void {
    const existing = this.entries.get(tabId)
    if (existing) {
      this.totalBytes -= existing.approxBytes
      this.entries.delete(tabId)
    }

    const approxBytes = estimateObservationBytes(observation)
    const entry: CachedObservationEntry = {
      tabId,
      url: observation.url,
      fingerprint,
      observation,
      approxBytes,
      cachedAt: Date.now(),
    }
    this.entries.set(tabId, entry)
    this.totalBytes += approxBytes
    this.evictIfNeeded()
  }

  invalidate(tabId: string): void {
    const existing = this.entries.get(tabId)
    if (!existing) return
    this.totalBytes -= existing.approxBytes
    this.entries.delete(tabId)
  }

  clear(): void {
    this.entries.clear()
    this.totalBytes = 0
  }

  getStats(): { entries: number; totalBytes: number; maxEntries: number; maxBytes: number } {
    return {
      entries: this.entries.size,
      totalBytes: this.totalBytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
    }
  }

  private evictIfNeeded(): void {
    while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value
      if (!oldestKey) break
      this.invalidate(oldestKey)
    }
  }
}

function estimateObservationBytes(obs: PageObservation): number {
  return (
    obs.visibleText.length * 2 +
    obs.interactiveElements.length * 240 +
    obs.accessibleElements.length * 160 +
    obs.forms.length * 400 +
    obs.tables.length * 512 +
    (obs.screenshotDataUrl ? obs.screenshotDataUrl.length : 0) +
    512
  )
}
