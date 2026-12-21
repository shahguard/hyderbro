import type {
  FormSummary,
  InteractiveElement,
  PageObservation,
  TableSummary,
} from '../../browser/observation/types'

export interface AgentPageContext {
  url: string
  domain: string
  title: string
  captureTimestamp: string
  loadingState: string
  completenessStatus: PageObservation['completenessStatus']
  cacheHit: boolean
  unavailableSummary: string[]
  missingOrUnavailable: string[]
  headings: string[]
  textExcerpt: string
  buttons: Array<{ id: string; name: string; disabled: boolean; semanticSelector: string }>
  inputs: Array<{ id: string; name: string; type?: string; placeholder?: string; disabled: boolean; semanticSelector: string }>
  selects: Array<{ id: string; name: string; disabled: boolean; semanticSelector: string }>
  links: Array<{ text: string; href: string; external: boolean }>
  interactiveSummary: Array<{
    id: string
    role: string
    name: string
    semanticSelector: string
    fallbackSelector: string
    disabled: boolean
  }>
  formsSummary: Array<{
    id: string
    method: string
    submitLabel?: string
    fields: Array<{
      label: string
      type: string
      required: boolean
      redacted: boolean
      valuePreview?: string
      semanticSelector: string
    }>
  }>
  tablesSummary: Array<{ caption?: string; headers: string[]; rowCount: number; sampleRows: string[][] }>
  accessibleSummary: Array<{
    role: string
    name: string
    disabled?: boolean
    checked?: boolean | 'mixed'
    expanded?: boolean
    selected?: boolean
  }>
  linksCount: number
}

export interface PageAnswer {
  answer: string
  completenessStatus: PageObservation['completenessStatus']
  matchedItems: string[]
  observedFacts: string[]
  missingInformation: string[]
  source?: 'ai' | 'local'
}

export interface ActiveTabContextInfo {
  tabId: string
  url: string
  domain: string
  title: string
  freshness: string
  cacheHit: boolean
  interactiveCount: number
  isLoading: boolean
  isIncomplete: boolean
  completenessStatus: PageObservation['completenessStatus']
}

/**
 * Removes repeated lines and empty noise while preserving original order.
 */
export function deduplicateTextLines(rawText: string, maxChars = 4000): string {
  const seen = new Set<string>()
  const kept: string[] = []
  let total = 0

  for (const rawLine of rawText.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (total + line.length + 1 > maxChars) break
    kept.push(line)
    total += line.length + 1
  }

  return kept.join('\n')
}

export function buildActiveTabContextInfo(
  tabId: string,
  obs: PageObservation,
  isLoading: boolean,
): ActiveTabContextInfo {
  return {
    tabId,
    url: obs.url,
    domain: obs.domain,
    title: obs.title,
    freshness: obs.cacheHit ? 'cached (unchanged)' : 'fresh',
    cacheHit: Boolean(obs.cacheHit),
    interactiveCount: obs.interactiveElements.length,
    isLoading,
    isIncomplete: obs.completenessStatus !== 'complete',
    completenessStatus: obs.completenessStatus,
  }
}

