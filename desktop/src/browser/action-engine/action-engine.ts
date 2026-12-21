import type { ObservableWebContents, PageObserver } from '../observation/page-observer'
import type { StateChangeReport } from '../observation/types'

export type BrowserActionType =
  | 'click'
  | 'type'
  | 'fill'
  | 'select'
  | 'scroll'
  | 'focus'
  | 'press_key'
  | 'wait'
  | 'wait_for_element'
  | 'wait_for_navigation'
  | 'inspect_element'
  | 'extract_text'
  | 'screenshot'
  | 'verify_state'

export type ActionRiskLevel = 'low' | 'medium' | 'high'

export interface ActionTarget {
  semanticSelector?: string
  fallbackSelector?: string
  role?: string
  name?: string
  label?: string
  textContext?: string
  coordinates?: { x: number; y: number }
}

export interface BrowserActionRequest {
  type: BrowserActionType
  target?: ActionTarget
  targetDescription?: string
  value?: string
  key?: string
  scrollDeltaY?: number
  waitMs?: number
  timeoutMs?: number
  clearFirst?: boolean
  expectedCurrentState?: string
  expectedResult?: string
  riskLevel?: ActionRiskLevel
}

export interface AmbiguousCandidate {
  tag: string
  role: string
  name: string
  semanticSelector: string
}

export interface BrowserActionResult {
  ok: boolean
  action: BrowserActionType
  matchedBy?: 'semantic' | 'label' | 'role_name' | 'text_context' | 'fallback' | 'coordinates'
  ambiguous?: boolean
  candidates?: AmbiguousCandidate[]
  extractedText?: string
  inspectedElement?: Record<string, unknown>
  screenshotByteLength?: number
  verified?: boolean
  error?: string
  stateChange?: StateChangeReport
}

export function buildLocatorResolutionScript(target: ActionTarget): string {
  return `((t) => {
    const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
    const isVisible = (el) => {
      if (!el || !(el instanceof Element)) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const parseRoleSelector = (sel) => {
      const m = /^role=([a-z0-9_-]+)(?:\\[name="(.+)"\\])?$/i.exec(sel || '');
      if (!m) return null;
      return { role: m[1].toLowerCase(), name: m[2] ? m[2].replace(/\\\\"/g, '"') : '' };
    };
    const inferRole = (el) => {
      const explicit = el.getAttribute('role');
      if (explicit) return explicit.toLowerCase();
      const tag = el.tagName.toLowerCase();
      if (tag === 'a' && el.hasAttribute('href')) return 'link';
      if (tag === 'button') return 'button';
      if (tag === 'select') return 'combobox';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'submit' || type === 'button' || type === 'reset') return 'button';
        return 'textbox';
      }
      return tag;
    };
    const getName = (el) => {
      const aria = clean(el.getAttribute('aria-label'));
      if (aria) return aria;
      const id = el.getAttribute('id');
      if (id) {
        const lbl = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (lbl) return clean(lbl.textContent);
      }
      const parentLbl = el.closest('label');
      if (parentLbl) return clean(parentLbl.textContent);
      return clean(el.getAttribute('title') || el.getAttribute('placeholder') || el.textContent || el.getAttribute('value') || '');
    };
    const findAllByRoleAndName = (role, name) => {
      const candidates = Array.from(document.querySelectorAll('a, button, input, select, textarea, [role], [tabindex]'));
      const exact = [];
      const partial = [];
      for (const el of candidates) {
        if (!isVisible(el)) continue;
        if (inferRole(el) !== role.toLowerCase()) continue;
        if (!name) { exact.push(el); continue; }
        const n = getName(el);
        if (n.toLowerCase() === name.toLowerCase()) exact.push(el);
        else if (n.toLowerCase().includes(name.toLowerCase())) partial.push(el);
      }
      return exact.length > 0 ? exact : partial;
    };
    const summarize = (el) => ({
      tag: el.tagName.toLowerCase(),
      role: inferRole(el),
      name: getName(el).slice(0, 80),
      semanticSelector: 'role=' + inferRole(el) + '[name="' + getName(el).slice(0, 60).replace(/"/g, '\\\\"') + '"]',
    });

    let matches = [];
    let matchedBy = null;

    // 1. Accessible role & name / semantic selector
    if (t.semanticSelector) {
      const parsed = parseRoleSelector(t.semanticSelector);
      if (parsed) {
        matches = findAllByRoleAndName(parsed.role, parsed.name);
        if (matches.length > 0) matchedBy = 'semantic';
      } else {
        try {
          matches = Array.from(document.querySelectorAll(t.semanticSelector)).filter(isVisible);
          if (matches.length > 0) matchedBy = 'semantic';
        } catch {}
      }
    }
    // 2. Role + name explicit
    if (matches.length === 0 && t.role) {
      matches = findAllByRoleAndName(t.role, t.name || '');
      if (matches.length > 0) matchedBy = 'role_name';
    }
    // 3. Associated label
    if (matches.length === 0 && t.label) {
      const lbls = Array.from(document.querySelectorAll('label')).filter((l) => clean(l.textContent).toLowerCase().includes(t.label.toLowerCase()));
      for (const l of lbls) {
        const forId = l.getAttribute('for');
        const ctrl = forId ? document.getElementById(forId) : l.querySelector('input, select, textarea');
        if (ctrl && isVisible(ctrl)) matches.push(ctrl);
      }
      if (matches.length > 0) matchedBy = 'label';
    }
    // 4. Text with surrounding context
    if (matches.length === 0 && t.textContext) {
      const q = t.textContext.toLowerCase();
      matches = Array.from(document.querySelectorAll('a, button, [role="button"], [role="link"]'))
        .filter((el) => isVisible(el) && clean(el.textContent).toLowerCase().includes(q));
      if (matches.length > 0) matchedBy = 'text_context';
    }
    // 5. CSS fallback
    if (matches.length === 0 && t.fallbackSelector) {
      try {
        matches = Array.from(document.querySelectorAll(t.fallbackSelector)).filter(isVisible);
        if (matches.length > 0) matchedBy = 'fallback';
      } catch {}
    }
    // 6. Coordinates (last resort only)
    if (matches.length === 0 && t.coordinates) {
      const el = document.elementFromPoint(t.coordinates.x, t.coordinates.y);
      if (el) {
        matches = [el];
        matchedBy = 'coordinates';
      }
    }

    if (matches.length > 1) {
      return {
        el: null,
        matchedBy,
        ambiguous: true,
        candidates: matches.slice(0, 5).map(summarize),
      };
    }

    return { el: matches[0] || null, matchedBy, ambiguous: false, candidates: [] };
  })(${JSON.stringify(target)})`
}

