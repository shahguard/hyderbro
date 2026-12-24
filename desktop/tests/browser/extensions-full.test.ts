import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ResourceManager } from '../../src/browser/resource-manager/resource-manager'
import { extractZipSafely } from '../../src/extensions/extension-installer'
import {
  ExtensionManager,
  type ExtensionSessionBridge,
} from '../../src/extensions/extension-manager'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function writeSampleExtension(dir: string, overrides: Record<string, unknown> = {}): void {
  fs.mkdirSync(dir, { recursive: true })
  const manifest = {
    manifest_version: 3,
    name: 'Sample Productivity Helper',
    version: '1.0.0',
    description: 'Sample MV3 extension',
    permissions: ['storage'],
    action: { default_popup: 'popup.html' },
    options_ui: { page: 'options.html' },
    content_scripts: [{ matches: ['https://*.example.com/*'], js: ['content.js'] }],
    ...overrides,
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  fs.writeFileSync(path.join(dir, 'popup.html'), '<html><body>Popup</body></html>')
  fs.writeFileSync(path.join(dir, 'options.html'), '<html><body>Options</body></html>')
  fs.writeFileSync(path.join(dir, 'content.js'), 'console.log("loaded");')
}

/** Build a minimal uncompressed (stored) ZIP archive buffer for testing. */
function buildStoredZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localChunks: Buffer[] = []
  const centralChunks: Buffer[] = []
  let offset = 0

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8')
    const dataBuf = Buffer.from(e.content, 'utf8')

    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt32LE(dataBuf.length, 18)
    local.writeUInt32LE(dataBuf.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    nameBuf.copy(local, 30)
    localChunks.push(local, dataBuf)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(dataBuf.length, 20)
    central.writeUInt32LE(dataBuf.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centralChunks.push(central)

    offset += local.length + dataBuf.length
  }

  const cdSize = centralChunks.reduce((s, b) => s + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...localChunks, ...centralChunks, eocd])
}

function createFakeSessionBridge(): ExtensionSessionBridge & {
  loaded: Map<string, { id: string; name: string }>
} {
  let seq = 1
  const loaded = new Map<string, { id: string; name: string }>()
  return {
    loaded,
    async loadExtension(dirPath: string) {
      const m = JSON.parse(fs.readFileSync(path.join(dirPath, 'manifest.json'), 'utf8')) as {
        name: string
      }
      if (m.name === 'FAIL_LOAD') {
        throw new Error('Simulated Electron extension load failure')
      }
      const id = `elec-ext-${seq++}`
      const entry = { id, name: m.name }
      loaded.set(id, entry)
      return entry
    },
    removeExtension(id: string) {
      loaded.delete(id)
    },
    getLoadedExtensions() {
      return Array.from(loaded.values())
    },
  }
}

