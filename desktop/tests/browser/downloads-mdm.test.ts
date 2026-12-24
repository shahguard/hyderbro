import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  classifyDownloadCategory,
  DownloadManager,
  type DownloadItemLike,
} from '../../src/browser/session-manager/download-manager'

describe('Mister Download Manager (MDM) Engine & Full-Tab Integration', () => {
  it('classifies file categories, supports pause/resume/pauseAll/resumeAll/clearCompleted, and persists history', () => {
    expect(classifyDownloadCategory('archive.zip')).toBe('Compressed')
    expect(classifyDownloadCategory('invoice.pdf')).toBe('Documents')
    expect(classifyDownloadCategory('track.mp3')).toBe('Music')
    expect(classifyDownloadCategory('movie.mp4')).toBe('Videos')
    expect(classifyDownloadCategory('installer.exe')).toBe('Programs')
    expect(classifyDownloadCategory('data.bin')).toBe('Other')

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-mdm-'))
    const histFile = path.join(dir, 'downloads-history.json')
    const dm = new DownloadManager(dir, undefined, histFile)

    const listeners = new Map<string, (...args: any[]) => void>()
    let received = 0
    const item: DownloadItemLike = {
      getFilename: () => 'ubuntu.iso.zip',
      getURL: () => 'https://example.com/ubuntu.iso.zip',
      getTotalBytes: () => 10_000,
      getReceivedBytes: () => received,
      pause: () => {},
      resume: () => {},
      cancel: () => {},
      setSavePath: () => {},
      on: (ev, cb) => { listeners.set(ev, cb) },
      once: (ev, cb) => { listeners.set(ev, cb) },
    }

    const rec = dm.handleWillDownload(item, 'tab-1')
    expect(rec.category).toBe('Compressed')
    expect(rec.status).toBe('pending_approval')

    dm.approveDownload(rec.id)
    received = 5_000
    listeners.get('updated')?.(null, 'progressing')
    expect(dm.listDownloads()[0].status).toBe('in_progress')

    dm.pauseDownload(rec.id)
    expect(dm.listDownloads()[0].status).toBe('paused')
    expect(dm.resumeAll()).toBe(1)
    expect(dm.listDownloads()[0].status).toBe('in_progress')

    received = 10_000
    listeners.get('done')?.(null, 'completed')
    expect(dm.listDownloads()[0].status).toBe('completed')

    // History persists across restart
    const dm2 = new DownloadManager(dir, undefined, histFile)
    expect(dm2.listDownloads()).toHaveLength(1)
    expect(dm2.listDownloads()[0].status).toBe('completed')

    expect(dm2.clearCompleted()).toBe(1)
    expect(dm2.listDownloads()).toHaveLength(0)
  })
})
