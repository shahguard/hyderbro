import crypto from 'node:crypto'
import type { AIService } from '../../ai/ai-service'
import type { AmbiguousCandidate, BrowserActionRequest, BrowserActionResult } from '../../browser/action-engine/action-engine'
import type { ObservationOptions, PageObservation } from '../../browser/observation/types'
import type { ApprovalGate } from '../../security/approval-gate/approval-gate'
import type { AuditLogger } from '../../security/audit/audit-log'
import {
  answerPageQuestion,
  buildActiveTabContextInfo,
  buildAgentContext,
  type ActiveTabContextInfo,
  type PageAnswer,
} from '../context-engine/context-engine'
import { TaskPlanner, type PlannedStep, type TaskPlan } from '../planner/planner'
import type { AgentPolicyEngine } from '../policy-engine/policy-engine'

export interface AgentBrowserAdapter {
  observeTab(tabId: string, options?: ObservationOptions): Promise<{ ok: boolean; observation?: PageObservation; error?: string }>
  executeAction(tabId: string, req: BrowserActionRequest): Promise<BrowserActionResult>
  navigate(tabId: string, url: string): { ok: boolean; url?: string; error?: string }
}

export interface AgentExecutionLimits {
  maxActionsPerTask: number
  maxRetries: number
  maxDurationMs: number
  maxModelRequests: number
  maxContextChars: number
}

export const DEFAULT_AGENT_LIMITS: AgentExecutionLimits = {
  maxActionsPerTask: 15,
  maxRetries: 2,
  maxDurationMs: 120_000,
  maxModelRequests: 6,
  maxContextChars: 6000,
}

export interface StepExecutionRecord {
  stepId: string
  order: number
  description: string
  status: 'completed' | 'blocked' | 'awaiting_approval' | 'ambiguous' | 'paused' | 'stopped' | 'failed'
  approvalId?: string
  candidates?: AmbiguousCandidate[]
  attempts: number
  error?: string
  stateChanged?: boolean
}

export interface AgentRunResult {
  ok: boolean
  plan: TaskPlan
  results: StepExecutionRecord[]
  pausedForApproval?: boolean
  pausedByUser?: boolean
  stoppedByUser?: boolean
  ambiguous?: boolean
  completedCount: number
}

export interface AgentRunStatus {
  running: boolean
  paused: boolean
  stopped: boolean
  currentStepOrder: number | null
  completedSteps: number
  totalSteps: number
}

export class AgentOrchestrator {
  private readonly planner = new TaskPlanner()
  private limits: AgentExecutionLimits = { ...DEFAULT_AGENT_LIMITS }
  private paused = false
  private stopped = false
  private running = false
  private currentStepOrder: number | null = null
  private completedSteps = 0
  private totalSteps = 0
  private modelRequestsInRun = 0

  constructor(
    private readonly browser: AgentBrowserAdapter,
    private readonly policy: AgentPolicyEngine,
    private readonly approvalGate: ApprovalGate,
    private readonly audit: AuditLogger,
    private readonly aiService?: AIService,
    limits?: Partial<AgentExecutionLimits>,
  ) {
    if (limits) {
      this.limits = { ...DEFAULT_AGENT_LIMITS, ...limits }
    }
  }

  setLimits(patch: Partial<AgentExecutionLimits>): AgentExecutionLimits {
    this.limits = { ...this.limits, ...patch }
    return { ...this.limits }
  }

  getLimits(): AgentExecutionLimits {
    return { ...this.limits }
  }

  pause(): void {
    this.paused = true
  }

  resume(): void {
    this.paused = false
  }

  stop(): void {
    this.stopped = true
    this.paused = false
  }

  getRunStatus(): AgentRunStatus {
    return {
      running: this.running,
      paused: this.paused,
      stopped: this.stopped,
      currentStepOrder: this.currentStepOrder,
      completedSteps: this.completedSteps,
      totalSteps: this.totalSteps,
    }
  }

  async getActiveTabContext(
    tabId: string,
    isLoading: boolean,
  ): Promise<{ ok: boolean; context?: ActiveTabContextInfo; error?: string }> {
    const obsRes = await this.browser.observeTab(tabId, { includeAccessibilityTree: false })
    if (!obsRes.ok || !obsRes.observation) {
      return { ok: false, error: obsRes.error ?? 'Failed to observe active tab' }
    }
    return {
      ok: true,
      context: buildActiveTabContextInfo(tabId, obsRes.observation, isLoading),
    }
  }

