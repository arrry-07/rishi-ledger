import { apiUrl } from '../../lib/apiBase'
import { decodeBase64Url, decodeEnvelope, MAGIC, normalizedUsername, toBase64Url } from './accountProtocol'
import { deriveSyncCredentials, normalizeSyncCode } from './cloudCrypto'
import { cloudSync, type CloudSyncClient, type CloudSyncState } from './cloudSync'
import { AccountError, ChoiceRequired, htmlResponseError, type LoginChoice, type LoginResult } from './accountTypes'
export { AccountError, type AccountErrorCode, type LoginChoice, type LoginResult } from './accountTypes'

const encoder = new TextEncoder()
export const ACCOUNT_REQUEST_TIMEOUT_MS = 20_000
const MAX_PASSWORD_CHARS = 1024

function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new AccountError('insecure_context')
  return subtle
}

async function derive(name: string, password: string) {
  const subtle = subtleCrypto()
  const username = normalizedUsername(name)
  if (!username) throw new AccountError('invalid_username')
  const normalized = password.normalize('NFKC')
  const charCount = Array.from(normalized).length
  if (charCount < 10 || charCount > MAX_PASSWORD_CHARS) throw new AccountError('weak_password')
  const salt = await subtle.digest('SHA-256', encoder.encode('rishi-ledger-account-v1:' + username))
  const input = await subtle.importKey('raw', encoder.encode(normalized), 'PBKDF2', false, ['deriveBits'])
  const master = await subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, input, 256)
  const key = await subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey'])
  const params = (purpose: string) => ({
    name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encoder.encode('rishi-ledger-account-' + purpose + '-v1')
  })
  const auth = await subtle.deriveBits(params('auth'), key, 256)
  const wrapKey = await subtle.deriveKey(params('wrap'), key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  return { username, authKey: toBase64Url(new Uint8Array(auth)), wrapKey }
}

type Keys = Awaited<ReturnType<typeof derive>>

function cipher(username: string, iv: Uint8Array<ArrayBuffer>) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode('RSA1' + username) }
}

async function seal({ username, authKey, wrapKey }: Keys, code: string) {
  const subtle = subtleCrypto()
  const bytes = decodeBase64Url(code, 32)
  if (!bytes) throw new AccountError('invalid_recovery_code')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await subtle.encrypt(cipher(username, iv), wrapKey, bytes)
  const packet = new Uint8Array(64)
  packet.set(MAGIC)
  packet.set(iv, 4)
  packet.set(new Uint8Array(encrypted), 16)
  return { username, authKey, wrappedCode: toBase64Url(packet) }
}

async function unseal({ username, wrapKey }: Keys, value: unknown) {
  const subtle = subtleCrypto()
  const packet = decodeEnvelope(value)
  if (!packet) throw new AccountError('corrupt_envelope')
  try {
    const raw = await subtle.decrypt(cipher(username, packet.slice(4, 16)), wrapKey, packet.slice(16))
    return toBase64Url(new Uint8Array(raw))
  } catch (error) {
    if (error instanceof DOMException && error.name === 'OperationError') throw new AccountError('corrupt_envelope')
    throw error
  }
}

function connectionCode(state: Awaited<ReturnType<CloudSyncClient['enableNew']>>) {
  if (state.connectionChanged) throw new AccountError('connection_changed')
  if (state.accountError) throw state.accountError
  if (state.httpStatus === 403) throw new AccountError('invalid_setup_code')
  if (state.httpStatus === 503) throw new AccountError('setup_code_unconfigured')
  if (state.httpStatus && state.httpStatus >= 500) throw serverError(state.httpStatus)
  if (state.phase === 'offline') throw new AccountError('offline')
  if (!state.syncCode || state.error) throw new AccountError('sync_failed')
  return state.syncCode
}

function lockSeconds(header: string | null, fallback: unknown): number {
  if (header) {
    // Date.parse 还接受小数和年份等非 HTTP 日期，不能直接拿它解析任意头。
    const seconds = /^\d+$/.test(header) ? Number(header)
      : /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/i.test(header)
        ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : NaN
    if (Number.isSafeInteger(seconds) && seconds > 0) return seconds
  }
  return typeof fallback === 'number' && Number.isSafeInteger(fallback) && fallback > 0 ? fallback : 900
}

