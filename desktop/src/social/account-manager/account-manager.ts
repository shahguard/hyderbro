import crypto from 'node:crypto'
import type { SecretVault } from '../../security/secret-vault/secret-vault'
import type { SocialAccount, SocialPlatform } from '../social-types'

export class SocialAccountManager {
  private readonly accounts = new Map<string, SocialAccount>()

  constructor(private readonly vault: SecretVault) {}

  addAccount(platform: SocialPlatform, handle: string, displayName: string, token?: string): SocialAccount {
    const id = crypto.randomUUID()
    if (token?.trim()) {
      this.vault.setSecret(`social_token:${id}`, token.trim())
    }
    const acc: SocialAccount = {
      id,
      platform,
      handle,
      displayName,
      hasToken: Boolean(token?.trim()),
      addedAt: new Date().toISOString(),
    }
    this.accounts.set(id, acc)
    return { ...acc }
  }

  getAccount(id: string): SocialAccount | undefined {
    const a = this.accounts.get(id)
    return a ? { ...a } : undefined
  }

  getToken(id: string): string | null {
    return this.vault.getSecret(`social_token:${id}`)
  }

  listAccounts(platform?: SocialPlatform): SocialAccount[] {
    const all = Array.from(this.accounts.values()).map((a) => ({ ...a }))
    return platform ? all.filter((a) => a.platform === platform) : all
  }
}
