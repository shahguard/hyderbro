import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface BookmarkFolder {
  id: string
  name: string
  createdAt: string
}

export interface BookmarkItem {
  id: string
  title: string
  url: string
  folderId: string | null
  starred: boolean
  favicon?: string
  createdAt: string
  updatedAt: string
}

export interface BookmarkSnapshot {
  folders: BookmarkFolder[]
  bookmarks: BookmarkItem[]
}

export class BookmarkManager {
  private folders: BookmarkFolder[] = []
  private bookmarks: BookmarkItem[] = []

  constructor(private readonly filePath?: string) {
    if (this.filePath) {
      this.load()
    }
  }

  getSnapshot(): BookmarkSnapshot {
    return {
      folders: this.folders.map((f) => ({ ...f })),
      bookmarks: this.bookmarks.map((b) => ({ ...b })),
    }
  }

  createFolder(name: string): BookmarkFolder {
    const folder: BookmarkFolder = {
      id: crypto.randomUUID(),
      name: name.trim() || 'New Folder',
      createdAt: new Date().toISOString(),
    }
    this.folders.push(folder)
    this.save()
    return { ...folder }
  }

  addBookmark(input: {
    title: string
    url: string
    folderId?: string | null
    starred?: boolean
    favicon?: string
  }): BookmarkItem {
    const now = new Date().toISOString()
    const existing = this.bookmarks.find((b) => b.url === input.url)
    if (existing) {
      existing.title = input.title.trim() || existing.title
      if (input.starred !== undefined) existing.starred = input.starred
      if (input.folderId !== undefined) existing.folderId = input.folderId
      existing.updatedAt = now
      this.save()
      return { ...existing }
    }

    const item: BookmarkItem = {
      id: crypto.randomUUID(),
      title: input.title.trim() || input.url,
      url: input.url.trim(),
      folderId: input.folderId ?? null,
      starred: Boolean(input.starred),
      favicon: input.favicon,
      createdAt: now,
      updatedAt: now,
    }
    this.bookmarks.unshift(item)
    this.save()
    return { ...item }
  }

  updateBookmark(id: string, patch: { title?: string; url?: string; folderId?: string | null; starred?: boolean }): BookmarkItem {
    const item = this.bookmarks.find((b) => b.id === id)
    if (!item) throw new Error(`Bookmark not found: ${id}`)
    if (patch.title !== undefined) item.title = patch.title.trim() || item.title
    if (patch.url !== undefined) item.url = patch.url.trim()
    if (patch.folderId !== undefined) item.folderId = patch.folderId
    if (patch.starred !== undefined) item.starred = patch.starred
    item.updatedAt = new Date().toISOString()
    this.save()
    return { ...item }
  }

  removeBookmark(id: string): boolean {
    const before = this.bookmarks.length
    this.bookmarks = this.bookmarks.filter((b) => b.id !== id)
    const changed = this.bookmarks.length !== before
    if (changed) this.save()
    return changed
  }

  toggleStar(url: string, title?: string, favicon?: string): BookmarkItem {
    const existing = this.bookmarks.find((b) => b.url === url)
    if (existing) {
      existing.starred = !existing.starred
      existing.updatedAt = new Date().toISOString()
      this.save()
      return { ...existing }
    }
    return this.addBookmark({
      title: title || url,
      url,
      starred: true,
      favicon,
    })
  }

  listStarred(): BookmarkItem[] {
    return this.bookmarks.filter((b) => b.starred).map((b) => ({ ...b }))
  }

  search(query: string): BookmarkItem[] {
    const q = query.trim().toLowerCase()
    if (!q) return this.bookmarks.map((b) => ({ ...b }))
    return this.bookmarks
      .filter((b) => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q))
      .map((b) => ({ ...b }))
  }

  exportJson(): string {
    return JSON.stringify({ version: 1, ...this.getSnapshot() }, null, 2)
  }

  importJson(raw: string): { importedCount: number } {
    const parsed = JSON.parse(raw) as Partial<BookmarkSnapshot>
    let importedCount = 0
    for (const f of parsed.folders ?? []) {
      if (f?.name && !this.folders.some((ef) => ef.id === f.id)) {
        this.folders.push({ id: f.id || crypto.randomUUID(), name: f.name, createdAt: f.createdAt || new Date().toISOString() })
      }
    }
    for (const b of parsed.bookmarks ?? []) {
      if (b?.url && /^https?:\/\//i.test(b.url)) {
        this.addBookmark({
          title: b.title || b.url,
          url: b.url,
          folderId: b.folderId ?? null,
          starred: Boolean(b.starred),
          favicon: b.favicon,
        })
        importedCount++
      }
    }
    return { importedCount }
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<BookmarkSnapshot>
      this.folders = Array.isArray(parsed.folders) ? parsed.folders : []
      this.bookmarks = Array.isArray(parsed.bookmarks) ? parsed.bookmarks : []
    } catch {
      // Ignore corrupt file
    }
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(this.filePath, JSON.stringify(this.getSnapshot(), null, 2), 'utf8')
    } catch {
      // Non-fatal
    }
  }
}
