export type AccountErrorCode =
  | 'invalid_username' | 'weak_password' | 'missing_setup_code' | 'invalid_setup_code' | 'setup_code_unconfigured'
  | 'username_taken' | 'ledger_has_account' | 'invalid_credentials' | 'locked' | 'invalid_recovery_code'
  | 'connection_changed' | 'another_ledger' | 'merge_forbidden' | 'storage_error' | 'decrypt_failed'
  | 'corrupt_envelope' | 'ledger_missing' | 'offline' | 'api_unavailable' | 'server_error' | 'sync_failed'

export class AccountError extends Error {
  constructor(readonly code: AccountErrorCode, readonly retryAfter?: number, readonly detail?: string) {
    super(code)
    this.name = 'AccountError'
  }
}

export type LoginChoice = 'merge' | 'replace'

export class ChoiceRequired extends Error {
  constructor(readonly canMerge: boolean) {
    super('choice_required')
  }
}

export type LoginResult =
  | { status: 'connected'; username: string }
  | { status: 'choice_required'; username: string; canMerge: boolean; proceed: (choice: LoginChoice) => Promise<LoginResult> }
