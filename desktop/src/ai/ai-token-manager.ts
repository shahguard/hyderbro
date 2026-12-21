import type { AIMessage, AIUsageRecord } from './ai-types'

export class AITokenManager {
  private totalUsage: AIUsageRecord = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    requests: 0,
  }

  estimateTokens(text: string): number {
    return Math.ceil(text.length / 4)
  }

  estimateMessagesTokens(messages: AIMessage[]): number {
    return messages.reduce((sum, m) => sum + this.estimateTokens(m.content) + 8, 0)
  }

  fitsContextLimit(messages: AIMessage[], contextLength: number, reserveOutputTokens = 800): boolean {
    return this.estimateMessagesTokens(messages) + reserveOutputTokens <= contextLength
  }

  recordUsage(usage?: { promptTokens: number; completionTokens: number; totalTokens: number }): void {
    this.totalUsage.requests += 1
    if (!usage) return
    this.totalUsage.promptTokens += usage.promptTokens
    this.totalUsage.completionTokens += usage.completionTokens
    this.totalUsage.totalTokens += usage.totalTokens
  }

  getUsage(): AIUsageRecord {
    return { ...this.totalUsage }
  }
}
