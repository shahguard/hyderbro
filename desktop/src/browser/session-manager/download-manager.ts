import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type DownloadStatus =
  | 'pending_approval'
  | 'approved'
  | 'in_progress'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed'

export type DownloadCategory =
  | 'Compressed'
  | 'Documents'
  | 'Music'
  | 'Videos'
  | 'Programs'
  | 'Other'

export interface DownloadRecord {
  id: string
  tabId: string | null
  fileName: string
  url: string
  category: DownloadCategory
  totalBytes: number
  receivedBytes: number
  speedBytesPerSec: number
  etaSeconds: number | null
  status: DownloadStatus
  savePath?: string
  createdAt: string
  updatedAt: string
  error?: string
}

export interface DownloadItemLike {
  getFilename(): string
  getURL(): string
  getTotalBytes(): number
  getReceivedBytes(): number
  pause(): void
  resume(): void
  cancel(): void
  setSavePath(savePath: string): void
  on(event: 'updated', listener: (_e: unknown, state: 'progressing' | 'interrupted') => void): void
  once(event: 'done', listener: (_e: unknown, state: 'completed' | 'cancelled' | 'interrupted') => void): void
}

interface ManagedDownload {
  record: DownloadRecord
  item?: DownloadItemLike
  lastBytes: number
  lastSampleAt: number
}

export function classifyDownloadCategory(fileName: string): DownloadCategory {
  const ext = path.extname(fileName).toLowerCase()
  if (['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz'].includes(ext)) return 'Compressed'
  if (['.pdf', '.doc', '.docx', '.txt', '.md', '.xls', '.xlsx', '.csv', '.ppt', '.pptx'].includes(ext)) return 'Documents'
  if (['.mp3', '.flac', '.wav', '.aac', '.ogg', '.m4a'].includes(ext)) return 'Music'
  if (['.mp4', '.mkv', '.webm', '.avi', '.mov', '.flv'].includes(ext)) return 'Videos'
  if (['.exe', '.msi', '.dmg', '.pkg', '.deb', '.appimage', '.apk'].includes(ext)) return 'Programs'
  return 'Other'
}

/**
 * Asynchronous download manager: pauses every incoming download immediately,
 * tracks speed/ETA/categories, supports pause/resume/cancel/clear, and persists history.
 */
export class DownloadManager {
  private readonly downloads = new Map<string, ManagedDownload>()

  constructor(
    private defaultDownloadDir: string,
    private readonly onChange?: (records: DownloadRecord[]) => void,
    private readonly historyFilePath?: string,
  ) {
    this.loadHistory()
  }

  setDefaultDownloadDir(dir: string): void {
    if (dir && dir.trim()) {
      this.defaultDownloadDir = dir.trim()
    }
  }

  getDefaultDownloadDir(): string {
    return this.defaultDownloadDir
  }

  handleWillDownload(item: DownloadItemLike, tabId: string | null = null): DownloadRecord {
    // Pause immediately so unapproved downloads never proceed silently
    item.pause()

    const id = crypto.randomUUID()
    const fileName = path.basename(item.getFilename() || `download-${id.slice(0, 8)}`)
    const now = new Date().toISOString()

    const record: DownloadRecord = {
      id,
      tabId,
      fileName,
      url: item.getURL(),
      category: classifyDownloadCategory(fileName),
      totalBytes: item.getTotalBytes(),
      receivedBytes: item.getReceivedBytes(),
      speedBytesPerSec: 0,
      etaSeconds: null,
      status: 'pending_approval',
      createdAt: now,
      updatedAt: now,
    }

    this.downloads.set(id, {
      record,
      item,
      lastBytes: record.receivedBytes,
      lastSampleAt: Date.now(),
    })

    item.on('updated', (_e, state) => {
      const entry = this.downloads.get(id)
      if (!entry) return
      const nowMs = Date.now()
      const dtSec = Math.max(0.1, (nowMs - entry.lastSampleAt) / 1000)
      const received = item.getReceivedBytes()
      const total = item.getTotalBytes()
      const delta = Math.max(0, received - entry.lastBytes)
      const speed = delta / dtSec
      entry.lastBytes = received
      entry.lastSampleAt = nowMs

      entry.record.receivedBytes = received
      entry.record.totalBytes = total
      entry.record.speedBytesPerSec = entry.record.status === 'paused' ? 0 : Math.round(speed)
      entry.record.etaSeconds =
        speed > 0 && total > received ? Math.ceil((total - received) / speed) : null
      entry.record.updatedAt = new Date().toISOString()

      if (state === 'progressing' && entry.record.status === 'approved') {
        entry.record.status = 'in_progress'
      }
      this.emitChange()
    })

    item.once('done', (_e, state) => {
      const entry = this.downloads.get(id)
      if (!entry) return
      entry.record.receivedBytes = item.getReceivedBytes()
      entry.record.speedBytesPerSec = 0
      entry.record.etaSeconds = 0
      entry.record.updatedAt = new Date().toISOString()
      if (state === 'completed') {
        entry.record.status = 'completed'
      } else if (state === 'cancelled') {
        entry.record.status = 'cancelled'
      } else {
        entry.record.status = 'failed'
        entry.record.error = `Download ${state}`
      }
      this.saveHistory()
      this.emitChange()
    })

    this.emitChange()
    return { ...record }
  }

