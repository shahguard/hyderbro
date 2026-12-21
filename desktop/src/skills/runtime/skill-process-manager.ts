import crypto from 'node:crypto'
import type { SkillDefinition, SkillRuntimeStatus } from './skill-runtime-types'

export interface SkillAdapterLifecycle {
  start?: () => Promise<void> | void
  stop?: () => Promise<void> | void
}

export interface ManagedSkillInstance {
  skillId: string
  instanceId: string
  status: SkillRuntimeStatus
  activeJobs: number
  lastUsedAt: number | null
  lastError: string | null
  adapter?: SkillAdapterLifecycle
}

export class SkillProcessManager {
  private readonly instances = new Map<string, ManagedSkillInstance>()
  private readonly startingLocks = new Map<string, Promise<ManagedSkillInstance>>()
  private readonly adapters = new Map<string, SkillAdapterLifecycle>()

  registerAdapter(skillId: string, adapter: SkillAdapterLifecycle): void {
    this.adapters.set(skillId, adapter)
  }

  getInstance(skillId: string): ManagedSkillInstance | undefined {
    return this.instances.get(skillId)
  }

  listInstances(): ManagedSkillInstance[] {
    return Array.from(this.instances.values())
  }

  async ensureStarted(def: SkillDefinition): Promise<ManagedSkillInstance> {
    const existing = this.instances.get(def.id)
    if (existing && (existing.status === 'running' || existing.status === 'idle')) {
      return existing
    }

    // Deduplicate concurrent start requests so duplicate processes are never spawned
    const inFlight = this.startingLocks.get(def.id)
    if (inFlight) return inFlight

    const promise = this.startInternal(def)
    this.startingLocks.set(def.id, promise)
    try {
      return await promise
    } finally {
      this.startingLocks.delete(def.id)
    }
  }

  private async startInternal(def: SkillDefinition): Promise<ManagedSkillInstance> {
    const adapter = this.adapters.get(def.id)
    const entry: ManagedSkillInstance = {
      skillId: def.id,
      instanceId: crypto.randomUUID(),
      status: 'starting',
      activeJobs: 0,
      lastUsedAt: Date.now(),
      lastError: null,
      adapter,
    }
    this.instances.set(def.id, entry)

    try {
      if (adapter?.start) {
        await adapter.start()
      }
      entry.status = 'idle'
      entry.lastUsedAt = Date.now()
      return entry
    } catch (err) {
      entry.status = 'error'
      entry.lastError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  async stop(skillId: string, force = false): Promise<{ stopped: boolean; reason?: string }> {
    const entry = this.instances.get(skillId)
    if (!entry) return { stopped: true }
    if (entry.activeJobs > 0 && !force) {
      return { stopped: false, reason: `Skill "${skillId}" has ${entry.activeJobs} active job(s).` }
    }

    entry.status = 'stopping'
    try {
      if (entry.adapter?.stop) {
        await entry.adapter.stop()
      }
    } catch (err) {
      entry.status = 'error'
      entry.lastError = err instanceof Error ? err.message : String(err)
      return { stopped: false, reason: entry.lastError }
    }

    this.instances.delete(skillId)
    return { stopped: true }
  }

  markJobStarted(skillId: string): void {
    const entry = this.instances.get(skillId)
    if (!entry) return
    entry.activeJobs++
    entry.status = 'running'
    entry.lastUsedAt = Date.now()
  }

  markJobFinished(skillId: string, error?: string): void {
    const entry = this.instances.get(skillId)
    if (!entry) return
    entry.activeJobs = Math.max(0, entry.activeJobs - 1)
    entry.lastUsedAt = Date.now()
    if (error) {
      entry.status = 'error'
      entry.lastError = error
    } else {
      entry.status = entry.activeJobs > 0 ? 'running' : 'idle'
      entry.lastError = null
    }
  }

  async stopAll(): Promise<void> {
    for (const id of Array.from(this.instances.keys())) {
      await this.stop(id, true)
    }
  }
}
