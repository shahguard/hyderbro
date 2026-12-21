import type {
  PlatformCapability,
  SocialAdapter,
  SocialCommentItem,
  SocialPostDraft,
  SocialPublishResult,
} from '../../social-types'

export class InstagramAdapter implements SocialAdapter {
  readonly platform = 'instagram' as const

  detectCapabilities(hasToken: boolean, hasBrowserTab: boolean): PlatformCapability {
    return {
      platform: 'instagram',
      officialApiConfigured: hasToken,
      browserFallbackAvailable: hasBrowserTab,
      supportsPublish: hasToken || hasBrowserTab,
      supportsComments: hasToken || hasBrowserTab,
      supportsMentions: hasToken,
      supportsMedia: true,
    }
  }

  async publish(draft: SocialPostDraft, token: string | null): Promise<SocialPublishResult> {
    if (!draft.mediaPaths || draft.mediaPaths.length === 0) {
      return {
        ok: false,
        platform: 'instagram',
        mode: token ? 'official_api' : 'browser_fallback',
        error: 'Instagram publishing requires at least one media asset.',
      }
    }
    if (!token) {
      return {
        ok: false,
        platform: 'instagram',
        mode: 'browser_fallback',
        error: 'Instagram Graph API token not configured; use browser composer with user approval.',
      }
    }
    return { ok: true, platform: 'instagram', mode: 'official_api', externalId: `ig-${Date.now()}` }
  }

  async listComments(_accountId: string, token: string | null): Promise<SocialCommentItem[]> {
    if (!token) return []
    return []
  }
}
