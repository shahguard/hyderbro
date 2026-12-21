import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface HistoryEntry {
  id: string
  url: string
  title: string
  visitedAt: string
}

export class HistoryStore {
  private entries: HistoryEntry[] = []

  constructor(
    private readonly filePath?: string,
    private readonly maxEntries = 500,
  ) {
    if (this.filePath) {
      this.load()
    }
  }

  recordVisit(url: string, title: string): HistoryEntry | null {
    if (!/^https?:\/\//i.test(url)) return null
    const entry: HistoryEntry = {
      id: crypto.randomUUID(),
      url,
      title: title || url,
      visitedAt: new Date().toISOString(),
    }
    this.entries.unshift(entry)
    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries
    }
    this.save()
    return { ...entry }
  }

  list(query?: string, limit = 100): HistoryEntry[] {
    const q = query?.trim().toLowerCase()
    const filtered = q
      ? this.entries.filter((e) => e.url.toLowerCase().includes(q) || e.title.toLowerCase().includes(q))
      : this.entries
    return filtered.slice(0, limit).map((e) => ({ ...e }))
  }

  clear(): void {
    this.entries = []
    this.save()
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as HistoryEntry[]
      if (Array.isArray(parsed)) this.entries = parsed.slice(0, this.maxEntries)
    } catch {
      // Ignore
    }
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}
