import type { DAppConnectionRecord } from './wallet-types'

const SUSPICIOUS_ORIGIN_PATTERNS = [/claim-airdrop/i, /wallet-drainer/i, /free-eth/i, /seed-verify/i]

export class DAppConnectionManager {
  private readonly connections = new Map<string, DAppConnectionRecord>()

  validateOrigin(rawOrigin: string): { ok: boolean; origin: string; warning?: string } {
    try {
      const u = new URL(rawOrigin)
      const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal)) {
        return { ok: false, origin: rawOrigin, warning: 'Only HTTPS (or localhost) DApp origins are permitted.' }
      }
      const suspicious = SUSPICIOUS_ORIGIN_PATTERNS.some((re) => re.test(u.hostname) || re.test(u.pathname))
      return {
        ok: true,
        origin: u.origin,
        warning: suspicious ? 'Warning: Origin matches suspicious phishing patterns. Verify carefully.' : undefined,
      }
    } catch {
      return { ok: false, origin: rawOrigin, warning: 'Invalid DApp origin URL.' }
    }
  }

  connect(origin: string, accounts: string[], chainId: number): DAppConnectionRecord {
    const check = this.validateOrigin(origin)
    if (!check.ok) throw new Error(check.warning || 'Invalid origin')
    const now = new Date().toISOString()
    const rec: DAppConnectionRecord = {
      origin: check.origin,
      accounts: [...accounts],
      chainId,
      connectedAt: this.connections.get(check.origin)?.connectedAt ?? now,
      lastUsedAt: now,
    }
    this.connections.set(check.origin, rec)
    return { ...rec }
  }

  getConnection(origin: string): DAppConnectionRecord | null {
    const rec = this.connections.get(origin)
    return rec ? { ...rec } : null
  }

  listConnections(): DAppConnectionRecord[] {
    return Array.from(this.connections.values()).map((c) => ({ ...c }))
  }

  disconnect(origin: string): boolean {
    return this.connections.delete(origin)
  }

  clearAll(): void {
    this.connections.clear()
  }
}