  async askPage(tabId: string, question: string): Promise<{ ok: boolean; answer?: PageAnswer; error?: string }> {
    const obsRes = await this.browser.observeTab(tabId, { includeAccessibilityTree: true })
    if (!obsRes.ok || !obsRes.observation) {
      return { ok: false, error: obsRes.error ?? 'Failed to observe tab' }
    }

    const obs = obsRes.observation
    const localAnswer = answerPageQuestion(obs, question)

    if (this.aiService) {
      const pub = this.aiService.getPublicSettings()
      if (pub.hasApiKey && (pub.smallModel || pub.largeModel || pub.fallbackModels.length > 0)) {
        const ctx = buildAgentContext(obs, this.limits.maxContextChars)
        const taskType = /\b(summarize|summary)\b/i.test(question)
          ? 'PAGE_SUMMARIZATION'
          : /\b(button|input|element|link|form)\b/i.test(question)
            ? 'ELEMENT_IDENTIFICATION'
            : 'PAGE_UNDERSTANDING'
        const aiRes = await this.aiService.runPageTask({
          taskType,
          userPrompt: question,
          context: ctx,
        })
        if (aiRes.ok && aiRes.content) {
          this.audit.record({
            actor: 'agent',
            action: 'agent.ask_page_ai',
            target: obs.url,
            outcome: 'succeeded',
            severity: 'info',
            details: { question, model: aiRes.model },
          })
          return {
            ok: true,
            answer: {
              answer: aiRes.content,
              completenessStatus: obs.completenessStatus,
              matchedItems: localAnswer.matchedItems,
              observedFacts: localAnswer.observedFacts,
              missingInformation: localAnswer.missingInformation,
              source: 'ai',
            },
          }
        }
      }
    }

    this.audit.record({
      actor: 'agent',
      action: 'agent.ask_page',
      target: obs.url,
      outcome: 'succeeded',
      severity: 'info',
      details: { question },
    })
    return { ok: true, answer: localAnswer }
  }

  async planInstruction(tabId: string, instruction: string): Promise<{ ok: boolean; plan?: TaskPlan; error?: string }> {
    const obsRes = await this.browser.observeTab(tabId, { includeAccessibilityTree: true })
    if (!obsRes.ok || !obsRes.observation) {
      return { ok: false, error: obsRes.error ?? 'Failed to observe tab' }
    }

    const obs = obsRes.observation
    const localPlan = this.planner.plan(instruction, obs)
    if (localPlan.steps.length > 0) {
      return { ok: true, plan: localPlan }
    }

    if (this.aiService) {
      const pub = this.aiService.getPublicSettings()
      if (pub.hasApiKey && (pub.largeModel || pub.smallModel || pub.fallbackModels.length > 0)) {
        if (this.modelRequestsInRun >= this.limits.maxModelRequests) {
          return { ok: false, error: 'Maximum model requests per task reached.' }
        }
        this.modelRequestsInRun++
        const ctx = buildAgentContext(obs, this.limits.maxContextChars)
        const aiRes = await this.aiService.runPageTask({
          taskType: 'ACTION_PLANNING',
          userPrompt: `Return ONLY a JSON array of browser actions for: "${instruction}". Allowed types: click, type, select, scroll, navigate, wait.`,
          context: ctx,
        })
        if (aiRes.ok && aiRes.content) {
          const parsed = this.aiService.responseParser.parseActionPlan(aiRes.content)
          if (parsed.ok && parsed.actions.length > 0) {
            const steps: PlannedStep[] = parsed.actions.slice(0, this.limits.maxActionsPerTask).map((a, idx) => ({
              id: crypto.randomUUID(),
              order: idx + 1,
              kind: a.type,
              description: a.reason || `${a.type} ${a.target || a.url || ''}`.trim(),
              url: a.url,
              targetLabel: a.target,
              action:
                a.type === 'navigate'
                  ? undefined
                  : {
                      type: a.type,
                      target: a.target ? { semanticSelector: a.target, textContext: a.target } : undefined,
                      value: a.value,
                    },
            }))
            return {
              ok: true,
              plan: {
                id: crypto.randomUUID(),
                instruction,
                createdAt: new Date().toISOString(),
                steps,
              },
            }
          }
        }
      }
    }

    return { ok: true, plan: localPlan }
  }

