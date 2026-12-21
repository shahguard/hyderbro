import { AIFallbackExecutor } from './ai-fallback'
import type { AIModelRegistry } from './ai-model-registry'
import type { AISettingsStore } from './ai-settings'
import type { AITokenManager } from './ai-token-manager'
import type { AIGenerateRequest, AIGenerateResponse, AIProvider, AITaskType } from './ai-types'

const SIMPLE_TASKS = new Set<AITaskType>([
  'PAGE_UNDERSTANDING',
  'PAGE_SUMMARIZATION',
  'ELEMENT_IDENTIFICATION',
  'VERIFICATION',
])

export class AIRouter {
  private readonly fallbackExecutor = new AIFallbackExecutor()

  constructor(
    private readonly settingsStore: AISettingsStore,
    private readonly registry: AIModelRegistry,
    private readonly tokenManager: AITokenManager,
  ) {}

  selectCandidateModels(taskType: AITaskType, explicitModel?: string): string[] {
    const s = this.settingsStore.getSettings()
    if (explicitModel) {
      return [explicitModel, ...s.fallbackModels]
    }

    const taskOverride = s.taskRouting[taskType]
    if (taskOverride) {
      return [taskOverride, ...s.fallbackModels]
    }

    const primary = SIMPLE_TASKS.has(taskType)
      ? (s.smallModel || s.largeModel)
      : (s.largeModel || s.smallModel)

    const candidates = [primary, ...s.fallbackModels].filter(Boolean)
    if (candidates.length === 0) {
      const available = this.registry.listModels({
        providerId: s.activeProvider,
        onlyFree: s.onlyFreeModels,
      })
      if (available.length > 0) {
        return [available[0].id]
      }
    }
    return candidates
  }

  async routeAndGenerate(provider: AIProvider, req: AIGenerateRequest): Promise<AIGenerateResponse> {
    const candidates = this.selectCandidateModels(req.taskType, req.model)
    const primaryModel = candidates[0] ?? ''
    const contextLimit = primaryModel
      ? this.registry.getContextLimit(provider.id, primaryModel)
      : 8192

    if (!this.tokenManager.fitsContextLimit(req.messages, contextLimit, req.maxTokens ?? 800)) {
      return {
        ok: false,
        model: primaryModel,
        providerId: provider.id,
        content: '',
        error: `Request exceeds context limit (${contextLimit} tokens) for model "${primaryModel}".`,
      }
    }

    const res = await this.fallbackExecutor.executeWithFallback(provider, req, candidates)
    if (res.ok) {
      this.tokenManager.recordUsage(res.usage)
    }
    return res
  }
}
