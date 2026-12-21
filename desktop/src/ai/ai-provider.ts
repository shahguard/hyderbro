import type {
  AIGenerateRequest,
  AIGenerateResponse,
  AIModelInfo,
  AIProvider,
  AIProviderConfig,
  AIProviderId,
  AIUsageRecord,
  ModelPricingTier,
} from './ai-types'

export type FetchLike = typeof fetch

export function redactApiSecrets(text: string, apiKey?: string | null): string {
  let out = text.replace(/\b(sk-[a-zA-Z0-9_-]{8,}|or-[a-zA-Z0-9_-]{8,}|Bearer\s+[a-zA-Z0-9._-]{8,})\b/g, '[REDACTED_KEY]')
  if (apiKey && apiKey.length >= 6) {
    out = out.split(apiKey).join('[REDACTED_KEY]')
  }
  return out
}

export function classifyOpenRouterPricing(pricing?: { prompt?: string | number; completion?: string | number }, id?: string): ModelPricingTier {
  const p = Number(pricing?.prompt ?? NaN)
  const c = Number(pricing?.completion ?? NaN)
  if (!Number.isNaN(p) && !Number.isNaN(c)) {
    if (p === 0 && c === 0) {
      return id?.endsWith(':free') ? 'conditional_free' : 'free'
    }
    return 'paid'
  }
  return id?.endsWith(':free') ? 'conditional_free' : 'credits_required'
}

export class OpenAICompatibleProvider implements AIProvider {
  readonly id: AIProviderId
  protected usage: AIUsageRecord = { promptTokens: 0, completionTokens: 0, totalTokens: 0, requests: 0 }

  constructor(
    protected readonly config: AIProviderConfig,
    protected readonly getApiKey: () => string | null,
    protected readonly fetchImpl: FetchLike = fetch,
  ) {
    this.id = config.providerId
  }

  validateConfiguration(): { valid: boolean; errors: string[] } {
    const errors: string[] = []
    if (!this.config.baseUrl) errors.push('Provider baseUrl is required.')
    const key = this.getApiKey()
    if (this.id !== 'local' && (!key || !key.trim())) {
      errors.push(`API key is required for provider "${this.id}".`)
    }
    return { valid: errors.length === 0, errors }
  }

  protected buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    const key = this.getApiKey()
    if (key) {
      headers['Authorization'] = `Bearer ${key}`
    }
    if (this.config.appReferer) headers['HTTP-Referer'] = this.config.appReferer
    if (this.config.appTitle) headers['X-Title'] = this.config.appTitle
    return headers
  }

  async getModels(): Promise<AIModelInfo[]> {
    const url = `${this.config.baseUrl.replace(/\/+$/, '')}/models`
    const res = await this.fetchImpl(url, { method: 'GET', headers: this.buildHeaders() })
    if (!res.ok) {
      const text = redactApiSecrets(await res.text().catch(() => ''), this.getApiKey())
      throw new Error(`Model list failed (${res.status}): ${text || res.statusText}`)
    }
    const json = (await res.json()) as {
      data?: Array<{
        id: string
        name?: string
        context_length?: number
        pricing?: { prompt?: string | number; completion?: string | number }
      }>
    }

    return (json.data ?? []).map((m) => ({
      id: m.id,
      name: m.name || m.id,
      providerId: this.id,
      pricingTier:
        this.id === 'local'
          ? 'free'
          : this.id === 'openrouter'
            ? classifyOpenRouterPricing(m.pricing, m.id)
            : 'credits_required',
      contextLength: m.context_length ?? 8192,
      supportsStreaming: true,
      promptPricePerMillion: m.pricing?.prompt !== undefined ? Number(m.pricing.prompt) * 1_000_000 : undefined,
      completionPricePerMillion: m.pricing?.completion !== undefined ? Number(m.pricing.completion) * 1_000_000 : undefined,
    }))
  }

  async checkAvailability(): Promise<{ ok: boolean; error?: string; statusCode?: number }> {
    const validation = this.validateConfiguration()
    if (!validation.valid) {
      return { ok: false, error: validation.errors.join(' ') }
    }
    try {
      const url = `${this.config.baseUrl.replace(/\/+$/, '')}/models`
      const res = await this.fetchImpl(url, { method: 'GET', headers: this.buildHeaders() })
      if (!res.ok) {
        return {
          ok: false,
          statusCode: res.status,
          error: redactApiSecrets(`Provider returned HTTP ${res.status}`, this.getApiKey()),
        }
      }
      return { ok: true, statusCode: res.status }
    } catch (err) {
      return {
        ok: false,
        error: redactApiSecrets(err instanceof Error ? err.message : String(err), this.getApiKey()),
      }
    }
  }

  async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
    const model = req.model || this.config.defaultSmallModel || ''
    if (!model) {
      return { ok: false, model: '', providerId: this.id, content: '', error: 'No model selected.' }
    }
    const validation = this.validateConfiguration()
    if (!validation.valid) {
      return { ok: false, model, providerId: this.id, content: '', error: validation.errors.join(' ') }
    }

    try {
      const url = `${this.config.baseUrl.replace(/\/+$/, '')}/chat/completions`
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({
          model,
          messages: req.messages,
          max_tokens: req.maxTokens ?? 800,
          temperature: req.temperature ?? 0.2,
          stream: false,
        }),
      })

      if (!res.ok) {
        const bodyText = redactApiSecrets(await res.text().catch(() => ''), this.getApiKey())
        return {
          ok: false,
          model,
          providerId: this.id,
          content: '',
          statusCode: res.status,
          rateLimited: res.status === 429,
          error: `HTTP ${res.status}: ${bodyText || res.statusText}`,
        }
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      }
      const content = data.choices?.[0]?.message?.content ?? ''
      const u = {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        totalTokens: data.usage?.total_tokens ?? 0,
      }
      this.usage.promptTokens += u.promptTokens
      this.usage.completionTokens += u.completionTokens
      this.usage.totalTokens += u.totalTokens
      this.usage.requests += 1

      return { ok: true, model, providerId: this.id, content, usage: u }
    } catch (err) {
      return {
        ok: false,
        model,
        providerId: this.id,
        content: '',
        error: redactApiSecrets(err instanceof Error ? err.message : String(err), this.getApiKey()),
      }
    }
  }

  async stream(req: AIGenerateRequest, onChunk: (delta: string) => void): Promise<AIGenerateResponse> {
    // Fallback to standard generate and emit single delta when SSE stream is not used
    const res = await this.generate({ ...req, stream: false })
    if (res.ok && res.content) {
      onChunk(res.content)
    }
    return res
  }

  getUsage(): AIUsageRecord {
    return { ...this.usage }
  }
}

export class OpenRouterProvider extends OpenAICompatibleProvider {
  constructor(
    getApiKey: () => string | null,
    options?: Partial<Omit<AIProviderConfig, 'providerId'>>,
    fetchImpl: FetchLike = fetch,
  ) {
    super(
      {
        providerId: 'openrouter',
        baseUrl: options?.baseUrl || 'https://openrouter.ai/api/v1',
        defaultSmallModel: options?.defaultSmallModel,
        defaultLargeModel: options?.defaultLargeModel,
        fallbackModels: options?.fallbackModels,
        appTitle: options?.appTitle || 'GlassFlow AI Browser',
        appReferer: options?.appReferer || 'https://glassflow.local',
      },
      getApiKey,
      fetchImpl,
    )
  }
}
