import type { AgentPageContext } from '../agent/context-engine/context-engine'
import type { AuditLogger } from '../security/audit/audit-log'
import type { SecretVault } from '../security/secret-vault/secret-vault'
import { AIContextManager } from './ai-context-manager'
import { AIModelRegistry } from './ai-model-registry'
import { OpenAICompatibleProvider, OpenRouterProvider, redactApiSecrets, type FetchLike } from './ai-provider'
import { AIRequestBuilder } from './ai-request-builder'
import { AIResponseParser } from './ai-response-parser'
import { AIRouter } from './ai-router'
import { AISettingsStore, type AISettings, type PublicAISettings } from './ai-settings'
import { AITokenManager } from './ai-token-manager'
import type {
  AIGenerateResponse,
  AIModelInfo,
  AIProvider,
  AIProviderId,
  AITaskType,
  AIUsageRecord,
} from './ai-types'

export class AIService {
  readonly settingsStore: AISettingsStore
  readonly registry = new AIModelRegistry()
  readonly tokenManager = new AITokenManager()
  readonly contextManager = new AIContextManager()
  readonly requestBuilder = new AIRequestBuilder()
  readonly responseParser = new AIResponseParser()
  readonly router: AIRouter

  constructor(
    vault: SecretVault,
    private readonly audit?: AuditLogger,
    private readonly fetchImpl: FetchLike = fetch,
  ) {
    this.settingsStore = new AISettingsStore(vault)
    this.router = new AIRouter(this.settingsStore, this.registry, this.tokenManager)
  }

  getProvider(providerId?: AIProviderId): AIProvider {
    const s = this.settingsStore.getSettings()
    const id = providerId ?? s.activeProvider
    const getKey = () => this.settingsStore.getApiKey(id)
    const baseUrl = s.baseUrls[id]

    if (id === 'openrouter') {
      return new OpenRouterProvider(
        getKey,
        {
          baseUrl,
          defaultSmallModel: s.smallModel,
          defaultLargeModel: s.largeModel,
          fallbackModels: s.fallbackModels,
        },
        this.fetchImpl,
      )
    }

    return new OpenAICompatibleProvider(
      {
        providerId: id,
        baseUrl,
        defaultSmallModel: s.smallModel,
        defaultLargeModel: s.largeModel,
        fallbackModels: s.fallbackModels,
      },
      getKey,
      this.fetchImpl,
    )
  }

  setApiKey(providerId: AIProviderId, apiKey: string): PublicAISettings {
    this.settingsStore.setApiKey(providerId, apiKey)
    this.audit?.record({
      actor: 'user',
      action: 'ai.api_key_set',
      target: providerId,
      outcome: 'succeeded',
      severity: 'info',
    })
    return this.settingsStore.getPublicSettings()
  }

  removeApiKey(providerId: AIProviderId): PublicAISettings {
    this.settingsStore.removeApiKey(providerId)
    this.audit?.record({
      actor: 'user',
      action: 'ai.api_key_removed',
      target: providerId,
      outcome: 'succeeded',
      severity: 'info',
    })
    return this.settingsStore.getPublicSettings()
  }

  updateSettings(patch: Partial<AISettings>): PublicAISettings {
    return this.settingsStore.updateSettings(patch)
  }

  getPublicSettings(): PublicAISettings {
    return this.settingsStore.getPublicSettings()
  }

  async testConnection(providerId?: AIProviderId): Promise<{ ok: boolean; error?: string; statusCode?: number }> {
    const provider = this.getProvider(providerId)
    const res = await provider.checkAvailability()
    this.audit?.record({
      actor: 'user',
      action: 'ai.connection_test',
      target: provider.id,
      outcome: res.ok ? 'succeeded' : 'failed',
      severity: res.ok ? 'info' : 'warning',
      details: res.error ? { error: redactApiSecrets(res.error, this.settingsStore.getApiKey(provider.id)) } : undefined,
    })
    return res
  }

  async refreshModels(providerId?: AIProviderId, onlyFree?: boolean): Promise<AIModelInfo[]> {
    const provider = this.getProvider(providerId)
    const models = await provider.getModels()
    this.registry.setModels(provider.id, models)
    const s = this.settingsStore.getSettings()
    return this.registry.listModels({
      providerId: provider.id,
      onlyFree: onlyFree ?? s.onlyFreeModels,
    })
  }

  listCachedModels(providerId?: AIProviderId, onlyFree?: boolean): AIModelInfo[] {
    const s = this.settingsStore.getSettings()
    return this.registry.listModels({
      providerId: providerId ?? s.activeProvider,
      onlyFree: onlyFree ?? s.onlyFreeModels,
    })
  }

  async runPageTask(input: {
    taskType: AITaskType
    userPrompt: string
    context: AgentPageContext
    model?: string
  }): Promise<AIGenerateResponse> {
    const provider = this.getProvider()
    const compacted = this.contextManager.compactContext(input.context)
    const req = this.requestBuilder.buildPageTaskRequest({
      taskType: input.taskType,
      userPrompt: input.userPrompt,
      context: compacted,
      model: input.model,
    })
    return this.router.routeAndGenerate(provider, req)
  }

  getUsage(): AIUsageRecord {
    return this.tokenManager.getUsage()
  }
}
