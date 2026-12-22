import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { describe, expect, it, vi } from 'vitest'
import { ResourceManager } from '../../src/browser/resource-manager/resource-manager'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { ShieldsManager } from '../../src/shields/shields-manager'

describe('Phases 10-11 — GlassFlow Shields & Ad Blocking Engine', () => {
  it('blocks known ads & third-party trackers while preserving first-party document navigation', () => {
    const mgr = new ShieldsManager(undefined, new ResourceManager('low-memory'), new AuditLogger())

    // 1. Known ad domain blocked
    const adRes = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.example.com/article',
      requestUrl: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
      resourceType: 'script',
    })
    expect(adRes.cancel).toBe(true)

    // 2. Known third-party tracker blocked
    const trkRes = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.example.com/article',
      requestUrl: 'https://www.google-analytics.com/collect?access_token=secret123',
      resourceType: 'xhr',
    })
    expect(trkRes.cancel).toBe(true)

    // 3. First-party document navigation is never blocked by static rules
    const docRes = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.example.com/article',
      requestUrl: 'https://news.example.com/article',
      resourceType: 'document',
    })
    expect(docRes.cancel).toBe(false)

    // 4. First-party script on connect.facebook.net (rule has $third-party) is allowed
    const firstPartyFb = mgr.evaluateNetworkRequest({
      siteUrl: 'https://connect.facebook.net/page',
      requestUrl: 'https://connect.facebook.net/en_US/sdk.js',
      resourceType: 'script',
    })
    expect(firstPartyFb.cancel).toBe(false)

    // 13. Request inspector records decisions & scrubs sensitive query tokens
    const insp = mgr.inspector.list('news.example.com')
    expect(insp.length).toBeGreaterThanOrEqual(3)
    expect(JSON.stringify(insp)).not.toContain('secret123')

    const sum = mgr.getSiteSummary('https://news.example.com/article')
    expect(sum.stats.adsBlocked).toBe(1)
    expect(sum.stats.trackersBlocked).toBe(1)
    expect(sum.stats.totalBlocked).toBe(2)
  })

  it('supports website exceptions, protection toggle, cosmetic filtering, and dynamic firewall rules', () => {
    const mgr = new ShieldsManager()

    // 6. Cosmetic filtering
    const cos = mgr.getCosmeticCssForSite('https://news.example.com')
    expect(cos.ruleCount).toBeGreaterThan(0)
    expect(cos.css).toContain('display: none !important')

    // 5. Website exception disables blocking & cosmetic hiding for that site
    mgr.setSiteException('news.example.com', true)
    expect(
      mgr.evaluateNetworkRequest({
        siteUrl: 'https://news.example.com',
        requestUrl: 'https://doubleclick.net/ad.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(false)
    expect(mgr.getCosmeticCssForSite('https://news.example.com').ruleCount).toBe(0)

    // Restore protection & test 11. Per-site dynamic firewall
    mgr.setSiteException('news.example.com', false)
    const dynRule = mgr.sitePermissions.addRule({
      originHost: 'news.example.com',
      destinationHost: 'cdn.custom-widget.com',
      resourceType: 'script',
      action: 'block',
      temporary: true,
    })
    expect(
      mgr.evaluateNetworkRequest({
        siteUrl: 'https://news.example.com',
        requestUrl: 'https://cdn.custom-widget.com/widget.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(true)
    mgr.sitePermissions.removeRule(dynRule.id)

    // 10. Global protection toggle
    mgr.setGlobalEnabled(false)
    expect(
      mgr.evaluateNetworkRequest({
        siteUrl: 'https://news.example.com',
        requestUrl: 'https://doubleclick.net/ad.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(false)
  })

  it('supports custom rules, filter list updates with invalid-list rollback, and restart persistence', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-shields-'))
    const stateFile = path.join(tmpDir, 'shields-state.json')

    let returnInvalid = false
    const mockFetch = vi.fn(async () => {
      if (returnInvalid) {
        return new Response('<html>404 Not Found</html>', { status: 200 })
      }
      return new Response('||new-ad-tracker.example^\n||another-tracker.example^', { status: 200 })
    }) as unknown as typeof fetch

    const mgr = new ShieldsManager(stateFile, undefined, undefined, mockFetch)
    // 7. Custom rule
    mgr.addCustomRule('||custom-blocked.example^')
    mgr.setLevel('strict')

    expect(
      mgr.evaluateNetworkRequest({
        siteUrl: 'https://site.example',
        requestUrl: 'https://custom-blocked.example/beacon.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(true)

    // 8. Valid filter list update
    const sub = mgr.listManager.addCustomList({
      name: 'Remote Sub',
      category: 'ads',
      url: 'https://filters.example.com/list.txt',
      rawRules: '||old-ad.example^',
    })
    const upOk = await mgr.listManager.updateSubscription(sub.id)
    expect(upOk.ok).toBe(true)
    expect(upOk.entry.ruleCount).toBe(2)

    // 9. Invalid filter list update rolls back cleanly
    returnInvalid = true
    const upBad = await mgr.listManager.updateSubscription(sub.id)
    expect(upBad.ok).toBe(false)
    expect(upBad.rolledBack).toBe(true)
    expect(upBad.entry.ruleCount).toBe(2)

    // 12. Restart persistence
    const mgr2 = new ShieldsManager(stateFile)
    expect(mgr2.policy.getLevel()).toBe('strict')
    expect(mgr2.customRules.getActiveRawRules()).toContain('||custom-blocked.example^')

    // 14 & 15. Measure filtering latency over 1000 evaluations
    const t0 = performance.now()
    for (let i = 0; i < 1000; i++) {
      mgr2.evaluateNetworkRequest({
        siteUrl: 'https://news.example.com',
        requestUrl: i % 2 === 0 ? 'https://doubleclick.net/a.js' : 'https://cdn.news.example.com/app.js',
        resourceType: 'script',
      })
    }
    const elapsedMs = performance.now() - t0
    expect(elapsedMs).toBeLessThan(500)

    fs.rmSync(tmpDir, { recursive: true, force: true })
  })
})
