import {
  readAccessibilityTree,
  readAccessibilityTreeWithManager,
  type DebuggerLike,
} from '../accessibility/ax-reader'
import type { CdpSessionManager, ManagedDebuggerTarget } from '../cdp/cdp-session-manager'
import { buildDomExtractionScript, extractDomainFromUrl, type DomExtractionPayload } from '../dom-reader/dom-reader'
import { captureViewportSnapshot, type VisualCaptureTarget } from '../visual-reader/visual-reader'
import { ObservationCache } from './observation-cache'
import type {
  AccessibleElement,
  CompletenessStatus,
  ObservationOptions,
  PageObservation,
  StateChangeReport,
  UnavailableContentReport,
} from './types'

export interface ObservableWebContents extends VisualCaptureTarget {
  executeJavaScript<T = unknown>(code: string, userGesture?: boolean): Promise<T>
  debugger: DebuggerLike
  isLoading(): boolean
  isDestroyed?: () => boolean
}

const LOGIN_URL_PATTERN = /\/(login|signin|sign-in|auth|oauth|sso)\b/i
const LOGIN_TITLE_PATTERN = /\b(sign in|log in|login|authenticate)\b/i

export function assessCompleteness(
  dom: DomExtractionPayload,
  isLoading: boolean,
): { status: CompletenessStatus; reasons: UnavailableContentReport[] } {
  const reasons: UnavailableContentReport[] = []

  if (dom.metadata.hasCaptchaOrChallenge) {
    reasons.push({
      reason: 'captcha_or_anti_bot',
      detail: 'Anti-bot or CAPTCHA challenge detected; user must complete verification directly.',
    })
  }

  const looksLikeLoginUrl = LOGIN_URL_PATTERN.test(dom.url) || LOGIN_TITLE_PATTERN.test(dom.title)
  if (dom.metadata.hasPasswordField && (looksLikeLoginUrl || dom.visibleText.length < 1500)) {
    reasons.push({
      reason: 'login_wall',
      detail: 'Page contains a password prompt and appears to require authentication.',
    })
    return { status: 'login_required', reasons }
  }

  if (isLoading || dom.metadata.readyState === 'loading') {
    reasons.push({
      reason: 'loading_timeout',
      detail: `Document readyState is "${dom.metadata.readyState}" while page is still loading.`,
    })
    return { status: 'incomplete_loading', reasons }
  }

  if (!dom.visibleText && dom.interactiveElements.length === 0) {
    reasons.push({
      reason: 'empty_body',
      detail: 'No visible text or interactive elements were found in the document.',
    })
    return { status: 'unavailable', reasons }
  }

  if (reasons.length > 0) {
    return { status: 'partial', reasons }
  }

  return { status: 'complete', reasons: [] }
}

/**
 * Lightweight probe (~O(1) DOM read) that installs a per-page mutation counter
 * and returns a fingerprint so unchanged pages can reuse cached observations
 * without cloning the DOM or re-querying the full accessibility tree.
 */
export function buildFingerprintProbeScript(): string {
  return `(() => {
    if (!window.__gfObsInstalled) {
      window.__gfObsInstalled = true;
      window.__gfMutationSeq = 0;
      if (document.body) {
        const obs = new MutationObserver(() => {
          window.__gfMutationSeq = (window.__gfMutationSeq || 0) + 1;
        });
        obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      }
    }
    const textLen = (document.body?.innerText || '').length;
    const interactiveCount = document.querySelectorAll('a[href], button, input, select, textarea, [role]').length;
    return {
      url: window.location.href,
      title: document.title || '',
      readyState: document.readyState,
      mutationSeq: window.__gfMutationSeq || 0,
      textLen,
      interactiveCount,
    };
  })()`
}

function buildDynamicMutationCheckScript(waitMs: number): string {
  const clamped = Math.max(50, Math.min(2000, Math.round(waitMs)))
  return `new Promise((resolve) => {
    let mutated = false;
    const obs = new MutationObserver(() => { mutated = true; });
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    setTimeout(() => {
      obs.disconnect();
      resolve(mutated);
    }, ${clamped});
  })`
}

function buildScrollStepScript(): string {
  return `(() => {
    const before = window.scrollY || 0;
    const step = Math.max(200, Math.round(window.innerHeight * 0.8));
    window.scrollBy(0, step);
    const after = window.scrollY || 0;
    return { before, after, atBottom: after === before || after + window.innerHeight >= document.documentElement.scrollHeight - 4 };
  })()`
}

export class PageObserver {
  private lastSignatures = new Map<string, { url: string; title: string; domSignature: string }>()
  readonly cache: ObservationCache

  constructor(
    private readonly cdpManager?: CdpSessionManager,
    cache?: ObservationCache,
  ) {
    this.cache = cache ?? new ObservationCache()
  }

  invalidateTab(tabId: string): void {
    this.cache.invalidate(tabId)
    this.lastSignatures.delete(tabId)
  }

