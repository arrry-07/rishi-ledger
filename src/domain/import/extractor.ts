import { decodeLedgerFile, parseCsvRows, type DetectedEncoding } from '../csv/encoding'
import { parseStandardBillRows, type CsvParseOptions } from '../csv/sharedParser'
import { findHeader, isTableLabel, parseBankTemplate } from './bankTemplateParser'
import { maskIdentifiers } from './localFields'
import { archiveBudget, isOle, readDocx, readXlsx, unpackZip } from './ooxml'
import { extractPdf } from './pdfLoader'
import type { Extraction, FileFormat, ImportEngines, ImportFile } from './types'

const formats: FileFormat[] = ['xlsx', 'xls', 'csv', 'tsv', 'zip', 'pdf', 'docx', 'txt', 'md', 'json']
const images: Record<string, string> = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', gif: 'gif', heic: 'heic', bmp: 'bmp', avif: 'avif' }
const extension = (name: string) => name.split('.').at(-1)!.toLowerCase()

export function classifyFile(name: string, type = ''): FileFormat | undefined {
  const ext = extension(name)
  return formats.find(format => format === ext) ?? (Object.hasOwn(images, ext) || type.startsWith('image/') ? 'image' : undefined)
}

function standardOptions(rows: string[][], filename = ''): { options: CsvParseOptions; identified: boolean } | undefined {
  const start = rows.slice(0, 100).findIndex(row =>
    row.some(cell => /^(?:交易时间|交易创建时间|付款时间)$/.test(cell.replace(/\s/g, '')))
  )
  if (start < 0) return
  const title = rows.slice(0, start).flat().join('')
  const header = rows[start].map(cell => cell.replace(/\s/g, '').replace(/（/g, '(').replace(/）/g, ')'))
  const common = { date: ['交易时间', '交易创建时间', '付款时间'], time: ['交易时间', '交易创建时间', '付款时间'], type: ['收/支', '收支'], counterparty: ['交易对方'] }
  const hasStandardColumns = common.type.some(cell => header.includes(cell)) && (header.includes('金额') || header.includes('金额(元)'))
  const wechatTitle = /微信支付|微信账单/.test(title)
  const alipayTitle = /支付宝/.test(title)
  const wechatHeader = hasStandardColumns && ((header.includes('交易单号') && header.includes('当前状态'))
    || (header.includes('交易对方') && header.includes('商品')))
  const alipayMarkers = ['交易订单号', '交易号', '对方账号', '交易分类', '商品说明', '商品名称', '收/付款方式', '交易创建时间']
  const alipayHeader = hasStandardColumns && (alipayMarkers.filter(cell => header.includes(cell)).length >= 2
    || (header.includes('交易对方') && (header.includes('商品说明') || header.includes('商品名称')) && alipayMarkers.some(cell => header.includes(cell))))
  const wechatHint = header.includes('交易单号') || header.includes('当前状态')
    || (header.includes('交易类型') && header.includes('商品') && header.includes('交易对方'))
  const fileAlipay = /alipay|支付宝/i.test(filename) && !/wechat|weixin|微信/i.test(filename)
  const fileWechat = /wechat|weixin|微信/i.test(filename) && !/alipay|支付宝/i.test(filename)
  if (wechatTitle || (!alipayTitle && !alipayHeader && !fileAlipay && (wechatHint || (hasStandardColumns && fileWechat)))) {
    return {
      identified: wechatTitle || wechatHeader,
      options: { account: '微信', platform: 'wechat', source: 'csv_wechat', columns: {
        ...common, amount: ['金额(元)', '金额'], note: ['商品', '商品说明'], orderNo: ['交易单号'], status: ['当前状态', '状态']
      } }
    }
  }
  if (alipayTitle || alipayHeader || (hasStandardColumns && fileAlipay) || header.includes('商品说明') || header.includes('商品名称') || alipayMarkers.some(cell => header.includes(cell))) {
    return {
      identified: alipayTitle || alipayHeader,
      options: { account: '支付宝', platform: 'alipay', source: 'csv_alipay', columns: {
        ...common, amount: ['金额', '金额(元)', '金额（元）'], note: ['商品说明', '商品名称', '备注'], orderNo: ['交易号', '交易订单号', '订单号'], status: ['交易状态', '状态']
      } }
    }
  }
}

const TABLE_SAMPLE_ROWS = 12
const sensitiveZh = /(?:单号|订单(?:号|编号|ID)|流水(?:号|编号)?|交易(?:号|编号|序号|参考号|ID)|参考号|凭证号|卡号码?|账号|帐号|身份证(?:号码?)?|证件(?:号码?)?|手机(?:号码?)?|电话(?:号码?)?|联系方式)$/i
const sensitiveEn = /^(?:(?:order|transaction|account|bankaccount|identity|id)(?:id|no|number)|(?:bank|credit|debit)?card(?:no|number|id)?|(?:mobile|phone|telephone|mobilephone)(?:no|number)?|identity)$/i

function isSensitiveLabel(cell: string) {
  const label = cell.normalize('NFKC').replace(/[\s_.:-]/g, '').replace(/\([^()]*\)$/, '')
  return sensitiveZh.test(label) || sensitiveEn.test(label)
}

function sampleWindow(rows: string[][]) {
  const header = findHeader(rows)?.index ?? rows.findIndex(row => row.filter(cell => cell.trim()).length >= 3)
  const sampleStart = header >= 4 ? header - 1 : 0
  const window = rows.slice(sampleStart, sampleStart + TABLE_SAMPLE_ROWS)
  return { sampleStart, window, width: Math.max(0, ...window.map(row => row.length)) }
}

