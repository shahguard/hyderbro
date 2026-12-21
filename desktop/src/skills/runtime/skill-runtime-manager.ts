import crypto from 'node:crypto'
import type { ResourceManager } from '../../browser/resource-manager/resource-manager'
import type { ApprovalGate } from '../../security/approval-gate/approval-gate'
import type { AuditLogger } from '../../security/audit/audit-log'
import { SkillProcessManager, type SkillAdapterLifecycle } from './skill-process-manager'
import { SkillResourcePolicy } from './skill-resource-policy'
import { SkillRuntimeMonitor } from './skill-runtime-monitor'
import { SkillRuntimePolicy } from './skill-runtime-policy'
import { SkillRuntimeRegistry } from './skill-runtime-registry'
import { SkillRuntimeStateStore } from './skill-runtime-state'
import type {
  SkillDefinition,
  SkillExecutionRecord,
  SkillListFilter,
  SkillRuntimeSnapshot,
  SkillUserPreferences,
} from './skill-runtime-types'

export class SkillRuntimeManager {
  readonly registry: SkillRuntimeRegistry
  readonly stateStore: SkillRuntimeStateStore
  readonly policy = new SkillRuntimePolicy()
  readonly resourcePolicy: SkillResourcePolicy
  readonly processManager = new SkillProcessManager()
  private readonly monitor: SkillRuntimeMonitor
  private readonly history = new Map<string, SkillExecutionRecord[]>()

  constructor(
    resourceManager: ResourceManager,
    private readonly approvalGate: ApprovalGate,
    private readonly audit?: AuditLogger,
    options?: {
      preferencesPath?: string
      monitorIntervalMs?: number
      registry?: SkillRuntimeRegistry
    },
  ) {
    this.registry = options?.registry ?? new SkillRuntimeRegistry()
    this.stateStore = new SkillRuntimeStateStore(options?.preferencesPath)
    this.resourcePolicy = new SkillResourcePolicy(resourceManager)
    this.monitor = new SkillRuntimeMonitor(options?.monitorIntervalMs ?? 15_000, async () => {
      await this.sweepIdleSkills()
    })
  }

  registerAdapter(skillId: string, adapter: SkillAdapterLifecycle): void {
    this.processManager.registerAdapter(skillId, adapter)
  }

  /**
   * User-only toggle: AI Agent can never override user's enabled/disabled preference.
   */
  async setUserEnabled(skillId: string, enabled: boolean): Promise<SkillRuntimeSnapshot> {
    const def = this.requireDef(skillId)
    this.stateStore.setPreferences(def, { enabled })
    if (!enabled) {
      await this.processManager.stop(skillId, false)
      this.monitor.stopIfIdle(this.processManager.listInstances().length > 0)
    }
    this.audit?.record({
      actor: 'user',
      action: enabled ? 'skill.enabled' : 'skill.disabled',
      target: skillId,
      outcome: 'succeeded',
      severity: 'info',
    })
    return this.getSnapshot(skillId)!
  }

  setUserPreferences(skillId: string, patch: Partial<SkillUserPreferences>): SkillRuntimeSnapshot {
    const def = this.requireDef(skillId)
    this.stateStore.setPreferences(def, patch)
    this.audit?.record({
      actor: 'user',
      action: 'skill.preferences_updated',
      target: skillId,
      outcome: 'succeeded',
      severity: 'info',
    })
    return this.getSnapshot(skillId)!
  }

  async startSkill(
    skillId: string,
    actor: 'user' | 'agent',
    approvalId?: string,
  ): Promise<{ ok: boolean; snapshot?: SkillRuntimeSnapshot; approvalRequiredId?: string; error?: string }> {
    const def = this.requireDef(skillId)
    const prefs = this.stateStore.getPreferences(def)
    const auth = this.policy.canActivate(def, prefs, actor)
    if (!auth.allowed) {
      this.audit?.record({
        actor,
        action: 'skill.start_blocked',
        target: skillId,
        outcome: 'blocked',
        severity: 'warning',
        details: { reason: auth.reason },
      })
      return { ok: false, error: auth.reason }
    }

    if (def.requiresApproval && actor === 'agent') {
      if (!approvalId) {
        const req = this.approvalGate.requestApproval({
          kind: 'skill_execute_external',
          summary: `Start skill "${def.name}"`,
          target: skillId,
          payloadPreview: { skillId, actor },
        })
        return { ok: false, approvalRequiredId: req.id, error: 'User approval required to start this skill.' }
      }
      this.approvalGate.assertApproved(approvalId)
    }

    const activeHeavy = this.countActiveHeavyJobs()
    const resCheck = this.resourcePolicy.canStartHeavyJob(activeHeavy, def.resourceClass)
    if (!resCheck.ok) {
      return { ok: false, error: resCheck.reason }
    }

    try {
      await this.processManager.ensureStarted(def)
      this.monitor.ensureRunning()
      this.audit?.record({
        actor,
        action: 'skill.started',
        target: skillId,
        outcome: 'succeeded',
        severity: 'info',
      })
      return { ok: true, snapshot: this.getSnapshot(skillId)! }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.audit?.record({
        actor,
        action: 'skill.start_failed',
        target: skillId,
        outcome: 'failed',
        severity: 'warning',
        details: { error: msg },
      })
      return { ok: false, snapshot: this.getSnapshot(skillId)!, error: msg }
    }
  }

