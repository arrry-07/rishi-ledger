import { isHtmlResponse } from '../../lib/apiBase'

export type AccountErrorCode =
  | 'invalid_username' | 'weak_password' | 'missing_setup_code' | 'invalid_setup_code' | 'setup_code_unconfigured'
  | 'username_taken' | 'ledger_has_account' | 'invalid_credentials' | 'locked' | 'invalid_recovery_code'
  | 'connection_changed' | 'another_ledger' | 'merge_forbidden' | 'storage_error' | 'decrypt_failed'
  | 'corrupt_envelope' | 'ledger_missing' | 'offline' | 'timeout' | 'insecure_context'
  | 'api_unavailable' | 'server_error' | 'sync_failed'

export class AccountError extends Error {
  constructor(
    readonly code: AccountErrorCode,
    readonly retryAfter?: number,
    readonly detail?: string,
    readonly passwordChanged?: boolean
  ) {
    super(code)
    this.name = 'AccountError'
  }
}

/** 静态站点回退和缺路由才提示换入口，网关错误页保留 HTTP 状态。 */
export function htmlResponseError(response: Response, text?: string): AccountError | undefined {
  if (!isHtmlResponse(response, text)) return
  const { status } = response
  return response.ok || status === 404 || status === 405
    ? new AccountError('api_unavailable')
    : new AccountError('server_error', undefined, 'HTTP ' + status)
}

export type LoginChoice = 'merge' | 'replace'

export class ChoiceRequired extends Error {
  constructor(readonly canMerge: boolean) {
    super('choice_required')
  }
}

export type LoginResult =
  | { status: 'connected'; username: string; pendingUpload?: boolean }
  | { status: 'choice_required'; username: string; canMerge: boolean; proceed: (choice: LoginChoice) => Promise<LoginResult> }
