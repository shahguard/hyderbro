import { describe, expect, it, vi } from 'vitest'
import { normalizeAxTree, readAccessibilityTree } from '../../src/browser/accessibility/ax-reader'
import {
  buildDomExtractionScript,
  extractDomainFromUrl,
  SENSITIVE_FIELD_SELECTOR,
  type DomExtractionPayload,
} from '../../src/browser/dom-reader/dom-reader'
import { assessCompleteness, PageObserver, type ObservableWebContents } from '../../src/browser/observation/page-observer'

function makeDomPayload(overrides: Partial<DomExtractionPayload> = {}): DomExtractionPayload {
  return {
    url: 'https://example.com/dashboard',
    title: 'Example Dashboard',
    visibleText: 'Welcome to the dashboard with plenty of visible content.',
    interactiveElements: [
      {
        id: 'el-0',
        tag: 'button',
        role: 'button',
        name: 'Publish',
        disabled: false,
        visible: true,
        semanticSelector: 'role=button[name="Publish"]',
        fallbackSelector: 'button',
      },
    ],
    forms: [],
    tables: [],
    links: [{ text: 'Docs', href: 'https://example.com/docs', external: false }],
    metadata: {
      readyState: 'complete',
      scrollHeight: 1200,
      viewportHeight: 800,
      scrollY: 0,
      hasPasswordField: false,
      hasCaptchaOrChallenge: false,
      dynamicMutationDetected: false,
    },
    domSignature: 'sig-1',
    ...overrides,
  }
}

describe('Phase 1 — Browser Intelligence & PageObservation', () => {
  it('excludes sensitive password/hidden/cc fields in DOM extraction script', () => {
    const script = buildDomExtractionScript(8000)
    expect(script).toContain(SENSITIVE_FIELD_SELECTOR)
    expect(script).toContain('input[type="password"]')
    expect(script).toContain('[autocomplete^="cc-"]')
    expect(extractDomainFromUrl('https://sub.example.com/path')).toBe('sub.example.com')
  })

  it('assesses completeness honestly across complete, login_required, incomplete_loading, captcha, and empty', () => {
    expect(assessCompleteness(makeDomPayload(), false).status).toBe('complete')

    const loginRes = assessCompleteness(
      makeDomPayload({
        url: 'https://example.com/login',
        title: 'Sign in',
        visibleText: 'Email Password',
        metadata: { ...makeDomPayload().metadata, hasPasswordField: true },
      }),
      false,
    )
    expect(loginRes.status).toBe('login_required')
    expect(loginRes.reasons[0]?.reason).toBe('login_wall')

    const loadingRes = assessCompleteness(
      makeDomPayload({ metadata: { ...makeDomPayload().metadata, readyState: 'loading' } }),
      true,
    )
    expect(loadingRes.status).toBe('incomplete_loading')

    const emptyRes = assessCompleteness(
      makeDomPayload({ visibleText: '', interactiveElements: [] }),
      false,
    )
    expect(emptyRes.status).toBe('unavailable')

    const captchaRes = assessCompleteness(
      makeDomPayload({ metadata: { ...makeDomPayload().metadata, hasCaptchaOrChallenge: true } }),
      false,
    )
    expect(captchaRes.status).toBe('partial')
    expect(captchaRes.reasons[0]?.reason).toBe('captcha_or_anti_bot')
  })

  it('normalizes CDP accessibility tree nodes and filters ignored/generic nodes', async () => {
    const normalized = normalizeAxTree([
      { nodeId: '1', ignored: true, role: { value: 'button' }, name: { value: 'Hidden' } },
      { nodeId: '2', role: { value: 'generic' }, name: { value: '' } },
      {
        nodeId: '3',
        role: { value: 'button' },
        name: { value: 'Submit Post' },
        properties: [{ name: 'disabled', value: { value: false } }],
        childIds: ['4'],
      },
    ])
    expect(normalized).toHaveLength(1)
    expect(normalized[0]).toMatchObject({
      nodeId: '3',
      role: 'button',
      name: 'Submit Post',
      disabled: false,
      childCount: 1,
    })

    const dbg = {
      attached: false,
      attach: vi.fn(() => { dbg.attached = true }),
      detach: vi.fn(() => { dbg.attached = false }),
      isAttached: () => dbg.attached,
      sendCommand: vi.fn(async (method: string) => {
        if (method === 'Accessibility.getFullAXTree') {
          return { nodes: [{ nodeId: '10', role: { value: 'link' }, name: { value: 'Home' } }] }
        }
        return {}
      }),
    }
    const ax = await readAccessibilityTree(dbg)
    expect(ax).toHaveLength(1)
    expect(ax[0].name).toBe('Home')
    expect(dbg.detach).toHaveBeenCalledTimes(1)
  })

  it('produces a full PageObservation and detects URL/DOM state changes', async () => {
    const observer = new PageObserver()
    let callCount = 0
    const mockWc: ObservableWebContents = {
      getURL: () => (callCount > 1 ? 'https://example.com/next' : 'https://example.com/dashboard'),
      getTitle: () => 'Example Dashboard',
      isLoading: () => false,
      capturePage: async () => ({
        getSize: () => ({ width: 800, height: 600 }),
        toPNG: () => Buffer.from('png-bytes'),
      }),
      debugger: {
        attach: vi.fn(),
        detach: vi.fn(),
        isAttached: () => true,
        sendCommand: vi.fn(async (method: string) => {
          if (method === 'Accessibility.getFullAXTree') {
            return { nodes: [{ nodeId: '1', role: { value: 'button' }, name: { value: 'Publish' } }] }
          }
          return {}
        }),
      },
      executeJavaScript: vi.fn(async () => {
        callCount++
        if (callCount === 1) return makeDomPayload()
        return makeDomPayload({
          url: 'https://example.com/next',
          title: 'Next Page',
          domSignature: 'sig-2',
        })
      }) as ObservableWebContents['executeJavaScript'],
    }

    const obs = await observer.observe('tab-1', mockWc, { includeScreenshot: true })
    expect(obs.domain).toBe('example.com')
    expect(obs.completenessStatus).toBe('complete')
    expect(obs.accessibleElements).toHaveLength(1)
    expect(obs.screenshotDataUrl).toContain('data:image/png;base64,')

    const diff = await observer.detectStateChange('tab-1', mockWc)
    expect(diff.urlChanged).toBe(true)
    expect(diff.titleChanged).toBe(true)
    expect(diff.domHashChanged).toBe(true)
  })
})