// 样本和全文均可能包含多段表头。只检查列名行，不因“支出、手机”等交易正文删列。
export function safeColumnIndexes(rows: string[][], entireTable = false) {
  const { window, width } = sampleWindow(rows)
  return safeColumns(entireTable ? rows : window, width)
}

function safeColumns(inspect: string[][], width: number) {
  const header = findHeader(inspect)?.index ?? inspect.findIndex(row =>
    row.length > 1 && row.some(isTableLabel))
  const excluded = new Set<number>()
  for (const [index, row] of inspect.entries()) {
    if (index < header && row.filter(Boolean).length < 2) continue
    if (index !== header && row.some(cell => /^\s*[+-]?[¥￥]?\d/.test(cell))) continue
    const sensitive = row.flatMap((cell, i) => isSensitiveLabel(cell) ? [i] : [])
    if (!sensitive.length) continue
    if (header >= 0 && index > header && !row.some(cell => isTableLabel(cell) && !isSensitiveLabel(cell))) continue
    for (const i of sensitive) excluded.add(i)
  }
  return Array.from({ length: width }, (_, i) => i).filter(i => !excluded.has(i))
}

export function tableSample(rows: string[][]) {
  const { sampleStart, window, width } = sampleWindow(rows)
  const columns = safeColumns(window, width)
  const sample = window.map(row => columns.map(i =>
    maskIdentifiers(row[i] ?? '').slice(0, 60).replace(/[\uD800-\uDBFF]$/, '')))
  return { columns, sample, sampleStart }
}

export function redactTableSample(rows: string[][]) {
  return tableSample(rows).sample
}

async function loadXls(): Promise<NonNullable<ImportEngines['xls']>> {
  const url = new URL('vendor/xls-engine/xls-reader.mjs', document.baseURI).href
  return import(/* @vite-ignore */ url).catch(() => {
    throw new Error('旧版 XLS 读取组件不可用，请用 Excel 另存为 XLSX 后再导入。')
  })
}

export async function extractFile(file: ImportFile, engines: ImportEngines = {}): Promise<Extraction> {
  const result: Extraction = { candidates: [], tables: [], texts: [], images: [], warnings: [] }
  const budget = archiveBudget()
  async function table(rows: string[][], name: string, encoding: DetectedEncoding = 'utf-8') {
    if (!rows.length) throw new Error('账单表格为空。')
    const standard = standardOptions(rows, name)
    // 交易单号等通用列不足以覆盖明确的银行或平台表格。
    const bank = standard?.identified ? undefined : await parseBankTemplate(rows, { filename: name })
    if (bank) {
      for (const candidate of bank) result.candidates.push(candidate)
      if (!bank.length) result.warnings.push('账单没有已完成且计入收支的交易。')
      return
    }
    if (!standard) result.tables.push(rows)
    else result.candidates.push(...(await parseStandardBillRows(rows, encoding, standard.options)).rows)
  }

  async function process({ name, type, bytes }: ImportFile, nested = false) {
    const format = classifyFile(name, type)
    if (!format) throw new Error('不支持这种文件格式，请选择账单、文档或图片。')
    if (!bytes.length) throw new Error('导入文件为空。')
    if (isOle(bytes) && (format !== 'xls' || new TextDecoder('utf-16le').decode(bytes).includes('EncryptedPackage'))) {
      throw new Error('检测到 OLE2 加密包，请先解密再导入。')
    }
    switch (format) {
      case 'zip': {
        if (nested) throw new Error('不支持多层 ZIP，请先解压内层文件。')
        for (const [path, data] of Object.entries(unpackZip(bytes, budget))) {
          if (path.startsWith('__MACOSX/') || /(^|\/)[.~]/.test(path)) continue
          if (!classifyFile(path)) { result.warnings.push('已跳过压缩包中不支持的文件。'); continue }
          await process({ name: path, bytes: data }, true)
        }
        break
      }
      case 'xlsx':
        for (const rows of readXlsx(bytes, budget)) await table(rows, name)
        break
      case 'xls':
        for (const rows of await (engines.xls ?? await loadXls()).readXls(bytes)) await table(rows, name)
        break
      case 'docx':
        result.texts.push(readDocx(bytes, budget))
        break
      case 'pdf': {
        const pdf = await extractPdf(bytes, { maxPages: 50, maxImageSide: 1600 }, engines.pdf)
        result.texts.push(...pdf.textPages.map(page => page.text))
        result.images.push(...pdf.scannedPageImages.map(page => page.blob))
        if (pdf.truncated) result.warnings.push('PDF 共 ' + pdf.totalPages + ' 页，本次只读取了部分页面。')
        break
      }
      case 'image':
        result.images.push(new Blob([bytes.slice()], { type: type || 'image/' + images[extension(name)] }))
        break
      case 'csv':
      case 'tsv': {
        const { text, encoding } = decodeLedgerFile(bytes)
        const rows = format === 'csv' ? parseCsvRows(text) : text.split(/\r?\n/).map(line => line.split('\t').map(s => s.trim())).filter(row => row.some(Boolean))
        await table(rows, name, encoding)
        break
      }
      default:
        result.texts.push(decodeLedgerFile(bytes).text)
    }
  }
  await process(file)
  if (!result.candidates.length && !result.tables.length && !result.texts.some(s => s.trim()) && !result.images.length) {
    throw new Error(result.warnings.at(-1) ?? '文件中没有可读取的账单内容。')
  }
  return result
}
