import { describe, expect, it, vi } from 'vitest'
import { AgentOrchestrator, type AgentBrowserAdapter } from '../../src/agent/orchestrator/orchestrator'
import type { TaskPlan } from '../../src/agent/planner/planner'
import { AgentPolicyEngine } from '../../src/agent/policy-engine/policy-engine'
import { AIService } from '../../src/ai/ai-service'
import type { PageObservation } from '../../src/browser/observation/types'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { PermissionManager } from '../../src/security/permissions/permissions'
import { SecretVault } from '../../src/security/secret-vault/secret-vault'

function makeObs(): PageObservation {
  return {
    url: 'https://www.linkedin.com/pulse/topics/home/',
    domain: 'www.linkedin.com',
    title: 'Top Content on LinkedIn',
    visibleText: 'Artificial Intelligence',
    headings: ['Topic Categories'],
    accessibleElements: [],
    interactiveElements: [
      {
        id: 'el-0',
        tag: 'a',
        role: 'link',
        name: 'Artificial Intelligence',
        disabled: false,
        visible: true,
        semanticSelector: 'role=link[name="Artificial Intelligence"]',
        fallbackSelector: 'a',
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

describe('Phase 5 — Agent Planning & Bounded Execution', () => {
  it('enforces maxActionsPerTask and retries transient failures up to maxRetries', async () => {
    const obs = makeObs()
    const audit = new AuditLogger()
    let execCalls = 0
    const browser: AgentBrowserAdapter = {
      observeTab: async () => ({ ok: true, observation: obs }),
      executeAction: async (_t, r) => {
        execCalls++
        if (execCalls === 1) return { ok: false, action: r.type, error: 'Transient miss' }
        return { ok: true, action: r.type, matchedBy: 'semantic' }
      },
      navigate: () => ({ ok: true }),
    }

    const orch = new AgentOrchestrator(
      browser,
      new AgentPolicyEngine(new PermissionManager()),
      new ApprovalGate(audit),
      audit,
      undefined,
      { maxActionsPerTask: 2, maxRetries: 1 },
    )

    const oversizedPlan: TaskPlan = {
      id: 'p1',
      instruction: 'too many steps',
      createdAt: new Date().toISOString(),
      steps: [
        { id: '1', order: 1, kind: 'scroll', description: 's1', action: { type: 'scroll', scrollDeltaY: 100 } },
        { id: '2', order: 2, kind: 'scroll', description: 's2', action: { type: 'scroll', scrollDeltaY: 100 } },
        { id: '3', order: 3, kind: 'scroll', description: 's3', action: { type: 'scroll', scrollDeltaY: 100 } },
      ],
    }
    const blocked = await orch.runPlan('tab-1', oversizedPlan)
    expect(blocked.ok).toBe(false)
    expect(blocked.results[0].status).toBe('blocked')

    const retryPlan: TaskPlan = {
      id: 'p2',
      instruction: 'retry once',
      createdAt: new Date().toISOString(),
      steps: [{ id: 's1', order: 1, kind: 'click', description: 'Click AI', action: { type: 'click', target: { role: 'link', name: 'Artificial Intelligence' } } }],
    }
    const retried = await orch.runPlan('tab-1', retryPlan)
    expect(retried.ok).toBe(true)
    expect(retried.results[0].attempts).toBe(2)
  })

  it('supports pause, resume from startIndex, and ambiguous element pauses', async () => {
    const obs = makeObs()
    const audit = new AuditLogger()
    let orch: AgentOrchestrator

    const browser: AgentBrowserAdapter = {
      observeTab: async () => ({ ok: true, observation: obs }),
      executeAction: async (_t, r) => {
        if (r.type === 'scroll') {
          orch.pause()
          return { ok: true, action: r.type }
        }
        return {
          ok: false,
          action: r.type,
          ambiguous: true,
          candidates: [
            { tag: 'button', role: 'button', name: 'Open 1', semanticSelector: 'role=button[name="Open 1"]' },
            { tag: 'button', role: 'button', name: 'Open 2', semanticSelector: 'role=button[name="Open 2"]' },
          ],
          error: 'Ambiguous',
        }
      },
      navigate: () => ({ ok: true }),
    }

    orch = new AgentOrchestrator(
      browser,
      new AgentPolicyEngine(new PermissionManager()),
      new ApprovalGate(audit),
      audit,
    )

    const plan: TaskPlan = {
      id: 'p3',
      instruction: 'scroll then click',
      createdAt: new Date().toISOString(),
      steps: [
        { id: '1', order: 1, kind: 'scroll', description: 'Scroll', action: { type: 'scroll', scrollDeltaY: 200 } },
        { id: '2', order: 2, kind: 'click', description: 'Click Open', action: { type: 'click', target: { role: 'button', name: 'Open' } } },
      ],
    }

    const paused = await orch.runPlan('tab-1', plan)
    expect(paused.pausedByUser).toBe(true)
    expect(paused.completedCount).toBe(1)

    // Resume from step index 1 -> hits ambiguous target
    const resumed = await orch.runPlan('tab-1', plan, new Set(), paused.completedCount)
    expect(resumed.ambiguous).toBe(true)
    expect(resumed.results[0].candidates).toHaveLength(2)
  })

  it('uses AIService to plan natural-language tasks when local rules do not match', async () => {
    const obs = makeObs()
    const vault = new SecretVault()
    const audit = new AuditLogger()
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '[{"type":"click","target":"role=link[name=\\"Artificial Intelligence\\"]","reason":"Open AI category"}]' } }],
          usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch

    const ai = new AIService(vault, audit, mockFetch)
    ai.setApiKey('openrouter', 'or-test-key-123456')
    ai.updateSettings({ largeModel: 'test/planner-model' })

    const orch = new AgentOrchestrator(
      {
        observeTab: async () => ({ ok: true, observation: obs }),
        executeAction: async (_t, r) => ({ ok: true, action: r.type }),
        navigate: () => ({ ok: true }),
      },
      new AgentPolicyEngine(new PermissionManager()),
      new ApprovalGate(audit),
      audit,
      ai,
    )

    const planned = await orch.planInstruction('tab-1', 'Open the AI category on this LinkedIn page')
    expect(planned.ok).toBe(true)
    expect(planned.plan?.steps).toHaveLength(1)
    expect(planned.plan?.steps[0].kind).toBe('click')
  })
})
