import type { ResourceManager } from '../../browser/resource-manager/resource-manager'
import type { SkillDefinition, SkillResourceClass } from './skill-runtime-types'

export class SkillResourcePolicy {
  constructor(private readonly resourceManager: ResourceManager) {}

  getMaxConcurrentHeavyJobs(): number {
    const mode = this.resourceManager.getMode()
    if (mode === 'low-memory') return 1
    if (mode === 'balanced') return 2
    return 3
  }

  getEffectiveIdleTimeoutMs(def: SkillDefinition, configuredIdleMs: number): number {
    const mode = this.resourceManager.getMode()
    if (mode === 'low-memory' && def.resourceClass === 'heavy') {
      return Math.min(configuredIdleMs, 60_000)
    }
    return configuredIdleMs
  }

  canStartHeavyJob(activeHeavyJobs: number, resourceClass: SkillResourceClass): { ok: boolean; reason?: string } {
    if (resourceClass !== 'heavy') return { ok: true }
    const limit = this.getMaxConcurrentHeavyJobs()
    if (activeHeavyJobs >= limit) {
      return {
        ok: false,
        reason: `Heavy skill concurrency limit reached (${activeHeavyJobs}/${limit}) in ${this.resourceManager.getMode()} mode.`,
      }
    }
    return { ok: true }
  }
}
