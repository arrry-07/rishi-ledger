import { Inflate, unzipSync } from 'fflate'

const MAX_BYTES = 32 * 1024 * 1024
const MAX_ENTRIES = 512
export function archiveBudget() { return { bytes: MAX_BYTES, entries: MAX_ENTRIES } }

export function isOle(bytes: Uint8Array) {
  return [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((v, i) => bytes[i] === v)
}

const encrypted = '账单已加密，请先在本机解密或另存为未加密的文件。'
const damaged = '压缩包损坏或格式不支持，请重新导出。'
class ZipError extends Error {}

// 直接用 unzipSync 的预分配缓冲区会静默截断虚报长度的条目。
function inflateEntry(input: Uint8Array, size: number) {
  const result = new Uint8Array(size)
  let offset = 0
  const inflater = new Inflate(chunk => {
    if (offset + chunk.length > size) throw new ZipError('压缩包实际解压长度超过声明大小。')
    result.set(chunk, offset)
    offset += chunk.length
  })
  for (let i = 0; i < input.length; i += 4096) {
    inflater.push(input.subarray(i, i + 4096), i + 4096 >= input.length)
  }
  if (offset !== size) throw new Error(damaged)
  return result
}

// 只用 unzipSync 遍历目录。其 filter 不给加密标志，另核对中央目录和本地文件头。
export function unpackZip(bytes: Uint8Array, budget = archiveBudget()) {
  if (isOle(bytes)) throw new Error('检测到 OLE2 包，' + encrypted)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const u32 = (at: number) => view.getUint32(at, true)
  const u16 = (at: number) => view.getUint16(at, true)
  let end = bytes.length - 22
  while (end >= 0 && bytes.length - end <= 65557 && u32(end) !== 0x06054b50) end--
  if (end < 0 || bytes.length - end > 65557) throw new Error(damaged)
  let cursor = u32(end + 16)
  const files: Record<string, Uint8Array> = Object.create(null)
  try {
    unzipSync(bytes, { filter({ name, originalSize, size, compression }) {
      if (--budget.entries < 0 || (budget.bytes -= originalSize) < 0) throw new ZipError('压缩包超过解压上限（32 MiB、512 项）。')
      if (cursor + 46 > end || u32(cursor) !== 0x02014b50) throw new Error(damaged)
      const local = u32(cursor + 42)
      if (local + 30 > cursor || u32(local) !== 0x04034b50) throw new Error(damaged)
      if ((u16(cursor + 8) | u16(local + 6)) & 1 || compression === 99) throw new ZipError(encrypted)
      cursor += 46 + u16(cursor + 28) + u16(cursor + 30) + u16(cursor + 32)
      if (name.endsWith('/')) return false
      if (files[name] || ![0, 8].includes(compression) || (!compression && size !== originalSize)) throw new Error(damaged)
      const start = local + 30 + u16(local + 26) + u16(local + 28)
      const input = bytes.subarray(start, start + size)
      files[name] = compression === 8 ? inflateEntry(input, originalSize) : input
      return false
    } })
    return files
  } catch (error) {
    if (error instanceof ZipError) throw error
    throw new Error(damaged)
  }
}

function decode(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code: string) => {
    if (code[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[code]
    const n = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    if (n > 0x10ffff || !Number.isInteger(n)) throw new Error('文档字符编码无效。')
    return String.fromCodePoint(n)
  })
}

function attr(tag: string, key: string) {
  return tag.match(new RegExp(`\\s${key}\\s*=\\s*["']([^"']*)["']`))?.[1] ?? ''
}

// 只读 OOXML 的文本和值。禁止 DTD 和外部实体，不访问关系文件中的 URL。
function* tokens(data: Uint8Array) {
  const xml = new TextDecoder().decode(data)
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('文档含不支持的 XML 实体定义。')
  const stack: string[] = []
  for (const [raw] of xml.matchAll(/<!--[\s\S]*?-->|<[^<>]*>|[^<]+/g)) {
    if (raw[0] !== '<') {
      if (raw.trim() || stack.at(-1) === 't') yield { name: '#', raw: decode(raw) }
      continue
    }
    if (raw.startsWith('<?') || raw.startsWith('<!--')) continue
    const name = raw.match(/^<\/?(?:[\w.-]+:)?([\w.-]+)/)?.[1]
    if (!name || stack.length > 128) throw new Error('文档 XML 结构无效。')
    if (!raw.startsWith('</')) {
      stack.push(name)
      yield { name, raw }
    }
    if (raw.startsWith('</') || raw.endsWith('/>')) {
      if (stack.pop() !== name) throw new Error('文档 XML 标签不匹配。')
      yield { name: '/' + name, raw }
    }
  }
  if (stack.length) throw new Error('文档 XML 不完整。')
}

function strings(data: Uint8Array) {
  const list: string[] = []
  let value = '', reading = false
  for (const { name, raw } of tokens(data)) {
    if (name === 'si') value = ''
    if (name === 't') reading = true
    if (name === '/t') reading = false
    if (reading && name === '#') value += raw
    if (name === '/si') list.push(value.trim())
  }
  return list
}

function dateStyles(data: Uint8Array) {
  const formats = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])
  const dates: boolean[] = []
  let cells = false
  for (const { name, raw } of tokens(data)) {
    if (name === 'cellXfs') cells = true
    if (name === '/cellXfs') cells = false
    const id = Number(attr(raw, 'numFmtId'))
    if (name === 'numFmt' && /[ydhs]/i.test(decode(attr(raw, 'formatCode')).replace(/"[^"]*"|\[[^\]]*\]/g, ''))) formats.add(id)
    if (cells && name === 'xf') dates.push(formats.has(id))
  }
  return dates
}

function excelDate(value: string, mac: boolean) {
  const serial = Number(value)
  if (!Number.isFinite(serial) || serial < 0 || serial > 2958465) throw new Error('Excel 日期序列号无效。')
  const offset = mac ? 24107 : serial < 60 ? 25568 : 25569
  const stamp = new Date(Math.round((serial - offset) * 86400) * 1000).toISOString()
  return serial < 1 ? stamp.slice(11, 19) : stamp.slice(0, 19).replace('T', ' ')
}

export function readXlsx(bytes: Uint8Array, budget = archiveBudget()): string[][][] {
  const files = unpackZip(bytes, budget)
  const shared = files['xl/sharedStrings.xml'] ? strings(files['xl/sharedStrings.xml']) : []
  const dates = files['xl/styles.xml'] ? dateStyles(files['xl/styles.xml']) : []
  const mac = /\bdate1904=["'](?:true|1)["']/.test(new TextDecoder().decode(files['xl/workbook.xml']))
  const sheets = Object.keys(files).filter(path => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path))
  if (!sheets.length) throw new Error('Excel 中没有可读取的工作表。')
  let cellsLeft = 1_000_000, charsLeft = MAX_BYTES
  return sheets.map(path => {
    const rows: string[][] = []
    let row: string[] = [], column = 0, type = '', value = '', date = false, reading = false
    for (const { name, raw } of tokens(files[path])) {
      if (name === 'row') row = []
      if (name === 'c') {
        const letters = attr(raw, 'r').match(/^[A-Z]+/)?.[0]
        column = letters ? [...letters].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length
        if (column >= 16384 || column < row.length || (cellsLeft -= column + 1 - row.length) < 0) throw new Error('Excel 列位置无效或单元格过多。')
        while (row.length < column) row.push('')
        type = attr(raw, 't')
        date = dates[Number(attr(raw, 's'))]
        value = ''
      }
      if (name === 'v' || name === 't') reading = true
      if (name === '/v' || name === '/t') reading = false
      if (reading && name === '#') value += raw
      if (name === '/c') {
        value = value.trim()
        if (type === 's' && value) {
          if (shared[Number(value)] === undefined) throw new Error('Excel 共享字符串索引无效。')
          value = shared[Number(value)]
        } else if (type === 'd') value = value.replace('T', ' ').replace(/(?:\.\d+)?Z$/, '')
        else if (date && value && (!type || type === 'n')) value = excelDate(value, mac)
        if ((charsLeft -= value.length) < 0) throw new Error('Excel 展开后的文字过多。')
        row.push(value)
      }
      if (name === '/row' && row.some(Boolean)) rows.push(row)
    }
    return rows
  }).filter(rows => rows.length)
}

export function readDocx(bytes: Uint8Array, budget = archiveBudget()): string {
  const data = unpackZip(bytes, budget)['word/document.xml']
  if (!data) throw new Error('Word 文档缺少正文。')
  const lines: string[] = []
  let paragraph = '', cell: string[] | undefined, row: string[] = [], reading = false
  for (const { name, raw } of tokens(data)) {
    if (name === 't') reading = true
    if (name === '/t') reading = false
    if (reading && name === '#') paragraph += raw
    if (name === 'tab') paragraph += '\t'
    if (name === 'br') paragraph += '\n'
    if (name === 'tc') cell = []
    if (name === '/p') {
      if (paragraph.trim()) (cell ?? lines).push(paragraph.trim())
      paragraph = ''
    }
    if (name === '/tc' && cell) { row.push(cell.join(' ')); cell = undefined }
    if (name === '/tr') { lines.push(row.join('\t')); row = [] }
  }
  return lines.join('\n')
}
