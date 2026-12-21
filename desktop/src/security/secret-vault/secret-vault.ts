import crypto from 'node:crypto'

interface EncryptedBlob {
  iv: string
  tag: string
  ciphertext: string
}

export class SecretVault {
  private readonly key: Buffer
  private readonly store = new Map<string, EncryptedBlob>()

  constructor(masterKey?: Buffer) {
    this.key = masterKey && masterKey.length === 32 ? masterKey : crypto.randomBytes(32)
  }

  setSecret(name: string, plaintext: string): void {
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv)
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    this.store.set(name, {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
    })
  }

  getSecret(name: string): string | null {
    const blob = this.store.get(name)
    if (!blob) return null
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(blob.iv, 'base64'),
    )
    decipher.setAuthTag(Buffer.from(blob.tag, 'base64'))
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(blob.ciphertext, 'base64')),
      decipher.final(),
    ])
    return decrypted.toString('utf8')
  }

  hasSecret(name: string): boolean {
    return this.store.has(name)
  }

  deleteSecret(name: string): boolean {
    return this.store.delete(name)
  }

  listKeys(): string[] {
    return Array.from(this.store.keys())
  }
}
