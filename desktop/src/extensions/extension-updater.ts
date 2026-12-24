import fs from 'node:fs'
import path from 'node:path'
import { detectPermissionEscalation } from './extension-permissions'
import type { InstalledExtensionRecord } from './extension-types'
import { validateExtensionDirectory } from './extension-validator'

export interface ExtensionUpdateCheckResult {
  updated: boolean
  reason?: string
  escalatedPermissions?: string[]
  newVersion?: string
}

export function applyLocalExtensionUpdate(
  record: InstalledExtensionRecord,
  allowPermissionEscalation = false,
): ExtensionUpdateCheckResult {
  if (!record.sourcePath || !fs.existsSync(record.sourcePath)) {
    return { updated: false, reason: 'Original unpacked source path is unavailable.' }
  }
  if (record.sourceKind !== 'unpacked') {
    return { updated: false, reason: 'Automatic local refresh is only available for unpacked extensions.' }
  }

  const nextManifest = validateExtensionDirectory(record.sourcePath)
  const escalated = detectPermissionEscalation(
    record.permissions,
    record.hostPermissions,
    nextManifest.permissions,
    nextManifest.hostPermissions,
  )

  if (escalated.length > 0 && !allowPermissionEscalation) {
    return {
      updated: false,
      reason: `Update requires explicit approval for new permissions: ${escalated.join(', ')}`,
      escalatedPermissions: escalated,
      newVersion: nextManifest.version,
    }
  }

  fs.rmSync(record.installPath, { recursive: true, force: true })
  fs.mkdirSync(record.installPath, { recursive: true })
  fs.cpSync(record.sourcePath, record.installPath, { recursive: true })

  record.version = nextManifest.version
  record.description = nextManifest.description
  record.permissions = nextManifest.permissions
  record.hostPermissions = nextManifest.hostPermissions
  record.compatibilityBadge = nextManifest.compatibilityBadge
  record.compatibilityWarnings = nextManifest.compatibilityWarnings
  record.updatedAt = new Date().toISOString()

  if (nextManifest.iconRelativePath) {
    const iconCandidate = path.join(record.installPath, nextManifest.iconRelativePath)
    if (fs.existsSync(iconCandidate)) {
      record.iconPath = iconCandidate
    }
  }

  return {
    updated: true,
    newVersion: nextManifest.version,
  }
}
