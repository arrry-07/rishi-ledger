import type { NLPContext, ParseResult } from './types'
import { parseNaturalLanguage } from './localParser'

export interface AIConfig {
  baseUrl: string
  model: string
  apiKey: string
  enabled: boolean
}

export interface AIResponse {
  result: ParseResult
  usedFallback: boolean
  error?: string
}

const SYSTEM_PROMPT = `你是个人账本的结构化解析器。只返回 JSON，不做金额计算。字段为 kind(entry|query)、transactions、journals、query。金额用元的数字，前端会转成整数分。`

function endpoint(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/$/, '')
  return normalized.endsWith('/v1') ? `${normalized}/chat/completions` : `${normalized}/v1/chat/completions`
}

export async function testAIConnection(config: AIConfig, timeoutMs = 8000): Promise<{ ok: boolean; message: string }> {
  if (!config.baseUrl || !config.model || !config.apiKey) return { ok: false, message: '请先填写 Base URL、模型和 API Key' }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(endpoint(config.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, messages: [{ role: 'user', content: '只回复 ok' }], max_tokens: 4 }),
      signal: controller.signal
    })
    if (!response.ok) return { ok: false, message: `接口返回 ${response.status}，请检查地址或密钥` }
    return { ok: true, message: '连接正常，解析增强已就绪' }
  } catch (error) {
    return { ok: false, message: error instanceof DOMException && error.name === 'AbortError' ? '连接超时，已保留本地解析' : '网络或 CORS 不可用，已保留本地解析' }
  } finally {
    window.clearTimeout(timer)
  }
}

function normalizeAIResult(value: unknown, rawText: string): ParseResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<ParseResult>
  if (candidate.kind !== 'entry' && candidate.kind !== 'query') return null
  return {
    kind: candidate.kind,
    source: 'ai',
    rawText,
    transactions: Array.isArray(candidate.transactions) ? candidate.transactions as ParseResult['transactions'] : [],
    journals: Array.isArray(candidate.journals) ? candidate.journals as ParseResult['journals'] : [],
    query: candidate.query,
    hint: 'AI 增强解析，仍需你确认后写入'
  }
}

export async function parseWithAIFallback(input: string, config: AIConfig | undefined, context: NLPContext = {}, timeoutMs = 8000): Promise<AIResponse> {
  const local = parseNaturalLanguage(input, context)
  if (!config?.enabled || !config.baseUrl || !config.model || !config.apiKey) return { result: local, usedFallback: true }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(endpoint(config.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: input }]
      }),
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`接口返回 ${response.status}`)
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
    const content = payload.choices?.[0]?.message?.content
    const parsed = content ? normalizeAIResult(JSON.parse(content), input) : null
    if (!parsed) throw new Error('接口返回格式无法识别')
    return { result: parsed, usedFallback: false }
  } catch (error) {
    return { result: local, usedFallback: true, error: error instanceof Error ? error.message : 'AI 解析失败' }
  } finally {
    window.clearTimeout(timer)
  }
}

export async function polishReportClosing(summary: { periodLabel: string; incomeCents: number; expenseCents: number; netCents: number; highlights: string[] }, config: AIConfig | undefined, timeoutMs = 8000): Promise<{ text: string; usedFallback: boolean }> {
  const local = summary.netCents >= 0
    ? `${summary.periodLabel}里，收入覆盖了支出，也替下一段日子留下了一点余地。`
    : `${summary.periodLabel}里，花费比收入多了一些，给下一段日子留一小块缓冲。`
  if (!config?.enabled || !config.baseUrl || !config.model || !config.apiKey) return { text: local, usedFallback: true }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(endpoint(config.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, temperature: 0.4, messages: [{ role: 'system', content: '你是一个克制的中文编辑，只写一句温暖、具体、不夸张的周报结语，不出现任何 API、AI、模型或营销话术。' }, { role: 'user', content: JSON.stringify(summary) }] }),
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`接口返回 ${response.status}`)
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
    const text = payload.choices?.[0]?.message?.content?.trim()
    if (!text) throw new Error('接口没有返回结语')
    return { text, usedFallback: false }
  } catch {
    return { text: local, usedFallback: true }
  } finally {
    window.clearTimeout(timer)
  }
}
