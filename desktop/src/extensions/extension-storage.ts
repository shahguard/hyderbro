import fs from 'node:fs'
import path from 'node:path'
import type { InstalledExtensionRecord } from './extension-types'

export class ExtensionStorage {
  constructor(private readonly stateFilePath: string) {}

  load(): InstalledExtensionRecord[] {
    if (!this.stateFilePath || !fs.existsSync(this.stateFilePath)) return []
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf8')) as InstalledExtensionRecord[]
      if (!Array.isArray(parsed)) return []
      return parsed.map((rec) => ({
        ...rec,
        pinned: Boolean(rec.pinned),
        sensitivePermissions: Array.isArray(rec.sensitivePermissions) ? rec.sensitivePermissions : [],
        compatibilityBadge: rec.compatibilityBadge ?? 'partially_supported',
      }))
    } catch {
      return []
    }
  }

  save(records: InstalledExtensionRecord[]): void {
    if (!this.stateFilePath) return
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true })
      fs.writeFileSync(this.stateFilePath, JSON.stringify(records, null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}
