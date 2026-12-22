import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { HomeSettingsStore } from '../../src/browser/home/home-store'
import { ResourceManager } from '../../src/browser/resource-manager/resource-manager'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { SettingsService } from '../../src/settings/settings-service'
import { validateNavigationUrl } from '../../src/url-validator'

describe('Settings Center Phase 1 — Architecture, Persistence & Global Search', () => {
  it('validates glassflow://settings internal route', () => {
    expect(validateNavigationUrl('glassflow://settings')).toEqual({ ok: true, url: 'glassflow://settings' })
  })

  it('has all 17 categories and searches across all categories globally', () => {
    const service = new SettingsService()
    expect(service.getCategories()).toHaveLength(17)

    expect(service.search('wallpaper').some((r) => r.category === 'appearance')).toBe(true)
    expect(service.search('Google').some((r) => r.category === 'search-engine')).toBe(true)
    expect(service.search('password').some((r) => r.category === 'autofill')).toBe(true)
    expect(service.search('extension').some((r) => r.category === 'extensions')).toBe(true)
    expect(service.search('memory').some((r) => r.category === 'system')).toBe(true)
    expect(service.search('AI').some((r) => r.category === 'glassflow-ai')).toBe(true)
  })

  it('persists settings across restarts, syncs ResourceManager & HomeStore, validates patches, and resets cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-settings-'))
    const settingsFile = path.join(tmpDir, 'settings.json')
    const homeStore = new HomeSettingsStore(path.join(tmpDir, 'home.json'))
    const rm = new ResourceManager('low-memory')
    const audit = new AuditLogger()

    const svc = new SettingsService({
      filePath: settingsFile,
      homeStore,
      resourceManager: rm,
      audit,
    })

    const bad = svc.update({ appearance: { ...svc.getAll().appearance, fontSize: 99 } })
    expect(bad.ok).toBe(false)

    const good = svc.update({
      appearance: { ...svc.getAll().appearance, theme: 'light', fontSize: 18 },
      searchEngine: { ...svc.getAll().searchEngine, defaultEngine: 'duckduckgo' },
      system: { ...svc.getAll().system, resourceMode: 'balanced' },
    })
    expect(good.ok).toBe(true)
    expect(rm.getMode()).toBe('balanced')
    expect(homeStore.getSettings().searchEngine).toBe('duckduckgo')
    expect(homeStore.getSettings().theme).toBe('light')

    // Reload after restart
    const svc2 = new SettingsService({ filePath: settingsFile })
    expect(svc2.getAll().appearance.fontSize).toBe(18)
    expect(svc2.getAll().searchEngine.defaultEngine).toBe('duckduckgo')

    // Reset appearance only
    const afterReset = svc2.reset('appearance')
    expect(afterReset.appearance.fontSize).toBe(16)
    expect(afterReset.searchEngine.defaultEngine).toBe('duckduckgo')

    fs.rmSync(tmpDir, { recursive: true, force: true })
  })
})
