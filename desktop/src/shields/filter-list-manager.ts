import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { FilterCategory, FilterListEntry } from './shields-types'

function loadBundledFilterFile(filename: string, fallback: string): string {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    resourcesPath ? path.join(resourcesPath, 'filters', filename) : '',
    path.resolve(__dirname, '../../resources/filters', filename),
    path.resolve(process.cwd(), 'resources/filters', filename),
    path.resolve(process.cwd(), 'desktop/resources/filters', filename),
  ].filter(Boolean)

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const text = fs.readFileSync(p, 'utf8')
        if (text.trim().length > 0) return text
      }
    } catch {}
  }
  return fallback
}

const BUILTIN_ADS_RULES = [
  '! GlassFlow Built-in Advertising Filters (Lightweight)',
  '||doubleclick.net^',
  '||googlesyndication.com^',
  '||googleadservices.com^',
  '||adnxs.com^',
  '||ads.yahoo.com^',
  '||taboola.com^$third-party',
  '||outbrain.com^$third-party',
  '||criteo.com^$third-party',
  '||pubmatic.com^$third-party',
  '||rubiconproject.com^$third-party',
  '##.adsbygoogle',
  '##[id^="google_ads_iframe"]',
].join('\n')

const BUILTIN_TRACKER_RULES = [
  '! GlassFlow Built-in Privacy & Tracker Filters',
  '||google-analytics.com^',
  '||googletagmanager.com^',
  '||connect.facebook.net^$third-party',
  '||pixel.facebook.com^',
  '||scorecardresearch.com^',
  '||hotjar.com^$third-party',
  '||mixpanel.com^$third-party',
  '||segment.io^$third-party',
  '||analytics.tiktok.com^',
].join('\n')

const BUILTIN_MALWARE_RULES = [
  '! GlassFlow Built-in Malware & Crypto-Mining Filters',
  '||coinhive.com^',
  '||coin-hive.com^',
  '||jsecoin.com^',
  '||cryptoloot.pro^',
  '||malware-test.invalid^',
].join('\n')

const BUILTIN_ANNOYANCE_RULES = [
  '! GlassFlow Built-in Annoyances (Disabled in Standard, Enabled in Strict)',
  '##.cookie-banner',
  '##.newsletter-popup',
].join('\n')

export function countValidFilterLines(rawRules: string): number {
  let count = 0
  for (const line of rawRules.split(/\r?\n/)) {
    const t = line.trim()
    if (t && !t.startsWith('!') && !t.startsWith('[')) count++
  }
  return count
}

export function createDefaultFilterLists(): FilterListEntry[] {
  const now = new Date().toISOString()
  const easylist = loadBundledFilterFile('easylist.txt', BUILTIN_ADS_RULES)
  const easyprivacy = loadBundledFilterFile('easyprivacy.txt', BUILTIN_TRACKER_RULES)
  const peterLowe = loadBundledFilterFile('peter-lowe.txt', '')
  const ublockFilters = loadBundledFilterFile('ublock-filters.txt', '')

  return [
    {
      id: 'gf-ads-base',
      name: 'EasyList (Advertising Filters)',
      category: 'ads',
      url: 'https://easylist.to/easylist/easylist.txt',
      enabled: true,
      builtIn: true,
      version: '2026.12.24',
      lastUpdated: now,
      ruleCount: countValidFilterLines(easylist),
      rawRules: easylist,
    },
    {
      id: 'gf-privacy-trackers',
      name: 'EasyPrivacy (Tracking Protection)',
      category: 'trackers',
      url: 'https://easylist.to/easylist/easyprivacy.txt',
      enabled: true,
      builtIn: true,
      version: '2026.12.24',
      lastUpdated: now,
      ruleCount: countValidFilterLines(easyprivacy),
      rawRules: easyprivacy,
    },
    {
      id: 'gf-ublock-filters',
      name: 'uBlock Origin Filters (Ads & Popups)',
      category: 'ads',
      url: 'https://ublockorigin.github.io/uAssets/filters/filters.txt',
      enabled: true,
      builtIn: true,
      version: '2026.12.24',
      lastUpdated: now,
      ruleCount: countValidFilterLines(ublockFilters),
      rawRules: ublockFilters,
    },
    {
      id: 'gf-peter-lowe',
      name: "Peter Lowe's Ad & Tracking Server List",
      category: 'ads',
      url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext',
      enabled: true,
      builtIn: true,
      version: '2026.12.24',
      lastUpdated: now,
      ruleCount: countValidFilterLines(peterLowe),
      rawRules: peterLowe,
    },
    {
      id: 'gf-malware-miners',
      name: 'GlassFlow Malware & Miners',
      category: 'malware',
      enabled: true,
      builtIn: true,
      version: '2026.12.24',
      lastUpdated: now,
      ruleCount: countValidFilterLines(BUILTIN_MALWARE_RULES),
      rawRules: BUILTIN_MALWARE_RULES,
    },
    {
      id: 'gf-annoyances',
      name: 'GlassFlow Annoyances & Overlays',
      category: 'annoyances',
      enabled: false,
      builtIn: true,
      version: '2026.12.24',
      lastUpdated: now,
      ruleCount: countValidFilterLines(BUILTIN_ANNOYANCE_RULES),
      rawRules: BUILTIN_ANNOYANCE_RULES,
    },
  ]
}

