import crypto from 'node:crypto'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { AuditLogger } from '../security/audit/audit-log'
import type { NormalizedWorkflowDraft } from './skill-normalizer'
import {
  SKILL_SCHEMA_VERSION,
  type SavedSkill,
  type SavedSkillStep,
  type SkillRunHistoryEntry,
} from './skill-types'
import { SkillVersionStore } from './skill-version-store'

export class SkillManager {
  constructor(
    private readonly store: SkillVersionStore,
    private readonly approvalGate: ApprovalGate,
    private readonly audit?: AuditLogger,
  ) {}

  createFromDraft(
    draft: NormalizedWorkflowDraft,
    description = 'Recorded workflow skill',
    approved = false,
  ): SavedSkill {
    const now = new Date().toISOString()
    const steps: SavedSkillStep[] = draft.steps.map((s, idx) => ({
      id: s.id || crypto.randomUUID(),
      order: idx + 1,
      action: s.action,
      target: s.targetDescription,
      semanticTarget: s.semanticTarget,
      inputValue: s.inputValue,
      condition: s.condition,
      expectedResult: s.expectedResult,
      enabled: s.enabled,
    }))

    const preconditions = Array.isArray(draft.preconditions) ? [...draft.preconditions] : []
    const skill: SavedSkill = {
      schemaVersion: SKILL_SCHEMA_VERSION,
      id: crypto.randomUUID(),
      name: draft.name,
      description,
      domain: draft.domain,
      createdAt: now,
      updatedAt: now,
      currentVersion: 1,
      approved,
      preconditions,
      expectedOutcomes: [steps[steps.length - 1]?.expectedResult || 'Workflow completed'],
      requiredPermissions: ['browser.observe', 'browser.interact'],
      steps,
      versions: [
        {
          version: 1,
          savedAt: now,
          note: 'Initial version from workflow recording',
          preconditions: [...preconditions],
          expectedOutcomes: [steps[steps.length - 1]?.expectedResult || 'Workflow completed'],
          steps: structuredClone(steps),
        },
      ],
      history: [],
    }

    this.store.save(skill)
    this.audit?.record({
      actor: 'user',
      action: 'skill.created',
      target: skill.id,
      outcome: 'succeeded',
      severity: 'info',
      details: { name: skill.name, stepCount: steps.length },
    })
    return skill
  }

  listSkills(): SavedSkill[] {
    return this.store.list()
  }

  getSkill(id: string): SavedSkill | undefined {
    return this.store.get(id)
  }

  /**
   * Updates steps on a skill. AI actors cannot silently modify an approved skill
   * without an approved ApprovalGate id.
   */
  updateSteps(
    skillId: string,
    steps: SavedSkillStep[],
    actor: 'user' | 'agent' = 'user',
    approvalId?: string,
  ): SavedSkill {
    const skill = this.requireSkill(skillId)
    if (skill.approved && actor === 'agent') {
      if (!approvalId) {
        const req = this.approvalGate.requestApproval({
          kind: 'skill_mutation',
          summary: `Modify approved skill "${skill.name}"`,
          target: skillId,
          payloadPreview: { skillId, newStepCount: steps.length },
        })
        throw new Error(`Approval required to modify approved skill (approvalId: ${req.id}).`)
      }
      this.approvalGate.assertApproved(approvalId)
    }

    skill.steps = steps.map((s, idx) => ({ ...s, order: idx + 1 }))
    skill.updatedAt = new Date().toISOString()
    this.store.save(skill)
    this.audit?.record({
      actor,
      action: 'skill.steps_updated',
      target: skillId,
      outcome: 'succeeded',
      severity: 'info',
      details: { stepCount: skill.steps.length },
    })
    return skill
  }

  saveNewVersion(skillId: string, note?: string): SavedSkill {
    const skill = this.requireSkill(skillId)
    const nextVersion = skill.currentVersion + 1
    const now = new Date().toISOString()
    skill.currentVersion = nextVersion
    skill.updatedAt = now
    skill.versions.push({
      version: nextVersion,
      savedAt: now,
      note,
      preconditions: [...skill.preconditions],
      expectedOutcomes: [...skill.expectedOutcomes],
      steps: structuredClone(skill.steps),
    })
    this.store.save(skill)
    this.audit?.record({
      actor: 'user',
      action: 'skill.version_saved',
      target: skillId,
      outcome: 'succeeded',
      severity: 'info',
      details: { version: nextVersion, note },
    })
    return skill
  }

  restoreVersion(skillId: string, version: number): SavedSkill {
    const skill = this.requireSkill(skillId)
    const found = skill.versions.find((v) => v.version === version)
    if (!found) {
      throw new Error(`Version ${version} not found for skill ${skillId}`)
    }
    skill.steps = structuredClone(found.steps)
    skill.preconditions = [...found.preconditions]
    skill.expectedOutcomes = [...found.expectedOutcomes]
    skill.updatedAt = new Date().toISOString()
    this.store.save(skill)
    this.audit?.record({
      actor: 'user',
      action: 'skill.version_restored',
      target: skillId,
      outcome: 'succeeded',
      severity: 'info',
      details: { restoredVersion: version },
    })
    return skill
  }

  recordRun(skillId: string, entry: Omit<SkillRunHistoryEntry, 'id' | 'runAt'>): SavedSkill {
    const skill = this.requireSkill(skillId)
    skill.history.unshift({
      id: crypto.randomUUID(),
      runAt: new Date().toISOString(),
      ...entry,
    })
    if (skill.history.length > 30) skill.history.pop()
    skill.updatedAt = new Date().toISOString()
    this.store.save(skill)
    return skill
  }

  deleteSkill(skillId: string): boolean {
    return this.store.delete(skillId)
  }

  private requireSkill(skillId: string): SavedSkill {
    const s = this.store.get(skillId)
    if (!s) throw new Error(`Skill not found: ${skillId}`)
    return s
  }
}
