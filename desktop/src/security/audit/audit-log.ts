import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type AuditSeverity = 'info' | 'warning' | 'critical'

export interface AuditEntry {
  id: string
  timestamp: string
  actor: 'user' | 'agent' | 'skill' | 'system'
  action: string
  target?: string
  outcome: 'allowed' | 'blocked' | 'approved' | 'rejected' | 'succeeded' | 'failed'
  severity: AuditSeverity
  details?: Record<string, unknown>
}

export interface AuditLoggerOptions {
  filePath?: string
  maxMemoryEntries?: number
  maxQueueSize?: number
  onWriteError?: (err: unknown) => void
}

const SENSITIVE_KEY_PATTERN = /password|passwd|secret|token|authorization|cookie|cvv|cvc|pan|cardnumber|api[_-]?key/i

export function sanitizeAuditDetails(
  details?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!details) return undefined
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(details)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]'
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      out[key] = sanitizeAuditDetails(val as Record<string, unknown>)
    } else {
      out[key] = val
    }
  }
  return out
}

export class AuditLogger {
  private readonly entries: AuditEntry[] = []
  private readonly pendingLines: string[] = []
  private readonly filePath?: string
  private readonly maxMemoryEntries: number
  private readonly maxQueueSize: number
  private readonly onWriteError?: (err: unknown) => void
  private dirReady = false
  private draining = false
  private closed = false
  private activeDrain: Promise<void> | null = null
  private droppedCount = 0
  private writeErrorCount = 0

  constructor(filePathOrOptions?: string | AuditLoggerOptions) {
    const opts: AuditLoggerOptions =
      typeof filePathOrOptions === 'string'
        ? { filePath: filePathOrOptions }
        : (filePathOrOptions ?? {})
    this.filePath = opts.filePath
    this.maxMemoryEntries = opts.maxMemoryEntries ?? 1000
    this.maxQueueSize = opts.maxQueueSize ?? 2000
    this.onWriteError = opts.onWriteError
  }

  record(input: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
    const entry: AuditEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...input,
      details: sanitizeAuditDetails(input.details),
    }

    this.entries.push(entry)
    if (this.entries.length > this.maxMemoryEntries) {
      this.entries.shift()
    }

    if (this.filePath && !this.closed) {
      if (this.pendingLines.length >= this.maxQueueSize) {
        this.pendingLines.shift()
        this.droppedCount++
      }
      this.pendingLines.push(`${JSON.stringify(entry)}\n`)
      this.scheduleDrain()
    }

    return entry
  }

  private scheduleDrain(): void {
    if (this.draining || !this.filePath || this.pendingLines.length === 0) return
    this.activeDrain = this.drainQueue()
  }

  private async drainQueue(): Promise<void> {
    if (this.draining || !this.filePath) return
    this.draining = true
    try {
      if (!this.dirReady) {
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true })
        this.dirReady = true
      }
      while (this.pendingLines.length > 0) {
        const batch = this.pendingLines.splice(0, 64).join('')
        await fs.promises.appendFile(this.filePath, batch, 'utf8')
      }
    } catch (err) {
      this.writeErrorCount++
      this.onWriteError?.(err)
    } finally {
      this.draining = false
      this.activeDrain = null
      if (this.pendingLines.length > 0 && !this.closed) {
        this.scheduleDrain()
      }
    }
  }

  async flush(): Promise<void> {
    while (this.pendingLines.length > 0 || this.activeDrain) {
      if (this.activeDrain) {
        await this.activeDrain
      } else if (this.pendingLines.length > 0) {
        await this.drainQueue()
      }
    }
  }

  async shutdown(): Promise<void> {
    await this.flush()
    this.closed = true
  }

  getStats(): { pendingQueue: number; droppedCount: number; writeErrorCount: number } {
    return {
      pendingQueue: this.pendingLines.length,
      droppedCount: this.droppedCount,
      writeErrorCount: this.writeErrorCount,
    }
  }

  list(limit = 100): AuditEntry[] {
    return this.entries.slice(-limit).reverse()
  }
}
