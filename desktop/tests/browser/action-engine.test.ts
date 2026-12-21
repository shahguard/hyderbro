import { describe, expect, it, vi } from 'vitest'
import { BrowserActionEngine, buildExecuteActionScript } from '../../src/browser/action-engine/action-engine'
import { PageObserver, type ObservableWebContents } from '../../src/browser/observation/page-observer'

describe('Phase 1 — Controlled Browser Action Engine', () => {
  it('builds semantic-first locator script for role/name and fallback selectors', () => {
    const script = buildExecuteActionScript({
      type: 'click',
      target: {
        semanticSelector: 'role=button[name="Save Draft"]',
        role: 'button',
        name: 'Save Draft',
        fallbackSelector: '#save-btn',
      },
    })
    expect(script).toContain('parseRoleSelector')
    expect(script).toContain('Save Draft')
    expect(script).toContain('#save-btn')
  })

  it('executes actions and reports stateChange via PageObserver', async () => {
    const observer = new PageObserver()
    const engine = new BrowserActionEngine(observer)

    const mockWc: ObservableWebContents = {
      getURL: () => 'https://example.com',
      getTitle: () => 'Example',
      isLoading: () => false,
      capturePage: async () => ({ getSize: () => ({ width: 10, height: 10 }), toPNG: () => Buffer.from('x') }),
      debugger: {
        attach: vi.fn(),
        detach: vi.fn(),
        isAttached: () => false,
        sendCommand: vi.fn(async () => ({})),
      },
      executeJavaScript: vi.fn(async (code: string) => {
        if (code.includes('matchedBy')) {
          return { ok: true, matchedBy: 'semantic' }
        }
        return {
          url: 'https://example.com/updated',
          title: 'Updated',
          visibleText: 'Done',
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
          domSignature: 'sig-updated',
        }
      }) as ObservableWebContents['executeJavaScript'],
    }

    const res = await engine.execute('tab-1', mockWc, {
      type: 'click',
      target: { semanticSelector: 'role=button[name="Continue"]' },
    })

    expect(res.ok).toBe(true)
    expect(res.matchedBy).toBe('semantic')
    expect(res.stateChange?.currentUrl).toBe('https://example.com/updated')
  })
})
