import type { DebuggerLike } from '../accessibility/ax-reader'

export interface ManagedDebuggerTarget {
  isDestroyed(): boolean
  debugger: DebuggerLike & {
    on?(event: 'detach', listener: (event: unknown, reason: string) => void): void
    removeListener?(event: 'detach', listener: (event: unknown, reason: string) => void): void
  }
}

interface CdpSessionEntry {
  tabId: string
  target: ManagedDebuggerTarget
  attached: boolean
  enabledDomains: Set<string>
  detachListener?: (event: unknown, reason: string) => void
}

/**
 * Manages persistent CDP debugger sessions per tab so repeated observations
 * reuse an attached session instead of paying attach/detach overhead each time.
 */
export class CdpSessionManager {
  private readonly sessions = new Map<string, CdpSessionEntry>()

  ensureAttached(tabId: string, target: ManagedDebuggerTarget): DebuggerLike {
    if (target.isDestroyed()) {
      this.cleanupTab(tabId)
      throw new Error(`Cannot attach CDP to destroyed WebContents for tab ${tabId}`)
    }

    let entry = this.sessions.get(tabId)
    if (!entry || entry.target !== target) {
      if (entry) {
        this.cleanupTab(tabId)
      }
      entry = {
        tabId,
        target,
        attached: false,
        enabledDomains: new Set(),
      }
      this.sessions.set(tabId, entry)
    }

    if (!entry.detachListener && typeof target.debugger.on === 'function') {
      const listener = () => {
        if (entry) {
          entry.attached = false
          entry.enabledDomains.clear()
        }
      }
      entry.detachListener = listener
      target.debugger.on('detach', listener)
    }

    if (!target.debugger.isAttached()) {
      target.debugger.attach('1.3')
      entry.attached = true
      entry.enabledDomains.clear()
    } else {
      entry.attached = true
    }

    return target.debugger
  }

  async sendCommand<T = unknown>(
    tabId: string,
    target: ManagedDebuggerTarget,
    method: string,
    params?: Record<string, unknown>,
    requiredDomain?: string,
  ): Promise<T> {
    const dbg = this.ensureAttached(tabId, target)
    const entry = this.sessions.get(tabId)!

    if (requiredDomain && !entry.enabledDomains.has(requiredDomain)) {
      await dbg.sendCommand(`${requiredDomain}.enable`)
      entry.enabledDomains.add(requiredDomain)
    }

    try {
      return (await dbg.sendCommand(method, params)) as T
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // Recover once if the debugger detached unexpectedly mid-flight
      if (/detach|target closed|not attached/i.test(msg) && !target.isDestroyed()) {
        entry.attached = false
        entry.enabledDomains.clear()
        const retryDbg = this.ensureAttached(tabId, target)
        if (requiredDomain) {
          await retryDbg.sendCommand(`${requiredDomain}.enable`)
          entry.enabledDomains.add(requiredDomain)
        }
        return (await retryDbg.sendCommand(method, params)) as T
      }
      throw err
    }
  }

  isAttached(tabId: string): boolean {
    const entry = this.sessions.get(tabId)
    if (!entry || entry.target.isDestroyed()) return false
    return entry.attached && entry.target.debugger.isAttached()
  }

  cleanupTab(tabId: string): void {
    const entry = this.sessions.get(tabId)
    if (!entry) return
    if (!entry.target.isDestroyed()) {
      if (entry.detachListener && typeof entry.target.debugger.removeListener === 'function') {
        entry.target.debugger.removeListener('detach', entry.detachListener)
      }
      if (entry.target.debugger.isAttached()) {
        try {
          entry.target.debugger.detach()
        } catch {
          // Ignore detach errors during teardown
        }
      }
    }
    entry.attached = false
    entry.enabledDomains.clear()
    this.sessions.delete(tabId)
  }

  destroyAll(): void {
    for (const tabId of Array.from(this.sessions.keys())) {
      this.cleanupTab(tabId)
    }
  }
}
