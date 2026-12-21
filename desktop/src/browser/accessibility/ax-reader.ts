import type { CdpSessionManager, ManagedDebuggerTarget } from '../cdp/cdp-session-manager'
import type { AccessibleElement } from '../observation/types'

export interface CdpAxValue {
  value?: unknown
}

export interface CdpAxProperty {
  name: string
  value: CdpAxValue
}

export interface CdpAxNode {
  nodeId: string
  ignored?: boolean
  role?: CdpAxValue
  name?: CdpAxValue
  value?: CdpAxValue
  description?: CdpAxValue
  properties?: CdpAxProperty[]
  childIds?: string[]
}

export interface DebuggerLike {
  attach(protocolVersion?: string): void
  detach(): void
  isAttached(): boolean
  sendCommand(method: string, commandParams?: Record<string, unknown>): Promise<unknown>
}

const INTERESTING_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'heading',
  'table',
  'row',
  'cell',
  'dialog',
  'alert',
  'form',
  'navigation',
  'main',
])

function getProp(node: CdpAxNode, propName: string): unknown {
  return node.properties?.find((p) => p.name === propName)?.value?.value
}

export function normalizeAxTree(nodes: CdpAxNode[], maxElements = 300): AccessibleElement[] {
  const result: AccessibleElement[] = []
  for (const node of nodes) {
    if (result.length >= maxElements) break
    if (node.ignored) continue
    const role = String(node.role?.value ?? '').toLowerCase()
    const name = String(node.name?.value ?? '').trim()
    if (!role || role === 'none' || role === 'generic' || role === 'inlinetextbox') continue
    if (!INTERESTING_ROLES.has(role) && !name) continue

    const checkedVal = getProp(node, 'checked')
    result.push({
      nodeId: node.nodeId,
      role,
      name,
      value: node.value?.value !== undefined ? String(node.value.value) : undefined,
      description: node.description?.value !== undefined ? String(node.description.value) : undefined,
      focused: Boolean(getProp(node, 'focused')),
      disabled: Boolean(getProp(node, 'disabled')),
      checked: checkedVal === 'mixed' ? 'mixed' : typeof checkedVal === 'boolean' ? checkedVal : undefined,
      expanded: typeof getProp(node, 'expanded') === 'boolean' ? Boolean(getProp(node, 'expanded')) : undefined,
      selected: typeof getProp(node, 'selected') === 'boolean' ? Boolean(getProp(node, 'selected')) : undefined,
      childCount: node.childIds?.length ?? 0,
    })
  }
  return result
}

export async function readAccessibilityTree(
  dbg: DebuggerLike,
  maxElements = 300,
): Promise<AccessibleElement[]> {
  let attachedHere = false
  try {
    if (!dbg.isAttached()) {
      dbg.attach('1.3')
      attachedHere = true
    }
    await dbg.sendCommand('Accessibility.enable')
    const raw = (await dbg.sendCommand('Accessibility.getFullAXTree')) as { nodes?: CdpAxNode[] }
    return normalizeAxTree(raw?.nodes ?? [], maxElements)
  } finally {
    if (attachedHere && dbg.isAttached()) {
      dbg.detach()
    }
  }
}

export async function readAccessibilityTreeWithManager(
  tabId: string,
  target: ManagedDebuggerTarget,
  cdpManager: CdpSessionManager,
  maxElements = 300,
): Promise<AccessibleElement[]> {
  const raw = await cdpManager.sendCommand<{ nodes?: CdpAxNode[] }>(
    tabId,
    target,
    'Accessibility.getFullAXTree',
    undefined,
    'Accessibility',
  )
  return normalizeAxTree(raw?.nodes ?? [], maxElements)
}
