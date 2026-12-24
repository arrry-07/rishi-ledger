import { afterEach, describe, expect, it, vi } from 'vitest'
import { aggregateAnnualReport, markdownAnnualReport } from '../src/domain/report/aggregator'
import { renderAnnualReportPoster } from '../src/domain/report/posterRenderer'
import type { Category, JournalEntry, Transaction } from '../src/domain/types'

function bill(id: string, date: string, amountCents: number, changes: Partial<Transaction> = {}): Transaction {
  return {
    id, date, amountCents, time: '12:00', type: 'expense', categoryId: 'food', accountId: 'cash', note: id,
    tags: [], worthy: false, source: 'manual', updatedAt: 1, deletedAt: null, ...changes
  }
}

const food: Category = {
  id: 'food', name: '餐饮', flow: 'expense', icon: '', colorToken: 'orange', monthlyBudgetCents: null,
  sortOrder: 0, updatedAt: 1, deletedAt: null
}
const journal: JournalEntry = {
  id: 'journal', date: '2024-02-29', title: '第一次 <露营>', body: '', highlight: true, tags: [], assetIds: [], linkedTxIds: [],
  updatedAt: 1, deletedAt: null
}

describe('年度报告', () => {
  it('汇总全年、补齐 12 月趋势，区分收支、转账和软删除', () => {
    const items = [
      bill('last', '2024-12-31', 10010, { type: 'income' }),
      bill('old', '2023-12-31', 99999),
      bill('deleted', '2024-05-01', 99999, { deletedAt: 0 }),
      bill('transfer', '2024-07-01', 99999, { type: 'transfer', worthy: true }),
      bill('new', '2025-01-01', 99999),
      bill('first', '2024-01-01', 1250, { worthy: true }),
      bill('rail', '2024-02-29', 725, { categoryId: 'old-travel' }),
      bill('lunch', '2024-02-29', 525, { worthy: true })
    ]
    const report = aggregateAnnualReport(items, [journal, { ...journal, deletedAt: 0 }, { ...journal, highlight: false }, { ...journal, date: '2025-01-01' }], [food], 2024)
    expect(report).toMatchObject({
      from: '2024-01-01', to: '2024-12-31', incomeCents: 10010, expenseCents: 2500, netCents: 7510,
      transactionCount: 4, worthyCount: 2, worthyShare: 2 / 3, savingsRate: 7510 / 10010,
      highestExpenseMonth: { month: 1, expenseCents: 1250 },
      topCategories: [
        { id: 'food', name: '餐饮', cents: 1775, share: 1775 / 2500, colorToken: 'orange' },
        { id: 'old-travel', name: '其他', cents: 725, share: 725 / 2500 }
      ],
      noSpendCoverage: { from: '2024-01-01', to: '2024-12-31', dayCount: 366 }, noSpendDays: 364
    })
    expect(report.monthlyTrend.map((month) => month.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(report.monthlyTrend[1]).toEqual({ month: 2, incomeCents: 0, expenseCents: 1250, netCents: -1250 })
    expect(report.monthlyTrend[4]).toEqual({ month: 5, incomeCents: 0, expenseCents: 0, netCents: 0 })
    expect(report.monthlyTrend[11]).toEqual({ month: 12, incomeCents: 10010, expenseCents: 0, netCents: 10010 })
    expect(report.highlights).toEqual([journal])
    expect(report.closing).toContain('¥75.10')
  })

  it('只统计覆盖范围内的无消费天数并限制榜单条数，值得的笔数保留完整', () => {
    const items = [
      bill('start', '2024-02-28', 200, { type: 'transfer' }),
      bill('end', '2024-03-02', 100, { type: 'income', worthy: true }),
      ...Array.from({ length: 7 }, (_, index) => bill(`purchase-${index}`, '2024-02-29', index + 1, { worthy: true }))
    ]
    const report = aggregateAnnualReport(items, [], [], 2024)
    expect(report.noSpendCoverage).toEqual({ from: '2024-02-28', to: '2024-03-02', dayCount: 4 })
    expect(report.noSpendDays).toBe(3)
    expect(report.largestExpenses.map((item) => item.amountCents)).toEqual([7, 6, 5, 4, 3])
    expect(report.worthyTransactions).toEqual(report.largestExpenses)
    expect(report.worthyCount).toBe(7)
    expect(report.worthyShare).toBe(1)
  })

  it('区分空账本、只有收入和没有收入的年份', () => {
    const empty = aggregateAnnualReport([], [journal], [food], 2024)
    expect(empty).toMatchObject({ savingsRate: null, highestExpenseMonth: null, noSpendDays: 0, noSpendCoverage: null, worthyShare: 0 })
    expect(empty.highlights).toEqual([journal])
    const income = aggregateAnnualReport([bill('income', '2024-01-02', 200, { type: 'income' })], [], [], 2024)
    expect(income).toMatchObject({ savingsRate: 1, highestExpenseMonth: null, noSpendDays: 1 })
    const expense = aggregateAnnualReport([bill('expense', '2024-01-02', 200)], [], [], 2024)
    expect(expense).toMatchObject({ savingsRate: null, noSpendDays: 0, netCents: -200 })
    expect(expense.closing).toContain('支出比收入多 ¥2')
    expect(aggregateAnnualReport([bill('income', '2024-01-02', 100, { type: 'income' }), bill('expense', '2024-01-02', 300)], [], [], 2024).savingsRate).toBe(-2)
  })

  it('Markdown 包含年度指标、趋势、榜单、记事和覆盖口径，安全显示用户文字', () => {
    const report = aggregateAnnualReport([bill('p', '2024-02-29', 201, { worthy: true, note: '点心\n# 草莓' })], [journal], [food], 2024)
    const markdown = markdownAnnualReport(report)
    expect(markdown).toContain('# 日拾 2024 年度报告')
    expect(markdown).toContain('储蓄率：无收入，无法计算')
    expect(markdown).toContain('| 2 月 | ¥0 | ¥2.01 | −¥2.01 |')
    expect(markdown).toContain('| 12 月 | ¥0 | ¥0 | ¥0 |')
    expect(markdown).toContain('支出最高月份：2 月 · ¥2.01')
    expect(markdown).toContain('餐饮 · ¥2.01（100%）')
    expect(markdown).toContain('点心 \\# 草莓 · ¥2.01')
    expect(markdown).toContain('占支出笔数的 100%')
    expect(markdown).toContain('第一次 \\<露营\\>')
    expect(markdown).toContain('首末交易 2024-02-29 至 2024-02-29（共 1 个自然日）')
    expect(markdown).toContain('> 这一年支出比收入多 ¥2\\.01。')
  })
})

describe('年度海报', () => {
  afterEach(() => vi.unstubAllGlobals())

  function mockCanvas(blob: Blob | null) {
    const context = { scale: vi.fn(), fillStyle: '', fillText: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn() }
    const canvas = {
      width: 0, height: 0, getContext: vi.fn(() => context),
      toBlob: vi.fn((callback: (blob: Blob | null) => void, _type: string) => callback(blob))
    }
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) })
    return { canvas, context }
  }

  it.each([['paper', '#faf7f2', '#b83825'], ['charcoal', '#181715', '#e56b55']] as const)('绘制 %s 主题和 12 月趋势，返回 PNG', async (theme, background, accent) => {
    const png = new Blob(['png'], { type: 'image/png' })
    const { canvas, context } = mockCanvas(png)
    const fills: string[] = []
    context.fillRect.mockImplementation(() => fills.push(context.fillStyle))
    const report = aggregateAnnualReport([bill('p', '2024-02-29', 201)], [journal], [food], 2024)
    expect(await renderAnnualReportPoster(report, { theme, scale: 1 })).toBe(png)
    expect(canvas.width).toBe(720)
    expect(canvas.height).toBe(1160)
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png')
    expect(fills.slice(0, 2)).toEqual([background, accent])
    expect(context.fillText.mock.calls.map(([label]) => label)).toEqual(expect.arrayContaining([
      '日拾 · 2024 年度报告', '1月', '12月', '2 月支出最高 · ¥2.01', '无消费 0 天 · 统计范围 2024-02-29 至 2024-02-29', '2024-02-29 · 第一次 <露营>'
    ]))
  })

  it('PNG 编码没有结果时返回错误', async () => {
    mockCanvas(null)
    await expect(renderAnnualReportPoster(aggregateAnnualReport([], [], [], 2024))).rejects.toThrow('年度报告海报导出失败')
  })
})
