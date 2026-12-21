import fs from 'node:fs'
import path from 'node:path'
import type { ResourceManager } from '../browser/resource-manager/resource-manager'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { AuditLogger } from '../security/audit/audit-log'
import { CHROME_API_COMPATIBILITY_MATRIX, parseAndValidateManifest } from './extension-compat'
import { copyUnpackedExtension, unpackExtensionPackage } from './extension-installer'
import type { ChromeApiCompatEntry, InstalledExtensionRecord } from './extension-types'

export interface ExtensionSessionBridge {
  loadExtension(dirPath: string): Promise<{ id: string; name: string }>
  removeExtension(electronExtensionId: string): void
  getLoadedExtensions(): Array<{ id: string; name: string }>
}

export class ExtensionManager {
  private readonly records = new Map<string, InstalledExtensionRecord>()

  constructor(
    private readonly persistentRootDir: string,
    private readonly stateFilePath: string,
    private readonly sessionBridge: ExtensionSessionBridge | null,
    private readonly approvalGate: ApprovalGate,
    private readonly audit?: AuditLogger,
    private readonly resourceManager?: ResourceManager,
  ) {
    this.loadState()
  }

  getCompatibilityMatrix(): ChromeApiCompatEntry[] {
    return CHROME_API_COMPATIBILITY_MATRIX.map((c) => ({ ...c }))
  }

  listExtensions(): InstalledExtensionRecord[] {
    return Array.from(this.records.values()).map((r) => ({ ...r }))
  }

  getLoadedCount(): number {
    return Array.from(this.records.values()).filter((r) => r.enabled && Boolean(r.electronExtensionId)).length
  }

  async loadEnabledExtensions(): Promise<void> {
    if (!this.sessionBridge) return
    for (const rec of this.records.values()) {
      if (!rec.enabled) continue
      try {
        const loaded = await this.sessionBridge.loadExtension(rec.installPath)
        rec.electronExtensionId = loaded.id
        rec.lastError = undefined
      } catch (err) {
        rec.lastError = err instanceof Error ? err.message : String(err)
      }
    }
    this.saveState()
  }