export function buildExecuteActionScript(req: BrowserActionRequest): string {
  return `(() => {
    const req = ${JSON.stringify(req)};
    if (req.type === 'scroll') {
      window.scrollBy({ top: req.scrollDeltaY ?? 400, behavior: 'instant' });
      return { ok: true };
    }
    if (req.type === 'press_key') {
      const target = document.activeElement || document.body;
      const key = req.key || req.value || 'Enter';
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
      return { ok: true };
    }
    if (req.type === 'verify_state') {
      const text = (document.body?.innerText || '').toLowerCase();
      const expected = (req.expectedResult || req.value || '').toLowerCase();
      const ok = !expected || text.includes(expected) || window.location.href.toLowerCase().includes(expected);
      return { ok, verified: ok, error: ok ? undefined : 'Expected state not observed: ' + (req.expectedResult || req.value) };
    }

    const resolved = ${buildLocatorResolutionScript(req.target ?? {})};
    if (resolved.ambiguous) {
      return {
        ok: false,
        ambiguous: true,
        candidates: resolved.candidates,
        error: 'Target is ambiguous (' + resolved.candidates.length + ' matching visible elements). Please clarify.',
      };
    }

    const el = resolved.el;
    if (!el) {
      return { ok: false, error: 'Target element not found via semantic or fallback selectors.' };
    }
    el.scrollIntoView({ block: 'center', inline: 'center' });

    if (req.type === 'inspect_element') {
      const r = el.getBoundingClientRect();
      return {
        ok: true,
        matchedBy: resolved.matchedBy,
        inspectedElement: {
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || el.tagName.toLowerCase(),
          text: (el.textContent || '').trim().slice(0, 200),
          disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
          bounds: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        },
      };
    }
    if (req.type === 'extract_text') {
      return {
        ok: true,
        matchedBy: resolved.matchedBy,
        extractedText: (el.innerText || el.textContent || '').trim().slice(0, 12000),
      };
    }
    if (req.type === 'focus') {
      el.focus();
      return { ok: true, matchedBy: resolved.matchedBy };
    }
    if (req.type === 'click') {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') {
        return { ok: false, error: 'Target element is disabled.' };
      }
      el.click();
      return { ok: true, matchedBy: resolved.matchedBy };
    }
    if (req.type === 'type' || req.type === 'fill') {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') {
        return { ok: false, error: 'Target input is disabled.' };
      }
      el.focus();
      const val = req.value ?? '';
      const shouldClear = req.type === 'fill' || Boolean(req.clearFirst);
      if (el.isContentEditable) {
        if (shouldClear) el.textContent = '';
        el.textContent = (shouldClear ? '' : (el.textContent || '')) + val;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: val }));
        return { ok: true, matchedBy: resolved.matchedBy };
      }
      const nextVal = shouldClear ? val : ((el.value || '') + val);
      const proto = el.tagName.toLowerCase() === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, nextVal);
      else el.value = nextVal;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, matchedBy: resolved.matchedBy };
    }
    if (req.type === 'select') {
      el.focus();
      el.value = req.value ?? '';
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, matchedBy: resolved.matchedBy };
    }
    return { ok: false, error: 'Unsupported action type: ' + req.type };
  })()`
}

