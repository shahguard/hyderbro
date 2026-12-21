export type CompletenessStatus =
  | 'complete'
  | 'partial'
  | 'incomplete_loading'
  | 'login_required'
  | 'unavailable'

export interface AccessibleElement {
  nodeId: string
  role: string
  name: string
  value?: string
  description?: string
  focused?: boolean
  disabled?: boolean
  checked?: boolean | 'mixed'
  expanded?: boolean
  selected?: boolean
  childCount: number
}

export interface InteractiveElement {
  id: string
  tag: string
  role: string
  name: string
  type?: string
  href?: string
  placeholder?: string
  disabled: boolean
  visible: boolean
  semanticSelector: string
  fallbackSelector: string
  bounds?: { x: number; y: number; width: number; height: number }
}

export interface FormFieldSummary {
  name: string
  id: string
  type: string
  label: string
  placeholder?: string
  required: boolean
  disabled: boolean
  redacted: boolean
  valuePreview?: string
  semanticSelector: string
}

export interface FormSummary {
  id: string
  name: string
  action: string
  method: string
  fieldCount: number
  fields: FormFieldSummary[]
  submitLabel?: string
}

export interface TableSummary {
  caption?: string
  headers: string[]
  rows: string[][]
  totalRows: number
  truncated: boolean
}

export interface LinkSummary {
  text: string
  href: string
  external: boolean
}

export interface PageMetadata {
  description?: string
  canonicalUrl?: string
  language?: string
  ogTitle?: string
  ogType?: string
  readyState: string
  scrollHeight: number
  viewportHeight: number
  scrollY: number
  hasPasswordField: boolean
  hasCaptchaOrChallenge: boolean
  dynamicMutationDetected: boolean
}

export interface UnavailableContentReport {
  reason: 'empty_body' | 'loading_timeout' | 'login_wall' | 'captcha_or_anti_bot' | 'cross_origin_frame' | 'script_error'
  detail: string
}

export interface PageObservation {
  url: string
  domain: string
  title: string
  visibleText: string
  headings?: string[]
  accessibleElements: AccessibleElement[]
  interactiveElements: InteractiveElement[]
  forms: FormSummary[]
  tables: TableSummary[]
  links: LinkSummary[]
  metadata: PageMetadata
  captureTimestamp: string
  completenessStatus: CompletenessStatus
  unavailableReasons: UnavailableContentReport[]
  screenshotDataUrl?: string
  observationFingerprint?: string
  cacheHit?: boolean
}

export interface ObservationOptions {
  includeAccessibilityTree?: boolean
  includeScreenshot?: boolean
  scrollInspect?: boolean
  maxScrollSteps?: number
  detectDynamicMs?: number
  maxTextChars?: number
  forceFull?: boolean
}

export interface StateChangeReport {
  urlChanged: boolean
  titleChanged: boolean
  previousUrl: string
  currentUrl: string
  previousTitle: string
  currentTitle: string
  domHashChanged: boolean
  observedAt: string
}
