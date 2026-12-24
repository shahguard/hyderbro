import { ethers } from 'ethers'

export class SeedPhraseManager {
  generateMnemonic(): string {
    const wallet = ethers.Wallet.createRandom()
    if (!wallet.mnemonic?.phrase) {
      throw new Error('Failed to generate BIP-39 mnemonic.')
    }
    return wallet.mnemonic.phrase
  }

  isValidMnemonic(phrase: string): boolean {
    return ethers.Mnemonic.isValidMnemonic(phrase.trim())
  }

  deriveAccount(phrase: string, index: number): { address: string; privateKey: string } {
    if (!this.isValidMnemonic(phrase)) {
      throw new Error('Invalid BIP-39 seed phrase.')
    }
    const hd = ethers.HDNodeWallet.fromPhrase(phrase.trim(), undefined, `m/44'/60'/0'/0/${index}`)
    return {
      address: hd.address,
      privateKey: hd.privateKey,
    }
  }
}
