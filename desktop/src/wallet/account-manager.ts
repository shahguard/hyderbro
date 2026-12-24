import crypto from 'node:crypto'
import { ethers } from 'ethers'
import type { KeyVault } from './key-vault'
import type { SeedPhraseManager } from './seed-phrase-manager'
import type { WalletAccount } from './wallet-types'

export class AccountManager {
  private accounts: WalletAccount[] = []
  private activeAccountId: string | null = null

  constructor(
    private readonly vault: KeyVault,
    private readonly seedManager: SeedPhraseManager,
  ) {}

  seed(accounts: WalletAccount[], activeAccountId: string | null): void {
    this.accounts = accounts.map((a) => ({ ...a }))
    this.activeAccountId = activeAccountId ?? this.accounts[0]?.id ?? null
  }

  listAccounts(): WalletAccount[] {
    return this.accounts.map((a) => ({ ...a }))
  }

  getActiveAccount(): WalletAccount | null {
    return this.accounts.find((a) => a.id === this.activeAccountId) ?? this.accounts[0] ?? null
  }

  selectAccount(id: string): WalletAccount {
    const found = this.accounts.find((a) => a.id === id)
    if (!found) throw new Error(`Account not found: ${id}`)
    this.activeAccountId = found.id
    return { ...found }
  }

  renameAccount(id: string, name: string): WalletAccount {
    const found = this.accounts.find((a) => a.id === id)
    if (!found) throw new Error(`Account not found: ${id}`)
    found.name = name.trim() || found.name
    return { ...found }
  }

  createHdAccount(name?: string): WalletAccount {
    const mnemonic = this.vault.getMnemonic()
    const nextIndex = this.accounts.filter((a) => a.kind === 'hd').length
    const derived = this.seedManager.deriveAccount(mnemonic, nextIndex)
    const acc: WalletAccount = {
      id: crypto.randomUUID(),
      name: name?.trim() || `Account ${this.accounts.length + 1}`,
      address: derived.address,
      index: nextIndex,
      kind: 'hd',
      createdAt: new Date().toISOString(),
    }
    this.accounts.push(acc)
    if (!this.activeAccountId) this.activeAccountId = acc.id
    return { ...acc }
  }

  importPrivateKey(privateKey: string, name?: string): WalletAccount {
    const w = new ethers.Wallet(privateKey.trim())
    const existing = this.accounts.find((a) => a.address.toLowerCase() === w.address.toLowerCase())
    if (existing) {
      this.activeAccountId = existing.id
      return { ...existing }
    }
    this.vault.setImportedKey(w.address, w.privateKey)
    const acc: WalletAccount = {
      id: crypto.randomUUID(),
      name: name?.trim() || `Imported ${this.accounts.length + 1}`,
      address: w.address,
      index: -1,
      kind: 'imported',
      createdAt: new Date().toISOString(),
    }
    this.accounts.push(acc)
    this.activeAccountId = acc.id
    return { ...acc }
  }

  getSigningPrivateKey(address: string): string {
    const acc = this.accounts.find((a) => a.address.toLowerCase() === address.toLowerCase())
    if (!acc) throw new Error(`Account not found for address ${address}`)
    if (acc.kind === 'imported') {
      const k = this.vault.getImportedKey(acc.address)
      if (!k) throw new Error('Imported key unavailable.')
      return k
    }
    const mnemonic = this.vault.getMnemonic()
    return this.seedManager.deriveAccount(mnemonic, acc.index).privateKey
  }
}
