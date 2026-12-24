import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

interface EncryptedVaultFile {
  version: 1
  saltHex: string
  ivHex: string
  tagHex: string
  ciphertextHex: string
}

export interface VaultPayload {
  mnemonic?: string
  importedKeys: Record<string, string> // address -> privateKey (only in memory while unlocked)
}

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const

/**
 * Non-custodial AES-256-GCM + scrypt KeyVault.
 * Never persists plaintext keys or seed phrases.
 * Note: Buffer.fill(0) in JavaScript/V8 is best-effort cleanup and is NOT guaranteed secure erasure.
 */
export class KeyVault {
  private unlockedPayload: VaultPayload | null = null
  private derivedKey: Buffer | null = null

  constructor(private readonly vaultFilePath?: string) {}

  isInitialized(): boolean {
    if (this.unlockedPayload) return true
    return Boolean(this.vaultFilePath && fs.existsSync(this.vaultFilePath))
  }

  isUnlocked(): boolean {
    return this.unlockedPayload !== null
  }

  initializeNew(password: string, payload: VaultPayload): void {
    if (password.length < 8) {
      throw new Error('Wallet password must be at least 8 characters.')
    }
    const salt = crypto.randomBytes(16)
    const key = crypto.scryptSync(password, salt, 32, SCRYPT_OPTIONS)
    this.derivedKey = key
    this.unlockedPayload = {
      mnemonic: payload.mnemonic,
      importedKeys: { ...payload.importedKeys },
    }
    this.persistWithSalt(salt)
  }

  unlock(password: string): boolean {
    if (!this.vaultFilePath || !fs.existsSync(this.vaultFilePath)) {
      throw new Error('Wallet vault has not been created yet.')
    }
    const raw = JSON.parse(fs.readFileSync(this.vaultFilePath, 'utf8')) as EncryptedVaultFile
    const salt = Buffer.from(raw.saltHex, 'hex')
    const key = crypto.scryptSync(password, salt, 32, SCRYPT_OPTIONS)
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(raw.ivHex, 'hex'))
    decipher.setAuthTag(Buffer.from(raw.tagHex, 'hex'))
    try {
      const plain = Buffer.concat([
        decipher.update(Buffer.from(raw.ciphertextHex, 'hex')),
        decipher.final(),
      ])
      this.unlockedPayload = JSON.parse(plain.toString('utf8')) as VaultPayload
      plain.fill(0)
      this.derivedKey = key
      return true
    } catch {
      key.fill(0)
      return false
    }
  }

  lock(): void {
    if (this.unlockedPayload) {
      this.unlockedPayload.mnemonic = undefined
      for (const k of Object.keys(this.unlockedPayload.importedKeys)) {
        this.unlockedPayload.importedKeys[k] = ''
      }
      this.unlockedPayload = null
    }
    if (this.derivedKey) {
      this.derivedKey.fill(0)
      this.derivedKey = null
    }
  }

  getMnemonic(): string {
    if (!this.unlockedPayload?.mnemonic) {
      throw new Error('Wallet is locked or has no seed phrase.')
    }
    return this.unlockedPayload.mnemonic
  }

  setImportedKey(address: string, privateKey: string): void {
    if (!this.unlockedPayload) throw new Error('Wallet is locked.')
    this.unlockedPayload.importedKeys[address.toLowerCase()] = privateKey
    this.resave()
  }

  getImportedKey(address: string): string | undefined {
    if (!this.unlockedPayload) throw new Error('Wallet is locked.')
    return this.unlockedPayload.importedKeys[address.toLowerCase()]
  }

  exportEncryptedJson(): string {
    if (!this.vaultFilePath || !fs.existsSync(this.vaultFilePath)) {
      throw new Error('No persisted encrypted vault found.')
    }
    return fs.readFileSync(this.vaultFilePath, 'utf8')
  }

  private resave(): void {
    if (!this.vaultFilePath || !this.derivedKey) return
    const existing = fs.existsSync(this.vaultFilePath)
      ? (JSON.parse(fs.readFileSync(this.vaultFilePath, 'utf8')) as EncryptedVaultFile)
      : null
    const salt = existing ? Buffer.from(existing.saltHex, 'hex') : crypto.randomBytes(16)
    this.persistWithSalt(salt)
  }

  private persistWithSalt(salt: Buffer): void {
    if (!this.vaultFilePath || !this.derivedKey || !this.unlockedPayload) return
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', this.derivedKey, iv)
    const plain = Buffer.from(JSON.stringify(this.unlockedPayload), 'utf8')
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
    plain.fill(0)
    const tag = cipher.getAuthTag()

    const data: EncryptedVaultFile = {
      version: 1,
      saltHex: salt.toString('hex'),
      ivHex: iv.toString('hex'),
      tagHex: tag.toString('hex'),
      ciphertextHex: ciphertext.toString('hex'),
    }
    fs.mkdirSync(path.dirname(this.vaultFilePath), { recursive: true })
    fs.writeFileSync(this.vaultFilePath, JSON.stringify(data, null, 2), 'utf8')
  }
}
