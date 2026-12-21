import type { AgentBrowserAdapter } from '../agent/orchestrator/orchestrator'
import type { AgentPolicyEngine } from '../agent/policy-engine/policy-engine'
import type { BrowserActionRequest } from '../browser/action-engine/action-engine'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { AuditLogger } from '../security/audit/audit-log'
import { proposeStepRecovery, type SkillRecoveryProposal } from './recovery/skill-recovery'
import type { SkillManager } from './skill-manager'
import type { SavedSkill, SavedSkillStep } from './skill-types'

export interface ReplayStepResult {
  stepId: string
  order: number
  action: string
  status: 'completed' | 'skipped' | 'awaiting_approval' | 'blocked' | 'failed'
  approvalId?: string
  recoveryProposal?: SkillRecoveryProposal
  error?: string
}

export interface SkillReplayResult {
  ok: boolean
  skillId: string
  skillName: string
  results: ReplayStepResult[]
  recoveryProposals: SkillRecoveryProposal[]
  pausedForApproval?: boolean
}

export class SkillRunner {
  constructor(
    private readonly skillManager: SkillManager,
    private readonly browser: AgentBrowserAdapter,
    private readonly policy: AgentPolicyEngine,
    private readonly approvalGate: ApprovalGate,
    private readonly audit: AuditLogger,
  ) {}

  findMatchingSkill(query: string): SavedSkill | undefined {
    const q = query.toLowerCase().trim()
    return this.skillManager
      .listSkills()
      .find((s) => s.name.toLowerCase().includes(q) || q.includes(s.name.toLowerCase()))
  }

  async replaySkill(
    tabId: string,
    skillId: string,
    approvedStepIds = new Set<string>(),
  ): Promise<SkillReplayResult> {
    const skill = this.skillManager.getSkill(skillId)
    if (!skill) {
      throw new Error(`Saved skill not found: ${skillId}`)
    }

    const results: ReplayStepResult[] = []
    const recoveryProposals: SkillRecoveryProposal[] = []
    let completedCount = 0

    for (const step of skill.steps) {
      if (!step.enabled) {
        results.push({ stepId: step.id, order: step.order, action: step.action, status: 'skipped' })
        continue
      }

      const obsRes = await this.browser.observeTab(tabId, { includeAccessibilityTree: false })
      if (!obsRes.ok || !obsRes.observation) {
        results.push({
          stepId: step.id,
          order: step.order,
          action: step.action,
          status: 'failed',
          error: obsRes.error ?? 'Observation failed',
        })
        this.skillManager.recordRun(skill.id, {
          ok: false,
          completedSteps: completedCount,
          totalSteps: skill.steps.length,
          error: obsRes.error,
        })
        return { ok: false, skillId: skill.id, skillName: skill.name, results, recoveryProposals }
      }

      const kind = this.mapStepKind(step)
      const evalRes = this.policy.evaluateStep(obsRes.observation, {
        kind,
        label: step.target,
        url: kind === 'navigate' ? step.target : undefined,
      })

      if (!evalRes.allowed) {
        results.push({
          stepId: step.id,
          order: step.order,
          action: step.action,
          status: 'blocked',
          error: evalRes.reason,
        })
        this.skillManager.recordRun(skill.id, {
          ok: false,
          completedSteps: completedCount,
          totalSteps: skill.steps.length,
          error: evalRes.reason,
        })
        return { ok: false, skillId: skill.id, skillName: skill.name, results, recoveryProposals }
      }

      if (evalRes.requiresApproval && !approvedStepIds.has(step.id)) {
        const req = this.approvalGate.requestApproval({
          kind: 'skill_execute_external',
          summary: `Replay step ${step.order}: ${step.action} ${step.target}`,
          target: obsRes.observation.url,
          payloadPreview: { skillId: skill.id, stepId: step.id },
        })
        results.push({
          stepId: step.id,
          order: step.order,
          action: step.action,
          status: 'awaiting_approval',
          approvalId: req.id,
        })
        return {
          ok: false,
          skillId: skill.id,
          skillName: skill.name,
          results,
          recoveryProposals,
          pausedForApproval: true,
        }
      }

      if (kind === 'navigate') {
        const nav = this.browser.navigate(tabId, step.target)
        if (!nav.ok) {
          results.push({
            stepId: step.id,
            order: step.order,
            action: step.action,
            status: 'failed',
            error: nav.error,
          })
          this.skillManager.recordRun(skill.id, {
            ok: false,
            completedSteps: completedCount,
            totalSteps: skill.steps.length,
            error: nav.error,
          })
          return { ok: false, skillId: skill.id, skillName: skill.name, results, recoveryProposals }
        }
        completedCount++
        results.push({ stepId: step.id, order: step.order, action: step.action, status: 'completed' })
        continue
      }

      const actionReq = this.toBrowserAction(step)
      const actRes = await this.browser.executeAction(tabId, actionReq)
      if (!actRes.ok) {
        const freshObs = await this.browser.observeTab(tabId, { includeAccessibilityTree: false })
        const proposal = freshObs.observation ? proposeStepRecovery(step, freshObs.observation) : null
        if (proposal) recoveryProposals.push(proposal)

        results.push({
          stepId: step.id,
          order: step.order,
          action: step.action,
          status: 'failed',
          recoveryProposal: proposal ?? undefined,
          error: actRes.error ?? 'Step failed',
        })
        this.skillManager.recordRun(skill.id, {
          ok: false,
          completedSteps: completedCount,
          totalSteps: skill.steps.length,
          error: actRes.error,
        })
        return { ok: false, skillId: skill.id, skillName: skill.name, results, recoveryProposals }
      }

      completedCount++
      results.push({ stepId: step.id, order: step.order, action: step.action, status: 'completed' })
    }

    this.skillManager.recordRun(skill.id, {
      ok: true,
      completedSteps: completedCount,
      totalSteps: skill.steps.length,
    })
    this.audit.record({
      actor: 'skill',
      action: 'skill.replayed',
      target: skill.id,
      outcome: 'succeeded',
      severity: 'info',
      details: { skillName: skill.name, completedCount },
    })

    return { ok: true, skillId: skill.id, skillName: skill.name, results, recoveryProposals }
  }

  private mapStepKind(step: SavedSkillStep): 'navigate' | 'click' | 'type' | 'select' | 'scroll' | 'wait' {
    const a = step.action.toLowerCase()
    if (a === 'navigate') return 'navigate'
    if (a === 'type' || a === 'fill') return 'type'
    if (a === 'select') return 'select'
    if (a === 'scroll') return 'scroll'
    if (a === 'wait') return 'wait'
    return 'click'
  }

  private toBrowserAction(step: SavedSkillStep): BrowserActionRequest {
    const kind = this.mapStepKind(step)
    if (kind === 'scroll') return { type: 'scroll', scrollDeltaY: 400 }
    if (kind === 'wait') return { type: 'wait', waitMs: 500 }
    return {
      type: kind === 'type' ? 'type' : kind === 'select' ? 'select' : 'click',
      target: step.semanticTarget ?? { textContext: step.target },
      value: step.inputValue,
      clearFirst: true,
    }
  }
}
