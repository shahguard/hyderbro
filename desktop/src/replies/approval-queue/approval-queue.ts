import crypto from 'node:crypto'
import type { ApprovalGate } from '../../security/approval-gate/approval-gate'
import type { AuditLogger } from '../../security/audit/audit-log'
import { validateReplyDraft } from '../reply-validator/reply-validator'

export interface QueuedReply {
  id: string
  approvalId: string
  channel: 'x' | 'facebook' | 'instagram' | 'webmail'
  recipient: string
  draftText: string
  status: 'pending_approval' | 'approved' | 'sent' | 'rejected'
  createdAt: string
}

export class ReplyApprovalQueue {
  private readonly queue = new Map<string, QueuedReply>()

  constructor(
    private readonly approvalGate: ApprovalGate,
    private readonly audit: AuditLogger,
  ) {}

  enqueue(input: {
    channel: QueuedReply['channel']
    recipient: string
    draftText: string
  }): QueuedReply {
    const check = validateReplyDraft(input.draftText, input.channel)
    if (!check.valid) {
      throw new Error(`Invalid reply draft: ${check.errors.join(' ')}`)
    }

    const req = this.approvalGate.requestApproval({
      kind: 'send_reply',
      summary: `Send ${input.channel} reply to ${input.recipient}`,
      target: `${input.channel}:${input.recipient}`,
      payloadPreview: {
        channel: input.channel,
        recipient: input.recipient,
        textPreview: input.draftText.slice(0, 140),
      },
    })

    const item: QueuedReply = {
      id: crypto.randomUUID(),
      approvalId: req.id,
      channel: input.channel,
      recipient: input.recipient,
      draftText: input.draftText,
      status: 'pending_approval',
      createdAt: new Date().toISOString(),
    }
    this.queue.set(item.id, item)
    return { ...item }
  }

  async sendApproved(
    replyId: string,
    senderFn: (item: QueuedReply) => Promise<void>,
  ): Promise<QueuedReply> {
    const item = this.queue.get(replyId)
    if (!item) throw new Error(`Queued reply not found: ${replyId}`)
    this.approvalGate.assertApproved(item.approvalId)
    item.status = 'approved'
    await senderFn(item)
    item.status = 'sent'
    this.audit.record({
      actor: 'user',
      action: `reply.sent:${item.channel}`,
      target: item.recipient,
      outcome: 'succeeded',
      severity: 'info',
    })
    return { ...item }
  }

  listPending(): QueuedReply[] {
    return Array.from(this.queue.values())
      .filter((r) => r.status === 'pending_approval')
      .map((r) => ({ ...r }))
  }
}
