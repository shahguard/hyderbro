import fs from 'node:fs'
import path from 'node:path'
import type { SkillDefinition, SkillUserPreferences } from './skill-runtime-types'

export class SkillRuntimeStateStore {
  private readonly prefs = new Map<string, SkillUserPreferences>()

  constructor(private readonly filePath?: string) {
    if (this.filePath) {
      this.loadFromDisk()
    }
  }

  getPreferences(def: SkillDefinition): SkillUserPreferences {
    const existing = this.prefs.get(def.id)
    if (existing) return { ...existing }
    return {
      enabled: def.installed,
      agentActivationAllowed: def.installed,
      autoActivate: def.defaultAutoActivate,
      idleTimeoutMs: def.defaultIdleTimeoutMs,
    }
  }

  setPreferences(def: SkillDefinition, patch: Partial<SkillUserPreferences>): SkillUserPreferences {
    const current = this.getPreferences(def)
    const next: SkillUserPreferences = {
      ...current,
      ...patch,
      idleTimeoutMs: Math.max(5_000, Math.min(3_600_000, patch.idleTimeoutMs ?? current.idleTimeoutMs)),
    }
    this.prefs.set(def.id, next)
    this.saveToDisk()
    return { ...next }
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Record<string, SkillUserPreferences>
      for (const [id, val] of Object.entries(parsed)) {
        if (val && typeof val === 'object') {
          this.prefs.set(id, val)
        }
      }
    } catch {
      // Ignore corrupt preferences file rather than crashing startup
    }
  }

  private saveToDisk(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const obj = Object.fromEntries(this.prefs.entries())
      fs.writeFileSync(this.filePath, JSON.stringify(obj, null, 2), 'utf8')
    } catch {
      // Non-fatal persistence error
    }
  }
}
