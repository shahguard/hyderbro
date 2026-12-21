import { describe, expect, it } from 'vitest'
import { NetworkObserver, scrubNetworkHeaders, scrubNetworkUrl } from '../../src/browser/network/network-observer'

describe('Phase 11 — NetworkObserver & Credential Scrubbing', () => {
  it('scrubs authorization headers, cookies, and token query params', () => {
    const cleanUrl = scrubNetworkUrl('https://api.example.com/v1/data?access_token=secret123&page=2')
    expect(cleanUrl).toBe('https://api.example.com/v1/data?access_token=[REDACTED]&page=2')

    const cleanHeaders = scrubNetworkHeaders({
      Authorization: 'Bearer super-secret',
      Cookie: 'session=abc',
      'Content-Type': 'application/json',
    })
    expect(cleanHeaders.Authorization).toBe('[REDACTED]')
    expect(cleanHeaders.Cookie).toBe('[REDACTED]')
    expect(cleanHeaders['Content-Type']).toBe('application/json')
  })

  it('tracks failed, slow, cached, and tracker requests within bounded capacity', () => {
    const net = new NetworkObserver(50)
    net.recordEvent({ id: '1', url: 'https://example.com', method: 'GET', resourceType: 'document', statusCode: 200, durationMs: 120, fromCache: false })
    net.recordEvent({ id: '2', url: 'https://www.google-analytics.com/collect', method: 'POST', resourceType: 'xhr', statusCode: 204, durationMs: 40 })
    net.recordEvent({ id: '3', url: 'https://example.com/slow.js', method: 'GET', resourceType: 'script', statusCode: 200, durationMs: 1500, fromCache: true })
    net.recordEvent({ id: '4', url: 'https://example.com/fail', method: 'GET', resourceType: 'xhr', statusCode: 500, failed: true, durationMs: 200 })

    const sum = net.getSummary(1000)
    expect(sum.totalRequests).toBe(4)
    expect(sum.failedRequests).toBe(1)
    expect(sum.slowRequests).toBe(1)
    expect(sum.cachedRequests).toBe(1)
    expect(sum.blockedTrackers).toBe(1)
  })
})