export function buildAgentContext(obs: PageObservation, maxTextChars = 4000): AgentPageContext {
  const visibleInteractive = obs.interactiveElements.filter((el) => el.visible)
  const buttons = visibleInteractive
    .filter((el) => el.role === 'button')
    .slice(0, 30)
    .map((el) => ({
      id: el.id,
      name: el.name || el.semanticSelector,
      disabled: el.disabled,
      semanticSelector: el.semanticSelector,
    }))

  const inputs = visibleInteractive
    .filter((el) => el.role === 'textbox' || el.role === 'searchbox' || el.tag === 'input' || el.tag === 'textarea')
    .slice(0, 30)
    .map((el) => ({
      id: el.id,
      name: el.name || el.placeholder || el.semanticSelector,
      type: el.type,
      placeholder: el.placeholder,
      disabled: el.disabled,
      semanticSelector: el.semanticSelector,
    }))

  const selects = visibleInteractive
    .filter((el) => el.role === 'combobox' || el.tag === 'select')
    .slice(0, 20)
    .map((el) => ({
      id: el.id,
      name: el.name || el.semanticSelector,
      disabled: el.disabled,
      semanticSelector: el.semanticSelector,
    }))

  const missingOrUnavailable: string[] = obs.unavailableReasons.map((r) => `${r.reason}: ${r.detail}`)
  if (!obs.visibleText) missingOrUnavailable.push('No visible text extracted.')
  if (obs.accessibleElements.length === 0) missingOrUnavailable.push('Accessibility tree not captured or empty.')

  return {
    url: obs.url,
    domain: obs.domain,
    title: obs.title,
    captureTimestamp: obs.captureTimestamp,
    loadingState: obs.metadata.readyState,
    completenessStatus: obs.completenessStatus,
    cacheHit: Boolean(obs.cacheHit),
    unavailableSummary: obs.unavailableReasons.map((r) => `${r.reason}: ${r.detail}`),
    missingOrUnavailable,
    headings: (obs.headings ?? []).slice(0, 25),
    textExcerpt: deduplicateTextLines(obs.visibleText, maxTextChars),
    buttons,
    inputs,
    selects,
    links: obs.links.slice(0, 35),
    interactiveSummary: visibleInteractive.slice(0, 60).map((el) => ({
      id: el.id,
      role: el.role,
      name: el.name,
      semanticSelector: el.semanticSelector,
      fallbackSelector: el.fallbackSelector,
      disabled: el.disabled,
    })),
    formsSummary: obs.forms.map((f: FormSummary) => ({
      id: f.id,
      method: f.method,
      submitLabel: f.submitLabel,
      fields: f.fields.map((fld) => ({
        label: fld.label || fld.name || fld.id || fld.type,
        type: fld.type,
        required: fld.required,
        redacted: fld.redacted,
        valuePreview: fld.redacted ? undefined : fld.valuePreview,
        semanticSelector: fld.semanticSelector,
      })),
    })),
    tablesSummary: obs.tables.map((t: TableSummary) => ({
      caption: t.caption,
      headers: t.headers,
      rowCount: t.totalRows,
      sampleRows: t.rows.slice(0, 5),
    })),
    accessibleSummary: obs.accessibleElements.slice(0, 50).map((ax) => ({
      role: ax.role,
      name: ax.name,
      disabled: ax.disabled,
      checked: ax.checked,
      expanded: ax.expanded,
      selected: ax.selected,
    })),
    linksCount: obs.links.length,
  }
}

