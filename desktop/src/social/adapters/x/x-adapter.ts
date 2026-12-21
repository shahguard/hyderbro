import type {
  PlatformCapability,
  SocialAdapter,
  SocialCommentItem,
  SocialPostDraft,
  SocialPublishResult,
} from '../../social-types'

export class XAdapter implements SocialAdapter {
  readonly platform = 'x' as const

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  detectCapabilities(hasToken: boolean, hasBrowserTab: boolean): PlatformCapability {
    return {
      platform: 'x',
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
        platform: 'x',
        mode: 'browser_fallback',
        error: 'Official X API token not configured; use browser composer with user approval.',
      }
    }
    const res = await this.fetchImpl('https://api.x.com/2/tweets', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text: draft.text }),
    })
    if (!res.ok) {
      return { ok: false, platform: 'x', mode: 'official_api', error: `X API HTTP ${res.status}` }
    }
    const data = (await res.json()) as { data?: { id?: string } }
    return { ok: true, platform: 'x', mode: 'official_api', externalId: data.data?.id }
  }

  async listComments(_accountId: string, token: string | null): Promise<SocialCommentItem[]> {
    if (!token) return []
    return []
  }
}
