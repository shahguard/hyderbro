import fs from 'node:fs'
import path from 'node:path'
import type { WalletTransactionRecord } from './wallet-types'

export class WalletActivityManager {
  private records: WalletTransactionRecord[] = []

  constructor(private readonly filePath?: string) {
    this.load()
  }

  record(tx: WalletTransactionRecord): void {
    this.records.unshift({ ...tx })
    if (this.records.length > 500) this.records.length = 500
    this.save()
  }

  update(tx: WalletTransactionRecord): void {
    const idx = this.records.findIndex((r) => r.id === tx.id)
    if (idx >= 0) this.records[idx] = { ...tx }
    else this.records.unshift({ ...tx })
    this.save()
  }

  get(id: string): WalletTransactionRecord | undefined {
    const found = this.records.find((r) => r.id === id)
    return found ? { ...found } : undefined
  }

  list(address?: string): WalletTransactionRecord[] {
    const filtered = address
      ? this.records.filter((r) => r.from.toLowerCase() === address.toLowerCase() || r.to.toLowerCase() === address.toLowerCase())
      : this.records
    return filtered.map((r) => ({ ...r }))
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return
    try {
      const arr = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as WalletTransactionRecord[]
      if (Array.isArray(arr)) this.records = arr
    } catch {}
  }

  private save(): void {
    if (!this.filePath) return
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(this.filePath, JSON.stringify(this.records, null, 2), 'utf8')
    } catch {}
  }
}
