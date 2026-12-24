import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { afterEach, describe, expect, it } from 'vitest'
import { loadNativeAdblockAddon } from '../../src/shields/rust-adblock-bridge'
import { ShieldsManager } from '../../src/shields/shields-manager'

const createdManagers: ShieldsManager[] = []

function makeTempStateFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassflow-rust-shields-'))
  return path.join(dir, 'shields-state.json')
}

afterEach(() => {
  while (createdManagers.length > 0) {
    createdManagers.pop()?.dispose()
  }
})

describe('Brave adblock-rust native Shields integration', () => {
  it('loads the native Rust N-API addon and activates adblock-rust', () => {
    const addon = loadNativeAdblockAddon()
    expect(addon).not.toBeNull()

    const mgr = new ShieldsManager(makeTempStateFile())
    createdManagers.push(mgr)
    expect(mgr.engine.isRustActive()).toBe(true)
    expect(mgr.engine.getRuleCounts().networkRules).toBeGreaterThan(0)
  })

  it('blocks ads, respects first-party vs third-party, resource types, allow rules, and domain exceptions', () => {
    const mgr = new ShieldsManager(makeTempStateFile())
    createdManagers.push(mgr)

    mgr.addCustomRule('||ads.fixture.test^$third-party')
    mgr.addCustomRule('||partner-content.fixture.test^$third-party')
    mgr.addCustomRule('||tracker.fixture.test/pixel.png$image')
    mgr.addCustomRule('||api.fixture.test/telemetry$xhr,script')
    mgr.addCustomRule('@@||ads.fixture.test/safe.js$domain=trusted.fixture.org')

    // 1. Known advertising URL blocked (third-party)
    const adBlock = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.fixture.org/article',
      requestUrl: 'https://ads.fixture.test/banner.js',
      resourceType: 'script',
    })
    expect(adBlock.cancel).toBe(true)

    // 2. First-party request passes $third-party rule
    const firstParty = mgr.evaluateNetworkRequest({
      siteUrl: 'https://partner-content.fixture.test/home',
      requestUrl: 'https://partner-content.fixture.test/first-party-script.js',
      resourceType: 'script',
    })
    expect(firstParty.cancel).toBe(false)

    // 3. Allowed URL passes
    const clean = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.fixture.org/article',
      requestUrl: 'https://cdn.news.fixture.org/app.js',
      resourceType: 'script',
    })
    expect(clean.cancel).toBe(false)

    // 4. Image resource type matching
    const imgBlocked = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.fixture.org/',
      requestUrl: 'https://tracker.fixture.test/pixel.png',
      resourceType: 'image',
    })
    expect(imgBlocked.cancel).toBe(true)

    const imgAsScript = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.fixture.org/',
      requestUrl: 'https://tracker.fixture.test/pixel.png',
      resourceType: 'script',
    })
    expect(imgAsScript.cancel).toBe(false)

    // 5. XHR/fetch resource matching
    const xhrBlocked = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.fixture.org/',
      requestUrl: 'https://api.fixture.test/telemetry',
      resourceType: 'xhr',
    })
    expect(xhrBlocked.cancel).toBe(true)

    // 6. Allow rule exception on specific domain
    const allowRule = mgr.evaluateNetworkRequest({
      siteUrl: 'https://trusted.fixture.org/',
      requestUrl: 'https://ads.fixture.test/safe.js',
      resourceType: 'script',
    })
    expect(allowRule.cancel).toBe(false)

    // 7. Site-wide domain exception
    mgr.setSiteException('news.fixture.org', true)
    const siteException = mgr.evaluateNetworkRequest({
      siteUrl: 'https://news.fixture.org/',
      requestUrl: 'https://ads.fixture.test/banner.js',
      resourceType: 'script',
    })
    expect(siteException.cancel).toBe(false)
  })

  it('supports cosmetic filters, cosmetic exceptions, and resource replacements (1x1.gif / noopjs)', () => {
    const mgr = new ShieldsManager(makeTempStateFile())
    createdManagers.push(mgr)

    mgr.addCustomRule('fixture-cosmetic.org##.ad-slot')
    mgr.addCustomRule('fixture-cosmetic.org#@#.allowed-slot')
    mgr.addCustomRule('||redirect.fixture.test/pixel.gif$image,redirect=1x1.gif')
    mgr.addCustomRule('||redirect.fixture.test/ad.js$script,redirect=noopjs')

    const cos = mgr.getCosmeticResourcesForPage('https://fixture-cosmetic.org/page')
    expect(cos.css).toContain('.ad-slot')
    expect(cos.exceptions).toContain('.allowed-slot')

    const gifRes = mgr.evaluateNetworkRequest({
      siteUrl: 'https://fixture-cosmetic.org/',
      requestUrl: 'https://redirect.fixture.test/pixel.gif',
      resourceType: 'image',
    })
    expect(gifRes.redirectURL).toMatch(/^data:image\/gif;base64,/)

    const jsRes = mgr.evaluateNetworkRequest({
      siteUrl: 'https://fixture-cosmetic.org/',
      requestUrl: 'https://redirect.fixture.test/ad.js',
      resourceType: 'script',
    })
    expect(jsRes.redirectURL).toMatch(/^data:application\/javascript;base64,/)
  })

  it('supports filter-list updates, invalid list rollback, atomic replacement, restart persistence, and multi-profile isolation', async () => {
    const stateFile = makeTempStateFile()
    const fetchMock = (async (url: string | URL | Request) => {
      const s = String(url)
      if (s.includes('invalid')) {
        return new Response('<html>not a filter list</html>', { status: 200 })
      }
      return new Response('! Title: Mock List\n||updated-ad.fixture.test^\n', {
        status: 200,
      })
    }) as typeof fetch

    const mgr1 = new ShieldsManager(stateFile, undefined, undefined, fetchMock)
    createdManagers.push(mgr1)

    mgr1.addCustomRule('||persisted-ad.fixture.test^')
    mgr1.setSiteException('safe-persist.fixture.org', true)

    // Invalid filter list fails safely without breaking protection
    const invalidSub = mgr1.listManager.addCustomList({
      name: 'Invalid Sub',
      url: 'https://lists.fixture.test/invalid.txt',
      category: 'ads',
      rawRules: '||initial.fixture.test^',
    })
    const badUpdate = await mgr1.listManager.updateSubscription(invalidSub.id)
    expect(badUpdate.ok).toBe(false)
    expect(badUpdate.rolledBack).toBe(true)

    // Existing rules still block after failed update
    expect(
      mgr1.evaluateNetworkRequest({
        siteUrl: 'https://example.org/',
        requestUrl: 'https://persisted-ad.fixture.test/ad.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(true)

    // Valid filter list update + atomic engine recompile
    const goodSub = mgr1.listManager.addCustomList({
      name: 'Valid Sub',
      url: 'https://lists.fixture.test/valid.txt',
      category: 'ads',
      rawRules: '||placeholder.fixture.test^',
    })
    const goodUpdate = await mgr1.listManager.updateSubscription(goodSub.id)
    expect(goodUpdate.ok).toBe(true)
    mgr1.engine.recompile()

    expect(
      mgr1.evaluateNetworkRequest({
        siteUrl: 'https://example.org/',
        requestUrl: 'https://updated-ad.fixture.test/ad.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(true)

    // Browser restart persistence (second ShieldsManager reading same state file)
    const mgr2 = new ShieldsManager(stateFile)
    createdManagers.push(mgr2)
    expect(mgr2.policy.isSiteAllowed('safe-persist.fixture.org')).toBe(true)
    expect(
      mgr2.evaluateNetworkRequest({
        siteUrl: 'https://example.org/',
        requestUrl: 'https://persisted-ad.fixture.test/ad.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(true)

    // Multi-tab / multi-profile independent engines
    const profile2 = new ShieldsManager(makeTempStateFile())
    createdManagers.push(profile2)
    expect(
      profile2.evaluateNetworkRequest({
        siteUrl: 'https://example.org/',
        requestUrl: 'https://persisted-ad.fixture.test/ad.js',
        resourceType: 'script',
      }).cancel,
    ).toBe(false)
  })

  it('meets low-latency and bounded-memory performance targets for 1,000+ request checks', () => {
    const mgr = new ShieldsManager(makeTempStateFile())
    createdManagers.push(mgr)

    const memBefore = process.memoryUsage().rss
    const t0 = performance.now()
    let blocked = 0
    for (let i = 0; i < 1000; i++) {
      const res = mgr.evaluateNetworkRequest({
        siteUrl: `https://tab-${i % 5}.example.org/`,
        requestUrl:
          i % 2 === 0
            ? `https://doubleclick.net/ad-${i}.js`
            : `https://cdn.example.org/asset-${i}.js`,
        resourceType: 'script',
      })
      if (res.cancel) blocked++
    }
    const elapsedMs = performance.now() - t0
    const memAfter = process.memoryUsage().rss
    const rustStats = mgr.engine.getRustStats()

    expect(blocked).toBe(500)
    expect(elapsedMs).toBeLessThan(1000)
    expect(rustStats?.requestsChecked).toBe(1000)
    expect(rustStats?.avgCheckMicros).toBeLessThan(500)
    expect(memAfter - memBefore).toBeLessThan(64 * 1024 * 1024)
  })
})
