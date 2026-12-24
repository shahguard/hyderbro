import fs from 'node:fs'
import path from 'node:path'
import type { ResourceManager } from '../browser/resource-manager/resource-manager'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { AuditLogger } from '../security/audit/audit-log'
import { CHROME_API_COMPATIBILITY_MATRIX, parseAndValidateManifest } from './extension-compat'
import {
  copyUnpackedExtension,
  readIconDataUrl,
  unpackExtensionPackage,
} from './extension-installer'
import { ExtensionLoader, type ExtensionSessionBridge } from './extension-loader'
import { analyzeExtensionPermissions } from './extension-permissions'
import { ExtensionRegistry } from './extension-registry'
import { ExtensionStorage } from './extension-storage'
import type {
  ChromeApiCompatEntry,
  CompatibilityBadge,
  ExtensionPermissionSummary,
  InstalledExtensionRecord,
} from './extension-types'
import { applyLocalExtensionUpdate, type ExtensionUpdateCheckResult } from './extension-updater'

export type { ExtensionSessionBridge }

export class ExtensionManager {
  private readonly registry = new ExtensionRegistry()
  private readonly storage: ExtensionStorage
  private readonly loader: ExtensionLoader

  constructor(
    private readonly persistentRootDir: string,
    stateFilePath: string,
    sessionBridge: ExtensionSessionBridge | null,
    private readonly approvalGate: ApprovalGate,
    private readonly audit?: AuditLogger,
    private readonly resourceManager?: ResourceManager,
  ) {
    this.storage = new ExtensionStorage(stateFilePath)
    this.loader = new ExtensionLoader(sessionBridge)
    this.registry.seed(this.storage.load())
  }

  getCompatibilityMatrix(): ChromeApiCompatEntry[] {
    return CHROME_API_COMPATIBILITY_MATRIX.map((c) => ({ ...c }))
  }

  listExtensions(): InstalledExtensionRecord[] {
    return this.registry.list()
  }

  getLoadedCount(): number {
    return this.registry.countEnabledLoaded()
  }

  getResourceSummary(): {
    loadedCount: number
    totalCount: number
    pinnedCount: number
    mode: string
  } {
    const all = this.registry.list()
    return {
      loadedCount: this.registry.countEnabledLoaded(),
      totalCount: all.length,
      pinnedCount: all.filter((r) => r.pinned).length,
      mode: this.resourceManager?.getMode() ?? 'balanced',
    }
  }

  async loadEnabledExtensions(): Promise<void> {
    const all = this.registry.list()
    for (const rec of all) {
      if (!rec.enabled) continue
      const target = this.registry.get(rec.id)
      if (!target) continue
      try {
        await this.loader.load(target)
      } catch {
        // Error already recorded in target.lastError for recovery/UI visibility
      }
    }
    this.saveState()
  }

