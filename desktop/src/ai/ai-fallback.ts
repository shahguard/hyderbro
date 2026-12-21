import type { AIGenerateRequest, AIGenerateResponse, AIProvider } from './ai-types'

export class AIFallbackExecutor {
  /**
   * Executes a request against candidate models without retry loops.
   * Each candidate model is attempted at most once on transient/rate-limit errors (429 / 5xx).
   */
  async executeWithFallback(
    provider: AIProvider,
    req: AIGenerateRequest,
    candidateModels: string[],
  ): Promise<AIGenerateResponse> {
    const uniqueModels = Array.from(new Set(candidateModels.filter(Boolean)))
    if (uniqueModels.length === 0) {
      return {
        ok: false,
        model: '',
        providerId: provider.id,
        content: '',
        error: 'No model configured for provider.',
      }
    }

    let lastResponse: AIGenerateResponse | null = null
    for (const model of uniqueModels) {
      const res = await provider.generate({ ...req, model })
      if (res.ok) return res
      lastResponse = res

      // Stop immediately on client auth/config errors (401/403/400) instead of looping
      if (res.statusCode && res.statusCode >= 400 && res.statusCode < 429) {
        return res
      }
    }

    return lastResponse!
  }
}
