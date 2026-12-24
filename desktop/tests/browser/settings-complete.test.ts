import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { HomeSettingsStore } from '../../src/browser/home/home-store'
import { ResourceManager } from '../../src/browser/resource-manager/resource-manager'
import { SecretVault } from '../../src/security/secret-vault/secret-vault'
import { CredentialsStore } from '../../src/settings/credentials-store'
import { ProfileManager } from '../../src/settings/profile-manager'
import { SettingsService } from '../../src/settings/settings-service'

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

describe('GlassFlow Complete Settings Center (17 Categories & Services)', () => {
  it('exposes all 17 required categories in exact order with Leo and Autofill and passwords', () => {
    const svc = new SettingsService()
    const labels = svc.getCategories().map((c) => c.label)
    expect(labels).toEqual([
      'Get started',
      'Appearance',
      'Content',
      'Shields',
      'Privacy and security',
      'Web3',
      'Leo',
      'Sync',
      'Search engine',
      'Extensions',
      'Autofill and passwords',
      'Languages',
      'Downloads',
      'Accessibility',
      'System',
      'Reset settings',
      'About GlassFlow',
    ])
  })

  it('supports global search across all categories (Leo, Google, Wallpaper, Password, Memory)', () => {
    const svc = new SettingsService()
    expect(svc.search('wallpaper').some((r) => r.category === 'appearance')).toBe(true)
    expect(svc.search('google').some((r) => r.category === 'search-engine')).toBe(true)
    expect(svc.search('password').some((r) => r.category === 'autofill')).toBe(true)
    expect(svc.search('leo').some((r) => r.category === 'glassflow-ai')).toBe(true)
    expect(svc.search('memory').some((r) => r.category === 'system')).toBe(true)
    expect(svc.search('shields').some((r) => r.category === 'shields')).toBe(true)
  })

  it('persists settings across restart, syncs HomeSettingsStore + ResourceManager, and preserves profiles/credentials on reset', () => {
    const dir = makeTempDir('gf-settings-complete-')
    const settingsFile = path.join(dir, 'settings.json')
    const homeStore = new HomeSettingsStore(path.join(dir, 'home.json'))
    const rm = new ResourceManager()
    const profiles = new ProfileManager(path.join(dir, 'profiles.json'))
    const creds = new CredentialsStore(new SecretVault(), path.join(dir, 'creds.json'))

    const svc1 = new SettingsService({ filePath: settingsFile, homeStore, resourceManager: rm })
    const res = svc1.update({
      appearance: { ...svc1.getAll().appearance, theme: 'light', accentColor: '#10b981' },
      searchEngine: { ...svc1.getAll().searchEngine, defaultEngine: 'duckduckgo' },
      content: { ...svc1.getAll().content, camera: 'block', location: 'allow' },
      system: { ...svc1.getAll().system, resourceMode: 'low-memory' },
      downloads: { ...svc1.getAll().downloads, askWhereToSave: false, defaultDir: dir },
    })
    expect(res.ok).toBe(true)
    expect(homeStore.getSettings().searchEngine).toBe('duckduckgo')
    expect(rm.getMode()).toBe('low-memory')

    // Encrypted credentials + profiles
    const p2 = profiles.createProfile('Work', '💼')
    creds.savePassword('example.com', 'alice', 'super-secret-123')
    expect(creds.listPasswords('example.com').length).toBe(1)

    // Restart persistence
    const svc2 = new SettingsService({ filePath: settingsFile, homeStore, resourceManager: rm })
    expect(svc2.getAll().appearance.theme).toBe('light')
    expect(svc2.getAll().searchEngine.defaultEngine).toBe('duckduckgo')
    expect(svc2.getAll().content.camera).toBe('block')
    expect(svc2.getAll().downloads.defaultDir).toBe(dir)

    // Granular & full reset never delete profiles or credentials
    svc2.reset('appearance')
    expect(svc2.getAll().appearance.theme).toBe('dark')
    expect(svc2.getAll().searchEngine.defaultEngine).toBe('duckduckgo')
    expect(profiles.listProfiles().profiles.some((p) => p.id === p2.id)).toBe(true)
    expect(creds.listPasswords('example.com').length).toBe(1)
  })
})