  requestInstallApproval(sourcePath: string, sourceKind: 'unpacked' | 'package' = 'unpacked'): {
    approvalId: string
    manifestName: string
    permissions: string[]
    sensitivePermissions: string[]
    compatibilityBadge: CompatibilityBadge
    warnings: string[]
  } {
    let previewDir = sourcePath
    let tempDir: string | null = null
    if (sourceKind === 'package') {
      const unpacked = unpackExtensionPackage(sourcePath, path.join(this.persistentRootDir, '_staging'))
      previewDir = unpacked.installPath
      tempDir = unpacked.installPath
    }

    try {
      const manifest = parseAndValidateManifest(previewDir)
      const dup = this.registry.findDuplicate(
        manifest.name,
        manifest.version,
        sourceKind === 'unpacked' ? sourcePath : undefined,
      )
      if (dup) {
        throw new Error(`Extension "${manifest.name}" v${manifest.version} is already installed.`)
      }

      const permSummary = analyzeExtensionPermissions(manifest.permissions, manifest.hostPermissions)
      const req = this.approvalGate.requestApproval({
        kind: 'skill_execute_external',
        summary: `Install Chrome extension "${manifest.name}" v${manifest.version}`,
        target: sourcePath,
        payloadPreview: {
          name: manifest.name,
          version: manifest.version,
          permissions: manifest.permissions,
          hostPermissions: manifest.hostPermissions,
          sensitivePermissions: permSummary.sensitivePermissions,
          compatibilityBadge: manifest.compatibilityBadge,
          warnings: manifest.compatibilityWarnings,
        },
      })
      return {
        approvalId: req.id,
        manifestName: manifest.name,
        permissions: [...manifest.permissions, ...manifest.hostPermissions],
        sensitivePermissions: permSummary.sensitivePermissions,
        compatibilityBadge: manifest.compatibilityBadge,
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

    const dup = this.registry.findDuplicate(
      manifest.name,
      manifest.version,
      sourceKind === 'unpacked' ? sourcePath : undefined,
    )
    if (dup) {
      fs.rmSync(installPath, { recursive: true, force: true })
      throw new Error(`Extension "${manifest.name}" v${manifest.version} is already installed.`)
    }

    const iconPath = manifest.iconRelativePath
      ? path.join(installPath, manifest.iconRelativePath)
      : undefined
    const resolvedIconPath = iconPath && fs.existsSync(iconPath) ? iconPath : undefined
    const permSummary = analyzeExtensionPermissions(manifest.permissions, manifest.hostPermissions)

    const record: InstalledExtensionRecord = {
      id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      manifestVersion: manifest.manifestVersion,
      installPath,
      sourcePath: sourceKind === 'unpacked' ? sourcePath : undefined,
      sourceKind,
      enabled: true,
      pinned: false,
      permissions: manifest.permissions,
      hostPermissions: manifest.hostPermissions,
      sensitivePermissions: permSummary.sensitivePermissions,
      hasPopup: manifest.hasPopup,
      popupPage: manifest.popupPage,
      hasOptionsPage: manifest.hasOptionsPage,
      optionsPage: manifest.optionsPage,
      iconPath: resolvedIconPath,
      iconDataUrl: readIconDataUrl(resolvedIconPath),
      compatibilityBadge: manifest.compatibilityBadge,
      compatibilityWarnings: manifest.compatibilityWarnings,
      installedAt: new Date().toISOString(),
    }

    try {
      await this.loader.load(record)
    } catch (err) {
      fs.rmSync(installPath, { recursive: true, force: true })
      throw new Error(`Extension failed to load in Electron: ${err instanceof Error ? err.message : String(err)}`)
    }

    this.registry.set(record)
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
    const rec = this.registry.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)

    rec.enabled = enabled
    if (enabled) {
      await this.loader.load(rec)
    } else {
      this.loader.unload(rec)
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

  setPinned(id: string, pinned: boolean): InstalledExtensionRecord {
    const rec = this.registry.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)
    rec.pinned = pinned
    this.saveState()
    return { ...rec }
  }

  getExtensionPermissions(id: string): ExtensionPermissionSummary {
    const rec = this.registry.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)
    return analyzeExtensionPermissions(rec.permissions, rec.hostPermissions)
  }

  async reloadExtension(id: string): Promise<InstalledExtensionRecord> {
    const rec = this.registry.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)
    if (rec.enabled) {
      await this.loader.reload(rec)
      this.saveState()
    }
    return { ...rec }
  }

  async updateExtension(
    id: string,
    allowPermissionEscalation = false,
  ): Promise<ExtensionUpdateCheckResult & { record: InstalledExtensionRecord }> {
    const rec = this.registry.get(id)
    if (!rec) throw new Error(`Extension not found: ${id}`)
    const res = applyLocalExtensionUpdate(rec, allowPermissionEscalation)
    if (res.updated) {
      rec.iconDataUrl = readIconDataUrl(rec.iconPath)
      if (rec.enabled) {
        await this.loader.reload(rec)
      }
      this.saveState()
      this.audit?.record({
        actor: 'user',
        action: 'extension.updated',
        target: rec.name,
        outcome: 'succeeded',
        severity: 'info',
        details: { version: rec.version },
      })
    }
    return { ...res, record: { ...rec } }
  }

  removeExtension(id: string): boolean {
    const rec = this.registry.get(id)
    if (!rec) return false
    this.loader.unload(rec)
    if (fs.existsSync(rec.installPath)) {
      fs.rmSync(rec.installPath, { recursive: true, force: true })
    }
    this.registry.delete(id)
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

  private saveState(): void {
    this.storage.save(this.registry.list())
  }
}
