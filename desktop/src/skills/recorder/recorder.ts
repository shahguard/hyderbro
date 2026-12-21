import crypto from 'node:crypto'
import type { ActionTarget } from '../../browser/action-engine/action-engine'

export type RecordedActionKind = 'navigate' | 'click' | 'type' | 'select' | 'scroll' | 'upload'

export interface RecordedStep {
  id: string
  order: number
  kind: RecordedActionKind
  timestamp: string
  url: string
  target?: ActionTarget
  value?: string
  redacted: boolean
  scrollDeltaY?: number
  beforeTitle?: string
  afterTitle?: string
}

export interface RecordedWorkflow {
  id: string
  name: string
  startedAt: string
  stoppedAt?: string
  steps: RecordedStep[]
}

const SENSITIVE_TARGET_PATTERN = /password|passwd|secret|cvv|cvc|card|pan/i

export class WorkflowRecorder {
  private active: RecordedWorkflow | null = null

  start(name = 'Recorded Workflow'): RecordedWorkflow {
    this.active = {
      id: crypto.randomUUID(),
      name,
      startedAt: new Date().toISOString(),
      steps: [],
    }
    return this.getSnapshot()!
  }

  isRecording(): boolean {
    return this.active !== null
  }

  recordStep(input: Omit<RecordedStep, 'id' | 'order' | 'timestamp' | 'redacted'> & { isSensitiveField?: boolean }): RecordedStep {
    if (!this.active) {
      throw new Error('WorkflowRecorder is not active.')
    }
    const sensitive =
      Boolean(input.isSensitiveField) ||
      SENSITIVE_TARGET_PATTERN.test(input.target?.name ?? '') ||
      SENSITIVE_TARGET_PATTERN.test(input.target?.semanticSelector ?? '')

    const step: RecordedStep = {
      id: crypto.randomUUID(),
      order: this.active.steps.length + 1,
      kind: input.kind,
      timestamp: new Date().toISOString(),
      url: input.url,
      target: input.target,
      value: sensitive ? '[REDACTED]' : input.value,
      redacted: sensitive,
      scrollDeltaY: input.scrollDeltaY,
      beforeTitle: input.beforeTitle,
      afterTitle: input.afterTitle,
    }
    this.active.steps.push(step)
    return step
  }

  stop(): RecordedWorkflow | null {
    if (!this.active) return null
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
