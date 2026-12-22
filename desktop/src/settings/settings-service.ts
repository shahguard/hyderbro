import type { HomeSettingsStore } from '../browser/home/home-store'
import type { ResourceManager } from '../browser/resource-manager/resource-manager'
import type { AuditLogger } from '../security/audit/audit-log'
import { createDefaultSettings, SETTINGS_CATEGORIES } from './settings-defaults'
import { migrateSettingsState } from './settings-migration'
import { SETTINGS_REGISTRY } from './settings-registry'
import { searchSettingsRegistry } from './settings-search'
import { SettingsStore } from './settings-store'
import type {
  GlassFlowSettingsState,
  SettingsCategoryId,
  SettingsCategoryMeta,
  SettingsSearchResult,
} from './settings-types'
import { validateSettingsPatch } from './settings-validation'

export class SettingsService {
  private readonly store: SettingsStore
  private readonly listeners = new Set<(state: GlassFlowSettingsState) => void>()

  constructor(
    options?: {
      filePath?: string
      defaultDownloadsDir?: string
      homeStore?: HomeSettingsStore
      resourceManager?: ResourceManager
      audit?: AuditLogger
    },
  ) {
    this.store = new SettingsStore(options?.filePath, options?.defaultDownloadsDir)
    this.homeStore = options?.homeStore
    this.resourceManager = options?.resourceManager
    this.audit = options?.audit
    this.applySideEffects(this.store.getState())
  }

  private readonly homeStore?: HomeSettingsStore
  private readonly resourceManager?: ResourceManager
  private readonly audit?: AuditLogger

  getCategories(): SettingsCategoryMeta[] {
    return SETTINGS_CATEGORIES.map((c) => ({ ...c }))
  }

  getRegistry() {
    return SETTINGS_REGISTRY
  }

  search(query: string): SettingsSearchResult[] {
    return searchSettingsRegistry(query)
  }

  getAll(): GlassFlowSettingsState {
    return this.store.getState()
  }

  update(patch: Partial<GlassFlowSettingsState>): {
    ok: boolean
    state?: GlassFlowSettingsState
    errors?: string[]
  } {
    const check = validateSettingsPatch(patch)
    if (!check.valid) {
      return { ok: false, errors: check.errors }
    }

    const cur = this.store.getState()
    const next: GlassFlowSettingsState = {
      ...cur,
      getStarted: { ...cur.getStarted, ...(patch.getStarted ?? {}) },
      appearance: { ...cur.appearance, ...(patch.appearance ?? {}) },
      content: { ...cur.content, ...(patch.content ?? {}) },
      shields: { ...cur.shields, ...(patch.shields ?? {}) },
      privacy: { ...cur.privacy, ...(patch.privacy ?? {}) },
      web3: { ...cur.web3, ...(patch.web3 ?? {}) },
      glassflowAi: { ...cur.glassflowAi, ...(patch.glassflowAi ?? {}) },
      searchEngine: { ...cur.searchEngine, ...(patch.searchEngine ?? {}) },
      autofill: { ...cur.autofill, ...(patch.autofill ?? {}) },
      languages: { ...cur.languages, ...(patch.languages ?? {}) },
      downloads: { ...cur.downloads, ...(patch.downloads ?? {}) },
      accessibility: { ...cur.accessibility, ...(patch.accessibility ?? {}) },
      system: { ...cur.system, ...(patch.system ?? {}) },
    }

    this.store.setState(next)
    this.applySideEffects(next)
    for (const cb of this.listeners) cb(next)
    this.audit?.record({
      actor: 'user',
      action: 'settings.updated',
      target: Object.keys(patch).join(','),
      outcome: 'succeeded',
      severity: 'info',
    })
    return { ok: true, state: next }
  }

  /**
   * Resets selected category or all browser preferences without deleting bookmarks,
   * passwords, profiles, or installed extensions.
   */
  reset(category?: SettingsCategoryId): GlassFlowSettingsState {
    const defaults = createDefaultSettings(this.store.getState().downloads.defaultDir)
    if (!category) {
      this.store.setState(defaults)
      this.applySideEffects(defaults)
      this.audit?.record({
        actor: 'user',
        action: 'settings.reset_all',
        outcome: 'succeeded',
        severity: 'warning',
      })
      return defaults
    }

    const cur = this.store.getState()
    const keyMap: Partial<Record<SettingsCategoryId, keyof GlassFlowSettingsState>> = {
      'get-started': 'getStarted',
      appearance: 'appearance',
      content: 'content',
      shields: 'shields',
      privacy: 'privacy',
      web3: 'web3',
      'glassflow-ai': 'glassflowAi',
      'search-engine': 'searchEngine',
      autofill: 'autofill',
      languages: 'languages',
      downloads: 'downloads',
      accessibility: 'accessibility',
      system: 'system',
    }
    const prop = keyMap[category]
    if (prop) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(cur as any)[prop] = (defaults as any)[prop]
      this.store.setState(cur)
      this.applySideEffects(cur)
    }
    return cur
  }

  exportJson(): string {
    return JSON.stringify(this.store.getState(), null, 2)
  }

  importJson(raw: string): GlassFlowSettingsState {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const migrated = migrateSettingsState(parsed, this.store.getState().downloads.defaultDir)
    this.store.setState(migrated)
    this.applySideEffects(migrated)
    return migrated
  }

  onChange(cb: (state: GlassFlowSettingsState) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private applySideEffects(state: GlassFlowSettingsState): void {
    if (this.resourceManager) {
      this.resourceManager.setMode(state.system.resourceMode)
    }
    if (this.homeStore) {
      this.homeStore.updateSettings({
        searchEngine: state.searchEngine.defaultEngine,
        wallpaperFit: state.appearance.wallpaperFit,
        darkOverlay: state.appearance.darkOverlay,
        theme: state.appearance.theme === 'light' ? 'light' : 'dark',
      })
    }
  }
}
