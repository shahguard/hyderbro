export type SkillRuntimeStatus =
  | 'ready'
  | 'starting'
  | 'running'
  | 'idle'
  | 'stopping'
  | 'error'

export type SkillResourceClass = 'lightweight' | 'standard' | 'heavy'

export type SkillCategory =
  | 'browser'
  | 'ocr'
  | 'screenshot'
  | 'file-processing'
  | 'api-discovery'
  | 'agent-research'

export interface SkillExecutionRecord {
  id: string
  skillId: string
  actor: 'user' | 'agent'
  startedAt: string
  finishedAt?: string
  ok: boolean
  durationMs?: number
  error?: string
}

export interface SkillDefinition {
  id: string
  name: string
  description: string
  category: SkillCategory
  resourceClass: SkillResourceClass
  installed: boolean
  defaultIdleTimeoutMs: number
  defaultAutoActivate: boolean
  requiresApproval: boolean
  capabilities: string[]
}

export interface SkillUserPreferences {
  enabled: boolean
  agentActivationAllowed: boolean
  autoActivate: boolean
  idleTimeoutMs: number
}

export interface SkillRuntimeSnapshot {
  definition: SkillDefinition
  preferences: SkillUserPreferences
  status: SkillRuntimeStatus
  activeJobs: number
  lastUsedAt: string | null
  lastError: string | null
  instanceId: string | null
  recentHistory: SkillExecutionRecord[]
}

export type SkillListFilter =
  | 'all'
  | 'enabled'
  | 'disabled'
  | 'running'
  | 'available'
  | 'error'
