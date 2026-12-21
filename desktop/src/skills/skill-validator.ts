import { validateNavigationUrl } from '../url-validator'
import { SKILL_SCHEMA_VERSION, type SavedSkill, type SavedSkillStep } from './skill-types'

export function validateSkillSteps(steps: SavedSkillStep[]): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  if (!Array.isArray(steps) || steps.length === 0) {
    errors.push('Skill must contain at least one step.')
    return { valid: false, errors }
  }

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    if (!s.id) errors.push(`Step ${i + 1} is missing an id.`)
    if (!s.action?.trim()) errors.push(`Step ${i + 1} is missing an action.`)
    if (!s.target?.trim()) errors.push(`Step ${i + 1} is missing a target.`)
    if (!s.expectedResult?.trim()) errors.push(`Step ${i + 1} is missing an expectedResult.`)

    if (s.action.toLowerCase() === 'navigate') {
      const navCheck = validateNavigationUrl(s.target)
      if (!navCheck.ok) {
        errors.push(`Step ${i + 1} invalid Navigate target: ${navCheck.error}`)
      }
    }
  }

  return { valid: errors.length === 0, errors }
}

export function validateSavedSkill(skill: SavedSkill): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  if (skill.schemaVersion !== SKILL_SCHEMA_VERSION) {
    errors.push(`Unsupported skill schemaVersion: ${skill.schemaVersion}`)
  }
  if (!skill.id?.trim()) errors.push('Skill id is required.')
  if (!skill.name?.trim()) errors.push('Skill name is required.')
  if (skill.currentVersion < 1) errors.push('Skill currentVersion must be >= 1.')

  const stepCheck = validateSkillSteps(skill.steps)
  if (!stepCheck.valid) {
    errors.push(...stepCheck.errors)
  }

  return { valid: errors.length === 0, errors }
}
