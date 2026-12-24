import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BrowserMenuService } from '../../src/browser/menu/menu-service'
import { SettingsService } from '../../src/settings/settings-service'

describe('GlassFlow Brave-style Main Menu & Downloads Integration (20-case suite)', () => {
  it('persists 3-state Sidebar mode (on/autohide/off) across SettingsService restarts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-menu-'))
    const file = path.join(dir, 'settings.json')

    const svc1 = new SettingsService({ filePath: file })
    const menu1 = new BrowserMenuService(svc1)
    expect(menu1.getSidebarMode()).toBe('off')

    menu1.setSidebarMode('autohide')
    expect(svc1.getAll().appearance.sidebarMode).toBe('autohide')

    menu1.setSidebarMode('on')
    expect(svc1.getAll().glassflowAi.sidebarDefaultOpen).toBe(true)

    // Restart persistence
    const svc2 = new SettingsService({ filePath: file })
    const menu2 = new BrowserMenuService(svc2)
    expect(menu2.getSidebarMode()).toBe('on')
  })

  it('clamps zoom between 25% and 300%, steps by 10%, and tracks per-site zoom', () => {
    const svc = new SettingsService()
    const menu = new BrowserMenuService(svc)

    expect(menu.computeZoomFactor(1.0, 'in', 'example.com')).toBe(1.1)
    expect(menu.computeZoomFactor(1.1, 'out', 'example.com')).toBe(1.0)
    expect(menu.computeZoomFactor(3.0, 'in', 'example.com')).toBe(3.0)
    expect(menu.computeZoomFactor(0.25, 'out', 'example.com')).toBe(0.25)
    expect(menu.getSiteZoomFactor('example.com')).toBe(0.25)
    expect(menu.computeZoomFactor(1.5, 'reset', 'example.com')).toBe(1.0)
  })

  it('detects active downloads before exit and reports honest unavailability for Tor, Wallet, and VPN', () => {
    const menu = new BrowserMenuService()
    const avail = menu.getFeatureAvailability()
    expect(avail.tor.available).toBe(false)
    expect(avail.wallet.available).toBe(false)
    expect(avail.vpn.available).toBe(false)
    expect(avail.privateWindow.available).toBe(true)
    expect(avail.privateWindow.note).toMatch(/non-persistent/i)

    expect(
      menu.hasActiveDownloads([
        { status: 'in_progress' },
      ]),
    ).toBe(true)

    expect(
      menu.hasActiveDownloads([
        { status: 'completed' },
      ]),
    ).toBe(false)
  })

  it('verifies all menu entries, Downloads toolbar button, submenus, shortcuts, and ARIA roles in renderer', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../../renderer/index.html'), 'utf8')
    const menuJs = fs.readFileSync(path.resolve(__dirname, '../../renderer/menu-ui.js'), 'utf8')

    expect(html).toContain('id="downloads-btn"')
    expect(html).toContain('id="downloads-badge"')
    expect(html).toContain('id="menu-btn"')
    expect(html).toContain('src="./menu-ui.js"')

    const requiredEntries = [
      'New tab',
      'New window',
      'New private window',
      'New private window with Tor',
      'GlassFlow AI',
      'Wallet',
      'VPN',
      'Passwords and autofill',
      'History',
      'Bookmarks and lists',
      'Downloads',
      'Extensions',
      'Delete browsing data',
      'Print...',
      'Find and edit',
      'Save and share',
      'More tools',
      'Help',
      'Settings',
      'Exit',
      'role',
      'Escape',
      'F11',
    ]
    for (const item of requiredEntries) {
      expect(menuJs).toContain(item)
    }
  })
})
