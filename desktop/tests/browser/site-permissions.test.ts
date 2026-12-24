import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SitePermissionStore } from '../../src/browser/permissions/site-permission-store'
import { createDefaultSettings } from '../../src/settings/settings-defaults'

describe('Address Bar Site Permissions & Silent Geolocation Blocking', () => {
  it('blocks geolocation by default, tracks requested permissions, and persists per-site overrides', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-siteperms-'))
    const file = path.join(dir, 'site-permissions.json')
    const defaults = createDefaultSettings()
    expect(defaults.content.location).toBe('block')

    const store = new SitePermissionStore(file)
    // Geolocation blocked silently by default
    expect(store.resolveElectronPermission('https://maps.example.com/search', 'geolocation', defaults.content)).toBe(false)
    const info1 = store.getSitePermissions('maps.example.com', defaults.content)
    expect(info1.effective.location).toBe('block')
    expect(info1.requested).toContain('location')

    // User enables Location for maps.example.com from the address bar popover
    store.setSitePermission('maps.example.com', 'location', 'allow')
    expect(store.resolveElectronPermission('https://maps.example.com/search', 'geolocation', defaults.content)).toBe(true)

    // Persists across restart
    const store2 = new SitePermissionStore(file)
    expect(store2.resolveElectronPermission('https://maps.example.com/search', 'geolocation', defaults.content)).toBe(true)
    expect(store2.getSitePermissions('other.example.com', defaults.content).effective.location).toBe('block')

    // Reset back to default
    store2.setSitePermission('maps.example.com', 'location', 'default')
    expect(store2.resolveElectronPermission('https://maps.example.com/search', 'geolocation', defaults.content)).toBe(false)
  })
})
