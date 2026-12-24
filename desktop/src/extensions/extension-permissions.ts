import type { ExtensionPermissionSummary } from './extension-types'

const SENSITIVE_PERMISSIONS = new Set([
  'cookies',
  'webRequest',
  'webRequestBlocking',
  'debugger',
  'management',
  'tabs',
  'scripting',
  'history',
  'bookmarks',
  'clipboardRead',
  'clipboardWrite',
  '<all_urls>',
])

export function analyzeExtensionPermissions(
  permissions: string[],
  hostPermissions: string[],
): ExtensionPermissionSummary {
  const sensitivePermissions = permissions.filter(
    (p) => SENSITIVE_PERMISSIONS.has(p) || p.includes('://*/*') || p === '<all_urls>',
  )
  const hasBroadHostAccess =
    permissions.includes('<all_urls>') ||
    hostPermissions.some((h) => h === '<all_urls>' || h.includes('*://*/*'))

  return {
    sensitivePermissions,
    hostAccess: [...hostPermissions],
    canDisableShields: false,
    hasBroadHostAccess,
  }
}

export function detectPermissionEscalation(
  previousPermissions: string[],
  previousHostPermissions: string[],
  nextPermissions: string[],
  nextHostPermissions: string[],
): string[] {
  const prevSet = new Set([...previousPermissions, ...previousHostPermissions])
  const added: string[] = []
  for (const perm of [...nextPermissions, ...nextHostPermissions]) {
    if (!prevSet.has(perm)) {
      added.push(perm)
    }
  }
  return added
}
