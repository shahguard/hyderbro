import type { ActionTarget } from '../../browser/action-engine/action-engine'
import type { InteractiveElement, PageObservation } from '../../browser/observation/types'
import type { SavedSkillStep } from '../skill-types'

export interface SkillRecoveryProposal {
  stepId: string
  originalTarget: string
  proposedTarget: string
  proposedSemanticTarget: ActionTarget
  confidence: 'high' | 'medium'
  reason: string
}

export function proposeStepRecovery(
  step: SavedSkillStep,
  observation: PageObservation,
): SkillRecoveryProposal | null {
  const query = (step.semanticTarget?.name || step.target || '').toLowerCase().trim()
  if (!query) return null

  const desiredRole = step.semanticTarget?.role?.toLowerCase()
  const visible = observation.interactiveElements.filter((el) => el.visible && !el.disabled)

  let best: InteractiveElement | undefined
  let confidence: 'high' | 'medium' = 'medium'

  // 1. Exact name match with same role
  if (desiredRole) {
    best = visible.find((el) => el.role.toLowerCase() === desiredRole && el.name.toLowerCase() === query)
    if (best) confidence = 'high'
  }

  // 2. Partial name/token overlap with same role
  if (!best) {
    const tokens = query.split(/[\s"']+/).filter((t) => t.length >= 3)
    best = visible.find((el) => {
      if (desiredRole && el.role.toLowerCase() !== desiredRole) return false
      const nameLower = el.name.toLowerCase()
      return tokens.some((t) => nameLower.includes(t))
    })
  }

  if (!best) return null

  return {
    stepId: step.id,
    originalTarget: step.target,
    proposedTarget: `${best.role} "${best.name}"`,
    proposedSemanticTarget: {
      semanticSelector: best.semanticSelector,
      fallbackSelector: best.fallbackSelector,
      role: best.role,
      name: best.name,
    },
    confidence,
    reason: `Original target "${step.target}" was not found; matched "${best.name}" (${best.role}) on updated layout.`,
  }
}
