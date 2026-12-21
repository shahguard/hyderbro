import type { ActionTarget } from '../browser/action-engine/action-engine'
import type { PermissionCapability } from '../security/permissions/permissions'

export const SKILL_SCHEMA_VERSION = 1

export interface SavedSkillStep {
  id: string
  order: number
  action: string
  target: string
  semanticTarget?: ActionTarget
  inputValue?: string
  condition: string
  expectedResult: string
  enabled: boolean
}

export interface SavedSkillVersion {
  version: number
  savedAt: string
  note?: string
  preconditions: string[]
  expectedOutcomes: string[]
  steps: SavedSkillStep[]
}

export interface SkillRunHistoryEntry {
  id: string
  runAt: string
  ok: boolean
  completedSteps: number
  totalSteps: number
  error?: string
}

export interface SavedSkill {
  schemaVersion: number
  id: string
  name: string
  description: string
  domain: string
  createdAt: string
  updatedAt: string
  currentVersion: number
  approved: boolean
  preconditions: string[]
  expectedOutcomes: string[]
  requiredPermissions: PermissionCapability[]
  steps: SavedSkillStep[]
  versions: SavedSkillVersion[]
  history: SkillRunHistoryEntry[]
}