  async runPlan(
    tabId: string,
    plan: TaskPlan,
    approvedIds = new Set<string>(),
    startIndex = 0,
  ): Promise<AgentRunResult> {
    const results: StepExecutionRecord[] = []
    const startedAt = Date.now()
    this.running = true
    this.paused = false
    this.stopped = false
    this.totalSteps = plan.steps.length
    this.completedSteps = startIndex

    try {
      const stepsToRun = plan.steps.slice(startIndex)
      if (stepsToRun.length > this.limits.maxActionsPerTask) {
        return {
          ok: false,
          plan,
          results: [
            {
              stepId: stepsToRun[0].id,
              order: stepsToRun[0].order,
              description: 'Execution limit check',
              status: 'blocked',
              attempts: 0,
              error: `Plan exceeds maxActionsPerTask (${stepsToRun.length} > ${this.limits.maxActionsPerTask}).`,
            },
          ],
          completedCount: this.completedSteps,
        }
      }

      for (const step of stepsToRun) {
        if (this.stopped) {
          results.push({
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'stopped',
            attempts: 0,
            error: 'Stopped by user.',
          })
          return { ok: false, plan, results, stoppedByUser: true, completedCount: this.completedSteps }
        }

        if (this.paused) {
          results.push({
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'paused',
            attempts: 0,
            error: 'Paused by user.',
          })
          return { ok: false, plan, results, pausedByUser: true, completedCount: this.completedSteps }
        }

        if (Date.now() - startedAt > this.limits.maxDurationMs) {
          results.push({
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'failed',
            attempts: 0,
            error: `Execution exceeded maxDurationMs (${this.limits.maxDurationMs} ms).`,
          })
          return { ok: false, plan, results, completedCount: this.completedSteps }
        }

        this.currentStepOrder = step.order

        // 1. OBSERVE
        const obsRes = await this.browser.observeTab(tabId, { includeAccessibilityTree: false })
        if (!obsRes.ok || !obsRes.observation) {
          results.push({
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'failed',
            attempts: 0,
            error: obsRes.error ?? 'Observation unavailable',
          })
          return { ok: false, plan, results, completedCount: this.completedSteps }
        }

        // 2. POLICY & APPROVAL CHECK
        const evalRes = this.policy.evaluateStep(obsRes.observation, {
          kind: step.kind,
          label: step.targetLabel,
          url: step.url,
        })

        if (!evalRes.allowed) {
          this.audit.record({
            actor: 'agent',
            action: `agent.step_blocked:${step.kind}`,
            target: obsRes.observation.url,
            outcome: 'blocked',
            severity: 'warning',
            details: { reason: evalRes.reason },
          })
          results.push({
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'blocked',
            attempts: 0,
            error: evalRes.reason,
          })
          return { ok: false, plan, results, completedCount: this.completedSteps }
        }

        if (evalRes.requiresApproval && !approvedIds.has(step.id)) {
          const req = this.approvalGate.requestApproval({
            kind: 'skill_execute_external',
            summary: step.description,
            target: obsRes.observation.url,
            payloadPreview: { stepId: step.id, kind: step.kind, target: step.targetLabel },
          })
          results.push({
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'awaiting_approval',
            approvalId: req.id,
            attempts: 0,
          })
          return { ok: false, plan, results, pausedForApproval: true, completedCount: this.completedSteps }
        }

        // 3. EXECUTE + RETRY + VERIFY
        const execRes = await this.executeWithRetry(tabId, step)
        results.push(execRes)
        if (execRes.status === 'ambiguous') {
          return { ok: false, plan, results, ambiguous: true, completedCount: this.completedSteps }
        }
        if (execRes.status !== 'completed') {
          return { ok: false, plan, results, completedCount: this.completedSteps }
        }
        this.completedSteps++
      }

      return { ok: true, plan, results, completedCount: this.completedSteps }
    } finally {
      this.running = false
      this.currentStepOrder = null
    }
  }

  private async executeWithRetry(tabId: string, step: PlannedStep): Promise<StepExecutionRecord> {
    const maxAttempts = 1 + Math.max(0, this.limits.maxRetries)
    let lastErr = 'Action failed'

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (step.kind === 'navigate' && step.url) {
        const nav = this.browser.navigate(tabId, step.url)
        this.audit.record({
          actor: 'agent',
          action: 'agent.navigate',
          target: step.url,
          outcome: nav.ok ? 'succeeded' : 'failed',
          severity: 'info',
        })
        if (nav.ok) {
          return {
            stepId: step.id,
            order: step.order,
            description: step.description,
            status: 'completed',
            attempts: attempt,
            stateChanged: true,
          }
        }
        lastErr = nav.error ?? 'Navigation failed'
        continue
      }

      if (!step.action) {
        return {
          stepId: step.id,
          order: step.order,
          description: step.description,
          status: 'failed',
          attempts: attempt,
          error: 'Missing browser action payload',
        }
      }

      const act = await this.browser.executeAction(tabId, step.action)
      if (act.ambiguous) {
        return {
          stepId: step.id,
          order: step.order,
          description: step.description,
          status: 'ambiguous',
          candidates: act.candidates,
          attempts: attempt,
          error: act.error ?? 'Ambiguous target element',
        }
      }

      this.audit.record({
        actor: 'agent',
        action: `agent.act:${step.action.type}`,
        target: step.targetLabel ?? tabId,
        outcome: act.ok ? 'succeeded' : 'failed',
        severity: 'info',
        details: { matchedBy: act.matchedBy, attempt, error: act.error },
      })

      if (act.ok) {
        return {
          stepId: step.id,
          order: step.order,
          description: step.description,
          status: 'completed',
          attempts: attempt,
          stateChanged: Boolean(act.stateChange?.urlChanged || act.stateChange?.domHashChanged),
        }
      }

      lastErr = act.error ?? 'Action failed'
    }

    return {
      stepId: step.id,
      order: step.order,
      description: step.description,
      status: 'failed',
      attempts: maxAttempts,
      error: lastErr,
    }
  }
}
