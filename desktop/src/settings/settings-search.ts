import { SETTINGS_REGISTRY } from './settings-registry'
import type { SettingsSearchResult } from './settings-types'

export function searchSettingsRegistry(query: string): SettingsSearchResult[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  const terms = q.split(/\s+/).filter(Boolean)
  const matches: SettingsSearchResult[] = []

  for (const item of SETTINGS_REGISTRY) {
    const haystack = [
      item.title,
      item.description,
      item.categoryLabel,
      ...item.keywords,
    ]
      .join(' ')
      .toLowerCase()

    if (terms.every((t) => haystack.includes(t))) {
      matches.push({
        id: item.id,
        category: item.category,
        categoryLabel: item.categoryLabel,
        title: item.title,
        description: item.description,
      })
    }
  }

  return matches
}
