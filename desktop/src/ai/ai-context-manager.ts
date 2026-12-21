import type { AgentPageContext } from '../agent/context-engine/context-engine'

export class AIContextManager {
  compactContext(ctx: AgentPageContext, maxChars = 6000): AgentPageContext {
    const textBudget = Math.max(800, Math.min(maxChars, 12000))
    return {
      ...ctx,
      textExcerpt: ctx.textExcerpt.slice(0, textBudget),
      interactiveSummary: ctx.interactiveSummary.slice(0, 40),
      formsSummary: ctx.formsSummary.slice(0, 10),
      tablesSummary: ctx.tablesSummary.slice(0, 8),
    }
  }
}
