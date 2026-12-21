import type { SkillDefinition, SkillUserPreferences } from './skill-runtime-types'

const UNSAFE_PARAM_PATTERN = /[;&|`$<>]/

export class SkillRuntimePolicy {
  canActivate(
    def: SkillDefinition,
    prefs: SkillUserPreferences,
    actor: 'user' | 'agent',
  ): { allowed: boolean; reason?: string } {
    if (!def.installed) {
      return {
        allowed: false,
        reason: `Skill "${def.name}" is not installed on this system.`,
      }
    }

    if (!prefs.enabled) {
      return {
        allowed: false,
        reason: `Skill "${def.name}" is disabled by the user.`,
      }
    }

    if (actor === 'agent' && !prefs.agentActivationAllowed) {
      return {
        allowed: false,
        reason: `AI Agent activation is not permitted for skill "${def.name}".`,
      }
    }

    return { allowed: true }
  }

  validateParameters(params?: Record<string, unknown>): { valid: boolean; reason?: string } {
    if (!params) return { valid: true }
    for (const [k, v] of Object.entries(params)) {
      if (typeof v === 'string' && UNSAFE_PARAM_PATTERN.test(v)) {
        return {
          valid: false,
          reason: `Rejected unsafe characters in skill parameter "${k}".`,
        }
      }
    }
    return { valid: true }
  }
}
