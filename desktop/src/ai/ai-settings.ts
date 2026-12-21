import type { SecretVault } from '../security/secret-vault/secret-vault'
import type { AIProviderId, AITaskType } from './ai-types'

export interface AISettings {
  activeProvider: AIProviderId
  baseUrls: Record<AIProviderId, string>
  smallModel: string
  largeModel: string
  fallbackModels: string[]
  taskRouting: Partial<Record<AITaskType, string>>
  onlyFreeModels: boolean
}

export interface PublicAISettings extends AISettings {
  hasApiKey: boolean
  configuredProviders: AIProviderId[]
}

export const DEFAULT_BASE_URLS: Record<AIProviderId, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  'openai-compatible': 'https://api.openai.com/v1',
  litellm: 'http://localhost:4000/v1',
  freerouter: 'http://localhost:8787/v1',
  bifrost: 'http://localhost:8080/v1',
  'cloudflare-ai-gateway': 'https://gateway.ai.cloudflare.com/v1',
  'vercel-ai-gateway': 'https://ai-gateway.vercel.sh/v1',
  truefoundry: 'https://gateway.truefoundry.com/v1',
  local: 'http://localhost:11434/v1',
}

export class AISettingsStore {
  private settings: AISettings = {
    activeProvider: 'openrouter',
    baseUrls: { ...DEFAULT_BASE_URLS },
    smallModel: '',
    largeModel: '',
    fallbackModels: [],
    taskRouting: {},
    onlyFreeModels: false,
  }

  constructor(private readonly vault: SecretVault) {}

  private vaultKey(providerId: AIProviderId): string {
    return `ai_provider_key:${providerId}`
  }

  setApiKey(providerId: AIProviderId, apiKey: string): void {
    const trimmed = apiKey.trim()
    if (!trimmed) {
      throw new Error('API key cannot be empty.')
    }
    this.vault.setSecret(this.vaultKey(providerId), trimmed)
  }

  getApiKey(providerId: AIProviderId): string | null {
    return this.vault.getSecret(this.vaultKey(providerId))
  }

  removeApiKey(providerId: AIProviderId): boolean {
    return this.vault.deleteSecret(this.vaultKey(providerId))
  }

  hasApiKey(providerId: AIProviderId): boolean {
    return this.vault.hasSecret(this.vaultKey(providerId))
  }

  updateSettings(patch: Partial<AISettings>): PublicAISettings {
    this.settings = {
      ...this.settings,
      ...patch,
      baseUrls: {
        ...this.settings.baseUrls,
        ...(patch.baseUrls ?? {}),
      },
      taskRouting: {
        ...this.settings.taskRouting,
        ...(patch.taskRouting ?? {}),
      },
    }
    return this.getPublicSettings()
  }

  getSettings(): AISettings {
    return {
      ...this.settings,
      baseUrls: { ...this.settings.baseUrls },
      fallbackModels: [...this.settings.fallbackModels],
      taskRouting: { ...this.settings.taskRouting },
    }
  }

  /**
   * Safe for renderer IPC: never includes API keys.
   */
  getPublicSettings(): PublicAISettings {
    const providers = Object.keys(DEFAULT_BASE_URLS) as AIProviderId[]
    const configuredProviders = providers.filter((p) => p === 'local' || this.hasApiKey(p))
    return {
      ...this.getSettings(),
      hasApiKey: this.settings.activeProvider === 'local' || this.hasApiKey(this.settings.activeProvider),
      configuredProviders,
    }
  }
}
