import crypto from 'node:crypto'
import type { ActionTarget } from '../../browser/action-engine/action-engine'

export type RecordedActionKind = 'navigate' | 'click' | 'type' | 'select' | 'scroll' | 'upload'

export interface RecordedStep {
  id: string
  order: number
  kind: RecordedActionKind
  timestamp: string
  url: string
  urlPattern: string
  target?: ActionTarget
  value?: string
  redacted: boolean
  scrollDeltaY?: number
  beforeTitle?: string
  afterTitle?: string
  expectedOutcome?: string
}

export interface RecordedWorkflow {
  id: string
  name: string
  startedAt: string
  stoppedAt?: string
  paused: boolean
  allowNonSensitiveValues: boolean
  steps: RecordedStep[]
}

const SENSITIVE_TARGET_PATTERN = /password|passwd|secret|token|cookie|auth|cvv|cvc|card|pan|api[_-]?key/i
const SENSITIVE_VALUE_PATTERN = /\b(sk-[a-zA-Z0-9_-]{8,}|or-[a-zA-Z0-9_-]{8,}|Bearer\s+[a-zA-Z0-9._-]{8,})\b/i

export function toUrlPattern(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    return `${u.origin}${u.pathname}`
  } catch {
    return rawUrl
  }
}

export class WorkflowRecorder {
  private active: RecordedWorkflow | null = null

  start(name = 'Recorded Workflow', allowNonSensitiveValues = true): RecordedWorkflow {
    this.active = {
      id: crypto.randomUUID(),
      name,
      startedAt: new Date().toISOString(),
      paused: false,
      allowNonSensitiveValues,
      steps: [],
    }
    return this.getSnapshot()!
  }

  pause(): RecordedWorkflow | null {
    if (!this.active) return null
    this.active.paused = true
    return this.getSnapshot()
  }

  resume(): RecordedWorkflow | null {
    if (!this.active) return null
    this.active.paused = false
    return this.getSnapshot()
  }

  isRecording(): boolean {
    return this.active !== null
  }

  isPaused(): boolean {
    return Boolean(this.active?.paused)
  }

  recordStep(
    input: Omit<RecordedStep, 'id' | 'order' | 'timestamp' | 'redacted' | 'urlPattern'> & {
      isSensitiveField?: boolean
    },
  ): RecordedStep | null {
    if (!this.active) {
      throw new Error('WorkflowRecorder is not active.')
    }
    if (this.active.paused) {
      return null
    }

    const sensitive =
      Boolean(input.isSensitiveField) ||
      SENSITIVE_TARGET_PATTERN.test(input.target?.name ?? '') ||
      SENSITIVE_TARGET_PATTERN.test(input.target?.label ?? '') ||
      SENSITIVE_TARGET_PATTERN.test(input.target?.semanticSelector ?? '') ||
      SENSITIVE_VALUE_PATTERN.test(input.value ?? '')

    let storedValue: string | undefined = input.value
    if (sensitive) {
      storedValue = '[REDACTED]'
    } else if (!this.active.allowNonSensitiveValues && input.value !== undefined) {
      storedValue = '[VALUE_OMITTED]'
    }

    const step: RecordedStep = {
      id: crypto.randomUUID(),
      order: this.active.steps.length + 1,
      kind: input.kind,
      timestamp: new Date().toISOString(),
      url: input.url,
      urlPattern: toUrlPattern(input.url),
      target: input.target,
      value: storedValue,
      redacted: sensitive,
      scrollDeltaY: input.scrollDeltaY,
      beforeTitle: input.beforeTitle,
      afterTitle: input.afterTitle,
      expectedOutcome: input.expectedOutcome,
    }
    this.active.steps.push(step)
    return step
  }

  stop(): RecordedWorkflow | null {
    if (!this.active) return null
    this.active.paused = false
    this.active.stoppedAt = new Date().toISOString()
    const finished = this.getSnapshot()
    this.active = null
    return finished
  }

  getSnapshot(): RecordedWorkflow | null {
    if (!this.active) return null
    return {
      ...this.active,
      steps: this.active.steps.map((s) => ({ ...s })),
    }
  }
}
