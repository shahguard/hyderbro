import { describe, expect, it, vi } from 'vitest'
import { answerPageQuestion, buildAgentContext, deduplicateTextLines } from '../../src/agent/context-engine/context-engine'
import { AgentOrchestrator } from '../../src/agent/orchestrator/orchestrator'
import { AgentPolicyEngine } from '../../src/agent/policy-engine/policy-engine'
import { AIService } from '../../src/ai/ai-service'
import { buildDomExtractionScript } from '../../src/browser/dom-reader/dom-reader'
import type { PageObservation } from '../../src/browser/observation/types'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { PermissionManager } from '../../src/security/permissions/permissions'
import { SecretVault } from '../../src/security/secret-vault/secret-vault'

function makeLinkedInLikeObservation(): PageObservation {
  return {
    url: 'https://www.linkedin.com/pulse/topics/home/',
    domain: 'www.linkedin.com',
    title: 'Top Content on LinkedIn',
    headings: ['What topics do you want to explore?', "Editor's Picks", 'Topic Categories'],
    visibleText: [
      'What topics do you want to explore?',
      'What topics do you want to explore?',
      'Artificial Intelligence',
      'Leadership',
      'Artificial Intelligence',
    ].join('\n'),
    accessibleElements: [
      { nodeId: '1', role: 'link', name: 'Artificial Intelligence', childCount: 0 },
    ],
    interactiveElements: [
      {
        id: 'el-0',
        tag: 'a',
        role: 'link',
        name: 'Artificial Intelligence',
        href: 'https://www.linkedin.com/pulse/topics/artificial-intelligence/',
        disabled: false,
        visible: true,
        semanticSelector: 'role=link[name="Artificial Intelligence"]',
        fallbackSelector: 'a',
      },
      {
        id: 'el-1',
        tag: 'button',
        role: 'button',
        name: 'Follow',
        disabled: false,
        visible: true,
        semanticSelector: 'role=button[name="Follow"]',
        fallbackSelector: 'button',
      },
      {
        id: 'el-2',
        tag: 'select',
        role: 'combobox',
        name: 'Sort by',
        disabled: false,
        visible: true,
        semanticSelector: 'role=combobox[name="Sort by"]',
        fallbackSelector: 'select',
      },
    ],
    forms: [],
    tables: [],
    links: [
      { text: 'Artificial Intelligence', href: 'https://www.linkedin.com/pulse/topics/artificial-intelligence/', external: false },
    ],
    metadata: {
      readyState: 'complete',
      scrollHeight: 2000,
      viewportHeight: 900,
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

describe('Phase 3 — Page Understanding Engine', () => {
  it('extracts headings in DOM script and deduplicates repeated lines in AgentPageContext', () => {
    expect(buildDomExtractionScript()).toContain("querySelectorAll('h1, h2, h3')")

    const deduped = deduplicateTextLines('Line A\n\nLine A\nLine B\nline b\nLine C')
    expect(deduped).toBe('Line A\nLine B\nLine C')

    const ctx = buildAgentContext(makeLinkedInLikeObservation())
    expect(ctx.headings).toContain('Topic Categories')
    expect(ctx.buttons).toHaveLength(1)
    expect(ctx.selects).toHaveLength(1)
    expect(ctx.accessibleSummary).toHaveLength(1)
    expect(ctx.textExcerpt.split('\n')).toEqual([
      'What topics do you want to explore?',
      'Artificial Intelligence',
      'Leadership',
    ])
  })

  it('distinguishes observed facts from missing information', () => {
    const obs = makeLinkedInLikeObservation()
    const summary = answerPageQuestion(obs, 'What is this page about?')
    expect(summary.answer).toContain('Top Content on LinkedIn')
    expect(summary.answer).toContain('Topic Categories')
    expect(summary.observedFacts.length).toBeGreaterThan(0)

    const missing = answerPageQuestion(obs, 'What information is missing?')
    expect(missing.answer).toContain('complete')
  })

  it('uses AIService when configured and falls back cleanly to local Q&A on provider failure', async () => {
    const obs = makeLinkedInLikeObservation()
    const vault = new SecretVault()
    const audit = new AuditLogger()

    let shouldFail = false
    const mockFetch = vi.fn(async () => {
      if (shouldFail) return new Response('Upstream error', { status: 503 })
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Observed topic: Artificial Intelligence under Topic Categories.' } }],
          usage: { prompt_tokens: 50, completion_tokens: 15, total_tokens: 65 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as unknown as typeof fetch

    const ai = new AIService(vault, audit, mockFetch)
    ai.setApiKey('openrouter', 'or-test-key-123456')
    ai.updateSettings({ smallModel: 'test/small-model' })

    const orchestrator = new AgentOrchestrator(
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

    const aiAnswer = await orchestrator.askPage('tab-1', 'Find the Artificial Intelligence category')
    expect(aiAnswer.ok).toBe(true)
    expect(aiAnswer.answer?.source).toBe('ai')
    expect(aiAnswer.answer?.answer).toContain('Artificial Intelligence')

    // Provider outage -> graceful local fallback
    shouldFail = true
    const fallbackAnswer = await orchestrator.askPage('tab-1', 'What is this page about?')
    expect(fallbackAnswer.ok).toBe(true)
    expect(fallbackAnswer.answer?.source).toBe('local')
    expect(fallbackAnswer.answer?.answer).toContain('Top Content on LinkedIn')
  })
})