// 只允许固定的协议码进入界面。响应中的 error 也可能是代理回显的用户输入。
const diagnostics = new Set([
  'internal_error', 'invalid_content_length', 'invalid_body', 'empty_body', 'payload_too_large',
  'method_not_allowed', 'unauthorized', 'forbidden', 'rate_limited', 'non_json_response', 'invalid_response'
])

function serverError(status: number, reason?: unknown) {
  const suffix = typeof reason === 'string' && diagnostics.has(reason) ? ' ' + reason : ''
  return new AccountError('server_error', undefined, 'HTTP ' + status + suffix)
}

export class AccountClient {
  constructor(
    private readonly sync: CloudSyncClient,
    private readonly send: typeof fetch = (input, init) => fetch(input, init),
    private readonly timeoutMs = ACCOUNT_REQUEST_TIMEOUT_MS
  ) {}

  private async request(action: '' | '/login' | '/register' | '/password', data?: object, code?: string): Promise<string | null> {
    const headers = new Headers()
    if (code) {
      subtleCrypto()
      headers.set('Authorization', 'Bearer ' + (await deriveSyncCredentials(code)).accessToken)
    }
    if (data) headers.set('Content-Type', 'application/json')
    const fetchOnce = async () => {
      const controller = new AbortController()
      const deadline = Date.now() + this.timeoutMs
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, this.timeoutMs)
      try {
        const res = await this.send(apiUrl('/api/account' + action), {
          method: data ? 'POST' : 'GET',
          headers,
          body: JSON.stringify(data),
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal
        })
        return { response: res, timer, controller, deadline, isTimedOut: () => timedOut }
      } catch (error) {
        clearTimeout(timer)
        if (timedOut || (error instanceof DOMException && error.name === 'AbortError')) throw new AccountError('timeout')
        if (error instanceof TypeError) throw new AccountError('offline')
        throw error
      }
    }
    let attempt = await fetchOnce()
    if (action === '' && [502, 503, 504].includes(attempt.response.status)) {
      clearTimeout(attempt.timer)
      await attempt.response.body?.cancel().catch(() => undefined)
      await new Promise(resolve => setTimeout(resolve, 800))
      attempt = await fetchOnce()
    }
    const { response } = attempt
    let text: string
    let bodyTimer: ReturnType<typeof setTimeout> | undefined
    try {
      text = await Promise.race([
        response.text(),
        new Promise<never>((_resolve, reject) => {
          bodyTimer = setTimeout(() => {
            reject(new AccountError('timeout'))
            attempt.controller.abort()
            void response.body?.cancel().catch(() => undefined)
          }, Math.max(0, attempt.deadline - Date.now()))
        })
      ])
    } catch (error) {
      if (error instanceof AccountError && error.code === 'timeout') throw error
      if (attempt.isTimedOut() || (error instanceof DOMException && error.name === 'AbortError')) throw new AccountError('timeout')
      if (error instanceof TypeError) throw new AccountError('offline')
      throw error
    } finally {
      if (bodyTimer !== undefined) clearTimeout(bodyTimer)
      clearTimeout(attempt.timer)
    }
    const { status } = response
    const pageError = htmlResponseError(response, text)
    if (pageError) throw pageError
    let body
    try {
      body = JSON.parse(text)
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      if (status === 404) throw new AccountError('api_unavailable')
      throw serverError(status, 'non_json_response')
    }
    if (response.ok) {
      if (action === '/login') {
        if (typeof body?.wrappedCode !== 'string' || !body.wrappedCode) throw serverError(status, 'invalid_response')
        return body.wrappedCode
      }
      const username = normalizedUsername(body?.username)
      if (!username) throw serverError(status, 'invalid_response')
      return username
    }

