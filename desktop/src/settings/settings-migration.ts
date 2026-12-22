import { createDefaultSettings, SETTINGS_SCHEMA_VERSION } from './settings-defaults'
import type { GlassFlowSettingsState } from './settings-types'

export function migrateSettingsState(
  raw: Record<string, unknown>,
  defaultDownloadsDir = '',
): GlassFlowSettingsState {
  const defaults = createDefaultSettings(defaultDownloadsDir)
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    getStarted: { ...defaults.getStarted, ...(raw.getStarted as object) },
    appearance: { ...defaults.appearance, ...(raw.appearance as object) },
    content: { ...defaults.content, ...(raw.content as object) },
    shields: { ...defaults.shields, ...(raw.shields as object) },
    privacy: { ...defaults.privacy, ...(raw.privacy as object) },
    web3: { ...defaults.web3, ...(raw.web3 as object) },
    glassflowAi: { ...defaults.glassflowAi, ...(raw.glassflowAi as object) },
    searchEngine: { ...defaults.searchEngine, ...(raw.searchEngine as object) },
    autofill: { ...defaults.autofill, ...(raw.autofill as object) },
    languages: { ...defaults.languages, ...(raw.languages as object) },
    downloads: { ...defaults.downloads, ...(raw.downloads as object) },
    accessibility: { ...defaults.accessibility, ...(raw.accessibility as object) },
    system: { ...defaults.system, ...(raw.system as object) },
  }
}
