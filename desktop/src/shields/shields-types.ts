export type ProtectionLevel = 'standard' | 'strict' | 'custom'

export type FilterCategory = 'ads' | 'trackers' | 'malware' | 'annoyances' | 'regional' | 'custom'

export type ResourceKind =
  | 'document'
  | 'script'
  | 'image'
  | 'stylesheet'
  | 'xhr'
  | 'font'
  | 'media'
  | 'ping'
  | 'websocket'
  | 'subdocument'
  | 'other'

export interface CompiledNetworkRule {
  id: string
  raw: string
  sourceListId: string
  category: FilterCategory
  isException: boolean
  domain?: string
  pattern?: string
  thirdPartyOnly: boolean
  resourceTypes?: ResourceKind[]
}

export interface CosmeticRule {
  id: string
  raw: string
  sourceListId: string
  domains: string[]
  excludedDomains: string[]
  selector: string
  isException: boolean
}

export type DynamicRuleAction = 'block' | 'allow' | 'noop'

export interface DynamicFirewallRule {
  id: string
  originHost: string // '*' or hostname
  destinationHost: string // '*' or hostname
  resourceType: ResourceKind | '*'
  action: DynamicRuleAction
  temporary?: boolean
}

export interface FilterListEntry {
  id: string
  name: string
  category: FilterCategory
  url?: string
  enabled: boolean
  builtIn: boolean
  version: string
  lastUpdated: string
  ruleCount: number
  rawRules: string
}

export interface SiteShieldsStats {
  host: string
  totalBlocked: number
  adsBlocked: number
  trackersBlocked: number
  malwareBlocked: number
  annoyancesBlocked: number
  cosmeticRulesApplied: number
}

export interface RequestInspectionEntry {
  id: string
  timestamp: string
  siteHost: string
  requestUrl: string
  requestDomain: string
  resourceType: ResourceKind
  isThirdParty: boolean
  decision: 'allow' | 'block'
  matchedRule: string | null
  source: string
}
