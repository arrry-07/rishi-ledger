const FORMAT = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })

/** 界面金额：千分位、去掉末尾 0、负号用 U+2212。 */
export function yuan(cents: number): string { return `${cents < 0 ? '−' : ''}¥${FORMAT.format(Math.abs(cents) / 100)}` }
export function yuanRound(cents: number): string { return yuan(Math.round(cents / 100) * 100) }
export function signed(cents: number): string { return `${cents < 0 ? '−' : '+'}${FORMAT.format(Math.abs(cents) / 100)}` }
export function signedShort(cents: number): string {
  const value = Math.round(Math.abs(cents) / 100)
  return `${cents < 0 ? '−' : '+'}${value >= 10000 ? `${(value / 10000).toFixed(1)}万` : value}`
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