export class FilterListManager {
  private lists: FilterListEntry[] = createDefaultFilterLists()

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  listAll(): FilterListEntry[] {
    return this.lists.map((l) => ({ ...l }))
  }

  setEnabled(id: string, enabled: boolean): FilterListEntry {
    const entry = this.lists.find((l) => l.id === id)
    if (!entry) throw new Error(`Filter list not found: ${id}`)
    entry.enabled = enabled
    return { ...entry }
  }

  addCustomList(input: { name: string; category: FilterCategory; url?: string; rawRules: string }): FilterListEntry {
    const count = countValidFilterLines(input.rawRules)
    if (count === 0) {
      throw new Error('Filter list contains 0 valid rules.')
    }
    if (input.url && !/^https:\/\//i.test(input.url)) {
      throw new Error('Filter list subscription URL must use HTTPS.')
    }
    const entry: FilterListEntry = {
      id: crypto.randomUUID(),
      name: input.name.trim() || 'Custom Filter List',
      category: input.category,
      url: input.url,
      enabled: true,
      builtIn: false,
      version: '1.0.0',
      lastUpdated: new Date().toISOString(),
      ruleCount: count,
      rawRules: input.rawRules,
    }
    this.lists.push(entry)
    return { ...entry }
  }

  removeList(id: string): boolean {
    const target = this.lists.find((l) => l.id === id)
    if (!target || target.builtIn) return false
    this.lists = this.lists.filter((l) => l.id !== id)
    return true
  }

  restoreDefaults(): FilterListEntry[] {
    this.lists = createDefaultFilterLists()
    return this.listAll()
  }

  /**
   * Downloads and validates a subscription update; rolls back automatically if
   * the response fails or produces 0 valid rules.
   */
  async updateSubscription(id: string): Promise<{ ok: boolean; rolledBack: boolean; error?: string; entry: FilterListEntry }> {
    const entry = this.lists.find((l) => l.id === id)
    if (!entry) throw new Error(`Filter list not found: ${id}`)
    if (!entry.url) {
      return { ok: false, rolledBack: false, error: 'Built-in list has no remote URL.', entry: { ...entry } }
    }

    const backupRules = entry.rawRules
    const backupCount = entry.ruleCount
    const backupUpdated = entry.lastUpdated

    try {
      const res = await this.fetchImpl(entry.url, { method: 'GET' })
      if (!res.ok) {
        return { ok: false, rolledBack: true, error: `HTTP ${res.status}`, entry: { ...entry } }
      }
      const text = await res.text()
      const validCount = countValidFilterLines(text)
      if (validCount === 0 || /<html/i.test(text.slice(0, 200))) {
        entry.rawRules = backupRules
        entry.ruleCount = backupCount
        entry.lastUpdated = backupUpdated
        return {
          ok: false,
          rolledBack: true,
          error: 'Downloaded list failed validation (0 valid rules or HTML response); rolled back.',
          entry: { ...entry },
        }
      }
      entry.rawRules = text
      entry.ruleCount = validCount
      entry.lastUpdated = new Date().toISOString()
      return { ok: true, rolledBack: false, entry: { ...entry } }
    } catch (err) {
      entry.rawRules = backupRules
      entry.ruleCount = backupCount
      entry.lastUpdated = backupUpdated
      return {
        ok: false,
        rolledBack: true,
        error: err instanceof Error ? err.message : String(err),
        entry: { ...entry },
      }
    }
  }
}
