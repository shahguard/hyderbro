import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { CdpSessionManager, type ManagedDebuggerTarget } from '../../src/browser/cdp/cdp-session-manager'
import { ObservationCache } from '../../src/browser/observation/observation-cache'
import { PageObserver, type ObservableWebContents } from '../../src/browser/observation/page-observer'
import { ResourceManager, type TabLifecycleInfo } from '../../src/browser/resource-manager/resource-manager'
import { DownloadManager, type DownloadItemLike } from '../../src/browser/session-manager/download-manager'
import { captureViewportBinary, captureViewportSnapshot, MAX_SCREENSHOT_BYTES } from '../../src/browser/visual-reader/visual-reader'
import { AuditLogger } from '../../src/security/audit/audit-log'

describe('Phase 1A — CDP Session Lifecycle', () => {
  it('reuses attached CDP session, recovers from detach, and cleans up on tab close', async () => {
    const listeners = new Map<string, Array<(e: unknown, r: string) => void>>()
    let attached = false
    let destroyed = false
    const attach = vi.fn(() => { attached = true })
    const detach = vi.fn(() => { attached = false })
    const sendCommand = vi.fn(async (method: string) => {
      if (!attached) throw new Error('Debugger is not attached')
      if (method === 'Accessibility.getFullAXTree') return { nodes: [] }
      return {}
    })

    const target: ManagedDebuggerTarget = {
      isDestroyed: () => destroyed,
      debugger: {
        attach,
        detach,
        isAttached: () => attached,
        sendCommand,
        on: (ev, fn) => {
          const arr = listeners.get(ev) ?? []
          arr.push(fn)
          listeners.set(ev, arr)
        },
        removeListener: (ev, fn) => {
          const arr = listeners.get(ev) ?? []
          listeners.set(ev, arr.filter((f) => f !== fn))
        },
      },
    }

    const mgr = new CdpSessionManager()
    await mgr.sendCommand('tab-1', target, 'Accessibility.getFullAXTree', undefined, 'Accessibility')
    await mgr.sendCommand('tab-1', target, 'Accessibility.getFullAXTree', undefined, 'Accessibility')

    // Attached once and Accessibility.enable called once across two commands
    expect(attach).toHaveBeenCalledTimes(1)
    expect(sendCommand.mock.calls.filter((c) => c[0] === 'Accessibility.enable')).toHaveLength(1)

    // Simulate unexpected detach
    attached = false
    for (const fn of listeners.get('detach') ?? []) fn({}, 'target_closed')

    await mgr.sendCommand('tab-1', target, 'Accessibility.getFullAXTree', undefined, 'Accessibility')
    expect(attach).toHaveBeenCalledTimes(2)

    mgr.cleanupTab('tab-1')
    expect(detach).toHaveBeenCalledTimes(1)

    // Destroyed WebContents throws cleanly
    destroyed = true
    expect(() => mgr.ensureAttached('tab-1', target)).toThrow(/destroyed/i)
  })
})

