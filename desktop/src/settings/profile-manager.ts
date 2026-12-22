import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface BrowserProfile {
  id: string
  name: string
  icon: string
  createdAt: string
}

export class ProfileManager {
  private profiles: BrowserProfile[] = [
    { id: 'default', name: 'Default', icon: '👤', createdAt: new Date().toISOString() },
  ]
  private activeProfileId = 'default'

  constructor(private readonly filePath?: string) {
    if (this.filePath) this.load()
  }

  listProfiles(): { activeProfileId: string; profiles: BrowserProfile[] } {
    return {
      activeProfileId: this.activeProfileId,
      profiles: this.profiles.map((p) => ({ ...p })),
    }
  }

  createProfile(name: string, icon = '👤'): BrowserProfile {
    const profile: BrowserProfile = {
      id: crypto.randomUUID(),
      name: name.trim() || 'New Profile',
      icon: icon || '👤',
      createdAt: new Date().toISOString(),
    }
    this.profiles.push(profile)
    this.activeProfileId = profile.id
    this.save()
    return { ...profile }
  }

  renameProfile(id: string, name: string, icon?: string): BrowserProfile {
    const p = this.profiles.find((x) => x.id === id)
    if (!p) throw new Error(`Profile not found: ${id}`)
    p.name = name.trim() || p.name
    if (icon) p.icon = icon
    this.save()
    return { ...p }
  }

  switchProfile(id: string): { activeProfileId: string; profiles: BrowserProfile[] } {
    if (!this.profiles.some((p) => p.id === id)) {
      throw new Error(`Profile not found: ${id}`)
    }
    this.activeProfileId = id
    this.save()
    return this.listProfiles()
  }

  deleteProfile(id: string): { activeProfileId: string; profiles: BrowserProfile[] } {
    if (this.profiles.length <= 1) {
      throw new Error('Cannot delete the last remaining browser profile.')
    }
    this.profiles = this.profiles.filter((p) => p.id !== id)
    if (this.activeProfileId === id) {
      this.activeProfileId = this.profiles[0].id
    }
    this.save()
    return this.listProfiles()
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as {
        activeProfileId?: string
        profiles?: BrowserProfile[]
      }
      if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        this.profiles = parsed.profiles
        this.activeProfileId = parsed.activeProfileId || this.profiles[0].id
      }
    } catch {
      // Ignore corrupt file
    }
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(
        this.filePath,
        JSON.stringify({ activeProfileId: this.activeProfileId, profiles: this.profiles }, null, 2),
        'utf8',
      )
    } catch {
      // Non-fatal
    }
  }
}
