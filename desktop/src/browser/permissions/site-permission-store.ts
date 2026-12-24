import fs from 'node:fs'
import path from 'node:path'
import type { GlassFlowSettingsState, PermissionMode } from '../../settings/settings-types'

export type SitePermissionKey = 'location' | 'camera' | 'microphone' | 'notifications' | 'clipboard' | 'audio'

export type SitePermissionOverrides = Partial<Record<SitePermissionKey, PermissionMode>>

export class SitePermissionStore {
  private readonly overrides = new Map<string, SitePermissionOverrides>()
  private readonly requested = new Map<string, Set<SitePermissionKey>>()

  constructor(private readonly filePath?: string) {
    this.load()
  }

  getSitePermissions(
    host: string,
    globalContent: GlassFlowSettingsState['content'],
  ): {
    host: string
    effective: Record<SitePermissionKey, PermissionMode>
    overrides: SitePermissionOverrides
    requested: SitePermissionKey[]
  } {
    const h = host.toLowerCase()
    const ov = this.overrides.get(h) ?? {}
    return {
      host: h,
      effective: {
        location: ov.location ?? globalContent.location ?? 'block',
        camera: ov.camera ?? globalContent.camera ?? 'ask',
        microphone: ov.microphone ?? globalContent.microphone ?? 'ask',
        notifications: ov.notifications ?? globalContent.notifications ?? 'ask',
        clipboard: ov.clipboard ?? globalContent.clipboard ?? 'ask',
        audio: ov.audio ?? 'allow',
      },
      overrides: { ...ov },
      requested: Array.from(this.requested.get(h) ?? []),
    }
  }

  setSitePermission(host: string, key: SitePermissionKey, mode: PermissionMode | 'default'): void {
    const h = host.toLowerCase()
    if (!h) return
    const cur = { ...(this.overrides.get(h) ?? {}) }
    if (mode === 'default') {
      delete cur[key]
    } else {
      cur[key] = mode
    }
    if (Object.keys(cur).length === 0) {
      this.overrides.delete(h)
    } else {
      this.overrides.set(h, cur)
    }
    this.save()
  }

  recordRequest(host: string, key: SitePermissionKey): void {
    const h = host.toLowerCase()
    if (!h) return
    let set = this.requested.get(h)
    if (!set) {
      set = new Set<SitePermissionKey>()
      this.requested.set(h, set)
    }
    set.add(key)
  }

  resolveElectronPermission(
    rawUrl: string,
    electronPerm: string,
    globalContent: GlassFlowSettingsState['content'],
  ): boolean {
    let host = ''
    try {
      host = new URL(rawUrl).hostname.toLowerCase()
    } catch {}

    const mapElectronToKey = (p: string): SitePermissionKey | null => {
      if (p === 'geolocation') return 'location'
      if (p === 'notifications') return 'notifications'
      if (p === 'clipboard-read' || p === 'clipboard-sanitized-write') return 'clipboard'
      if (p === 'media') return 'microphone'
      return null
    }

    const key = mapElectronToKey(electronPerm)
    if (!key) return false
    if (host) this.recordRequest(host, key)

    const ov = host ? this.overrides.get(host) : undefined
    const mode = ov?.[key] ?? (key === 'audio' ? 'allow' : globalContent[key])
    // Never show a blocking OS modal popup; 'allow' grants, 'block' or 'ask' denies silently until user enables in address bar
    return mode === 'allow'
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const obj = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, SitePermissionOverrides>
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          this.overrides.set(k.toLowerCase(), v)
        }
      }
    } catch {}
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const obj: Record<string, SitePermissionOverrides> = {}
      for (const [k, v] of this.overrides.entries()) obj[k] = v
      fs.writeFileSync(this.filePath, JSON.stringify(obj, null, 2), 'utf8')
    } catch {}
  }
}