export class BrowserActionEngine {
  constructor(private readonly observer: PageObserver) {}

  async execute(
    tabId: string,
    wc: ObservableWebContents,
    req: BrowserActionRequest,
  ): Promise<BrowserActionResult> {
    if (req.type === 'wait') {
      const ms = Math.max(50, Math.min(10000, req.waitMs ?? 500))
      await new Promise((r) => setTimeout(r, ms))
      const stateChange = await this.observer.detectStateChange(tabId, wc)
      return { ok: true, action: 'wait', stateChange }
    }

    if (req.type === 'wait_for_navigation') {
      const timeoutMs = Math.max(200, Math.min(15000, req.timeoutMs ?? 5000))
      const start = Date.now()
      const initialUrl = wc.getURL()
      while (Date.now() - start < timeoutMs) {
        if (!wc.isLoading() && wc.getURL() !== initialUrl) {
          const stateChange = await this.observer.detectStateChange(tabId, wc)
          return { ok: true, action: 'wait_for_navigation', verified: true, stateChange }
        }
        await new Promise((r) => setTimeout(r, 100))
      }
      const stateChange = await this.observer.detectStateChange(tabId, wc)
      return {
        ok: stateChange.urlChanged,
        action: 'wait_for_navigation',
        verified: stateChange.urlChanged,
        error: stateChange.urlChanged ? undefined : 'Navigation did not complete within timeout.',
        stateChange,
      }
    }

    if (req.type === 'wait_for_element') {
      const timeoutMs = Math.max(200, Math.min(15000, req.timeoutMs ?? 5000))
      const start = Date.now()
      while (Date.now() - start < timeoutMs) {
        const probe = await wc.executeJavaScript<{ el: unknown; ambiguous?: boolean }>(
          buildLocatorResolutionScript(req.target ?? {}),
          true,
        )
        if (probe.el || probe.ambiguous) {
          const stateChange = await this.observer.detectStateChange(tabId, wc)
          return { ok: true, action: 'wait_for_element', verified: true, stateChange }
        }
        await new Promise((r) => setTimeout(r, 100))
      }
      return { ok: false, action: 'wait_for_element', error: 'Element did not appear within timeout.' }
    }

    if (req.type === 'screenshot') {
      const img = await wc.capturePage()
      const png = img.toPNG()
      return {
        ok: true,
        action: 'screenshot',
        screenshotByteLength: png.length,
      }
    }

    const res = await wc.executeJavaScript<{
      ok: boolean
      matchedBy?: BrowserActionResult['matchedBy']
      ambiguous?: boolean
      candidates?: AmbiguousCandidate[]
      extractedText?: string
      inspectedElement?: Record<string, unknown>
      verified?: boolean
      error?: string
    }>(buildExecuteActionScript(req), true)

    if (!res.ok) {
      return {
        ok: false,
        action: req.type,
        ambiguous: res.ambiguous,
        candidates: res.candidates,
        error: res.error ?? 'Action failed',
      }
    }

    await new Promise((r) => setTimeout(r, 120))
    const stateChange = await this.observer.detectStateChange(tabId, wc)
    return {
      ok: true,
      action: req.type,
      matchedBy: res.matchedBy,
      extractedText: res.extractedText,
      inspectedElement: res.inspectedElement,
      verified: res.verified ?? true,
      stateChange,
    }
  }
}