  approveDownload(id: string, customSavePath?: string): DownloadRecord {
    const entry = this.downloads.get(id)
    if (!entry || !entry.item) throw new Error(`Download not found: ${id}`)
    if (entry.record.status !== 'pending_approval') {
      throw new Error(`Download ${id} is not pending approval (${entry.record.status})`)
    }

    const savePath =
      customSavePath || path.join(this.defaultDownloadDir, entry.record.fileName)
    fs.mkdirSync(path.dirname(savePath), { recursive: true })
    entry.item.setSavePath(savePath)
    entry.record.savePath = savePath
    entry.record.status = 'approved'
    entry.record.updatedAt = new Date().toISOString()
    entry.lastSampleAt = Date.now()
    entry.item.resume()
    this.saveHistory()
    this.emitChange()
    return { ...entry.record }
  }

  pauseDownload(id: string): DownloadRecord {
    const entry = this.downloads.get(id)
    if (!entry || !entry.item) throw new Error(`Download not found: ${id}`)
    if (entry.record.status === 'in_progress' || entry.record.status === 'approved') {
      entry.item.pause()
      entry.record.status = 'paused'
      entry.record.speedBytesPerSec = 0
      entry.record.etaSeconds = null
      entry.record.updatedAt = new Date().toISOString()
      this.emitChange()
    }
    return { ...entry.record }
  }

  resumeDownload(id: string): DownloadRecord {
    const entry = this.downloads.get(id)
    if (!entry || !entry.item) throw new Error(`Download not found: ${id}`)
    if (entry.record.status === 'paused') {
      entry.lastSampleAt = Date.now()
      entry.record.status = 'in_progress'
      entry.record.updatedAt = new Date().toISOString()
      entry.item.resume()
      this.emitChange()
    }
    return { ...entry.record }
  }

  pauseAll(): number {
    let count = 0
    for (const [id, entry] of this.downloads.entries()) {
      if (entry.item && (entry.record.status === 'in_progress' || entry.record.status === 'approved')) {
        this.pauseDownload(id)
        count++
      }
    }
    return count
  }

  resumeAll(): number {
    let count = 0
    for (const [id, entry] of this.downloads.entries()) {
      if (entry.item && entry.record.status === 'paused') {
        this.resumeDownload(id)
        count++
      }
    }
    return count
  }

  cancelDownload(id: string): DownloadRecord {
    const entry = this.downloads.get(id)
    if (!entry) throw new Error(`Download not found: ${id}`)
    entry.item?.cancel()
    entry.record.status = 'cancelled'
    entry.record.speedBytesPerSec = 0
    entry.record.etaSeconds = null
    entry.record.updatedAt = new Date().toISOString()
    this.saveHistory()
    this.emitChange()
    return { ...entry.record }
  }

  removeDownload(id: string): boolean {
    const entry = this.downloads.get(id)
    if (!entry) return false
    if (entry.record.status === 'in_progress' || entry.record.status === 'pending_approval') {
      entry.item?.cancel()
    }
    const ok = this.downloads.delete(id)
    this.saveHistory()
    this.emitChange()
    return ok
  }

  clearCompleted(): number {
    let removed = 0
    for (const [id, entry] of this.downloads.entries()) {
      if (entry.record.status === 'completed' || entry.record.status === 'cancelled' || entry.record.status === 'failed') {
        this.downloads.delete(id)
        removed++
      }
    }
    if (removed > 0) {
      this.saveHistory()
      this.emitChange()
    }
    return removed
  }

  hasActiveDownloadForTab(tabId: string): boolean {
    for (const entry of this.downloads.values()) {
      if (
        entry.record.tabId === tabId &&
        (entry.record.status === 'pending_approval' ||
          entry.record.status === 'approved' ||
          entry.record.status === 'in_progress' ||
          entry.record.status === 'paused')
      ) {
        return true
      }
    }
    return false
  }

  listDownloads(): DownloadRecord[] {
    return Array.from(this.downloads.values())
      .map((d) => ({ ...d.record }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  private loadHistory(): void {
    if (!this.historyFilePath || !fs.existsSync(this.historyFilePath)) return
    try {
      const arr = JSON.parse(fs.readFileSync(this.historyFilePath, 'utf8')) as DownloadRecord[]
      if (!Array.isArray(arr)) return
      for (const rec of arr) {
        if (rec.status === 'in_progress' || rec.status === 'approved' || rec.status === 'pending_approval') {
          rec.status = 'failed'
          rec.error = 'Interrupted by browser restart'
        }
        this.downloads.set(rec.id, {
          record: {
            ...rec,
            category: rec.category ?? classifyDownloadCategory(rec.fileName),
            speedBytesPerSec: 0,
            etaSeconds: null,
          },
          lastBytes: rec.receivedBytes,
          lastSampleAt: Date.now(),
        })
      }
    } catch {}
  }

  private saveHistory(): void {
    if (!this.historyFilePath) return
    try {
      fs.mkdirSync(path.dirname(this.historyFilePath), { recursive: true })
      fs.writeFileSync(this.historyFilePath, JSON.stringify(this.listDownloads().slice(0, 200), null, 2), 'utf8')
    } catch {}
  }

  private emitChange(): void {
    this.onChange?.(this.listDownloads())
  }
}