describe('GlassFlow Chrome Extension Support (15-case suite)', () => {
  it('installs unpacked extensions, persists across restart, supports pin/reload/unload/remove, and rejects duplicates', async () => {
    const root = makeTempDir('gf-ext-root-')
    const src = makeTempDir('gf-ext-src-')
    const stateFile = path.join(root, 'extensions-state.json')
    writeSampleExtension(src)

    const bridge1 = createFakeSessionBridge()
    const gate = new ApprovalGate()
    const rm = new ResourceManager()
    const mgr1 = new ExtensionManager(path.join(root, 'installed'), stateFile, bridge1, gate, undefined, rm)

    const req = mgr1.requestInstallApproval(src, 'unpacked')
    expect(req.compatibilityBadge).toBe('fully_supported')
    gate.decide(req.approvalId, 'approved')

    const installed = await mgr1.installExtension(src, 'unpacked', req.approvalId)
    expect(installed.enabled).toBe(true)
    expect(installed.hasPopup).toBe(true)
    expect(installed.popupPage).toBe('popup.html')
    expect(installed.hasOptionsPage).toBe(true)
    expect(bridge1.loaded.size).toBe(1)

    // Duplicate rejected
    expect(() => mgr1.requestInstallApproval(src, 'unpacked')).toThrow(/already installed/i)

    // Pin/unpin & resource summary
    const pinned = mgr1.setPinned(installed.id, true)
    expect(pinned.pinned).toBe(true)
    expect(mgr1.getResourceSummary().pinnedCount).toBe(1)

    // Restart persistence: second ExtensionManager loads enabled extensions
    const bridge2 = createFakeSessionBridge()
    const mgr2 = new ExtensionManager(path.join(root, 'installed'), stateFile, bridge2, gate, undefined, rm)
    await mgr2.loadEnabledExtensions()
    expect(mgr2.getLoadedCount()).toBe(1)
    expect(bridge2.loaded.size).toBe(1)

    // Unload (disable) & reload
    await mgr2.setEnabled(installed.id, false)
    expect(bridge2.loaded.size).toBe(0)
    await mgr2.setEnabled(installed.id, true)
    expect(bridge2.loaded.size).toBe(1)
    await mgr2.reloadExtension(installed.id)
    expect(bridge2.loaded.size).toBe(1)

    // Remove
    expect(mgr2.removeExtension(installed.id)).toBe(true)
    expect(bridge2.loaded.size).toBe(0)
    expect(mgr2.listExtensions().length).toBe(0)
  })

  it('rejects invalid manifests, path traversal, executable files in ZIPs, and silent permission escalation', async () => {
    const root = makeTempDir('gf-ext-sec-')
    const badSrc = makeTempDir('gf-ext-bad-')
    fs.writeFileSync(path.join(badSrc, 'manifest.json'), JSON.stringify({ manifest_version: 1, name: 'Old' }))

    const gate = new ApprovalGate()
    const mgr = new ExtensionManager(path.join(root, 'installed'), path.join(root, 'state.json'), createFakeSessionBridge(), gate)
    expect(() => mgr.requestInstallApproval(badSrc, 'unpacked')).toThrow(/Unsupported manifest_version/i)

    // ZIP path traversal & executable rejection
    const traversalZip = buildStoredZip([{ name: '../evil.js', content: 'x' }])
    expect(() => extractZipSafely(traversalZip, path.join(root, 'z1'))).toThrow(/traversal|unsafe/i)

    const exeZip = buildStoredZip([{ name: 'payload.exe', content: 'MZ' }])
    expect(() => extractZipSafely(exeZip, path.join(root, 'z2'))).toThrow(/executable/i)

    // Permission escalation check on local update
    const upSrc = makeTempDir('gf-ext-up-')
    writeSampleExtension(upSrc, { name: 'Updatable', version: '1.0.0', permissions: ['storage'] })
    const req = mgr.requestInstallApproval(upSrc, 'unpacked')
    gate.decide(req.approvalId, 'approved')
    const rec = await mgr.installExtension(upSrc, 'unpacked', req.approvalId)

    writeSampleExtension(upSrc, { name: 'Updatable', version: '1.1.0', permissions: ['storage', 'cookies'] })
    const blockedUpdate = await mgr.updateExtension(rec.id, false)
    expect(blockedUpdate.updated).toBe(false)
    expect(blockedUpdate.escalatedPermissions).toContain('cookies')

    const approvedUpdate = await mgr.updateExtension(rec.id, true)
    expect(approvedUpdate.updated).toBe(true)
    expect(approvedUpdate.record.version).toBe('1.1.0')
  })

  it('records extension load failures cleanly for recovery and classifies sensitive/unsupported permissions', async () => {
    const root = makeTempDir('gf-ext-rec-')
    const src = makeTempDir('gf-ext-fail-')
    writeSampleExtension(src, { name: 'FAIL_LOAD', permissions: ['notifications', 'cookies'] })

    const bridge = createFakeSessionBridge()
    const gate = new ApprovalGate()
    const mgr = new ExtensionManager(path.join(root, 'installed'), path.join(root, 'state.json'), bridge, gate)
    const req = mgr.requestInstallApproval(src, 'unpacked')
    expect(req.compatibilityBadge).toBe('unsupported')
    expect(req.sensitivePermissions).toContain('cookies')

    gate.decide(req.approvalId, 'approved')
    await expect(mgr.installExtension(src, 'unpacked', req.approvalId)).rejects.toThrow(/Simulated Electron/)
  })
})
