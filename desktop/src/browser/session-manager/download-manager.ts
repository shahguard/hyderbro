import crypto from 'node:crypto'
import path from 'node:path'

export type DownloadStatus =
  | 'pending_approval'
  | 'approved'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'failed'

export interface DownloadRecord {
  id: string
  tabId: string | null
  fileName: string
  url: string
  totalBytes: number
  receivedBytes: number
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
  item: DownloadItemLike
}

/**
 * Asynchronous download manager: pauses every incoming download immediately
 * and requires explicit user approval before resuming to disk.
 */
export class DownloadManager {
  private readonly downloads = new Map<string, ManagedDownload>()

  constructor(
    private readonly defaultDownloadDir: string,
    private readonly onChange?: (records: DownloadRecord[]) => void,
  ) {}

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
      totalBytes: item.getTotalBytes(),
      receivedBytes: item.getReceivedBytes(),
      status: 'pending_approval',
      createdAt: now,
      updatedAt: now,
    }

    this.downloads.set(id, { record, item })

    item.on('updated', (_e, state) => {
      const entry = this.downloads.get(id)
      if (!entry) return
      entry.record.receivedBytes = item.getReceivedBytes()
      entry.record.totalBytes = item.getTotalBytes()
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
      entry.record.updatedAt = new Date().toISOString()
      if (state === 'completed') {
        entry.record.status = 'completed'
      } else if (state === 'cancelled') {
        entry.record.status = 'cancelled'
      } else {
        entry.record.status = 'failed'
        entry.record.error = `Download ${state}`
      }
      this.emitChange()
    })

    this.emitChange()
    return { ...record }
  }

  approveDownload(id: string, customSavePath?: string): DownloadRecord {
    const entry = this.downloads.get(id)
    if (!entry) throw new Error(`Download not found: ${id}`)
    if (entry.record.status !== 'pending_approval') {
      throw new Error(`Download ${id} is not pending approval (${entry.record.status})`)
    }

    const savePath =
      customSavePath || path.join(this.defaultDownloadDir, entry.record.fileName)
    entry.item.setSavePath(savePath)
    entry.record.savePath = savePath
    entry.record.status = 'approved'
    entry.record.updatedAt = new Date().toISOString()
    entry.item.resume()
    this.emitChange()
    return { ...entry.record }
  }

  cancelDownload(id: string): DownloadRecord {
    const entry = this.downloads.get(id)
    if (!entry) throw new Error(`Download not found: ${id}`)
    entry.item.cancel()
    entry.record.status = 'cancelled'
    entry.record.updatedAt = new Date().toISOString()
    this.emitChange()
    return { ...entry.record }
  }

  hasActiveDownloadForTab(tabId: string): boolean {
    for (const entry of this.downloads.values()) {
      if (
        entry.record.tabId === tabId &&
        (entry.record.status === 'pending_approval' ||
          entry.record.status === 'approved' ||
          entry.record.status === 'in_progress')
      ) {
        return true
      }
    }
    return false
  }

  listDownloads(): DownloadRecord[] {
    return Array.from(this.downloads.values()).map((d) => ({ ...d.record }))
  }

  private emitChange(): void {
    this.onChange?.(this.listDownloads())
  }
}
