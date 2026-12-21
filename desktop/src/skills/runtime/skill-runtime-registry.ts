import type { SkillCategory, SkillDefinition } from './skill-runtime-types'

export const DEFAULT_REGISTERED_SKILLS: SkillDefinition[] = [
  {
    id: 'native-screenshot',
    name: 'Native GlassFlow Capture',
    description: 'Built-in viewport screenshot capture using Electron WebContents.',
    category: 'screenshot',
    resourceClass: 'lightweight',
    installed: true,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: true,
    requiresApproval: false,
    capabilities: ['capture_viewport', 'binary_png'],
  },
  {
    id: 'workflow-recorder',
    name: 'Workflow Recorder',
    description: 'Records user-demonstrated browser interactions into semantic steps.',
    category: 'browser',
    resourceClass: 'lightweight',
    installed: true,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['record_steps', 'normalize_workflow'],
  },
  // Future integration candidates (registered for discovery, NOT installed or preloaded)
  {
    id: 'paddleocr',
    name: 'PaddleOCR',
    description: 'Future OCR engine integration (not installed).',
    category: 'ocr',
    resourceClass: 'heavy',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['ocr_image', 'ocr_document'],
  },
  {
    id: 'tesseract',
    name: 'Tesseract OCR',
    description: 'Future OCR engine integration (not installed).',
    category: 'ocr',
    resourceClass: 'standard',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['ocr_image'],
  },
  {
    id: 'mineru',
    name: 'MinerU',
    description: 'Future document/PDF parsing engine (not installed).',
    category: 'ocr',
    resourceClass: 'heavy',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['parse_pdf', 'extract_tables'],
  },
  {
    id: 'umi-ocr',
    name: 'Umi-OCR',
    description: 'Future offline OCR service integration (not installed).',
    category: 'ocr',
    resourceClass: 'heavy',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['ocr_image'],
  },
  {
    id: 'sharex-reference',
    name: 'ShareX Capability Reference',
    description: 'Future external screenshot workflow reference (not installed).',
    category: 'screenshot',
    resourceClass: 'standard',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['capture_region'],
  },
  {
    id: 'filee',
    name: 'Filee Processor',
    description: 'Future file processing integration (not installed).',
    category: 'file-processing',
    resourceClass: 'standard',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: true,
    capabilities: ['inspect_file', 'convert_file'],
  },
  {
    id: 'public-apis-catalogue',
    name: 'Public APIs Catalogue',
    description: 'Future API discovery catalogue (not installed).',
    category: 'api-discovery',
    resourceClass: 'lightweight',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['search_public_apis'],
  },
  {
    id: 'openclaw',
    name: 'OpenClaw (Research)',
    description: 'Future agent architecture research adapter (not installed).',
    category: 'agent-research',
    resourceClass: 'heavy',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: true,
    capabilities: ['agent_research'],
  },
  {
    id: 'claw-code',
    name: 'Claw Code (Research)',
    description: 'Future agent architecture research adapter (not installed).',
    category: 'agent-research',
    resourceClass: 'heavy',
    installed: false,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: true,
    capabilities: ['code_research'],
  },
]

export class SkillRuntimeRegistry {
  private readonly definitions = new Map<string, SkillDefinition>()

  constructor(initial: SkillDefinition[] = DEFAULT_REGISTERED_SKILLS) {
    for (const def of initial) {
      this.definitions.set(def.id, { ...def })
    }
  }

  register(def: SkillDefinition): void {
    this.definitions.set(def.id, { ...def })
  }

  get(skillId: string): SkillDefinition | undefined {
    const def = this.definitions.get(skillId)
    return def ? { ...def } : undefined
  }

  list(category?: SkillCategory): SkillDefinition[] {
    const all = Array.from(this.definitions.values()).map((d) => ({ ...d }))
    return category ? all.filter((d) => d.category === category) : all
  }

  discoverCapabilities(category?: SkillCategory): Array<{
    id: string
    name: string
    category: SkillCategory
    installed: boolean
    capabilities: string[]
  }> {
    return this.list(category).map((d) => ({
      id: d.id,
      name: d.name,
      category: d.category,
      installed: d.installed,
      capabilities: [...d.capabilities],
    }))
  }
}
