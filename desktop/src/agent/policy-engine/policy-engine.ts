import type { PageObservation } from '../../browser/observation/types'
import type { PermissionManager } from '../../security/permissions/permissions'

export interface PolicyEvaluation {
  allowed: boolean
  requiresApproval: boolean
  reason?: string
}

const SENSITIVE_BUTTON_PATTERN = /\b(publish|post|send|submit|delete|remove|purchase|pay|checkout|confirm|forward|password|security|grant)\b/i

export class AgentPolicyEngine {
  constructor(private readonly permissions: PermissionManager) {}

  evaluateStep(
    observation: PageObservation,
    step: { kind: 'navigate' | 'click' | 'type' | 'select' | 'scroll' | 'wait'; label?: string; url?: string },
  ): PolicyEvaluation {
    if (observation.metadata.hasCaptchaOrChallenge && step.kind !== 'scroll' && step.kind !== 'wait') {
      return {
        allowed: false,
        requiresApproval: false,
        reason: 'Blocked: CAPTCHA or anti-bot challenge detected. User must complete verification manually.',
      }
    }

    const cap = step.kind === 'scroll' || step.kind === 'wait' ? 'browser.observe' : 'browser.interact'
    const perm = this.permissions.check(observation.domain || 'unknown', cap)
    if (!perm.allowed) {
      return {
        allowed: false,
        requiresApproval: true,
        reason: perm.reason ?? 'Domain policy denied browser interaction.',
      }
    }

    if (step.kind === 'click' && step.label && SENSITIVE_BUTTON_PATTERN.test(step.label)) {
      return {
        allowed: true,
        requiresApproval: true,
        reason: `Action "${step.label}" may submit, publish, or modify external state.`,
      }
    }

    return {
      allowed: true,
      requiresApproval: perm.requiresApproval,
    }
  }
}
