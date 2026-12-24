import { describe, expect, it } from 'vitest'
import { parseCsvRows } from '../src/domain/csv/encoding'
import { exportTransactionsCsv, transactionsToCsvString } from '../src/domain/export/csvExporter'
import type { Transaction } from '../src/domain/types'

const transaction: Transaction = {
  id: 'tx', date: '2026-12-25', time: '09:05', type: 'expense', amountCents: 105,
  categoryId: 'food', accountId: 'cash', note: '早餐', tags: ['通勤', '工作日'], worthy: true,
  source: 'csv_wechat', fingerprint: 'order-hash', updatedAt: 1, deletedAt: null
}
const context = {
  categories: [{ id: 'food', name: '餐饮' }],
  accounts: [{ id: 'cash', name: '现金' }, { id: 'bank', name: '银行卡' }]
}

describe('账目 CSV 导出', () => {
  it('提供十二列，文件带 UTF-8 BOM，文本用 CRLF 并保留筛选顺序', async () => {
    const selection: Transaction[] = [
      { ...transaction, type: 'transfer', targetAccountId: 'bank', amountCents: 1, worthy: false, fingerprint: undefined },
      transaction,
      { ...transaction, type: 'income', amountCents: 10000, categoryId: 'archived' }
    ]
    const csv = transactionsToCsvString(selection, context)
    const [header, transfer, expense, income] = parseCsvRows(csv)
    expect(header).toEqual(['日期', '时间', '类型', '金额（元）', '分类', '账户', '转入账户', '备注', '标签', '值得的花费', '来源', '单号指纹'])
    expect(expense).toEqual(['2026-12-25', '09:05', '支出', '1.05', '餐饮', '现金', '', '早餐', '通勤、工作日', '是', 'csv_wechat', 'order-hash'])
    expect(transfer).toEqual(['2026-12-25', '09:05', '转账', '0.01', '餐饮', '现金', '银行卡', '早餐', '通勤、工作日', '否', 'csv_wechat', ''])
    expect(income.slice(2, 5)).toEqual(['收入', '100.00', 'archived'])
    expect(csv.split('\r\n')).toHaveLength(5)
    const blob = exportTransactionsCsv(selection, context)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(blob.type).toBe('text/csv;charset=utf-8')
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(csv)
  })

  it('按整数分格式化最大安全整数并默认跳过软删除记录', () => {
    const items = [{ ...transaction, deletedAt: 0, amountCents: 0 }, { ...transaction, amountCents: Number.MAX_SAFE_INTEGER }]
    const amounts = (options?: { includeDeleted?: boolean }) => parseCsvRows(transactionsToCsvString(items, context, options)).slice(1).map((row) => row[3])
    expect(amounts()).toEqual(['90071992547409.91'])
    expect(amounts({ includeDeleted: true })).toEqual(['0.00', '90071992547409.91'])
    expect(parseCsvRows(transactionsToCsvString([], context))).toHaveLength(1)
  })

  it.each(['=1+1', '+SUM(A1)', '-2+3', '@SUM(A1)', '\t文本', '\r内容', '  =1+1'])('用文本前缀保护公式触发字符 %j', (note) => {
    const [, row] = parseCsvRows(transactionsToCsvString([{ ...transaction, note }], context))
    expect(row[7]).toBe(`'${note}`)
  })

  it('同时保护分类、账户、标签、单号并完整保留引号、逗号和换行', () => {
    const row = { ...transaction, type: 'transfer' as const, targetAccountId: 'bank', note: '=1,"支付"\r\n换行', tags: ['@标签', '第二项'], fingerprint: '-fingerprint' }
    const csv = transactionsToCsvString([row], {
      categories: [{ id: 'food', name: '-分类' }], accounts: [{ id: 'cash', name: '+账户' }, { id: 'bank', name: '=转入' }]
    })
    expect(csv).toContain(`"'=1,""支付""\r\n换行"`)
    const [, parsed] = parseCsvRows(csv)
    expect(parsed).toHaveLength(12)
    expect(parsed.slice(4)).toEqual(["'-分类", "'+账户", "'=转入", "'=1,\"支付\"\r\n换行", "'@标签、第二项", '是', 'csv_wechat', "'-fingerprint"])
  })
})
