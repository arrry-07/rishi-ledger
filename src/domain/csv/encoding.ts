export type DetectedEncoding = 'utf-8' | 'gb18030'

export interface DecodedLedgerFile {
  text: string
  encoding: DetectedEncoding
}

export function decodeLedgerFile(input: string | ArrayBuffer | Uint8Array): DecodedLedgerFile {
  if (typeof input === 'string') return { text: input.replace(/^\uFEFF/, ''), encoding: 'utf-8' }
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '')
    return { text, encoding: 'utf-8' }
  } catch {
    return { text: new TextDecoder('gb18030').decode(bytes).replace(/^\uFEFF/, ''), encoding: 'gb18030' }
  }
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    const next = text[index + 1]
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(cell.trim())
      cell = ''
    } else if (char === '\n') {
      row.push(cell.trim().replace(/\r$/, ''))
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  if (quoted) throw new Error('CSV 引号没有闭合，请重新导出账单。')
  row.push(cell.trim().replace(/\r$/, ''))
  if (row.some(Boolean)) rows.push(row)
  return rows
}

export function findHeaderIndex(rows: string[][], required: string[], maxRows = 100): number {
  const normalized = required.map((field) => field.replace(/\s/g, ''))
  for (let index = 0; index < Math.min(rows.length, maxRows); index += 1) {
    const candidate = rows[index].map((cell) => cell.replace(/\s/g, ''))
    const matched = normalized.filter((field) => candidate.some((cell) => cell.includes(field))).length
    if (matched >= Math.min(3, normalized.length)) return index
  }
  return -1
}