  requestInstallApproval(sourcePath: string, sourceKind: 'unpacked' | 'package' = 'unpacked'): {
    approvalId: string
    manifestName: string
    permissions: string[]
    warnings: string[]
  } {
    // Validate manifest before requesting approval
    let previewDir = sourcePath
    let tempDir: string | null = null
    if (sourceKind === 'package') {
      const unpacked = unpackExtensionPackage(sourcePath, path.join(this.persistentRootDir, '_staging'))
      previewDir = unpacked.installPath
      tempDir = unpacked.installPath
    }

    try {
      const manifest = parseAndValidateManifest(previewDir)
      const req = this.approvalGate.requestApproval({
        kind: 'skill_execute_external',
        summary: `Install Chrome extension "${manifest.name}" v${manifest.version}`,
        target: sourcePath,
        payloadPreview: {
          name: manifest.name,
          version: manifest.version,
          permissions: manifest.permissions,
          hostPermissions: manifest.hostPermissions,
          warnings: manifest.compatibilityWarnings,
        },
      })
      return {
        approvalId: req.id,
        manifestName: manifest.name,
        permissions: [...manifest.permissions, ...manifest.hostPermissions],
        warnings: manifest.compatibilityWarnings,
      }
    } finally {
      if (tempDir && fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true })
      }
    }
  }

  async installExtension(
    sourcePath: string,
    sourceKind: 'unpacked' | 'package',
    approvalId: string,
  ): Promise<InstalledExtensionRecord> {
    this.approvalGate.assertApproved(approvalId)

    const { id, installPath } =
      sourceKind === 'package'
        ? unpackExtensionPackage(sourcePath, this.persistentRootDir)
        : copyUnpackedExtension(sourcePath, this.persistentRootDir)

    let manifest
    try {
      manifest = parseAndValidateManifest(installPath)
    } catch (err) {
      fs.rmSync(installPath, { recursive: true, force: true })
      throw err
    }

    const iconPath = manifest.iconRelativePath
      ? path.join(installPath, manifest.iconRelativePath)
      : undefined

    const record: InstalledExtensionRecord = {
      id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      manifestVersion: manifest.manifestVersion,
      installPath,
      sourceKind,
      enabled: true,
      permissions: manifest.permissions,
      hostPermissions: manifest.hostPermissions,
      hasPopup: manifest.hasPopup,
      popupPage: manifest.popupPage,
      hasOptionsPage: manifest.hasOptionsPage,
      optionsPage: manifest.optionsPage,
      iconPath: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
      compatibilityWarnings: manifest.compatibilityWarnings,
      installedAt: new Date().toISOString(),
    }

    if (this.sessionBridge) {
      try {
        const loaded = await this.sessionBridge.loadExtension(installPath)
        record.electronExtensionId = loaded.id
      } catch (err) {
        fs.rmSync(installPath, { recursive: true, force: true })
        throw new Error(`Extension failed to load in Electron: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    this.records.set(record.id, record)
    this.saveState()
    this.audit?.record({
      actor: 'user',
      action: 'extension.installed',
      target: record.name,
      outcome: 'succeeded',
      severity: 'info',
      details: { id: record.id, version: record.version, permissions: record.permissions },
    })
    return { ...record }
  }

  async setEnabled(id: string, enabled: boolean): Promise<InstalledExtensionRecord> {
    const rec = this.records.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)

    // Respect ResourceManager mode: in low-memory mode warn/keep disabled if requested
    if (this.resourceManager && enabled && this.resourceManager.getMode() === 'low-memory') {
      // Allow user enablement, but never preload disabled ones
    }

    rec.enabled = enabled
    if (this.sessionBridge) {
      if (enabled) {
        const loaded = await this.sessionBridge.loadExtension(rec.installPath)
        rec.electronExtensionId = loaded.id
        rec.lastError = undefined
      } else if (rec.electronExtensionId) {
        this.sessionBridge.removeExtension(rec.electronExtensionId)
        rec.electronExtensionId = undefined
      }
    }

    this.saveState()
    this.audit?.record({
      actor: 'user',
      action: enabled ? 'extension.enabled' : 'extension.disabled',
      target: rec.name,
      outcome: 'succeeded',
      severity: 'info',
    })
    return { ...rec }
  }

  async reloadExtension(id: string): Promise<InstalledExtensionRecord> {
    const rec = this.records.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)
    if (this.sessionBridge && rec.enabled) {
      if (rec.electronExtensionId) {
        this.sessionBridge.removeExtension(rec.electronExtensionId)
      }
      const loaded = await this.sessionBridge.loadExtension(rec.installPath)
      rec.electronExtensionId = loaded.id
      rec.lastError = undefined
      this.saveState()
    }
    return { ...rec }
  }

  removeExtension(id: string): boolean {
    const rec = this.records.get(id)
    if (!rec) return false
    if (this.sessionBridge && rec.electronExtensionId) {
      this.sessionBridge.removeExtension(rec.electronExtensionId)
    }
    if (fs.existsSync(rec.installPath)) {
      fs.rmSync(rec.installPath, { recursive: true, force: true })
    }
    this.records.delete(id)
    this.saveState()
    this.audit?.record({
      actor: 'user',
      action: 'extension.removed',
      target: rec.name,
      outcome: 'succeeded',
      severity: 'info',
    })
    return true
  }

  private loadState(): void {
    if (!fs.existsSync(this.stateFilePath)) return
    try {
      const arr = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf8')) as InstalledExtensionRecord[]
      if (Array.isArray(arr)) {
        for (const rec of arr) {
          this.records.set(rec.id, rec)
        }
      }
    } catch {
      // Ignore corrupt state
    }
  }

  private saveState(): void {
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true })
      fs.writeFileSync(this.stateFilePath, JSON.stringify(Array.from(this.records.values()), null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}
