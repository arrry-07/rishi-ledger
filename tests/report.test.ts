import { expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { aggregateReport, markdownReport } from '../src/domain/report/aggregator'
import { formatCents } from '../src/domain/money'
import { signed, yuan } from '../src/lib/format'

const demo = createDemoLedger()
const bill = { ...demo.transactions[0], type: 'expense' as const, amountCents: 7050, date: '2026-03-10' }

it('月报按真实件数统计，结语区分支出和差额', () => {
  const entries = Array.from({ length: 8 }, (_, i) => ({ ...demo.journalEntries[0], id: String(i), date: bill.date, highlight: true }))
  const report = aggregateReport([bill, { ...bill, type: 'income', amountCents: 1050 }], entries, [], '2026-03-01', '2026-03-31', '月报')
  expect(report.closing).toContain('支出比收入多 ¥60')
  expect(report.closing).not.toMatch(/花出了|下周/)
  expect(report.highlights).toHaveLength(8)
})

it('界面、海报和 Markdown 的整数与小数金额格式一致', () => {
  expect(yuan(7050)).toBe('¥70.50')
  expect(signed(-7050)).toBe('−70.50')
  expect(formatCents(-1600)).toBe('−¥16')
  expect(formatCents(-123450, true)).toBe(yuan(-123450))
  const report = aggregateReport([bill], [], [], bill.date, bill.date)
  expect(markdownReport(report)).toContain('净结余：−¥70.50')
})
