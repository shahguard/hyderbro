export class SkillRuntimeMonitor {
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly checkIntervalMs = 15_000,
    private readonly onTick: () => Promise<void> | void,
  ) {}

  ensureRunning(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.onTick()
    }, this.checkIntervalMs)
    if (typeof this.timer.unref === 'function') {
      this.timer.unref()
    }
  }

  stopIfIdle(hasLoadedInstances: boolean): void {
    if (!hasLoadedInstances && this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  shutdown(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
