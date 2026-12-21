import type { ApprovalGate } from '../../security/approval-gate/approval-gate'
import type { AuditLogger } from '../../security/audit/audit-log'
import type { SocialAccountManager } from '../account-manager/account-manager'
import type { SocialAdapter, SocialPlatform, SocialPostDraft, SocialPublishResult } from '../social-types'

export class SocialPublisher {
  private readonly adapters = new Map<SocialPlatform, SocialAdapter>()

  constructor(
    adapters: SocialAdapter[],
    private readonly accounts: SocialAccountManager,
    private readonly approvalGate: ApprovalGate,
    private readonly audit: AuditLogger,
  ) {
    for (const a of adapters) {
      this.adapters.set(a.platform, a)
    }
  }

  requestPublishApproval(draft: SocialPostDraft): string {
    const acc = this.accounts.getAccount(draft.accountId)
    if (!acc) throw new Error(`Social account not found: ${draft.accountId}`)
    const req = this.approvalGate.requestApproval({
      kind: 'social_publish',
      summary: `Publish post to ${draft.platform} (${acc.handle})`,
      target: `${draft.platform}:${acc.handle}`,
      payloadPreview: {
        platform: draft.platform,
        handle: acc.handle,
        textPreview: draft.text.slice(0, 140),
        mediaCount: draft.mediaPaths?.length ?? 0,
      },
    })
    return req.id
  }

  async publishWithApproval(draft: SocialPostDraft, approvalId: string): Promise<SocialPublishResult> {
    this.approvalGate.assertApproved(approvalId)
    const adapter = this.adapters.get(draft.platform)
    if (!adapter) {
      throw new Error(`No adapter registered for platform: ${draft.platform}`)
    }
    const token = this.accounts.getToken(draft.accountId)
    const result = await adapter.publish(draft, token)
    this.audit.record({
      actor: 'user',
      action: `social.publish:${draft.platform}`,
      target: draft.accountId,
      outcome: result.ok ? 'succeeded' : 'failed',
      severity: 'info',
      details: { mode: result.mode, externalId: result.externalId, error: result.error },
    })
    return result
  }
}
