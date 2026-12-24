import { formatCents } from '../domain/money'
import { isNativeAndroid, shareBlobOnAndroid } from './nativeAndroid'

const LIST = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const yuan = (cents: number) => formatCents(cents)
/** 账目列表里的金额：总是两位小数，不带货币符号；收入带加号。 */
export function listAmount(cents: number, plus = false): string { return `${cents < 0 ? '−' : plus && cents > 0 ? '+' : ''}${LIST.format(Math.abs(Math.round(cents)) / 100)}` }
/** 右栏和标题用的整元；不到一块钱的写到分，免得「超了 ¥0」。 */
export const wholeYuan = (cents: number) => formatCents(Math.abs(cents) < 100 ? cents : Math.round(cents / 100) * 100)
export const signed = (cents: number) => formatCents(cents, true, '')
/** 数量和单位之间用不换行空格，免得「19」和「天」拆到两行。 */
export const qty = (n: number | string, unit: string): string => `${n}\u00A0${unit}`
export function signedShort(cents: number): string {
  const value = Math.round(Math.abs(cents) / 100)
  const sign = cents < 0 ? '−' : '+'
  if (value >= 1_000_000) return `${sign}${Math.round(value / 10000)}万`
  if (value >= 10000) {
    const wan = Math.round(value / 1000) / 10
    return `${sign}${Number.isInteger(wan) ? wan : wan.toFixed(1)}万`
  }
  return `${sign}${value}`
}
export function percent(part: number, total: number): number { return total ? Math.round(part / total * 100) : 0 }

export function uid(prefix: string): string { return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}` }

export function downloadBlob(blob: Blob, filename: string): void | Promise<void> {
  if (isNativeAndroid()) return shareBlobOnAndroid(blob, filename)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 「成长 远方」「#成长，#远方」都拆成标签。 */
export function splitTags(value: string): string[] { return [...new Set(value.split(/[\s,，、#]+/).filter(Boolean))] }
