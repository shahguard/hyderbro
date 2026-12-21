export type NetworkResourceType = 'document' | 'xhr' | 'script' | 'stylesheet' | 'image' | 'other'

export interface NetworkEventRecord {
  id: string
  url: string
  method: string
  resourceType: NetworkResourceType
  statusCode?: number
  durationMs?: number
  fromCache?: boolean
  failed?: boolean
  failureReason?: string
  blockedAsTracker?: boolean
  timestamp: string
}

const DEFAULT_TRACKER_HOSTS = [
  'doubleclick.net',
  'google-analytics.com',
  'googletagmanager.com',
  'facebook.net',
  'scorecardresearch.com',
]

const SENSITIVE_QUERY_PARAM = /([?&](?:token|key|api_key|apikey|auth|access_token|secret|password|sig)=)([^&]+)/gi

export function scrubNetworkUrl(rawUrl: string): string {
  return rawUrl.replace(SENSITIVE_QUERY_PARAM, '$1[REDACTED]')
}

export function scrubNetworkHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    if (/^(authorization|cookie|set-cookie|x-api-key|proxy-authorization)$/i.test(k)) {
      out[k] = '[REDACTED]'
    } else {
      out[k] = v
    }
  }
  return out
}

export class NetworkObserver {
  private readonly events: NetworkEventRecord[] = []
  private readonly trackerHosts = new Set<string>(DEFAULT_TRACKER_HOSTS)

  constructor(private readonly maxRecords = 300) {}

  isTrackerUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase()
      for (const tracker of this.trackerHosts) {
        if (host === tracker || host.endsWith(`.${tracker}`)) return true
      }
      return false
    } catch {
      return false
    }
  }

  recordEvent(input: Omit<NetworkEventRecord, 'timestamp'>): NetworkEventRecord {
    const rec: NetworkEventRecord = {
      ...input,
      url: scrubNetworkUrl(input.url),
      blockedAsTracker: input.blockedAsTracker ?? this.isTrackerUrl(input.url),
      timestamp: new Date().toISOString(),
    }
    this.events.push(rec)
    if (this.events.length > this.maxRecords) {
      this.events.shift()
    }
    return rec
  }

  getSummary(slowThresholdMs = 1000): {
    totalRequests: number
    failedRequests: number
    slowRequests: number
    cachedRequests: number
    blockedTrackers: number
  } {
    let failedRequests = 0
    let slowRequests = 0
    let cachedRequests = 0
    let blockedTrackers = 0

    for (const ev of this.events) {
      if (ev.failed || (ev.statusCode !== undefined && ev.statusCode >= 400)) failedRequests++
      if ((ev.durationMs ?? 0) >= slowThresholdMs) slowRequests++
      if (ev.fromCache) cachedRequests++
      if (ev.blockedAsTracker) blockedTrackers++
    }

    return {
      totalRequests: this.events.length,
      failedRequests,
      slowRequests,
      cachedRequests,
      blockedTrackers,
    }
  }

  listEvents(limit = 100): NetworkEventRecord[] {
    return this.events.slice(-limit).reverse()
  }

  clear(): void {
    this.events.length = 0
  }
}
