export type SocialPlatform = 'x' | 'facebook' | 'instagram'

export interface PlatformCapability {
  platform: SocialPlatform
  officialApiConfigured: boolean
  browserFallbackAvailable: boolean
  supportsPublish: boolean
  supportsComments: boolean
  supportsMentions: boolean
  supportsMedia: boolean
}

export interface SocialAccount {
  id: string
  platform: SocialPlatform
  handle: string
  displayName: string
  hasToken: boolean
  addedAt: string
}

export interface SocialPostDraft {
  platform: SocialPlatform
  accountId: string
  text: string
  mediaPaths?: string[]
  scheduledAt?: string
}

export interface SocialCommentItem {
  id: string
  platform: SocialPlatform
  author: string
  text: string
  postId: string
  createdAt: string
  replied: boolean
}

export interface SocialPublishResult {
  ok: boolean
  platform: SocialPlatform
  mode: 'official_api' | 'browser_fallback'
  externalId?: string
  error?: string
}

export interface SocialAdapter {
  readonly platform: SocialPlatform
  detectCapabilities(hasToken: boolean, hasBrowserTab: boolean): PlatformCapability
  publish(draft: SocialPostDraft, token: string | null): Promise<SocialPublishResult>
  listComments(accountId: string, token: string | null): Promise<SocialCommentItem[]>
}
