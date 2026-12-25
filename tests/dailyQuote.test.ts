import { describe, expect, it } from 'vitest'
import { DAILY_QUOTES, dailyQuoteIndex, dailyQuoteOf } from '../src/lib/dailyQuote'

describe('每日一句向上语录', () => {
  it('语录非空、无重复，且同一日期稳定返回同一句', () => {
    expect(DAILY_QUOTES.length).toBeGreaterThanOrEqual(30)
    expect(new Set(DAILY_QUOTES).size).toBe(DAILY_QUOTES.length)
    for (const line of DAILY_QUOTES) {
      expect(line.trim().length).toBeGreaterThanOrEqual(10)
    }
    expect(dailyQuoteOf('2026-12-25')).toBe(dailyQuoteOf('2026-12-25'))
  })

  it('切换偏移量会轮换到不同语录，且支持循环与负偏移', () => {
    const first = dailyQuoteOf('2026-12-25', 0)
    const second = dailyQuoteOf('2026-12-25', 1)
    expect(second).not.toBe(first)
    expect(dailyQuoteIndex('2026-12-25', DAILY_QUOTES.length)).toBe(dailyQuoteIndex('2026-12-25', 0))
    expect(dailyQuoteIndex('2026-12-25', -1)).toBeGreaterThanOrEqual(0)
  })
})
