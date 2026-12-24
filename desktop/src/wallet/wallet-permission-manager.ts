import crypto from 'node:crypto'
import type { DAppConnectionManager } from './dapp-connection-manager'
import type { WalletPermissionRequest } from './wallet-types'

export class WalletPermissionManager {
  private readonly requests = new Map<string, WalletPermissionRequest>()

  constructor(private readonly dapps: DAppConnectionManager) {}

  requestPermission(input: {
    origin: string
    method: WalletPermissionRequest['method']
    summary: string
    payloadPreview: Record<string, unknown>
  }): WalletPermissionRequest {
    const check = this.dapps.validateOrigin(input.origin)
    if (!check.ok) {
      throw new Error(check.warning || 'Untrusted DApp origin rejected.')
    }
    const req: WalletPermissionRequest = {
      id: crypto.randomUUID(),
      origin: check.origin,
      method: input.method,
      summary: input.summary,
      payloadPreview: input.payloadPreview,
      status: 'pending',
      createdAt: new Date().toISOString(),
      phishingWarning: check.warning,
    }
    this.requests.set(req.id, req)
    return { ...req }
  }

  decide(id: string, decision: 'approved' | 'rejected'): WalletPermissionRequest {
    const req = this.requests.get(id)
    if (!req) throw new Error(`Permission request not found: ${id}`)
    req.status = decision
    return { ...req }
  }

  listPending(): WalletPermissionRequest[] {
    return Array.from(this.requests.values())
      .filter((r) => r.status === 'pending')
      .map((r) => ({ ...r }))
  }
}