    const error = body?.error
    if (!action && status === 404 && error === 'not_found') return null
    if (status === 404 && (typeof error !== 'string' || error === 'not_found')) throw new AccountError('api_unavailable')
    if (action === '/login') {
      if (status === 401 && error === 'invalid_credentials') throw new AccountError('invalid_credentials')
      if (status === 429 && error === 'locked') {
        throw new AccountError('locked', lockSeconds(response.headers.get('Retry-After'), body.retryAfter))
      }
    }
    if (action === '/password' && status === 403 && error === 'forbidden') throw new AccountError('invalid_recovery_code')
    if (action === '/register') {
      if (status === 403 && error === 'forbidden') throw new AccountError('ledger_missing')
      if (status === 409 && (error === 'username_taken' || error === 'ledger_has_account')) throw new AccountError(error)
    }
    throw serverError(status, error)
  }

  async currentUsername(): Promise<string | null> {
    await this.sync.whenReady()
    const code = await this.sync.accountSyncCode()
    if (!code) return null
    const result = await this.request('', undefined, code)
    if (await this.sync.accountSyncCode() !== code) throw new AccountError('connection_changed')
    await this.sync.rememberUsername(code, result).catch(() => undefined)
    return result
  }

  async register(name: string, password: string, setupCode = '') {
    await this.sync.whenReady()
    const expectedEpoch = await this.sync.localEpoch()
    const keys = await derive(name, password)
    let code = await this.sync.accountSyncCode()
    if (!code) {
      if (!setupCode.trim()) throw new AccountError('missing_setup_code')
      await this.sync.ensureEpoch(expectedEpoch)
      code = connectionCode(await this.sync.enableNew(setupCode, expectedEpoch))
    } else {
      await this.sync.ensureEpoch(expectedEpoch)
    }
    await this.request('/register', await seal(keys, code), code)
    if (await this.sync.accountSyncCode() !== code) throw new AccountError('connection_changed')
    await this.sync.rememberUsername(code, keys.username).catch(() => undefined)
    return { username: keys.username, recoveryCode: code }
  }

  private async signIn(keys: Keys, expectedEpoch: string) {
    await this.sync.ensureEpoch(expectedEpoch)
    const { username, authKey } = keys
    const wrappedCode = await this.request('/login', { username, authKey })
    const code = await unseal(keys, wrappedCode)
    return this.connect(username, code, undefined, expectedEpoch)
  }

  private async connect(username: string, code: string, choice?: LoginChoice, expectedEpoch?: string): Promise<LoginResult> {
    try {
      const state = await this.sync.connectAccount(code, choice, expectedEpoch)
      if (state.enabled && state.syncCode === code) {
        await this.sync.rememberUsername(code, username).catch(() => undefined)
        const pendingUpload = state.phase !== 'idle' || state.pendingChanges || Boolean(state.error)
        return pendingUpload ? { status: 'connected', username, pendingUpload: true } : { status: 'connected', username }
      }
      if (connectionCode(state) !== code) throw new AccountError('another_ledger')
      await this.sync.rememberUsername(code, username).catch(() => undefined)
      return { status: 'connected', username }
    } catch (error) {
      if (!(error instanceof ChoiceRequired)) throw error
      return {
        status: 'choice_required', username, canMerge: error.canMerge,
        proceed: selection => this.connect(username, code, selection, expectedEpoch)
      }
    }
  }

  async login(name: string, password: string) {
    await this.sync.whenReady()
    const expectedEpoch = await this.sync.localEpoch()
    return this.signIn(await derive(name, password), expectedEpoch)
  }

  async resetPassword(name: string, recoveryCode: string, newPassword: string) {
    await this.sync.whenReady()
    const expectedEpoch = await this.sync.localEpoch()
    const code = normalizeSyncCode(recoveryCode)
    const keys = await derive(name, newPassword)
    const data = await seal(keys, code)
    const current = await this.sync.accountSyncCode()
    if (current && current !== code) throw new AccountError('another_ledger')
    await this.sync.ensureEpoch(expectedEpoch)
    await this.request('/password', data, code)
    try {
      return await this.signIn(keys, expectedEpoch)
    } catch (error) {
      if (error instanceof AccountError) {
        throw new AccountError(error.code, error.retryAfter, error.detail, true)
      }
      throw error
    }
  }

  logout(options: { clearLocal?: boolean } = {}): Promise<CloudSyncState> {
    if (options.clearLocal) return this.sync.clearLocalOnLogout()
    return this.sync.disconnect()
  }
}

export const account = new AccountClient(cloudSync)
