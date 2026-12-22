import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import type { SettingsService } from './settings-service'
import type { GlassFlowSettingsState, SettingsCategoryId } from './settings-types'

export function registerSettingsIpc(
  ipcMain: IpcMain,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
  service: SettingsService,
): void {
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
}
