import { describe, expect, it, vi } from 'vitest'
import {
  BrowserActionEngine,
  buildExecuteActionScript,
  buildLocatorResolutionScript,
} from '../../src/browser/action-engine/action-engine'
import { PageObserver, type ObservableWebContents } from '../../src/browser/observation/page-observer'

function makeDomPayload(url = 'https://example.com') {
  return {
    url,
    title: 'Example',
    visibleText: 'Hello',
    headings: [],
    interactiveElements: [],
    forms: [],
    tables: [],
    links: [],
    metadata: {
      readyState: 'complete',
      scrollHeight: 800,
      viewportHeight: 600,
      scrollY: 0,
      hasPasswordField: false,
      hasCaptchaOrChallenge: false,
      dynamicMutationDetected: false,
    },
    domSignature: `sig-${url}`,
  }
}

describe('Phase 4 — Browser Action Engine', () => {
  it('generates locator hierarchy (role -> label -> textContext -> fallback -> coordinates)', () => {
    const script = buildLocatorResolutionScript({
      semanticSelector: 'role=button[name="Save"]',
      role: 'button',
      name: 'Save',
      label: 'Save Document',
      textContext: 'Save',
      fallbackSelector: '#save',
      coordinates: { x: 100, y: 200 },
    })
    expect(script).toContain('findAllByRoleAndName')
    expect(script).toContain('t.label')
    expect(script).toContain('t.textContext')
    expect(script).toContain('t.fallbackSelector')
    expect(script).toContain('elementFromPoint')
    expect(script).toContain('ambiguous: true')
  })

  it('returns ambiguous=true with candidates instead of clicking an arbitrary element', async () => {
    const engine = new BrowserActionEngine(new PageObserver())
    const mockWc: ObservableWebContents = {
      getURL: () => 'https://example.com',
      getTitle: () => 'Example',
      isLoading: () => false,
      capturePage: async () => ({ getSize: () => ({ width: 10, height: 10 }), toPNG: () => Buffer.from('x') }),
      debugger: { attach: vi.fn(), detach: vi.fn(), isAttached: () => false, sendCommand: vi.fn(async () => ({})) },
      executeJavaScript: vi.fn(async () => ({
        ok: false,
        ambiguous: true,
        candidates: [
          { tag: 'button', role: 'button', name: 'Delete Item 1', semanticSelector: 'role=button[name="Delete Item 1"]' },
          { tag: 'button', role: 'button', name: 'Delete Item 2', semanticSelector: 'role=button[name="Delete Item 2"]' },
        ],
        error: 'Target is ambiguous (2 matching visible elements). Please clarify.',
      })) as ObservableWebContents['executeJavaScript'],
    }

    const res = await engine.execute('tab-1', mockWc, {
      type: 'click',
      target: { role: 'button', name: 'Delete' },
      riskLevel: 'high',
    })
    expect(res.ok).toBe(false)
    expect(res.ambiguous).toBe(true)
    expect(res.candidates).toHaveLength(2)
  })

  it('supports verify_state, inspect_element, extract_text, screenshot, and wait_for_navigation', async () => {
    const engine = new BrowserActionEngine(new PageObserver())
    let currentUrl = 'https://example.com/start'

    const mockWc: ObservableWebContents = {
      getURL: () => currentUrl,
      getTitle: () => 'Example',
      isLoading: () => false,
      capturePage: async () => ({ getSize: () => ({ width: 800, height: 600 }), toPNG: () => Buffer.alloc(128, 1) }),
      debugger: { attach: vi.fn(), detach: vi.fn(), isAttached: () => false, sendCommand: vi.fn(async () => ({})) },
      executeJavaScript: vi.fn(async (code: string) => {
        if (code.includes('"type":"verify_state"')) {
          return { ok: true, verified: true }
        }
        if (code.includes('"type":"inspect_element"')) {
          return { ok: true, matchedBy: 'semantic', inspectedElement: { tag: 'button', role: 'button', text: 'Go' } }
        }
        if (code.includes('"type":"extract_text"')) {
          return { ok: true, matchedBy: 'semantic', extractedText: 'Topic: AI' }
        }
        return makeDomPayload(currentUrl)
      }) as ObservableWebContents['executeJavaScript'],
    }

    const verifyRes = await engine.execute('tab-1', mockWc, { type: 'verify_state', expectedResult: 'Dashboard' })
    expect(verifyRes.ok && verifyRes.verified).toBe(true)

    const inspectRes = await engine.execute('tab-1', mockWc, { type: 'inspect_element', target: { role: 'button', name: 'Go' } })
    expect(inspectRes.ok).toBe(true)
    expect(inspectRes.inspectedElement?.tag).toBe('button')

    const extractRes = await engine.execute('tab-1', mockWc, { type: 'extract_text', target: { semanticSelector: 'main' } })
    expect(extractRes.extractedText).toBe('Topic: AI')

    const shotRes = await engine.execute('tab-1', mockWc, { type: 'screenshot' })
    expect(shotRes.ok).toBe(true)
    expect(shotRes.screenshotByteLength).toBe(128)

    setTimeout(() => { currentUrl = 'https://example.com/done' }, 50)
    const navWait = await engine.execute('tab-1', mockWc, { type: 'wait_for_navigation', timeoutMs: 1000 })
    expect(navWait.ok).toBe(true)
    expect(navWait.stateChange?.currentUrl).toBe('https://example.com/done')

    expect(buildExecuteActionScript({ type: 'fill', value: 'hello' })).toContain('shouldClear')
    expect(buildExecuteActionScript({ type: 'press_key', key: 'Enter' })).toContain('KeyboardEvent')
  })
})
