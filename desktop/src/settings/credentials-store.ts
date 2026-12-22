import crypto from 'node:crypto'
import type { SecretVault } from '../security/secret-vault/secret-vault'

export interface SavedAddressEntry {
  id: string
  fullName: string
  email: string
  phone: string
  address: string
}

export interface SavedPasswordMeta {
  id: string
  site: string
  username: string
  updatedAt: string
}

/**
 * Manages autofill addresses and encrypted password entries.
 * Passwords are stored exclusively in SecretVault (AES-256-GCM) and never
 * returned in ordinary list queries.
 */
export class CredentialsStore {
  private addresses: SavedAddressEntry[] = []
  private passwordsMeta = new Map<string, SavedPasswordMeta>()

  constructor(private readonly vault: SecretVault) {}

  addAddress(input: Omit<SavedAddressEntry, 'id'>): SavedAddressEntry {
    const entry: SavedAddressEntry = { id: crypto.randomUUID(), ...input }
    this.addresses.push(entry)
    return { ...entry }
  }

  listAddresses(): SavedAddressEntry[] {
    return this.addresses.map((a) => ({ ...a }))
  }

  deleteAddress(id: string): boolean {
    const before = this.addresses.length
    this.addresses = this.addresses.filter((a) => a.id !== id)
    return this.addresses.length !== before
  }

  savePassword(site: string, username: string, passwordPlaintext: string): SavedPasswordMeta {
    if (!site.trim() || !username.trim() || !passwordPlaintext) {
      throw new Error('Site, username, and password are required.')
    }
    const id = crypto.randomUUID()
    this.vault.setSecret(`saved_pw:${id}`, passwordPlaintext)
    const meta: SavedPasswordMeta = {
      id,
      site: site.trim(),
      username: username.trim(),
      updatedAt: new Date().toISOString(),
    }
    this.passwordsMeta.set(id, meta)
    return { ...meta }
  }

  listPasswords(query?: string): SavedPasswordMeta[] {
    const q = query?.trim().toLowerCase()
    const all = Array.from(this.passwordsMeta.values()).map((p) => ({ ...p }))
    return q ? all.filter((p) => p.site.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)) : all
  }

  deletePassword(id: string): boolean {
    this.vault.deleteSecret(`saved_pw:${id}`)
    return this.passwordsMeta.delete(id)
  }

  clearAllPasswords(): number {
    let count = 0
    for (const id of Array.from(this.passwordsMeta.keys())) {
      this.vault.deleteSecret(`saved_pw:${id}`)
      this.passwordsMeta.delete(id)
      count++
    }
    return count
  }
}