  async stopSkill(
    skillId: string,
    actor: 'user' | 'agent',
    force = false,
  ): Promise<{ ok: boolean; snapshot?: SkillRuntimeSnapshot; error?: string }> {
    this.requireDef(skillId)
    const res = await this.processManager.stop(skillId, force)
    this.monitor.stopIfIdle(this.processManager.listInstances().length > 0)
    this.audit?.record({
      actor,
      action: 'skill.stopped',
      target: skillId,
      outcome: res.stopped ? 'succeeded' : 'blocked',
      severity: 'info',
      details: res.reason ? { reason: res.reason } : undefined,
    })
    return {
      ok: res.stopped,
      snapshot: this.getSnapshot(skillId),
      error: res.reason,
    }
  }

  async executeSkillJob<T>(
    skillId: string,
    actor: 'user' | 'agent',
    params: Record<string, unknown> | undefined,
    jobFn: () => Promise<T>,
    approvalId?: string,
  ): Promise<{ ok: boolean; result?: T; approvalRequiredId?: string; error?: string }> {
    const paramCheck = this.policy.validateParameters(params)
    if (!paramCheck.valid) {
      this.audit?.record({
        actor,
        action: 'skill.invalid_params',
        target: skillId,
        outcome: 'blocked',
        severity: 'critical',
        details: { reason: paramCheck.reason },
      })
      return { ok: false, error: paramCheck.reason }
    }

    const startRes = await this.startSkill(skillId, actor, approvalId)
    if (!startRes.ok) {
      return { ok: false, approvalRequiredId: startRes.approvalRequiredId, error: startRes.error }
    }

    const recId = crypto.randomUUID()
    const startedAt = Date.now()
    this.processManager.markJobStarted(skillId)

    try {
      const result = await jobFn()
      this.processManager.markJobFinished(skillId)
      this.pushHistory(skillId, {
        id: recId,
        skillId,
        actor,
        startedAt: new Date(startedAt).toISOString(),
        finishedAt: new Date().toISOString(),
        ok: true,
        durationMs: Date.now() - startedAt,
      })
      return { ok: true, result }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.processManager.markJobFinished(skillId, msg)
      this.pushHistory(skillId, {
        id: recId,
        skillId,
        actor,
        startedAt: new Date(startedAt).toISOString(),
        finishedAt: new Date().toISOString(),
        ok: false,
        durationMs: Date.now() - startedAt,
        error: msg,
      })
      return { ok: false, error: msg }
    }
  }

  async sweepIdleSkills(now = Date.now()): Promise<string[]> {
    const unloaded: string[] = []
    for (const inst of this.processManager.listInstances()) {
      if (inst.activeJobs > 0 || inst.status === 'running' || inst.status === 'starting') continue
      const def = this.registry.get(inst.skillId)
      if (!def) continue
      const prefs = this.stateStore.getPreferences(def)
      const effectiveTimeout = this.resourcePolicy.getEffectiveIdleTimeoutMs(def, prefs.idleTimeoutMs)
      if (inst.lastUsedAt !== null && now - inst.lastUsedAt >= effectiveTimeout) {
        const res = await this.processManager.stop(inst.skillId, false)
        if (res.stopped) {
          unloaded.push(inst.skillId)
          this.audit?.record({
            actor: 'system',
            action: 'skill.idle_unloaded',
            target: inst.skillId,
            outcome: 'succeeded',
            severity: 'info',
            details: { effectiveTimeoutMs: effectiveTimeout },
          })
        }
      }
    }
    this.monitor.stopIfIdle(this.processManager.listInstances().length > 0)
    return unloaded
  }

  getSnapshot(skillId: string): SkillRuntimeSnapshot | undefined {
    const def = this.registry.get(skillId)
    if (!def) return undefined
    const prefs = this.stateStore.getPreferences(def)
    const inst = this.processManager.getInstance(skillId)
    return {
      definition: def,
      preferences: prefs,
      status: inst?.status ?? 'ready',
      activeJobs: inst?.activeJobs ?? 0,
      lastUsedAt: inst?.lastUsedAt ? new Date(inst.lastUsedAt).toISOString() : null,
      lastError: inst?.lastError ?? null,
      instanceId: inst?.instanceId ?? null,
      recentHistory: [...(this.history.get(skillId) ?? [])],
    }
  }

  listSkills(filter: SkillListFilter = 'all'): SkillRuntimeSnapshot[] {
    const all = this.registry
      .list()
      .map((d) => this.getSnapshot(d.id)!)
      .filter(Boolean)

    return all.filter((s) => {
      if (filter === 'enabled') return s.preferences.enabled
      if (filter === 'disabled') return !s.preferences.enabled
      if (filter === 'running') return s.status === 'running' || s.status === 'idle' || s.status === 'starting'
      if (filter === 'available') return s.definition.installed
      if (filter === 'error') return s.status === 'error'
      return true
    })
  }

  async shutdown(): Promise<void> {
    this.monitor.shutdown()
    await this.processManager.stopAll()
  }

  private countActiveHeavyJobs(): number {
    let count = 0
    for (const inst of this.processManager.listInstances()) {
      const def = this.registry.get(inst.skillId)
      if (def?.resourceClass === 'heavy' && inst.activeJobs > 0) {
        count += inst.activeJobs
      }
    }
    return count
  }

  private pushHistory(skillId: string, rec: SkillExecutionRecord): void {
    const arr = this.history.get(skillId) ?? []
    arr.unshift(rec)
    if (arr.length > 20) arr.pop()
    this.history.set(skillId, arr)
  }

  private requireDef(skillId: string): SkillDefinition {
    const def = this.registry.get(skillId)
    if (!def) throw new Error(`Skill not found: ${skillId}`)
    return def
  }
}
