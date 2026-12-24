import type { KeyVault } from './key-vault'

export class WalletBackupManager {
  constructor(private readonly vault: KeyVault) {}

  exportEncryptedBackup(): string {
    return this.vault.exportEncryptedJson()
  }

  verifySeedPhraseMatch(candidatePhrase: string): boolean {
    if (!this.vault.isUnlocked()) {
      throw new Error('Unlock wallet before verifying seed phrase.')
    }
    return this.vault.getMnemonic().trim() === candidatePhrase.trim()
  }
}
