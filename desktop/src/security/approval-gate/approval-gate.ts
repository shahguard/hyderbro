import crypto from 'node:crypto'
import type { AuditLogger } from '../audit/audit-log'

export type ApprovalKind =
  | 'social_publish'
  | 'send_reply'
  | 'skill_mutation'
  | 'skill_execute_external'
  | 'wallet_sign'

export type ApprovalStatus = 'pending' | 'approved' | 'rejected'

export interface ApprovalRequest {
  id: string
  kind: ApprovalKind
  summary: string
  target: string
  payloadPreview: Record<string, unknown>
  status: ApprovalStatus
  createdAt: string
  decidedAt?: string
  decisionNote?: string
}

export class ApprovalGate {
  private readonly requests = new Map<string, ApprovalRequest>()

  constructor(private readonly audit?: AuditLogger) {}

  requestApproval(input: {
    kind: ApprovalKind
    summary: string
    target: string
    payloadPreview: Record<string, unknown>
  }): ApprovalRequest {
    const req: ApprovalRequest = {
      id: crypto.randomUUID(),
      kind: input.kind,
      summary: input.summary,
      target: input.target,
      payloadPreview: input.payloadPreview,
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    this.requests.set(req.id, req)
    this.audit?.record({
      actor: 'agent',
      action: `approval.requested:${req.kind}`,
      target: req.target,
      outcome: 'allowed',
      severity: 'info',
      details: { approvalId: req.id, summary: req.summary },
    })
    return req
  }

  decide(id: string, decision: 'approved' | 'rejected', note?: string): ApprovalRequest {
    const req = this.requests.get(id)
    if (!req) {
      throw new Error(`Approval request not found: ${id}`)
    }
    if (req.status !== 'pending') {
      throw new Error(`Approval request ${id} already decided (${req.status})`)
    }
    req.status = decision
    req.decidedAt = new Date().toISOString()
    req.decisionNote = note
    this.audit?.record({
      actor: 'user',
      action: `approval.${decision}:${req.kind}`,
      target: req.target,
      outcome: decision,
      severity: decision === 'approved' ? 'info' : 'warning',
      details: { approvalId: req.id, note },
    })
    return req
  }

  assertApproved(id: string): ApprovalRequest {
    const req = this.requests.get(id)
    if (!req || req.status !== 'approved') {
      this.audit?.record({
        actor: 'system',
        action: 'approval.gate_blocked',
        target: id,
        outcome: 'blocked',
        severity: 'critical',
      })
      throw new Error(`Action blocked: approval ${id} is not approved (status: ${req?.status ?? 'missing'}).`)
    }
    return req
  }

  listPending(): ApprovalRequest[] {
    return Array.from(this.requests.values()).filter((r) => r.status === 'pending')
  }

  get(id: string): ApprovalRequest | undefined {
    return this.requests.get(id)
  }
}
