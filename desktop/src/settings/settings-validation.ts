import type { GlassFlowSettingsState } from './settings-types'

export function validateSettingsPatch(patch: Partial<GlassFlowSettingsState>): {
  valid: boolean
  errors: string[]
} {
  const errors: string[] = []
  if (patch.appearance) {
    if (patch.appearance.fontSize !== undefined && (patch.appearance.fontSize < 8 || patch.appearance.fontSize > 48)) {
      errors.push('Font size must be between 8 and 48.')
    }
    if (patch.appearance.accentColor !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.appearance.accentColor)) {
      errors.push('Accent colour must be a valid 6-digit hex colour.')
    }
  }
  if (patch.glassflowAi?.maxContextChars !== undefined) {
    if (patch.glassflowAi.maxContextChars < 1000 || patch.glassflowAi.maxContextChars > 32000) {
      errors.push('AI maxContextChars must be between 1000 and 32000.')
    }
  }
  if (patch.system?.maxActiveTabs !== undefined) {
    if (patch.system.maxActiveTabs < 1 || patch.system.maxActiveTabs > 30) {
      errors.push('maxActiveTabs must be between 1 and 30.')
    }
  }
  return { valid: errors.length === 0, errors }
}
