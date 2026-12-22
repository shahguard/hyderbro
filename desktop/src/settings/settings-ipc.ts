import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import os from 'node:os'
import type { BookmarkManager } from '../browser/bookmarks/bookmark-manager'
import type { HistoryStore } from '../browser/history/history-store'
import type { CredentialsStore } from './credentials-store'
import type { ProfileManager } from './profile-manager'
import type { SettingsService } from './settings-service'
import type { GlassFlowSettingsState, SettingsCategoryId } from './settings-types'

export interface SettingsIpcDeps {
  service: SettingsService
  profiles: ProfileManager
  credentials: CredentialsStore
  bookmarks?: BookmarkManager | null
  history?: HistoryStore | null
  getShieldsBlockedCount: () => number
  clearBrowserStorage: (opts: { history?: boolean; cookies?: boolean; cache?: boolean; passwords?: boolean }) => Promise<void>
  checkDefaultBrowser: () => boolean
  setDefaultBrowser: () => boolean
  getAppVersion: () => string
}

export function registerSettingsIpc(
  ipcMain: IpcMain,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
  deps: SettingsIpcDeps,
): void {
  const { service, profiles, credentials } = deps

  ipcMain.handle('settings:get-all', (e) => {
    assertTrustedSender(e)
    return {
      categories: service.getCategories(),
      state: service.getAll(),
      registry: service.getRegistry(),
    }
  })
  ipcMain.handle('settings:update', (e, patch: Partial<GlassFlowSettingsState>) => {
    assertTrustedSender(e)
    return service.update(patch)
  })
  ipcMain.handle('settings:search', (e, query: string) => {
    assertTrustedSender(e)
    return service.search(query)
  })
  ipcMain.handle('settings:reset', (e, category?: SettingsCategoryId) => {
    assertTrustedSender(e)
    return service.reset(category)
  })
  ipcMain.handle('settings:export', (e) => {
    assertTrustedSender(e)
    return service.exportJson()
  })
  ipcMain.handle('settings:import', (e, raw: string) => {
    assertTrustedSender(e)
    return service.importJson(raw)
  })

  // Profiles
  ipcMain.handle('profiles:list', (e) => {
    assertTrustedSender(e)
    return profiles.listProfiles()
  })
  ipcMain.handle('profiles:create', (e, name: string, icon?: string) => {
    assertTrustedSender(e)
    return profiles.createProfile(name, icon)
  })
  ipcMain.handle('profiles:rename', (e, id: string, name: string, icon?: string) => {
    assertTrustedSender(e)
    return profiles.renameProfile(id, name, icon)
  })
  ipcMain.handle('profiles:switch', (e, id: string) => {
    assertTrustedSender(e)
    const res = profiles.switchProfile(id)
    service.update({ getStarted: { ...service.getAll().getStarted, activeProfileId: res.activeProfileId } })
    return res
  })
  ipcMain.handle('profiles:delete', (e, id: string) => {
    assertTrustedSender(e)
    return profiles.deleteProfile(id)
  })

  // Default browser & diagnostics
  ipcMain.handle('system:default-browser-status', (e) => {
    assertTrustedSender(e)
    return { isDefault: deps.checkDefaultBrowser() }
  })
  ipcMain.handle('system:set-default-browser', (e) => {
    assertTrustedSender(e)
    const success = deps.setDefaultBrowser()
    return { ok: success, isDefault: deps.checkDefaultBrowser() }
  })
  ipcMain.handle('shields:stats', (e) => {
    assertTrustedSender(e)
    return { blockedRequests: deps.getShieldsBlockedCount() }
  })
  ipcMain.handle('privacy:clear-data', async (e, opts: { history?: boolean; cookies?: boolean; cache?: boolean; passwords?: boolean }) => {
    assertTrustedSender(e)
    await deps.clearBrowserStorage(opts)
    return { ok: true }
  })

  // Autofill & Passwords
  ipcMain.handle('autofill:list-addresses', (e) => {
    assertTrustedSender(e)
    return credentials.listAddresses()
  })
  ipcMain.handle('autofill:add-address', (e, input: { fullName: string; email: string; phone: string; address: string }) => {
    assertTrustedSender(e)
    return credentials.addAddress(input)
  })
  ipcMain.handle('autofill:delete-address', (e, id: string) => {
    assertTrustedSender(e)
    return credentials.deleteAddress(id)
  })
  ipcMain.handle('autofill:list-passwords', (e, query?: string) => {
    assertTrustedSender(e)
    return credentials.listPasswords(query)
  })
  ipcMain.handle('autofill:save-password', (e, site: string, username: string, passwordPlaintext: string) => {
    assertTrustedSender(e)
    return credentials.savePassword(site, username, passwordPlaintext)
  })
  ipcMain.handle('autofill:delete-password', (e, id: string) => {
    assertTrustedSender(e)
    return credentials.deletePassword(id)
  })

  // About & Diagnostics (never includes secrets, keys, cookies, or passwords)
  ipcMain.handle('about:diagnostics', (e) => {
    assertTrustedSender(e)
    return {
      product: 'GlassFlow AI Browser',
      appVersion: deps.getAppVersion(),
      electronVersion: process.versions.electron,
      chromiumVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
      platform: `${process.platform} (${process.arch})`,
      cpus: os.cpus().length,
      totalRamGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      resourceMode: service.getAll().system.resourceMode,
      updateChannel: service.getAll().system.updateChannel,
    }
  })
}
