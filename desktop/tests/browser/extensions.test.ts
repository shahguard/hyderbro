import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ResourceManager } from '../../src/browser/resource-manager/resource-manager'
import { detectChromeWebStoreUrl, parseAndValidateManifest } from '../../src/extensions/extension-compat'
import { extractZipSafely } from '../../src/extensions/extension-installer'
import { ExtensionManager, type ExtensionSessionBridge } from '../../src/extensions/extension-manager'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'

function buildMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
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

    localParts.push(local, dataBuf)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 10) // stored
    central.writeUInt32LE(dataBuf.length, 20)
    central.writeUInt32LE(dataBuf.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centralParts.push(central)

    offset += local.length + dataBuf.length
  }

  const centralBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...localParts, centralBuf, eocd])
}

describe('Phase E, F & G — Chrome Extensions System, Compatibility & Security', () => {
  it('detects Chrome Web Store URLs and parses MV3 manifests with compatibility warnings', () => {
    const ws = detectChromeWebStoreUrl('https://chromewebstore.google.com/detail/sample-ext/abcdefghijklmnopabcdefghijklmnop')
    expect(ws.isWebStore).toBe(true)
    expect(ws.extensionId).toBe('abcdefghijklmnopabcdefghijklmnop')

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-ext-parse-'))
    fs.writeFileSync(
      path.join(tmpDir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Sample MV3 Extension',
        version: '1.2.0',
        permissions: ['storage', 'notifications', 'contextMenus'],
        host_permissions: ['https://example.com/*'],
        background: { service_worker: 'sw.js' },
        content_scripts: [{ matches: ['<all_urls>'], js: ['content.js'] }],
        action: { default_popup: 'popup.html' },
        options_page: 'options.html',
      }),
    )

    const parsed = parseAndValidateManifest(tmpDir)
    expect(parsed.manifestVersion).toBe(3)
    expect(parsed.hasServiceWorker).toBe(true)
    expect(parsed.hasContentScripts).toBe(true)
    expect(parsed.hasPopup).toBe(true)
    expect(parsed.hasOptionsPage).toBe(true)
    expect(parsed.compatibilityWarnings.length).toBeGreaterThanOrEqual(2)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('rejects ZIP path traversal and installs/loads/disables/persists extensions securely', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-ext-mgr-'))
    const maliciousZip = buildMinimalZip([{ name: '../evil.txt', content: 'pwn' }])
    expect(() => extractZipSafely(maliciousZip, path.join(tmpDir, 'out'))).toThrow(/unsafe|traversal/i)

    const pkgPath = path.join(tmpDir, 'valid-ext.zip')
    const validZip = buildMinimalZip([
      {
        name: 'manifest.json',
        content: JSON.stringify({
          manifest_version: 3,
          name: 'Storage & Content Ext',
          version: '1.0.0',
          permissions: ['storage'],
          content_scripts: [{ matches: ['https://example.com/*'], js: ['cs.js'] }],
        }),
      },
      { name: 'cs.js', content: 'console.log("loaded");' },
    ])
    fs.writeFileSync(pkgPath, validZip)

    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)
    const loadedMap = new Map<string, string>()
    const bridge: ExtensionSessionBridge = {
      loadExtension: vi.fn(async (dir) => {
        const id = `elec-${loadedMap.size + 1}`
        loadedMap.set(id, dir)
        return { id, name: 'Storage & Content Ext' }
      }),
      removeExtension: vi.fn((id) => { loadedMap.delete(id) }),
      getLoadedExtensions: () => Array.from(loadedMap.keys()).map((id) => ({ id, name: 'Storage & Content Ext' })),
    }

    const persistRoot = path.join(tmpDir, 'installed')
    const stateFile = path.join(tmpDir, 'extensions-state.json')
    const mgr = new ExtensionManager(persistRoot, stateFile, bridge, gate, audit, new ResourceManager('low-memory'))

    const req = mgr.requestInstallApproval(pkgPath, 'package')
    await expect(mgr.installExtension(pkgPath, 'package', req.approvalId)).rejects.toThrow(/not approved/i)

    gate.decide(req.approvalId, 'approved')
    const installed = await mgr.installExtension(pkgPath, 'package', req.approvalId)
    expect(installed.enabled).toBe(true)
    expect(mgr.getLoadedCount()).toBe(1)

    // Disable -> unloads from Electron session
    await mgr.setEnabled(installed.id, false)
    expect(mgr.getLoadedCount()).toBe(0)

    // Restart -> disabled extension is NOT loaded
    const mgr2 = new ExtensionManager(persistRoot, stateFile, bridge, gate, audit)
    await mgr2.loadEnabledExtensions()
    expect(mgr2.getLoadedCount()).toBe(0)

    // Re-enable -> loads again; remove -> deletes files
    await mgr2.setEnabled(installed.id, true)
    expect(mgr2.getLoadedCount()).toBe(1)
    expect(mgr2.removeExtension(installed.id)).toBe(true)
    expect(mgr2.listExtensions()).toHaveLength(0)

    fs.rmSync(tmpDir, { recursive: true, force: true })
  })
})
