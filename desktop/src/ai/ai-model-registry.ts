import type { AIModelInfo, AIProviderId, ModelPricingTier } from './ai-types'

export class AIModelRegistry {
  private modelsByProvider = new Map<AIProviderId, AIModelInfo[]>()

  setModels(providerId: AIProviderId, models: AIModelInfo[]): void {
    this.modelsByProvider.set(providerId, [...models])
  }

  listModels(options?: {
    providerId?: AIProviderId
    pricingTiers?: ModelPricingTier[]
    onlyFree?: boolean
  }): AIModelInfo[] {
    const pool = options?.providerId
      ? (this.modelsByProvider.get(options.providerId) ?? [])
      : Array.from(this.modelsByProvider.values()).flat()

    return pool.filter((m) => {
      if (options?.onlyFree) {
        return m.pricingTier === 'free' || m.pricingTier === 'conditional_free'
      }
      if (options?.pricingTiers && options.pricingTiers.length > 0) {
        return options.pricingTiers.includes(m.pricingTier)
      }
      return true
    })
  }

  getModel(providerId: AIProviderId, modelId: string): AIModelInfo | undefined {
    return this.modelsByProvider.get(providerId)?.find((m) => m.id === modelId)
  }

  getContextLimit(providerId: AIProviderId, modelId: string): number {
    return this.getModel(providerId, modelId)?.contextLength ?? 8192
  }
}
