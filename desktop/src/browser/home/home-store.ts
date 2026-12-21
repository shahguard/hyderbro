import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'brave'
export type WallpaperFit = 'cover' | 'center' | 'contain'

export interface HomeShortcut {
  id: string
  title: string
  url: string
  favicon?: string
  order: number
}

export interface HomeSettings {
  wallpaperDataUrl: string | null
  wallpaperFit: WallpaperFit
  darkOverlay: boolean
  theme: 'dark' | 'light'
  searchEngine: SearchEngineId
  shortcuts: HomeShortcut[]
}

const DEFAULT_SHORTCUTS: HomeShortcut[] = [
  { id: 'sc-google', title: 'Google', url: 'https://www.google.com', order: 1 },
  { id: 'sc-github', title: 'GitHub', url: 'https://github.com', order: 2 },
  { id: 'sc-youtube', title: 'YouTube', url: 'https://www.youtube.com', order: 3 },
  { id: 'sc-linkedin', title: 'LinkedIn', url: 'https://www.linkedin.com', order: 4 },
]

export const SEARCH_ENGINE_URLS: Record<SearchEngineId, string> = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
  brave: 'https://search.brave.com/search?q=',
}

export function resolveSearchOrNavigateUrl(rawInput: string, engine: SearchEngineId = 'google'): string {
  const trimmed = rawInput.trim()
  if (!trimmed) return 'glassflow://home'
  if (/^glassflow:\/\//i.test(trimmed)) return trimmed.toLowerCase()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  // Looks like a domain/host (e.g. example.com, localhost:3000, sub.domain.org/path)
  if (!/\s/.test(trimmed) && (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(trimmed) || /^localhost(:\d+)?(\/.*)?$/i.test(trimmed))) {
    return `https://${trimmed}`
  }
  const base = SEARCH_ENGINE_URLS[engine] ?? SEARCH_ENGINE_URLS.google
  return `${base}${encodeURIComponent(trimmed)}`
}

export class HomeSettingsStore {
  private settings: HomeSettings = {
    wallpaperDataUrl: null,
    wallpaperFit: 'cover',
    darkOverlay: true,
    theme: 'dark',
    searchEngine: 'google',
    shortcuts: DEFAULT_SHORTCUTS.map((s) => ({ ...s })),
  }

  constructor(private readonly filePath?: string) {
    if (this.filePath) {
      this.load()
    }
  }

  getSettings(): HomeSettings {
    return {
      ...this.settings,
      shortcuts: this.settings.shortcuts.map((s) => ({ ...s })).sort((a, b) => a.order - b.order),
    }
  }

  updateSettings(patch: Partial<Omit<HomeSettings, 'shortcuts'>>): HomeSettings {
    this.settings = {
      ...this.settings,
      ...patch,
    }
    this.save()
    return this.getSettings()
  }

  addShortcut(input: { title: string; url: string; favicon?: string }): HomeShortcut {
    const normalizedUrl = /^https?:\/\//i.test(input.url.trim()) ? input.url.trim() : `https://${input.url.trim()}`
    let favicon = input.favicon
    if (!favicon) {
      try {
        favicon = `${new URL(normalizedUrl).origin}/favicon.ico`
      } catch {
        favicon = undefined
      }
    }
    const sc: HomeShortcut = {
      id: crypto.randomUUID(),
      title: input.title.trim() || normalizedUrl,
      url: normalizedUrl,
      favicon,
      order: this.settings.shortcuts.length + 1,
    }
    this.settings.shortcuts.push(sc)
    this.save()
    return { ...sc }
  }

  updateShortcut(id: string, patch: { title?: string; url?: string }): HomeShortcut {
    const sc = this.settings.shortcuts.find((s) => s.id === id)
    if (!sc) throw new Error(`Shortcut not found: ${id}`)
    if (patch.title !== undefined) sc.title = patch.title.trim() || sc.title
    if (patch.url !== undefined) {
      sc.url = /^https?:\/\//i.test(patch.url.trim()) ? patch.url.trim() : `https://${patch.url.trim()}`
    }
    this.save()
    return { ...sc }
  }

  deleteShortcut(id: string): boolean {
    const before = this.settings.shortcuts.length
    this.settings.shortcuts = this.settings.shortcuts
      .filter((s) => s.id !== id)
      .map((s, idx) => ({ ...s, order: idx + 1 }))
    const changed = this.settings.shortcuts.length !== before
    if (changed) this.save()
    return changed
  }

  reorderShortcuts(orderedIds: string[]): HomeShortcut[] {
    const map = new Map(this.settings.shortcuts.map((s) => [s.id, s]))
    const next: HomeShortcut[] = []
    for (const id of orderedIds) {
      const item = map.get(id)
      if (item) {
        next.push({ ...item, order: next.length + 1 })
        map.delete(id)
      }
    }
    for (const rem of map.values()) {
      next.push({ ...rem, order: next.length + 1 })
    }
    this.settings.shortcuts = next
    this.save()
    return this.getSettings().shortcuts
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<HomeSettings>
      this.settings = {
        ...this.settings,
        ...parsed,
        shortcuts: Array.isArray(parsed.shortcuts) ? parsed.shortcuts : this.settings.shortcuts,
      }
    } catch {
      // Ignore corrupt file
    }
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}
