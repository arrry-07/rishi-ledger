import { describe, expect, it } from 'vitest'
import { addDays } from '../src/lib/date'
import { lunarLabel, solarTerm, TERM_YEARS } from '../src/lib/solarTerms'

describe('节气表', () => {
  it.each([
    ['2026-12-22', '冬至'], ['2026-02-04', '立春'], ['2025-02-03', '立春'], ['2024-04-04', '清明'], ['2023-04-05', '清明'], ['2023-06-21', '夏至'], ['2024-02-04', '立春'],
    // 交节时刻紧挨着零点、简单公式会算错一天的几个
    ['2021-12-21', '冬至'], ['2026-02-18', '雨水'], ['2016-07-07', '小暑'], ['2014-03-06', '惊蛰'], ['2011-11-23', '小雪'], ['2019-01-05', '小寒']
  ])('%s 是%s', (date, name) => { expect(solarTerm(date)).toBe(name) })

  it('前后一天都不是节气', () => {
    for (const date of ['2026-12-21', '2026-12-23', '2021-12-22', '2016-07-06']) expect(solarTerm(date), date).toBeUndefined()
  })

  it('每年正好 24 个，按顺序，间隔 14 到 16 天', () => {
    for (let year = TERM_YEARS.from; year <= TERM_YEARS.to; year++) {
      const found: string[] = []
      for (let date = `${year}-01-01`; date.startsWith(String(year)); date = addDays(date, 1)) if (solarTerm(date)) found.push(date)
      expect(found, String(year)).toHaveLength(24)
      expect([solarTerm(found[0]), solarTerm(found[23])]).toEqual(['小寒', '冬至'])
      for (const [index, date] of found.slice(1).entries()) { const gap = (Date.parse(date) - Date.parse(found[index])) / 86_400_000; expect(gap).toBeGreaterThanOrEqual(14); expect(gap).toBeLessThanOrEqual(16) }
    }
  })

  it('超出表的年份不显示，不乱猜', () => { expect(solarTerm('2009-12-22')).toBeUndefined(); expect(solarTerm('2051-12-22')).toBeUndefined() })
})

describe('农历', () => {
  it.each([
    ['2026-12-22', '农历十一月十四'], ['2026-02-17', '农历正月初一'], ['2025-07-25', '农历闰六月初一'], ['2026-03-08', '农历正月二十'],
    // 浏览器自带的历表会把下面这几个月算错一天
    ['2027-02-05', '农历十二月廿九'], ['2027-02-06', '农历正月初一'], ['2027-02-20', '农历正月十五'], ['2027-03-07', '农历正月三十'], ['2027-03-08', '农历二月初一'],
    ['2030-02-02', '农历十二月三十'], ['2030-02-03', '农历正月初一'], ['2030-03-03', '农历正月廿九'], ['2030-03-04', '农历二月初一'],
    ['2018-11-07', '农历九月三十'], ['2018-11-08', '农历十月初一'], ['2012-08-17', '农历七月初一'], ['2012-08-23', '农历七月初七'], ['2012-09-16', '农历八月初一']
  ])('%s 是%s', (date, label) => { expect(lunarLabel(date)).toBe(label) })
})
