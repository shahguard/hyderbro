import { describe, expect, it, vi } from 'vitest'
import { answerPageQuestion, buildActiveTabContextInfo, buildAgentContext } from '../../src/agent/context-engine/context-engine'
import { AgentOrchestrator, type AgentBrowserAdapter } from '../../src/agent/orchestrator/orchestrator'
import { TaskPlanner } from '../../src/agent/planner/planner'
import { AgentPolicyEngine } from '../../src/agent/policy-engine/policy-engine'
import type { PageObservation } from '../../src/browser/observation/types'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { PermissionManager } from '../../src/security/permissions/permissions'
import { WorkflowRecorder } from '../../src/skills/recorder/recorder'

function makeObservation(overrides: Partial<PageObservation> = {}): PageObservation {
  return {
    url: 'https://example.com/contact',
    domain: 'example.com',
    title: 'Contact Us',
    visibleText: 'Reach our support team.\nOffice hours: 9am - 5pm.',
    accessibleElements: [],
    interactiveElements: [
      {
        id: 'el-0',
        tag: 'input',
        role: 'textbox',
        name: 'Email',
        disabled: false,
        visible: true,
        semanticSelector: 'role=textbox[name="Email"]',
        fallbackSelector: '#email',
      },
      {
        id: 'el-1',
        tag: 'button',
        role: 'button',
        name: 'Next',
        disabled: false,
        visible: true,
        semanticSelector: 'role=button[name="Next"]',
        fallbackSelector: '#next-btn',
      },
      {
        id: 'el-2',
        tag: 'button',
        role: 'button',
        name: 'Publish Post',
        disabled: false,
        visible: true,
        semanticSelector: 'role=button[name="Publish Post"]',
        fallbackSelector: '#publish-btn',
      },
    ],
    forms: [
      {
        id: 'contact-form',
        name: 'contact',
        action: '/submit',
        method: 'post',
        fieldCount: 1,
        fields: [
          {
            name: 'email',
            id: 'email',
            type: 'email',
            label: 'Email',
            required: true,
            disabled: false,
            redacted: false,
            semanticSelector: 'role=textbox[name="Email"]',
          },
        ],
        submitLabel: 'Next',
      },
    ],
    tables: [],
    links: [{ text: 'Privacy', href: 'https://example.com/privacy', external: false }],
    metadata: {
      readyState: 'complete',
      scrollHeight: 1200,
      viewportHeight: 800,
      scrollY: 0,
      hasPasswordField: false,
      hasCaptchaOrChallenge: false,
      dynamicMutationDetected: false,
    },
    captureTimestamp: new Date().toISOString(),
    completenessStatus: 'complete',
    unavailableReasons: [],
    ...overrides,
  }
}

describe('AI Agent — Context, Planner, Policy, Orchestrator & Recorder', () => {
  it('answers questions about buttons, forms, links, and page text', () => {
    const obs = makeObservation()
    const ctx = buildAgentContext(obs)
    expect(ctx.interactiveSummary).toHaveLength(3)

    expect(answerPageQuestion(obs, 'What buttons are on this page?').answer).toContain('Next')
    expect(answerPageQuestion(obs, 'Explain page elements').answer).toContain('role=textbox[name="Email"]')
    expect(answerPageQuestion(obs, 'Find a button Publish').answer).toContain('Publish Post')
    expect(answerPageQuestion(obs, 'Show forms').answer).toContain('Email (email)')
    expect(answerPageQuestion(obs, 'What are the office hours?').answer).toContain('9am - 5pm')

    const info = buildActiveTabContextInfo('tab-1', obs, false)
    expect(info.domain).toBe('example.com')
    expect(info.interactiveCount).toBe(3)
    expect(info.isIncomplete).toBe(false)
  })

  it('plans multi-step instructions and executes with PolicyEngine + ApprovalGate', async () => {
    const obs = makeObservation()
    const planner = new TaskPlanner()
    const plan = planner.plan('type "user@example.com" into Email then click Next then scroll down', obs)
    expect(plan.steps).toHaveLength(3)
    expect(plan.steps[0].kind).toBe('type')
    expect(plan.steps[1].kind).toBe('click')
    expect(plan.steps[2].kind).toBe('scroll')

    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)
    const policy = new AgentPolicyEngine(new PermissionManager())
    const browser: AgentBrowserAdapter = {
      observeTab: vi.fn(async () => ({ ok: true, observation: obs })),
      executeAction: vi.fn(async (_tabId, req) => ({ ok: true, action: req.type, matchedBy: 'semantic' })),
      navigate: vi.fn(() => ({ ok: true, url: 'https://example.com' })),
    }

    const orchestrator = new AgentOrchestrator(browser, policy, gate, audit)
    const runRes = await orchestrator.runPlan('tab-1', plan)
    expect(runRes.ok).toBe(true)
    expect(runRes.results).toHaveLength(3)

    // Sensitive action ("Publish Post") pauses for user approval
    const sensitivePlan = planner.plan('click Publish Post', obs)
    const paused = await orchestrator.runPlan('tab-1', sensitivePlan)
    expect(paused.ok).toBe(false)
    expect(paused.pausedForApproval).toBe(true)
    expect(paused.results[0].status).toBe('awaiting_approval')
    expect(gate.listPending()).toHaveLength(1)
  })

  it('blocks agent actions on CAPTCHA-protected pages', async () => {
    const obs = makeObservation({
      metadata: { ...makeObservation().metadata, hasCaptchaOrChallenge: true },
    })
    const planner = new TaskPlanner()
    const plan = planner.plan('click Next', obs)

    const audit = new AuditLogger()
    const orchestrator = new AgentOrchestrator(
      {
        observeTab: async () => ({ ok: true, observation: obs }),
        executeAction: async (_t, r) => ({ ok: true, action: r.type }),
        navigate: () => ({ ok: true }),
      },
      new AgentPolicyEngine(new PermissionManager()),
      new ApprovalGate(audit),
      audit,
    )

    const res = await orchestrator.runPlan('tab-1', plan)
    expect(res.ok).toBe(false)
    expect(res.results[0].status).toBe('blocked')
  })

  it('records user workflows and redacts sensitive fields', () => {
    const recorder = new WorkflowRecorder()
    recorder.start('Login Demo')
    recorder.recordStep({
      kind: 'navigate',
      url: 'https://example.com/login',
    })
    recorder.recordStep({
      kind: 'type',
      url: 'https://example.com/login',
      target: { role: 'textbox', name: 'Password', semanticSelector: 'input[type="password"]' },
      value: 'my-secret-pass',
    })
    const wf = recorder.stop()
    expect(wf).not.toBeNull()
    expect(wf!.steps).toHaveLength(2)
    expect(wf!.steps[1].redacted).toBe(true)
    expect(wf!.steps[1].value).toBe('[REDACTED]')
  })
})
