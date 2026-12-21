import { describe, expect, it, vi } from 'vitest'
import type { AgentBrowserAdapter } from '../../src/agent/orchestrator/orchestrator'
import { AgentPolicyEngine } from '../../src/agent/policy-engine/policy-engine'
import type { PageObservation } from '../../src/browser/observation/types'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { PermissionManager } from '../../src/security/permissions/permissions'
import { WorkflowRecorder } from '../../src/skills/recorder/recorder'
import { SkillManager } from '../../src/skills/skill-manager'
import { normalizeRecordedWorkflow } from '../../src/skills/skill-normalizer'
import { SkillRunner } from '../../src/skills/skill-runner'
import { SkillVersionStore } from '../../src/skills/skill-version-store'

function makeObs(linkName = 'Artificial Intelligence'): PageObservation {
  return {
    url: 'https://www.linkedin.com/pulse/topics/home/',
    domain: 'www.linkedin.com',
    title: 'Top Content on LinkedIn',
    visibleText: linkName,
    headings: ['Topic Categories'],
    accessibleElements: [],
    interactiveElements: [
      {
        id: 'el-0',
        tag: 'a',
        role: 'link',
        name: linkName,
        disabled: false,
        visible: true,
        semanticSelector: `role=link[name="${linkName}"]`,
        fallbackSelector: 'a.topic',
      },
    ],
    forms: [],
    tables: [],
    links: [],
    metadata: {
      readyState: 'complete',
      scrollHeight: 1000,
      viewportHeight: 800,
      scrollY: 0,
      hasPasswordField: false,
      hasCaptchaOrChallenge: false,
      dynamicMutationDetected: false,
    },
    captureTimestamp: new Date().toISOString(),
    completenessStatus: 'complete',
    unavailableReasons: [],
  }
}

describe('Phase 8 — Automatic Workflow Replay & Layout Recovery', () => {
  it('replays a saved skill by name and records execution history', async () => {
    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)
    const manager = new SkillManager(new SkillVersionStore(), gate, audit)

    const rec = new WorkflowRecorder()
    rec.start('LinkedIn Topic Collection')
    rec.recordStep({ kind: 'navigate', url: 'https://www.linkedin.com/pulse/topics/home/' })
    rec.recordStep({
      kind: 'click',
      url: 'https://www.linkedin.com/pulse/topics/home/',
      target: { role: 'link', name: 'Artificial Intelligence', semanticSelector: 'role=link[name="Artificial Intelligence"]' },
    })
    const saved = manager.createFromDraft(normalizeRecordedWorkflow(rec.stop()!))

    const browser: AgentBrowserAdapter = {
      observeTab: vi.fn(async () => ({ ok: true, observation: makeObs() })),
      executeAction: vi.fn(async (_t, r) => ({ ok: true, action: r.type, matchedBy: 'semantic' })),
      navigate: vi.fn(() => ({ ok: true })),
    }

    const runner = new SkillRunner(manager, browser, new AgentPolicyEngine(new PermissionManager()), gate, audit)
    const found = runner.findMatchingSkill('Run my LinkedIn Topic Collection skill')
    expect(found?.id).toBe(saved.id)

    const res = await runner.replaySkill('tab-1', found!.id)
    expect(res.ok).toBe(true)
    expect(res.results).toHaveLength(2)
    expect(manager.getSkill(saved.id)?.history[0].ok).toBe(true)
  })

  it('proposes recovery without silently modifying approved skill when layout changes', async () => {
    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)
    const manager = new SkillManager(new SkillVersionStore(), gate, audit)

    const rec = new WorkflowRecorder()
    rec.start('AI Category Skill')
    rec.recordStep({
      kind: 'click',
      url: 'https://www.linkedin.com/pulse/topics/home/',
      target: { role: 'link', name: 'Artificial Intelligence', semanticSelector: 'role=link[name="Artificial Intelligence"]' },
    })
    const saved = manager.createFromDraft(normalizeRecordedWorkflow(rec.stop()!), 'Approved', true)

    const browser: AgentBrowserAdapter = {
      observeTab: vi.fn(async () => ({ ok: true, observation: makeObs('Artificial Intelligence & ML') })),
      executeAction: vi.fn(async (_t, r) => ({ ok: false, action: r.type, error: 'Target not found' })),
      navigate: vi.fn(() => ({ ok: true })),
    }

    const runner = new SkillRunner(manager, browser, new AgentPolicyEngine(new PermissionManager()), gate, audit)
    const res = await runner.replaySkill('tab-1', saved.id)
    expect(res.ok).toBe(false)
    expect(res.recoveryProposals).toHaveLength(1)
    expect(res.recoveryProposals[0].proposedTarget).toContain('Artificial Intelligence & ML')
    // Approved skill remains untouched
    expect(manager.getSkill(saved.id)?.steps[0].target).toBe('link "Artificial Intelligence"')
  })
})
