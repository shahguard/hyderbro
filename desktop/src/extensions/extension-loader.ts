import type { InstalledExtensionRecord } from './extension-types'

export interface ExtensionSessionBridge {
  loadExtension(dirPath: string): Promise<{ id: string; name: string }>
  removeExtension(electronExtensionId: string): void
  getLoadedExtensions(): Array<{ id: string; name: string }>
}

export class ExtensionLoader {
  constructor(private readonly sessionBridge: ExtensionSessionBridge | null) {}

  async load(record: InstalledExtensionRecord): Promise<void> {
    if (!this.sessionBridge) return
    // Prevent duplicate loading if already active in Electron session
    const already = this.sessionBridge
      .getLoadedExtensions()
      .find((e) => e.id === record.electronExtensionId)
    if (already) {
      record.lastError = undefined
      return
    }
    try {
      const loaded = await this.sessionBridge.loadExtension(record.installPath)
      record.electronExtensionId = loaded.id
      record.lastError = undefined
    } catch (err) {
      record.lastError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  unload(record: InstalledExtensionRecord): void {
    if (!this.sessionBridge || !record.electronExtensionId) return
    try {
      this.sessionBridge.removeExtension(record.electronExtensionId)
    } catch (err) {
      record.lastError = err instanceof Error ? err.message : String(err)
    }
    record.electronExtensionId = undefined
  }

  async reload(record: InstalledExtensionRecord): Promise<void> {
    this.unload(record)
    await this.load(record)
  }
}
