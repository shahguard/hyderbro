import fs from 'node:fs'
import path from 'node:path'

export interface NativeCheckRequestInput {
  url: string
  sourceUrl: string
  resourceType: string
}

export interface NativeCheckRequestResult {
  matched: boolean
  important: boolean
  redirect?: string | null
  rewrittenUrl?: string | null
  exception?: string | null
  filter?: string | null
  error?: string | null
}

export interface NativeCosmeticResourcesResult {
  hideSelectors: string[]
  proceduralActions: string[]
  exceptions: string[]
  injectedScript: string
  generichide: boolean
}

export interface NativeEngineStats {
  engineId: number
  ruleCount: number
  listCount: number
  serializedBytes: number
  requestsChecked: number
  requestsBlocked: number
  requestsRedirected: number
  avgCheckMicros: number
}

export interface NativeFilterLoadResult {
  success: boolean
  ruleCount: number
  listCount: number
  compileMs: number
  error?: string | null
}

export interface NativeAdblockAddon {
  createEngine(): number
  disposeEngine(engineId: number): boolean
  loadFilterLists(
    engineId: number,
    filterLists: string[],
    customResources?: Array<{
      name: string
      aliases: string[]
      mime: string
      contentBase64: string
    }>,
  ): NativeFilterLoadResult
  checkRequest(
    engineId: number,
    input: NativeCheckRequestInput,
  ): NativeCheckRequestResult
  getCosmeticResources(
    engineId: number,
    url: string,
  ): NativeCosmeticResourcesResult
  hiddenClassIdSelectors(
    engineId: number,
    classes: string[],
    ids: string[],
    exceptions: string[],
  ): string[]
  getResourceReplacement(
    engineId: number,
    url: string,
    sourceUrl: string,
    resourceType: string,
  ): string | null
  serializeEngine(engineId: number): Buffer
  deserializeEngine(
    engineId: number,
    data: Buffer,
    customResources?: Array<{
      name: string
      aliases: string[]
      mime: string
      contentBase64: string
    }>,
  ): number
  getEngineStats(engineId: number): NativeEngineStats
}

function resolveNativeAddonCandidates(): string[] {
  const candidates: string[] = []
  const envPath = process.env.GLASSFLOW_ADBLOCK_NODE_PATH
  if (envPath) {
    candidates.push(envPath)
  }

  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string })
    .resourcesPath
  if (resourcesPath) {
    candidates.push(
      path.join(resourcesPath, 'native', 'glassflow_adblock.node'),
      path.join(
        resourcesPath,
        'app.asar.unpacked',
        'native',
        'glassflow-adblock',
        'glassflow_adblock.node',
      ),
    )
  }

  candidates.push(
    path.resolve(
      __dirname,
      '../../native/glassflow-adblock/glassflow_adblock.node',
    ),
    path.resolve(
      __dirname,
      '../../native/glassflow-adblock/target/x86_64-pc-windows-gnu/release/glassflow_adblock.dll',
    ),
    path.resolve(
      __dirname,
      '../../native/glassflow-adblock/target/release/glassflow_adblock.dll',
    ),
    path.resolve(
      process.cwd(),
      'native/glassflow-adblock/glassflow_adblock.node',
    ),
    path.resolve(
      process.cwd(),
      'desktop/native/glassflow-adblock/glassflow_adblock.node',
    ),
  )

  return candidates
}

let cachedAddon: NativeAdblockAddon | null | undefined
let cachedLoadError: string | null = null

export function loadNativeAdblockAddon(): NativeAdblockAddon | null {
  if (cachedAddon !== undefined) {
    return cachedAddon
  }

  const candidates = resolveNativeAddonCandidates()
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const loaded = require(candidate) as NativeAdblockAddon
      if (typeof loaded?.createEngine === 'function') {
        cachedAddon = loaded
        cachedLoadError = null
        return cachedAddon
      }
    } catch (err) {
      cachedLoadError = err instanceof Error ? err.message : String(err)
    }
  }

  cachedAddon = null
  if (!cachedLoadError) {
    cachedLoadError = `Native addon not found in candidates: ${candidates.join(', ')}`
  }
  return null
}

export function getNativeAddonLoadError(): string | null {
  loadNativeAdblockAddon()
  return cachedLoadError
}

export function resetNativeAddonCacheForTests(): void {
  cachedAddon = undefined
  cachedLoadError = null
}
