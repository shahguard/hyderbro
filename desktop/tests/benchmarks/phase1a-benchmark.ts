import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { normalizeAxTree, readAccessibilityTree, readAccessibilityTreeWithManager } from '../../dist/browser/accessibility/ax-reader.js'
import { CdpSessionManager, type ManagedDebuggerTarget } from '../../dist/browser/cdp/cdp-session-manager.js'
import { ObservationCache } from '../../dist/browser/observation/observation-cache.js'
import { PageObserver, type ObservableWebContents } from '../../dist/browser/observation/page-observer.js'
import { ResourceManager, type TabLifecycleInfo } from '../../dist/browser/resource-manager/resource-manager.js'
import { captureViewportBinary, captureViewportSnapshot } from '../../dist/browser/visual-reader/visual-reader.js'
import { AuditLogger } from '../../dist/security/audit/audit-log.js'

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

async function run() {
  const iterations = 40

  // 1. CDP Session Reuse vs Repeated Attach/Detach
  let attached = false
  const mockTarget: ManagedDebuggerTarget = {
    isDestroyed: () => false,
    debugger: {
      attach: () => { attached = true },
      detach: () => { attached = false },
      isAttached: () => attached,
      sendCommand: async () => ({
        nodes: Array.from({ length: 120 }, (_, i) => ({
          nodeId: String(i),
          role: { value: 'button' },
          name: { value: `Action ${i}` },
        })),
      }),
    },
  }

  const cdpBaselineTimes: number[] = []
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now()
    await readAccessibilityTree(mockTarget.debugger)
    cdpBaselineTimes.push(performance.now() - t0)
  }

  const cdpMgr = new CdpSessionManager()
  const cdpOptTimes: number[] = []
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now()
    await readAccessibilityTreeWithManager('bench-tab', mockTarget, cdpMgr)
    cdpOptTimes.push(performance.now() - t0)
  }
  cdpMgr.destroyAll()

  // 2. Observation Latency: Cold Full vs Incremental Cache Hit
  const makeFakeDom = () => ({
    url: 'https://example.com/app',
    title: 'App',
    visibleText: 'Customer inquiry text '.repeat(200),
    interactiveElements: Array.from({ length: 50 }, (_, i) => ({
      id: `el-${i}`,
      tag: 'button',
      role: 'button',
      name: `Btn ${i}`,
      disabled: false,
      visible: true,
      semanticSelector: `role=button[name="Btn ${i}"]`,
      fallbackSelector: `#btn-${i}`,
    })),
    forms: [],
    tables: [],
    links: [],
    metadata: {
      readyState: 'complete',
      scrollHeight: 1600,
      viewportHeight: 900,
      scrollY: 0,
      hasPasswordField: false,
      hasCaptchaOrChallenge: false,
      dynamicMutationDetected: false,
    },
    domSignature: 'bench-sig-1',
  })

  const obsWc: ObservableWebContents = {
    getURL: () => 'https://example.com/app',
    getTitle: () => 'App',
    isLoading: () => false,
    isDestroyed: () => false,
    capturePage: async () => ({ getSize: () => ({ width: 1280, height: 800 }), toPNG: () => Buffer.alloc(65536, 1) }),
    debugger: mockTarget.debugger,
    executeJavaScript: (async (code: string) => {
      if (code.includes('__gfObsInstalled')) {
        return { url: 'https://example.com/app', title: 'App', readyState: 'complete', mutationSeq: 0, textLen: 4400, interactiveCount: 50 }
      }
      // Simulate realistic 2ms DOM serialization cost
      const end = performance.now() + 2
      while (performance.now() < end) {}
      return makeFakeDom()
    }) as ObservableWebContents['executeJavaScript'],
  }

  const observer = new PageObserver(new CdpSessionManager(), new ObservationCache())
  const obsColdTimes: number[] = []
  for (let i = 0; i < 20; i++) {
    observer.invalidateTab('bench-tab')
    const t0 = performance.now()
    await observer.observe('bench-tab', obsWc)
    obsColdTimes.push(performance.now() - t0)
  }

  const obsWarmTimes: number[] = []
  await observer.observe('bench-tab', obsWc)
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now()
    await observer.observe('bench-tab', obsWc)
    obsWarmTimes.push(performance.now() - t0)
  }

  // 3. Screenshot IPC: Base64 DataURL vs Binary Uint8Array
  const shotTarget = {
    getURL: () => 'https://example.com',
    getTitle: () => 'Shot',
    capturePage: async () => ({ getSize: () => ({ width: 1280, height: 800 }), toPNG: () => Buffer.alloc(256 * 1024, 0x7f) }),
  }
  const b64Times: number[] = []
  const binTimes: number[] = []
  let b64Bytes = 0
  let binBytes = 0
  for (let i = 0; i < 25; i++) {
    const t0 = performance.now()
    const s = await captureViewportSnapshot(shotTarget)
    b64Times.push(performance.now() - t0)
    if (s.ok) b64Bytes = s.snapshot.dataUrl.length

    const t1 = performance.now()
    const b = await captureViewportBinary(shotTarget)
    binTimes.push(performance.now() - t1)
    if (b.ok) binBytes = b.snapshot.pngBytes.byteLength
  }

  // 4. Audit Logging: Sync vs Async Queued
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-bench-'))
  const syncPath = path.join(tmpDir, 'sync.jsonl')
  const asyncPath = path.join(tmpDir, 'async.jsonl')

  const tSync0 = performance.now()
  for (let i = 0; i < 200; i++) {
    fs.appendFileSync(syncPath, JSON.stringify({ i, action: 'bench' }) + '\n', 'utf8')
  }
  const syncBlockMs = performance.now() - tSync0

  const asyncLogger = new AuditLogger({ filePath: asyncPath, maxQueueSize: 500 })
  const tAsync0 = performance.now()
  for (let i = 0; i < 200; i++) {
    asyncLogger.record({ actor: 'system', action: 'bench', outcome: 'allowed', severity: 'info', details: { i } })
  }
  const asyncEnqueueMs = performance.now() - tAsync0
  await asyncLogger.shutdown()
  fs.rmSync(tmpDir, { recursive: true, force: true })

  // 5. ResourceManager & Tab Suspension
  const rm = new ResourceManager('low-memory')
  const now = Date.now()
  const tabs: TabLifecycleInfo[] = Array.from({ length: 12 }, (_, i) => ({
    id: `tab-${i}`,
    url: `https://site${i}.example.com`,
    isActive: i === 0,
    suspended: false,
    lastActiveAt: now - (i * 60_000),
    hasActiveDownload: i === 1,
    isPlayingMedia: false,
    hasActiveUpload: false,
    hasApprovedWorkflow: false,
  }))
  const tRm0 = performance.now()
  const toSuspend = rm.selectTabsToSuspend(tabs, now, 1024 * 1024 * 1024)
  const rmMs = performance.now() - tRm0
  const metrics = rm.sampleMetrics(tabs, observer.cache.getStats())

  // 6. AX Normalization throughput
  const rawAx = Array.from({ length: 500 }, (_, i) => ({
    nodeId: String(i),
    role: { value: i % 2 === 0 ? 'button' : 'link' },
    name: { value: `Item ${i}` },
  }))
  const tAx0 = performance.now()
  normalizeAxTree(rawAx, 300)
  const axNormMs = performance.now() - tAx0

  const report = {
    hardware: {
      platform: process.platform,
      arch: process.arch,
      cpus: os.cpus().length,
      totalRamGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      freeRamGiB: Number((os.freemem() / 1024 ** 3).toFixed(2)),
    },
    cdpMedianMs: {
      baselineAttachDetach: Number(median(cdpBaselineTimes).toFixed(4)),
      persistentSession: Number(median(cdpOptTimes).toFixed(4)),
    },
    observationMedianMs: {
      coldFull: Number(median(obsColdTimes).toFixed(4)),
      warmIncrementalCacheHit: Number(median(obsWarmTimes).toFixed(4)),
    },
    screenshotIpc256KiB: {
      base64MedianMs: Number(median(b64Times).toFixed(4)),
      base64PayloadBytes: b64Bytes,
      binaryMedianMs: Number(median(binTimes).toFixed(4)),
      binaryPayloadBytes: binBytes,
    },
    audit200EventsMs: {
      syncMainThreadBlockMs: Number(syncBlockMs.toFixed(3)),
      asyncNonBlockingEnqueueMs: Number(asyncEnqueueMs.toFixed(3)),
    },
    resourceManager: {
      selectionMs: Number(rmMs.toFixed(4)),
      suspendedCandidates: toSuspend.length,
      rssMiB: Number((metrics.rssBytes / 1024 ** 2).toFixed(2)),
      heapUsedMiB: Number((metrics.heapUsedBytes / 1024 ** 2).toFixed(2)),
    },
    axNormalize500NodesMs: Number(axNormMs.toFixed(4)),
  }

  console.log(JSON.stringify(report, null, 2))
}

void run()
