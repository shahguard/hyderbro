import crypto from 'node:crypto'
import type { ActionTarget, BrowserActionRequest } from '../../browser/action-engine/action-engine'
import type { InteractiveElement, PageObservation } from '../../browser/observation/types'

export interface PlannedStep {
  id: string
  order: number
  kind: 'navigate' | 'click' | 'type' | 'select' | 'scroll' | 'wait'
  description: string
  url?: string
  action?: BrowserActionRequest
  targetLabel?: string
}

export interface TaskPlan {
  id: string
  instruction: string
  createdAt: string
  steps: PlannedStep[]
}

function findMatchingElement(
  elements: InteractiveElement[],
  query: string,
  preferredRoles?: string[],
): InteractiveElement | undefined {
  const q = query.trim().toLowerCase()
  const visible = elements.filter((e) => e.visible && !e.disabled)
  const pool = preferredRoles
    ? visible.filter((e) => preferredRoles.includes(e.role.toLowerCase()))
    : visible

  return (
    pool.find((e) => e.name.toLowerCase() === q) ||
    pool.find((e) => e.name.toLowerCase().includes(q)) ||
    pool.find((e) => (e.placeholder ?? '').toLowerCase().includes(q)) ||
    visible.find((e) => e.name.toLowerCase().includes(q))
  )
}

function toTarget(el: InteractiveElement): ActionTarget {
  return {
    semanticSelector: el.semanticSelector,
    fallbackSelector: el.fallbackSelector,
    role: el.role,
    name: el.name,
  }
}

export class TaskPlanner {
  plan(instruction: string, observation: PageObservation): TaskPlan {
    const clauses = instruction
      .split(/\s*(?:,|;|\bthen\b|\band then\b)\s*/i)
      .map((c) => c.trim())
      .filter(Boolean)

    const steps: PlannedStep[] = []
    let order = 1

    for (const clause of clauses) {
      const navMatch = /^(?:go to|open|navigate to|visit)\s+(https?:\/\/\S+|[a-z0-9.-]+\.[a-z]{2,}\S*)/i.exec(clause)
      if (navMatch) {
        const rawUrl = navMatch[1]
        const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`
        steps.push({
          id: crypto.randomUUID(),
          order: order++,
          kind: 'navigate',
          description: `Navigate to ${url}`,
          url,
        })
        continue
      }

      if (/^scroll\s+(down|up)/i.test(clause)) {
        const down = /down/i.test(clause)
        steps.push({
          id: crypto.randomUUID(),
          order: order++,
          kind: 'scroll',
          description: `Scroll ${down ? 'down' : 'up'}`,
          action: { type: 'scroll', scrollDeltaY: down ? 500 : -500 },
        })
        continue
      }

      const waitMatch = /^wait\s+(\d+)\s*(?:ms|s|sec|seconds?)?/i.exec(clause)
      if (waitMatch) {
        const raw = Number(waitMatch[1])
        const ms = /s/i.test(clause) && !/ms/i.test(clause) ? raw * 1000 : raw
        steps.push({
          id: crypto.randomUUID(),
          order: order++,
          kind: 'wait',
          description: `Wait ${ms} ms`,
          action: { type: 'wait', waitMs: ms },
        })
        continue
      }

      const typeMatch = /^(?:type|enter|fill)\s+["']([^"']+)["']\s+(?:into|in)\s+(.+)$/i.exec(clause)
      if (typeMatch) {
        const value = typeMatch[1]
        const fieldQuery = typeMatch[2]
        const el = findMatchingElement(observation.interactiveElements, fieldQuery, ['textbox', 'searchbox', 'combobox'])
        if (el) {
          steps.push({
            id: crypto.randomUUID(),
            order: order++,
            kind: 'type',
            description: `Type "${value}" into ${el.name || fieldQuery}`,
            targetLabel: el.name || fieldQuery,
            action: { type: 'type', target: toTarget(el), value, clearFirst: true },
          })
          continue
        }
      }

      const clickMatch = /^(?:click|press|tap|open)\s+["']?(.+?)["']?$/i.exec(clause)
      if (clickMatch) {
        const targetQuery = clickMatch[1]
        const el = findMatchingElement(observation.interactiveElements, targetQuery)
        if (el) {
          steps.push({
            id: crypto.randomUUID(),
            order: order++,
            kind: 'click',
            description: `Click ${el.role} "${el.name || targetQuery}"`,
            targetLabel: el.name || targetQuery,
            action: { type: 'click', target: toTarget(el) },
          })
          continue
        }
      }
    }

    return {
      id: crypto.randomUUID(),
      instruction,
      createdAt: new Date().toISOString(),
      steps,
    }
  }
}
