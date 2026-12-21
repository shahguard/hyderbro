export type AITaskType =
  | 'PAGE_UNDERSTANDING'
  | 'PAGE_SUMMARIZATION'
  | 'ELEMENT_IDENTIFICATION'
  | 'ACTION_PLANNING'
  | 'WORKFLOW_RECORDING'
  | 'WORKFLOW_REPLAY'
  | 'FORM_ASSISTANCE'
  | 'CONTENT_DRAFTING'
  | 'VERIFICATION'

export type AIProviderId =
  | 'openrouter'
  | 'openai-compatible'
  | 'litellm'
  | 'freerouter'
  | 'bifrost'
  | 'cloudflare-ai-gateway'
  | 'vercel-ai-gateway'
  | 'truefoundry'
  | 'local'

export type ModelPricingTier = 'free' | 'paid' | 'conditional_free' | 'credits_required'

export interface AIModelInfo {
  id: string
  name: string
  providerId: AIProviderId
  pricingTier: ModelPricingTier
  contextLength: number
  supportsStreaming: boolean
  promptPricePerMillion?: number
  completionPricePerMillion?: number
}

export interface AIMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AIGenerateRequest {
  taskType: AITaskType
  model?: string
  messages: AIMessage[]
  maxTokens?: number
  temperature?: number
  stream?: boolean
}

export interface AIUsageRecord {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  requests: number
}

export interface AIGenerateResponse {
  ok: boolean
  model: string
  providerId: AIProviderId
  content: string
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
  error?: string
  statusCode?: number
  rateLimited?: boolean
}

export interface AIProviderConfig {
  providerId: AIProviderId
  baseUrl: string
  defaultSmallModel?: string
  defaultLargeModel?: string
  fallbackModels?: string[]
  appTitle?: string
  appReferer?: string
}

export interface AIProvider {
  readonly id: AIProviderId
  getModels(): Promise<AIModelInfo[]>
  checkAvailability(): Promise<{ ok: boolean; error?: string; statusCode?: number }>
  validateConfiguration(): { valid: boolean; errors: string[] }
  generate(req: AIGenerateRequest): Promise<AIGenerateResponse>
  stream(req: AIGenerateRequest, onChunk: (delta: string) => void): Promise<AIGenerateResponse>
  getUsage(): AIUsageRecord
}
