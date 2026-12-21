import crypto from 'node:crypto'
import type { ActionTarget } from '../browser/action-engine/action-engine'
import type { RecordedStep, RecordedWorkflow } from './recorder/recorder'

export interface NormalizedSkillStep {
  id: string
  order: number
  action: string
  targetDescription: string
  semanticTarget?: ActionTarget
  inputValue?: string
  condition: string
  expectedResult: string
  enabled: boolean
}

export interface NormalizedWorkflowDraft {
  id: string
  name: string
  domain: string
  createdAt: string
  preconditions: string[]
  steps: NormalizedSkillStep[]
}

function buildTargetDescription(step: RecordedStep): string {
  if (step.kind === 'navigate') return step.urlPattern || step.url
  if (step.kind === 'scroll') return `Page (${step.scrollDeltaY ?? 400}px)`
  const t = step.target
  if (!t) return 'Active element'
  if (t.role && t.name) return `${t.role} "${t.name}"`
  if (t.label) return `field "${t.label}"`
  if (t.name) return `"${t.name}"`
  if (t.semanticSelector) return t.semanticSelector
  if (t.fallbackSelector) return t.fallbackSelector
  if (t.coordinates) return `element at (${t.coordinates.x}, ${t.coordinates.y})`
  return 'Active element'
}

function inferCondition(step: RecordedStep): string {
  if (step.kind === 'navigate') return 'Browser ready'
  if (step.target?.name) return `"${step.target.name}" is visible and enabled`
  return 'Page loaded and target visible'
}

function inferExpectedResult(step: RecordedStep, nextStep?: RecordedStep): string {
  if (step.expectedOutcome) return step.expectedOutcome
  if (step.kind === 'navigate') return `Loaded ${step.urlPattern}`
  if (nextStep && nextStep.url !== step.url) return `Navigated to ${nextStep.urlPattern}`
  if (step.kind === 'type') return 'Value entered into field'
  if (step.kind === 'select') return 'Option selected'
  if (step.kind === 'scroll') return 'Viewport scrolled'
  return 'Action completed without error'
}

/**
 * Converts raw recorded browser interactions into semantic, human-editable workflow steps.
 */
export function normalizeRecordedWorkflow(workflow: RecordedWorkflow): NormalizedWorkflowDraft {
  let domain = ''
  const firstUrl = workflow.steps[0]?.url
  if (firstUrl) {
    try {
      domain = new URL(firstUrl).hostname
    } catch {
      domain = ''
    }
  }

  const normalizedSteps: NormalizedSkillStep[] = []
  for (let i = 0; i < workflow.steps.length; i++) {
    const step = workflow.steps[i]
    const nextStep = workflow.steps[i + 1]

    // Coalesce consecutive scroll events in the same direction on the same URL
    const prev = normalizedSteps[normalizedSteps.length - 1]
    if (
      step.kind === 'scroll' &&
      prev &&
      prev.action === 'Scroll' &&
      prev.semanticTarget?.textContext === step.url
    ) {
      continue
    }

    const actionLabel =
      step.kind === 'navigate'
        ? 'Navigate'
        : step.kind === 'click'
          ? 'Click'
          : step.kind === 'type'
            ? 'Type'
            : step.kind === 'select'
              ? 'Select'
              : step.kind === 'upload'
                ? 'Upload'
                : 'Scroll'

    normalizedSteps.push({
      id: crypto.randomUUID(),
      order: normalizedSteps.length + 1,
      action: actionLabel,
      targetDescription: buildTargetDescription(step),
      semanticTarget: step.target ?? (step.kind === 'scroll' ? { textContext: step.url } : undefined),
      inputValue: step.redacted ? undefined : step.value,
      condition: inferCondition(step),
      expectedResult: inferExpectedResult(step, nextStep),
      enabled: true,
    })
  }

  return {
    id: crypto.randomUUID(),
    name: workflow.name,
    domain,
    createdAt: new Date().toISOString(),
    preconditions: domain ? [`Active tab on ${domain}`] : ['Browser tab ready'],
    steps: normalizedSteps,
  }
}
