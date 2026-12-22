import fs from 'node:fs'
import path from 'node:path'
import { createDefaultSettings } from './settings-defaults'
import { migrateSettingsState } from './settings-migration'
import type { GlassFlowSettingsState } from './settings-types'

export class SettingsStore {
  private state: GlassFlowSettingsState

  constructor(
    private readonly filePath?: string,
    private readonly defaultDownloadsDir = '',
  ) {
    this.state = createDefaultSettings(defaultDownloadsDir)
    if (this.filePath) {
      this.load()
    }
  }

  getState(): GlassFlowSettingsState {
    return structuredClone(this.state)
  }

  setState(next: GlassFlowSettingsState): void {
    this.state = structuredClone(next)
    this.save()
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, unknown>
      this.state = migrateSettingsState(raw, this.defaultDownloadsDir)
    } catch {
      // Keep defaults on corrupt file
    }
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}
