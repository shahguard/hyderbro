import { describe, expect, it } from 'vitest'
import { buildDomRecordingHookScript } from '../../src/browser/session-manager/session-manager'
import { WorkflowRecorder } from '../../src/skills/recorder/recorder'
import { normalizeRecordedWorkflow } from '../../src/skills/skill-normalizer'

describe('Phase 6 — Workflow Recording & Semantic Normalization', () => {
  it('supports pause/resume and never records when paused or stopped', () => {
    const rec = new WorkflowRecorder()
    expect(() => rec.recordStep({ kind: 'click', url: 'https://example.com' })).toThrow(/not active/i)

    rec.start('LinkedIn Flow')
    const s1 = rec.recordStep({
      kind: 'navigate',
      url: 'https://www.linkedin.com/pulse/topics/home/',
    })
    expect(s1).not.toBeNull()

    rec.pause()
    expect(rec.isPaused()).toBe(true)
    const ignored = rec.recordStep({
      kind: 'click',
      url: 'https://www.linkedin.com/pulse/topics/home/',
      target: { role: 'button', name: 'Ignored' },
    })
    expect(ignored).toBeNull()

    rec.resume()
    expect(rec.isPaused()).toBe(false)
    const s2 = rec.recordStep({
      kind: 'click',
      url: 'https://www.linkedin.com/pulse/topics/home/',
      target: {
        role: 'link',
        name: 'Artificial Intelligence',
        semanticSelector: 'role=link[name="Artificial Intelligence"]',
        coordinates: { x: 450, y: 320 },
      },
    })
    expect(s2?.order).toBe(2)

    const wf = rec.stop()
    expect(wf?.steps).toHaveLength(2)
    expect(rec.isRecording()).toBe(false)
  })

  it('redacts passwords, tokens, and sensitive fields in both recorder and DOM hook', () => {
    const hook = buildDomRecordingHookScript()
    expect(hook).toContain("t === 'password'")
    expect(hook).toContain("ac.startsWith('cc-')")

    const rec = new WorkflowRecorder()
    rec.start('Sensitive Test')
    const s1 = rec.recordStep({
      kind: 'type',
      url: 'https://example.com/settings',
      target: { role: 'textbox', name: 'API Token' },
      value: 'sk-or-v1-supersecret1234',
    })
    expect(s1?.redacted).toBe(true)
    expect(s1?.value).toBe('[REDACTED]')
  })

  it('normalizes raw recorded steps into semantic workflow steps and coalesces scrolls', () => {
    const rec = new WorkflowRecorder()
    rec.start('LinkedIn Topic Collection')
    rec.recordStep({ kind: 'navigate', url: 'https://www.linkedin.com/pulse/topics/home/' })
    rec.recordStep({ kind: 'scroll', url: 'https://www.linkedin.com/pulse/topics/home/', scrollDeltaY: 300 })
    rec.recordStep({ kind: 'scroll', url: 'https://www.linkedin.com/pulse/topics/home/', scrollDeltaY: 300 })
    rec.recordStep({
      kind: 'click',
      url: 'https://www.linkedin.com/pulse/topics/home/',
      target: {
        role: 'link',
        name: 'Artificial Intelligence',
        semanticSelector: 'role=link[name="Artificial Intelligence"]',
        coordinates: { x: 450, y: 320 },
      },
    })
    rec.recordStep({
      kind: 'navigate',
      url: 'https://www.linkedin.com/pulse/topics/artificial-intelligence/',
    })
    const wf = rec.stop()!

    const draft = normalizeRecordedWorkflow(wf)
    expect(draft.domain).toBe('www.linkedin.com')
    expect(draft.preconditions[0]).toContain('www.linkedin.com')
    // Two consecutive scrolls coalesced into 1 -> 4 normalized steps total
    expect(draft.steps).toHaveLength(4)
    expect(draft.steps[2].action).toBe('Click')
    expect(draft.steps[2].targetDescription).toBe('link "Artificial Intelligence"')
    expect(draft.steps[2].expectedResult).toContain('Navigated to')
  })
})
