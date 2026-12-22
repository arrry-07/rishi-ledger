import { formatCents } from '../domain/money'

export const yuan = (cents: number) => formatCents(cents)
export const signed = (cents: number) => formatCents(cents, true, '')
export function signedShort(cents: number): string {
  const value = Math.round(Math.abs(cents) / 100)
  return `${cents < 0 ? '−' : '+'}${value >= 10000 ? `${formatCents(value / 100, false, '')}万` : value}`
}
export function percent(part: number, total: number): number { return total ? Math.round(part / total * 100) : 0 }

export function uid(prefix: string): string { return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}` }

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 「成长 远方」「#成长，#远方」都拆成标签。 */
export function splitTags(value: string): string[] { return [...new Set(value.split(/[\s,，、#]+/).filter(Boolean))] }
