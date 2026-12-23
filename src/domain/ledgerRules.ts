import type { Account, Category, RecurringRule } from './types'

type RuleCode = 'empty_name' | 'duplicate_name' | 'last_account' | 'inactive_account' | 'in_use' | 'not_found' | 'invalid_amount'
  | 'protected_category' | 'inactive_category' | 'invalid_day' | 'invalid_link' | 'stale_epoch'

export class LedgerRuleError extends Error {
  constructor(readonly code: RuleCode, readonly ruleNames: string[] = []) {
    super(code)
    this.name = 'LedgerRuleError'
  }
}

export function cleanName(input: string): string {
  const name = input.trim()
  if (!name) throw new LedgerRuleError('empty_name')
  return name
}

export function availableName(rows: (Account | Category)[], input: string, except?: string): string {
  const name = cleanName(input)
  if (rows.some(row => !row.deletedAt && row.id !== except && row.name.trim() === name)) throw new LedgerRuleError('duplicate_name')
  return name
}

export function unusedByRules(rules: RecurringRule[], field: 'accountId' | 'categoryId', id: string): void {
  const names = rules.filter(rule => !rule.deletedAt && rule.enabled && rule[field] === id).map(rule => rule.title)
  if (names.length) throw new LedgerRuleError('in_use', names)
}

export function nextOrder(rows: (Account | Category)[]): number {
  return rows.reduce((max, row) => Math.max(max, row.sortOrder), 0) + 1
}
