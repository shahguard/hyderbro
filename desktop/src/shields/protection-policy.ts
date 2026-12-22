import type { ProtectionLevel } from './shields-types'

export class ProtectionPolicy {
  private globalEnabled = true
  private level: ProtectionLevel = 'standard'
  private exceptions = new Set<string>()
  private blockThirdPartyCookies = true

  setGlobalEnabled(enabled: boolean): void {
    this.globalEnabled = enabled
  }

  isGlobalEnabled(): boolean {
    return this.globalEnabled
  }

  setLevel(level: ProtectionLevel): void {
    this.level = level
  }

  getLevel(): ProtectionLevel {
    return this.level
  }

  setBlockThirdPartyCookies(block: boolean): void {
    this.blockThirdPartyCookies = block
  }

  shouldBlockThirdPartyCookies(): boolean {
    return this.globalEnabled && this.blockThirdPartyCookies
  }

  setSiteException(host: string, allowed: boolean): void {
    const norm = host.toLowerCase().trim()
    if (!norm) return
    if (allowed) this.exceptions.add(norm)
    else this.exceptions.delete(norm)
  }

  isSiteAllowed(host: string): boolean {
    if (!this.globalEnabled) return true
    const norm = host.toLowerCase().trim()
    if (!norm) return false
    for (const ex of this.exceptions) {
      if (norm === ex || norm.endsWith(`.${ex}`)) return true
    }
    return false
  }

  listExceptions(): string[] {
    return Array.from(this.exceptions.values()).sort()
  }

  loadExceptions(hosts: string[]): void {
    this.exceptions = new Set(hosts.map((h) => h.toLowerCase().trim()).filter(Boolean))
  }
}