describe('Phase 1A — Incremental Observation & Cache Stress', () => {
  it('hits cache when fingerprint is unchanged and invalidates on mutation or URL change', async () => {
    const cdp = new CdpSessionManager()
    const cache = new ObservationCache(10, 4 * 1024 * 1024)
    const observer = new PageObserver(cdp, cache)

    let mutationSeq = 0
    let currentUrl = 'https://example.com/a'
    let fullExtractCount = 0

    const mockWc: ObservableWebContents = {
      getURL: () => currentUrl,
      getTitle: () => 'Page A',
      isLoading: () => false,
      isDestroyed: () => false,
      capturePage: async () => ({ getSize: () => ({ width: 100, height: 100 }), toPNG: () => Buffer.from('png') }),
      debugger: {
        attach: vi.fn(),
        detach: vi.fn(),
        isAttached: () => true,
        sendCommand: vi.fn(async () => ({ nodes: [{ nodeId: '1', role: { value: 'button' }, name: { value: 'Go' } }] })),
      },
      executeJavaScript: vi.fn(async (code: string) => {
        if (code.includes('__gfObsInstalled')) {
          return {
            url: currentUrl,
            title: 'Page A',
            readyState: 'complete',
            mutationSeq,
            textLen: 120,
            interactiveCount: 1,
          }
        }
        fullExtractCount++
        return {
          url: currentUrl,
          title: 'Page A',
          visibleText: 'Hello world content',
          interactiveElements: [],
          forms: [],
          tables: [],
          links: [],
          metadata: {
            readyState: 'complete',
            scrollHeight: 800,
            viewportHeight: 600,
            scrollY: 0,
            hasPasswordField: false,
            hasCaptchaOrChallenge: false,
            dynamicMutationDetected: false,
          },
          domSignature: `${currentUrl}|${mutationSeq}`,
        }
      }) as ObservableWebContents['executeJavaScript'],
    }

    const first = await observer.observe('tab-1', mockWc)
    expect(first.cacheHit).toBe(false)
    expect(fullExtractCount).toBe(1)

    const second = await observer.observe('tab-1', mockWc)
    expect(second.cacheHit).toBe(true)
    expect(fullExtractCount).toBe(1)

    // Simulate DOM mutation -> cache miss -> full refresh
    mutationSeq = 1
    const third = await observer.observe('tab-1', mockWc)
    expect(third.cacheHit).toBe(false)
    expect(fullExtractCount).toBe(2)

    // Explicit invalidation
    observer.invalidateTab('tab-1')
    const fourth = await observer.observe('tab-1', mockWc)
    expect(fourth.cacheHit).toBe(false)
    expect(fullExtractCount).toBe(3)
  })

  it('bounds ObservationCache under memory stress (500 entries)', () => {
    const cache = new ObservationCache(16, 1024 * 1024)
    for (let i = 0; i < 500; i++) {
      cache.set(`tab-${i}`, `fp-${i}`, {
        url: `https://example.com/${i}`,
        domain: 'example.com',
        title: `Page ${i}`,
        visibleText: 'x'.repeat(2000),
        accessibleElements: [],
        interactiveElements: [],
        forms: [],
        tables: [],
        links: [],
        metadata: {
          readyState: 'complete',
          scrollHeight: 1000,
          viewportHeight: 800,
          scrollY: 0,
          hasPasswordField: false,
          hasCaptchaOrChallenge: false,
          dynamicMutationDetected: false,
        },
        captureTimestamp: new Date().toISOString(),
        completenessStatus: 'complete',
        unavailableReasons: [],
      })
    }
    const stats = cache.getStats()
    expect(stats.entries).toBeLessThanOrEqual(16)
    expect(stats.totalBytes).toBeLessThanOrEqual(1024 * 1024)
  })
})

