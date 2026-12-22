import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SecretVault } from '../../src/security/secret-vault/secret-vault'
import { CredentialsStore } from '../../src/settings/credentials-store'
import { ProfileManager } from '../../src/settings/profile-manager'
import { SettingsService } from '../../src/settings/settings-service'

describe('Settings Center Phases 2-6 — Profiles, Credentials, Shields, Sync & Accessibility', () => {
  it('manages browser profiles with persistence and prevents deleting the last profile', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-prof-'))
    const file = path.join(tmpDir, 'profiles.json')

    const pm = new ProfileManager(file)
    expect(pm.listProfiles().profiles).toHaveLength(1)
    expect(() => pm.deleteProfile('default')).toThrow(/last remaining/i)

    const work = pm.createProfile('Work', '💼')
    expect(pm.listProfiles().activeProfileId).toBe(work.id)
    pm.renameProfile(work.id, 'Work Dev')

    const pm2 = new ProfileManager(file)
    expect(pm2.listProfiles().profiles.find((p) => p.id === work.id)?.name).toBe('Work Dev')

    pm2.deleteProfile(work.id)
    expect(pm2.listProfiles().profiles).toHaveLength(1)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('encrypts passwords in SecretVault and never returns plaintext in list queries', () => {
    const vault = new SecretVault()
    const creds = new CredentialsStore(vault)

    const addr = creds.addAddress({
      fullName: 'Jane Doe',
      email: 'jane@example.com',
      phone: '555-0100',
      address: '123 Main St',
    })
    expect(creds.listAddresses()).toHaveLength(1)
    expect(creds.deleteAddress(addr.id)).toBe(true)

    const pw = creds.savePassword('https://github.com', 'jane', 'ultra-secret-pw-99')
    const list = creds.listPasswords('github')
    expect(list).toHaveLength(1)
    expect(JSON.stringify(list)).not.toContain('ultra-secret-pw-99')
    expect(vault.getSecret(`saved_pw:${pw.id}`)).toBe('ultra-secret-pw-99')

    expect(creds.deletePassword(pw.id)).toBe(true)
    expect(creds.listPasswords()).toHaveLength(0)
  })

  it('updates and exports/imports Content, Shields, Web3, AI, Languages, and Accessibility settings', () => {
    const svc = new SettingsService()
    const cur = svc.getAll()

    const res = svc.update({
      content: { ...cur.content, camera: 'block', javascript: 'allow' },
      shields: { ...cur.shields, level: 'aggressive', exceptions: ['trusted.example.com'] },
      web3: { enabled: true, connectedSites: ['app.example.com'] },
      glassflowAi: { ...cur.glassflowAi, maxContextChars: 12000 },
      languages: { ...cur.languages, uiLanguage: 'hi-IN' },
      accessibility: { ...cur.accessibility, highContrast: true, reducedMotion: true },
    })
    expect(res.ok).toBe(true)

    const exported = svc.exportJson()
    const svc2 = new SettingsService()
    const imported = svc2.importJson(exported)
    expect(imported.content.camera).toBe('block')
    expect(imported.shields.level).toBe('aggressive')
    expect(imported.web3.enabled).toBe(true)
    expect(imported.accessibility.highContrast).toBe(true)
    expect(imported.languages.uiLanguage).toBe('hi-IN')
  })
})
