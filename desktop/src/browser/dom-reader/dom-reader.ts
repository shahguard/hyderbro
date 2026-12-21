import type {
  FormSummary,
  InteractiveElement,
  LinkSummary,
  PageMetadata,
  TableSummary,
} from '../observation/types'

export interface DomExtractionPayload {
  url: string
  title: string
  visibleText: string
  headings: string[]
  interactiveElements: InteractiveElement[]
  forms: FormSummary[]
  tables: TableSummary[]
  links: LinkSummary[]
  metadata: PageMetadata
  domSignature: string
}

export const SENSITIVE_FIELD_SELECTOR =
  'input[type="password"], input[type="hidden"], [autocomplete^="cc-"], input[name*="card" i], input[name*="cvv" i], input[name*="cvc" i], input[id*="card" i], input[id*="cvv" i], input[id*="cvc" i]'

/**
 * Builds a self-contained browser script that inspects visible DOM content
 * without ever reading cookies, localStorage, IndexedDB, or sensitive form values.
 */
export function buildDomExtractionScript(maxTextChars = 24000): string {
  return `(() => {
    const MAX_TEXT = ${Math.max(1000, Math.min(100000, Math.round(maxTextChars)))};
    const clean = (s) => (s || '').replace(/\\r\\n/g, '\\n').replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
    const isVisible = (el) => {
      if (!el || !(el instanceof Element)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const isSensitive = (el) => {
      const type = (el.getAttribute('type') || '').toLowerCase();
      const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
      const name = (el.getAttribute('name') || '').toLowerCase();
      const id = (el.getAttribute('id') || '').toLowerCase();
      return type === 'password' || type === 'hidden' || ac.startsWith('cc-') || /card|cvv|cvc|pan/.test(name) || /card|cvv|cvc|pan/.test(id);
    };
    const inferRole = (el) => {
      const explicit = el.getAttribute('role');
      if (explicit) return explicit;
      const tag = el.tagName.toLowerCase();
      if (tag === 'a' && el.hasAttribute('href')) return 'link';
      if (tag === 'button') return 'button';
      if (tag === 'select') return 'combobox';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'input') {
        const t = (el.getAttribute('type') || 'text').toLowerCase();
        if (t === 'checkbox') return 'checkbox';
        if (t === 'radio') return 'radio';
        if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
        return 'textbox';
      }
      return tag;
    };
    const getAccessibleName = (el) => {
      const aria = clean(el.getAttribute('aria-label'));
      if (aria) return aria;
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const txt = labelledBy.split(/\\s+/).map((id) => clean(document.getElementById(id)?.textContent)).filter(Boolean).join(' ');
        if (txt) return txt;
      }
      const id = el.getAttribute('id');
      if (id) {
        const lbl = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (lbl) return clean(lbl.textContent);
      }
      const parentLabel = el.closest('label');
      if (parentLabel) return clean(parentLabel.textContent);
      return clean(el.getAttribute('title') || el.getAttribute('placeholder') || el.textContent || el.getAttribute('value') || '');
    };
    const buildSemanticSelector = (el, role, name) => {
      const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
      if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
      if (name) return 'role=' + role + '[name="' + name.slice(0, 80).replace(/"/g, '\\\\"') + '"]';
      const id = el.getAttribute('id');
      if (id) return '#' + CSS.escape(id);
      return el.tagName.toLowerCase();
    };
    const buildFallbackSelector = (el) => {
      const id = el.getAttribute('id');
      if (id) return '#' + CSS.escape(id);
      const name = el.getAttribute('name');
      if (name) return el.tagName.toLowerCase() + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
      return el.tagName.toLowerCase();
    };

    const root = document.querySelector('main, article, [role="main"]') || document.body;
    const clone = root ? root.cloneNode(true) : null;
    if (clone) {
      clone.querySelectorAll('script, style, noscript, ${SENSITIVE_FIELD_SELECTOR}').forEach((el) => el.remove());
    }
    const rawText = clean(clone ? (clone.innerText || clone.textContent || '') : '');
    const visibleText = rawText.slice(0, MAX_TEXT);
    const headings = Array.from((root || document).querySelectorAll('h1, h2, h3'))
      .slice(0, 40)
      .map((h) => clean(h.textContent))
      .filter(Boolean);

    const interactiveNodes = Array.from(
      document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"], [role="textbox"], [role="combobox"], [role="menuitem"], [tabindex]')
    ).slice(0, 200);

    const interactiveElements = interactiveNodes.map((el, idx) => {
      const role = inferRole(el);
      const name = getAccessibleName(el).slice(0, 120);
      const r = el.getBoundingClientRect();
      return {
        id: 'el-' + idx,
        tag: el.tagName.toLowerCase(),
        role,
        name,
        type: el.getAttribute('type') || undefined,
        href: el.tagName.toLowerCase() === 'a' ? (el.getAttribute('href') || undefined) : undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        visible: isVisible(el),
        semanticSelector: buildSemanticSelector(el, role, name),
        fallbackSelector: buildFallbackSelector(el),
        bounds: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      };
    });

    const forms = Array.from(document.querySelectorAll('form')).slice(0, 25).map((form, fIdx) => {
      const fields = Array.from(form.querySelectorAll('input, select, textarea')).slice(0, 50).map((f) => {
        const sensitive = isSensitive(f);
        const role = inferRole(f);
        const label = getAccessibleName(f).slice(0, 100);
        const rawVal = sensitive ? '' : clean(f.value || '');
        return {
          name: f.getAttribute('name') || '',
          id: f.getAttribute('id') || '',
          type: (f.getAttribute('type') || f.tagName.toLowerCase()).toLowerCase(),
          label,
          placeholder: f.getAttribute('placeholder') || undefined,
          required: Boolean(f.required || f.getAttribute('aria-required') === 'true'),
          disabled: Boolean(f.disabled),
          redacted: sensitive,
          valuePreview: sensitive ? undefined : (rawVal ? rawVal.slice(0, 80) : undefined),
          semanticSelector: buildSemanticSelector(f, role, label),
        };
      });
      const submitBtn = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
      return {
        id: form.getAttribute('id') || 'form-' + fIdx,
        name: form.getAttribute('name') || '',
        action: form.getAttribute('action') || '',
        method: (form.getAttribute('method') || 'get').toLowerCase(),
        fieldCount: fields.length,
        fields,
        submitLabel: submitBtn ? clean(submitBtn.textContent || submitBtn.getAttribute('value') || 'Submit') : undefined,
      };
    });

    const tables = Array.from(document.querySelectorAll('table')).slice(0, 15).map((tbl) => {
      const allRows = Array.from(tbl.querySelectorAll('tr'));
      const headerCells = Array.from(tbl.querySelectorAll('thead th, tr:first-child th'));
      const headers = headerCells.map((th) => clean(th.textContent));
      const bodyRows = allRows.slice(headers.length > 0 ? 1 : 0, 31).map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((c) => clean(c.textContent))
      ).filter((r) => r.some(Boolean));
      return {
        caption: clean(tbl.querySelector('caption')?.textContent || '') || undefined,
        headers,
        rows: bodyRows,
        totalRows: allRows.length,
        truncated: allRows.length > 31,
      };
    });

    const currentHost = window.location.hostname;
    const links = Array.from(document.querySelectorAll('a[href]')).slice(0, 80).map((a) => {
      const href = a.getAttribute('href') || '';
      let external = false;
      try {
        external = new URL(href, window.location.href).hostname !== currentHost;
      } catch { external = false; }
      return {
        text: clean(a.textContent).slice(0, 100),
        href,
        external,
      };
    }).filter((l) => l.href && !l.href.toLowerCase().startsWith('javascript:'));

    const hasPasswordField = Boolean(document.querySelector('input[type="password"]'));
    const hasCaptchaOrChallenge = Boolean(
      document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], [data-sitekey]')
    );

    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || undefined;
    const canonicalUrl = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || undefined;
    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content') || undefined;
    const ogType = document.querySelector('meta[property="og:type"]')?.getAttribute('content') || undefined;

    return {
      url: window.location.href,
      title: document.title || '',
      visibleText,
      headings,
      interactiveElements,
      forms,
      tables,
      links,
      metadata: {
        description: metaDesc,
        canonicalUrl,
        language: document.documentElement.lang || undefined,
        ogTitle,
        ogType,
        readyState: document.readyState,
        scrollHeight: document.documentElement.scrollHeight || 0,
        viewportHeight: window.innerHeight || 0,
        scrollY: Math.round(window.scrollY || 0),
        hasPasswordField,
        hasCaptchaOrChallenge,
        dynamicMutationDetected: false,
      },
      domSignature: [
        window.location.href,
        document.title || '',
        visibleText.length,
        interactiveElements.length,
        forms.length,
        tables.length,
      ].join('|'),
    };
  })()`
}

export function extractDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}