describe('Phase 1A — Async Audit Logger, Download Approval & Binary Screenshot', () => {
  it('writes ordered async audit logs, scrubs secrets, and flushes on shutdown', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-audit-'))
    const logPath = path.join(tmpDir, 'audit.jsonl')
    const logger = new AuditLogger({ filePath: logPath, maxQueueSize: 50 })

    logger.record({
      actor: 'agent',
      action: 'test.1',
      outcome: 'allowed',
      severity: 'info',
      details: { token: 'secret-123', safeField: 'ok' },
    })
    logger.record({
      actor: 'user',
      action: 'test.2',
      outcome: 'approved',
      severity: 'info',
    })

    await logger.shutdown()
    const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines).toHaveLength(2)
    expect(lines[0].action).toBe('test.1')
    expect(lines[0].details.token).toBe('[REDACTED]')
    expect(lines[0].details.safeField).toBe('ok')
    expect(lines[1].action).toBe('test.2')
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('pauses downloads until explicitly approved and protects active download tabs', () => {
    const dm = new DownloadManager(os.tmpdir())
    let paused = false
    let resumed = false
    let cancelled = false
    let savedTo = ''

    const item: DownloadItemLike = {
      getFilename: () => 'report.pdf',
      getURL: () => 'https://example.com/report.pdf',
      getTotalBytes: () => 1024,
      getReceivedBytes: () => 0,
      pause: () => { paused = true },
      resume: () => { resumed = true },
      cancel: () => { cancelled = true },
      setSavePath: (p) => { savedTo = p },
      on: () => {},
      once: () => {},
    }

    const rec = dm.handleWillDownload(item, 'tab-dl')
    expect(paused).toBe(true)
    expect(resumed).toBe(false)
    expect(rec.status).toBe('pending_approval')
    expect(dm.hasActiveDownloadForTab('tab-dl')).toBe(true)

    const approved = dm.approveDownload(rec.id)
    expect(approved.status).toBe('approved')
    expect(resumed).toBe(true)
    expect(savedTo).toContain('report.pdf')

    const rec2 = dm.handleWillDownload(item, 'tab-dl-2')
    const cancelledRec = dm.cancelDownload(rec2.id)
    expect(cancelled).toBe(true)
    expect(cancelledRec.status).toBe('cancelled')
    expect(dm.hasActiveDownloadForTab('tab-dl-2')).toBe(false)
  })

  it('transfers raw binary PNG bytes without base64 inflation and enforces 15 MB cap', async () => {
    const rawPng = Buffer.alloc(4096, 0xab)
    const target = {
      getURL: () => 'https://example.com',
      getTitle: () => 'Test',
      capturePage: async () => ({ getSize: () => ({ width: 800, height: 600 }), toPNG: () => rawPng }),
    }
    const bin = await captureViewportBinary(target)
    const b64 = await captureViewportSnapshot(target)
    expect(bin.ok && b64.ok).toBe(true)
    if (bin.ok && b64.ok) {
      expect(bin.snapshot.pngBytes.byteLength).toBe(4096)
      expect(b64.snapshot.dataUrl.length).toBeGreaterThan(bin.snapshot.pngBytes.byteLength * 1.3)
    }

    const oversizedTarget = {
      ...target,
      capturePage: async () => ({
        getSize: () => ({ width: 4000, height: 4000 }),
        toPNG: () => Buffer.alloc(MAX_SCREENSHOT_BYTES + 1),
      }),
    }
    const rejected = await captureViewportBinary(oversizedTarget)
    expect(rejected.ok).toBe(false)
  })
})

describe('Phase 1A — ResourceManager & Tab Suspension Policies', () => {
  it('suspends idle unprotected tabs while protecting active, media, download, upload, and workflow tabs', () => {
    const rm = new ResourceManager('low-memory')
    const now = Date.now()
    const tabs: TabLifecycleInfo[] = [
      { id: 'active', url: 'https://a.com', isActive: true, suspended: false, lastActiveAt: now - 999999, hasActiveDownload: false, isPlayingMedia: false, hasActiveUpload: false, hasApprovedWorkflow: false },
      { id: 'dl', url: 'https://b.com', isActive: false, suspended: false, lastActiveAt: now - 999999, hasActiveDownload: true, isPlayingMedia: false, hasActiveUpload: false, hasApprovedWorkflow: false },
      { id: 'media', url: 'https://c.com', isActive: false, suspended: false, lastActiveAt: now - 999999, hasActiveDownload: false, isPlayingMedia: true, hasActiveUpload: false, hasApprovedWorkflow: false },
      { id: 'workflow', url: 'https://d.com', isActive: false, suspended: false, lastActiveAt: now - 999999, hasActiveDownload: false, isPlayingMedia: false, hasActiveUpload: false, hasApprovedWorkflow: true },
      { id: 'idle-1', url: 'https://e.com', isActive: false, suspended: false, lastActiveAt: now - 300_000, hasActiveDownload: false, isPlayingMedia: false, hasActiveUpload: false, hasApprovedWorkflow: false },
      { id: 'idle-2', url: 'https://e.com#section', isActive: false, suspended: false, lastActiveAt: now - 200_000, hasActiveDownload: false, isPlayingMedia: false, hasActiveUpload: false, hasApprovedWorkflow: false },
    ]

    const toSuspend = rm.selectTabsToSuspend(tabs, now, 2 * 1024 * 1024 * 1024)
    expect(toSuspend).toEqual(['idle-1', 'idle-2'])

    const dupes = rm.findDuplicateTabs(tabs)
    expect(dupes).toHaveLength(1)
    expect(dupes[0].tabIds).toEqual(['idle-1', 'idle-2'])

    const metrics = rm.sampleMetrics(tabs, { entries: 2, totalBytes: 4096 })
    expect(metrics.mode).toBe('low-memory')
    expect(metrics.totalTabs).toBe(6)
    expect(metrics.rssBytes).toBeGreaterThan(0)
  })
})
