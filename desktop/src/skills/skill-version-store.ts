import fs from 'node:fs'
import path from 'node:path'
import type { SavedSkill } from './skill-types'
import { validateSavedSkill } from './skill-validator'

export class SkillVersionStore {
  private readonly skills = new Map<string, SavedSkill>()

  constructor(private readonly storageDir?: string) {
    if (this.storageDir) {
      this.loadAllFromDisk()
    }
  }

  save(skill: SavedSkill): void {
    const check = validateSavedSkill(skill)
    if (!check.valid) {
      throw new Error(`Invalid skill: ${check.errors.join(' ')}`)
    }
    const copy = structuredClone(skill)
    this.skills.set(copy.id, copy)
    if (this.storageDir) {
      fs.mkdirSync(this.storageDir, { recursive: true })
      const filePath = path.join(this.storageDir, `${copy.id}.json`)
      fs.writeFileSync(filePath, JSON.stringify(copy, null, 2), 'utf8')
    }
  }

  get(skillId: string): SavedSkill | undefined {
    const s = this.skills.get(skillId)
    return s ? structuredClone(s) : undefined
  }

  list(): SavedSkill[] {
    return Array.from(this.skills.values()).map((s) => structuredClone(s))
  }

  delete(skillId: string): boolean {
    const existed = this.skills.delete(skillId)
    if (existed && this.storageDir) {
      const filePath = path.join(this.storageDir, `${skillId}.json`)
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath)
      }
    }
    return existed
  }

  private loadAllFromDisk(): void {
    if (!this.storageDir || !fs.existsSync(this.storageDir)) return
    for (const file of fs.readdirSync(this.storageDir)) {
      if (!file.endsWith('.json')) continue
      try {
        const raw = fs.readFileSync(path.join(this.storageDir, file), 'utf8')
        const parsed = JSON.parse(raw) as SavedSkill
        if (validateSavedSkill(parsed).valid) {
          this.skills.set(parsed.id, parsed)
        }
      } catch {
        // Skip invalid skill files
      }
    }
  }
}
