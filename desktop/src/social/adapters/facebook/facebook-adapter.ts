import type {
  PlatformCapability,
  SocialAdapter,
  SocialCommentItem,
  SocialPostDraft,
  SocialPublishResult,
} from '../../social-types'

export class FacebookAdapter implements SocialAdapter {
  readonly platform = 'facebook' as const

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  detectCapabilities(hasToken: boolean, hasBrowserTab: boolean): PlatformCapability {
    return {
      platform: 'facebook',
      officialApiConfigured: hasToken,
      browserFallbackAvailable: hasBrowserTab,
      supportsPublish: hasToken || hasBrowserTab,
      supportsComments: hasToken || hasBrowserTab,
      supportsMentions: hasToken,
      supportsMedia: hasToken || hasBrowserTab,
    }
  }

  async publish(draft: SocialPostDraft, token: string | null): Promise<SocialPublishResult> {
    if (!token) {
      return {
        ok: false,
        platform: 'facebook',
        mode: 'browser_fallback',
        error: 'Facebook Graph API token not configured; use browser composer with user approval.',
      }
    }
    const res = await this.fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(draft.accountId)}/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: draft.text }),
    })
    if (!res.ok) {
      return { ok: false, platform: 'facebook', mode: 'official_api', error: `Facebook API HTTP ${res.status}` }
    }
    const data = (await res.json()) as { id?: string }
    return { ok: true, platform: 'facebook', mode: 'official_api', externalId: data.id }
  }

  async listComments(_accountId: string, token: string | null): Promise<SocialCommentItem[]> {
    if (!token) return []
    return []
  }
}
