import type { InstalledExtensionRecord } from './extension-types'

export class ExtensionRegistry {
  private readonly records = new Map<string, InstalledExtensionRecord>()

  seed(items: InstalledExtensionRecord[]): void {
    this.records.clear()
    for (const item of items) {
      this.records.set(item.id, item)
    }
  }

  get(id: string): InstalledExtensionRecord | undefined {
    return this.records.get(id)
  }

  findDuplicate(name: string, version: string, sourcePath?: string): InstalledExtensionRecord | undefined {
    const normName = name.trim().toLowerCase()
    for (const rec of this.records.values()) {
      if (sourcePath && rec.sourcePath && rec.sourcePath === sourcePath) {
        return rec
      }
      if (rec.name.trim().toLowerCase() === normName && rec.version === version) {
        return rec
      }
    }
    return undefined
  }

  set(record: InstalledExtensionRecord): void {
    this.records.set(record.id, record)
  }

  delete(id: string): boolean {
    return this.records.delete(id)
  }

  list(): InstalledExtensionRecord[] {
    return Array.from(this.records.values()).map((r) => ({ ...r }))
  }

  countEnabledLoaded(): number {
    let n = 0
    for (const rec of this.records.values()) {
      if (rec.enabled && Boolean(rec.electronExtensionId)) n++
    }
    return n
  }
}