export function answerPageQuestion(obs: PageObservation, rawQuestion: string): PageAnswer {
  const q = rawQuestion.trim().toLowerCase()
  const matchedItems: string[] = []
  const observedFacts: string[] = [
    `URL: ${obs.url}`,
    `Title: ${obs.title || '(untitled)'}`,
    `Completeness: ${obs.completenessStatus}`,
  ]
  const missingInformation = obs.unavailableReasons.map((r) => `${r.reason}: ${r.detail}`)

  if (obs.completenessStatus === 'unavailable') {
    return {
      answer: `Content is currently unavailable (${obs.unavailableReasons.map((r) => r.detail).join('; ') || 'empty page'}).`,
      completenessStatus: obs.completenessStatus,
      matchedItems,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(missing|unavailable|what.*missing)\b/.test(q)) {
    return {
      answer: missingInformation.length > 0
        ? `Missing / unavailable information:\n${missingInformation.join('\n')}`
        : `No missing-content warnings were reported. Completeness status is "${obs.completenessStatus}".`,
      completenessStatus: obs.completenessStatus,
      matchedItems: missingInformation,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(explain.*elements?|page elements?|interactive elements?)\b/.test(q)) {
    const visible = obs.interactiveElements.filter((e) => e.visible).slice(0, 25)
    const lines = visible.map(
      (e) => `- [${e.role}] "${e.name || e.placeholder || e.tag}" (${e.semanticSelector})${e.disabled ? ' [disabled]' : ''}`,
    )
    return {
      answer: lines.length > 0
        ? `Detected ${obs.interactiveElements.length} interactive element(s) (${visible.length} visible shown):\n${lines.join('\n')}`
        : 'No visible interactive elements were detected on this page.',
      completenessStatus: obs.completenessStatus,
      matchedItems: lines,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  const findElMatch = /^find\s+(?:a\s+)?(?:button|input|link|field)\s*(?:called|named|for|matching)?\s*(.+)$/i.exec(rawQuestion.trim())
  if (findElMatch) {
    const needle = findElMatch[1].trim().toLowerCase()
    const hits = obs.interactiveElements
      .filter(
        (e) =>
          e.visible &&
          (e.name.toLowerCase().includes(needle) ||
            (e.placeholder ?? '').toLowerCase().includes(needle) ||
            e.role.toLowerCase().includes(needle)),
      )
      .slice(0, 15)
    const desc = hits.map((e) => `[${e.role}] "${e.name || e.placeholder || e.tag}" -> ${e.semanticSelector}`)
    return {
      answer: desc.length > 0
        ? `Found ${desc.length} matching element(s) for "${findElMatch[1].trim()}":\n${desc.join('\n')}`
        : `No visible button, input, or link matched "${findElMatch[1].trim()}".`,
      completenessStatus: obs.completenessStatus,
      matchedItems: desc,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(button|buttons|click|actions?)\b/.test(q)) {
    const buttons = obs.interactiveElements.filter((e: InteractiveElement) => e.visible && e.role === 'button')
    const names = buttons.map((b) => b.name || b.semanticSelector).filter(Boolean).slice(0, 20)
    return {
      answer: names.length > 0
        ? `Found ${buttons.length} visible button(s): ${names.join(', ')}.`
        : 'No visible buttons were detected on this page.',
      completenessStatus: obs.completenessStatus,
      matchedItems: names,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(form|forms|input|inputs|field|fields)\b/.test(q)) {
    if (obs.forms.length === 0) {
      return {
        answer: 'No <form> elements were detected on this page.',
        completenessStatus: obs.completenessStatus,
        matchedItems,
        observedFacts,
        missingInformation,
        source: 'local',
      }
    }
    const desc = obs.forms.map((f, idx) => {
      const fields = f.fields.map((fld) => `${fld.label || fld.name || fld.type} (${fld.type}${fld.redacted ? ', redacted' : ''})`)
      return `Form ${idx + 1} [${f.method.toUpperCase()}]: ${fields.join(', ')}`
    })
    return {
      answer: desc.join('\n'),
      completenessStatus: obs.completenessStatus,
      matchedItems: desc,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(table|tables|data|rows?)\b/.test(q)) {
    if (obs.tables.length === 0) {
      return {
        answer: 'No HTML tables were detected on this page.',
        completenessStatus: obs.completenessStatus,
        matchedItems,
        observedFacts,
        missingInformation,
        source: 'local',
      }
    }
    const desc = obs.tables.map((t, idx) => `Table ${idx + 1}: ${t.headers.join(' | ') || 'no headers'} (${t.totalRows} rows)`)
    return {
      answer: desc.join('\n'),
      completenessStatus: obs.completenessStatus,
      matchedItems: desc,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(link|links|urls?)\b/.test(q)) {
    const links = obs.links.slice(0, 15).map((l) => `${l.text || '(untitled)'} -> ${l.href}`)
    return {
      answer: links.length > 0
        ? `Found ${obs.links.length} link(s). Top ${links.length}:\n${links.join('\n')}`
        : 'No links were detected on this page.',
      completenessStatus: obs.completenessStatus,
      matchedItems: links,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  if (/\b(title|url|what page|where am i|summary|summarize|about|headings?|topics?|categor)\b/.test(q)) {
    const prefix = obs.completenessStatus === 'login_required'
      ? 'Note: This page appears to require login.\n'
      : ''
    const headingsLine = (obs.headings ?? []).length > 0
      ? `\nHeadings: ${(obs.headings ?? []).slice(0, 10).join(' | ')}`
      : ''
    const deduped = deduplicateTextLines(obs.visibleText, 600)
    return {
      answer: `${prefix}Title: ${obs.title || '(untitled)'}\nURL: ${obs.url}${headingsLine}\nInteractive elements: ${obs.interactiveElements.length}, Forms: ${obs.forms.length}, Tables: ${obs.tables.length}, Links: ${obs.links.length}.\n\nExcerpt:\n${deduped}`,
      completenessStatus: obs.completenessStatus,
      matchedItems: [obs.title, obs.url],
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  const words = q.split(/\s+/).filter((w) => w.length > 2)
  const lines = deduplicateTextLines(obs.visibleText, 12000).split('\n')
  const hits = lines.filter((line) => words.some((w) => line.toLowerCase().includes(w))).slice(0, 8)
  if (hits.length > 0) {
    return {
      answer: `Matching content on "${obs.title}":\n${hits.join('\n')}`,
      completenessStatus: obs.completenessStatus,
      matchedItems: hits,
      observedFacts,
      missingInformation,
      source: 'local',
    }
  }

  return {
    answer: `Page "${obs.title}" (${obs.url}) is ${obs.completenessStatus}. No exact match found for "${rawQuestion}". Excerpt: ${deduplicateTextLines(obs.visibleText, 400)}`,
    completenessStatus: obs.completenessStatus,
    matchedItems: [],
    observedFacts,
    missingInformation,
    source: 'local',
  }
}
