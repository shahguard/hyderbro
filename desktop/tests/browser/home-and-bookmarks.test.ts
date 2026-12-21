import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BookmarkManager } from '../../src/browser/bookmarks/bookmark-manager'
import { HistoryStore } from '../../src/browser/history/history-store'
import { HomeSettingsStore, resolveSearchOrNavigateUrl } from '../../src/browser/home/home-store'
import { validateNavigationUrl } from '../../src/url-validator'

describe('Phase B & D — Home Page, Wallpaper, Search, Shortcuts, Bookmarks & History', () => {
  it('resolves search queries vs direct URLs and validates glassflow://home', () => {
    expect(validateNavigationUrl('glassflow://home')).toEqual({ ok: true, url: 'glassflow://home' })
    expect(resolveSearchOrNavigateUrl('github repo with most stars', 'google')).toBe(
      'https://www.google.com/search?q=github%20repo%20with%20most%20stars',
    )
    expect(resolveSearchOrNavigateUrl('example.com/docs', 'google')).toBe('https://example.com/docs')
    expect(resolveSearchOrNavigateUrl('https://openai.com', 'duckduckgo')).toBe('https://openai.com')
  })

  it('persists wallpaper settings and shortcuts (add, edit, reorder, delete)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-home-'))
    const file = path.join(tmpDir, 'home.json')

    const store = new HomeSettingsStore(file)
    store.updateSettings({
      wallpaperDataUrl: 'data:image/png;base64,AAA',
      wallpaperFit: 'contain',
      darkOverlay: false,
      theme: 'light',
      searchEngine: 'brave',
    })
    const added = store.addShortcut({ title: 'MDN', url: 'developer.mozilla.org' })
    store.updateShortcut(added.id, { title: 'MDN Web Docs' })
    const all = store.getSettings().shortcuts
    store.reorderShortcuts([added.id, ...all.filter((s) => s.id !== added.id).map((s) => s.id)])

    const store2 = new HomeSettingsStore(file)
    const loaded = store2.getSettings()
    expect(loaded.wallpaperDataUrl).toBe('data:image/png;base64,AAA')
    expect(loaded.wallpaperFit).toBe('contain')
    expect(loaded.theme).toBe('light')
    expect(loaded.searchEngine).toBe('brave')
    expect(loaded.shortcuts[0].title).toBe('MDN Web Docs')

    expect(store2.deleteShortcut(added.id)).toBe(true)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('manages bookmarks, folders, starring, search, import/export, and history', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-bm-'))
    const bmFile = path.join(tmpDir, 'bookmarks.json')
    const histFile = path.join(tmpDir, 'history.json')

    const bm = new BookmarkManager(bmFile)
    const folder = bm.createFolder('AI Tools')
    const b1 = bm.addBookmark({ title: 'OpenRouter', url: 'https://openrouter.ai', folderId: folder.id })
    expect(bm.search('openrouter')).toHaveLength(1)

    const starred = bm.toggleStar('https://openrouter.ai', 'OpenRouter')
    expect(starred.starred).toBe(true)
    expect(bm.listStarred()).toHaveLength(1)

    const exported = bm.exportJson()
    const bm2 = new BookmarkManager()
    expect(bm2.importJson(exported).importedCount).toBe(1)
    expect(bm.removeBookmark(b1.id)).toBe(true)

    const hist = new HistoryStore(histFile)
    hist.recordVisit('https://example.com', 'Example')
    expect(hist.list('example')).toHaveLength(1)
    hist.clear()
    expect(hist.list()).toHaveLength(0)

    fs.rmSync(tmpDir, { recursive: true, force: true })
  })
})