  async observe(
    tabId: string,
    wc: ObservableWebContents,
    options: ObservationOptions = {},
  ): Promise<PageObservation> {
    const canUseCache =
      !options.forceFull &&
      !options.scrollInspect &&
      !options.includeScreenshot &&
      !wc.isLoading()

    let probeFingerprint: string | undefined
    if (canUseCache) {
      try {
        const probe = await wc.executeJavaScript<{
          url?: string
          title?: string
          readyState?: string
          mutationSeq?: number
          textLen?: number
          interactiveCount?: number
        }>(buildFingerprintProbeScript(), true)

        if (probe && typeof probe.url === 'string' && probe.readyState === 'complete') {
          probeFingerprint = [
            probe.url,
            probe.title ?? '',
            probe.mutationSeq ?? 0,
            probe.textLen ?? 0,
            probe.interactiveCount ?? 0,
          ].join('|')

          const cached = this.cache.get(tabId, probe.url, probeFingerprint)
          if (cached) {
            return {
              ...cached,
              captureTimestamp: new Date().toISOString(),
              cacheHit: true,
            }
          }
        }
      } catch {
        // Fall through to full observation if lightweight probe is unavailable
      }
    }

    const maxTextChars = options.maxTextChars ?? 24000
    const initialDom = await wc.executeJavaScript<DomExtractionPayload>(
      buildDomExtractionScript(maxTextChars),
      true,
    )

    let dom = initialDom
    if (options.scrollInspect) {
      const maxSteps = Math.max(1, Math.min(10, options.maxScrollSteps ?? 3))
      const collectedChunks = new Set<string>(dom.visibleText ? [dom.visibleText] : [])
      for (let i = 0; i < maxSteps; i++) {
        const scrollRes = await wc.executeJavaScript<{ before: number; after: number; atBottom: boolean }>(
          buildScrollStepScript(),
          true,
        )
        await new Promise((r) => setTimeout(r, 250))
        const stepDom = await wc.executeJavaScript<DomExtractionPayload>(
          buildDomExtractionScript(maxTextChars),
          true,
        )
        if (stepDom.visibleText) collectedChunks.add(stepDom.visibleText)
        dom = stepDom
        if (scrollRes.atBottom) break
      }
      dom = {
        ...dom,
        visibleText: Array.from(collectedChunks).join('\n\n').slice(0, maxTextChars),
      }
    }

    let dynamicMutationDetected = false
    if ((options.detectDynamicMs ?? 0) > 0) {
      dynamicMutationDetected = await wc.executeJavaScript<boolean>(
        buildDynamicMutationCheckScript(options.detectDynamicMs ?? 300),
        true,
      )
    }

    dom = {
      ...dom,
      metadata: {
        ...dom.metadata,
        dynamicMutationDetected,
      },
    }

    let accessibleElements: AccessibleElement[] = []
    const unavailableReasons: UnavailableContentReport[] = []
    if (options.includeAccessibilityTree !== false) {
      try {
        if (this.cdpManager && typeof wc.isDestroyed === 'function') {
          accessibleElements = await readAccessibilityTreeWithManager(
            tabId,
            wc as unknown as ManagedDebuggerTarget,
            this.cdpManager,
          )
        } else {
          accessibleElements = await readAccessibilityTree(wc.debugger)
        }
      } catch (err) {
        unavailableReasons.push({
          reason: 'script_error',
          detail: `Accessibility tree unavailable: ${err instanceof Error ? err.message : String(err)}`,
        })
      }
    }

    let screenshotDataUrl: string | undefined
    if (options.includeScreenshot) {
      const shot = await captureViewportSnapshot(wc)
      if (shot.ok) {
        screenshotDataUrl = shot.snapshot.dataUrl
      }
    }

    const completeness = assessCompleteness(dom, wc.isLoading())
    const allReasons = [...completeness.reasons, ...unavailableReasons]
    const fingerprint = probeFingerprint ?? dom.domSignature

    this.lastSignatures.set(tabId, {
      url: dom.url,
      title: dom.title,
      domSignature: dom.domSignature,
    })

    const observation: PageObservation = {
      url: dom.url,
      domain: extractDomainFromUrl(dom.url),
      title: dom.title,
      visibleText: dom.visibleText,
      headings: dom.headings ?? [],
      accessibleElements,
      interactiveElements: dom.interactiveElements,
      forms: dom.forms,
      tables: dom.tables,
      links: dom.links,
      metadata: dom.metadata,
      captureTimestamp: new Date().toISOString(),
      completenessStatus: completeness.status,
      unavailableReasons: allReasons,
      screenshotDataUrl,
      observationFingerprint: fingerprint,
      cacheHit: false,
    }

    if (completeness.status === 'complete' && !options.includeScreenshot) {
      this.cache.set(tabId, fingerprint, observation)
    } else {
      this.cache.invalidate(tabId)
    }

    return observation
  }

  async detectStateChange(tabId: string, wc: ObservableWebContents): Promise<StateChangeReport> {
    const prev = this.lastSignatures.get(tabId)
    const dom = await wc.executeJavaScript<DomExtractionPayload>(buildDomExtractionScript(4000), true)
    const next = { url: dom.url, title: dom.title, domSignature: dom.domSignature }
    this.lastSignatures.set(tabId, next)

    if (prev && (prev.url !== next.url || prev.domSignature !== next.domSignature)) {
      this.cache.invalidate(tabId)
    }

    return {
      urlChanged: prev ? prev.url !== next.url : false,
      titleChanged: prev ? prev.title !== next.title : false,
      previousUrl: prev?.url ?? next.url,
      currentUrl: next.url,
      previousTitle: prev?.title ?? next.title,
      currentTitle: next.title,
      domHashChanged: prev ? prev.domSignature !== next.domSignature : false,
      observedAt: new Date().toISOString(),
    }
  }
}
