import { describe, expect, it } from 'vitest'
import { parseChineseNumber, parseNaturalLanguage, parseQueryDSL } from '../src/domain/nlp/localParser'

describe('local natural language parser', () => {
  it('reads Chinese numerals and splits multiple transactions', () => {
    expect(parseChineseNumber('一百二十三')).toBe(123)
    const parsed = parseNaturalLanguage('午餐二十六元，用微信付；地铁三元，支付宝')
    expect(parsed.kind).toBe('entry')
    expect(parsed.transactions).toHaveLength(2)
    expect(parsed.transactions[0].amountCents).toBe(2600)
    expect(parsed.transactions[0].account).toBe('微信')
    expect(parsed.transactions[1].amountCents).toBe(300)
    const commaSeparated = parseNaturalLanguage('午餐26元，用微信付，地铁3元，用支付宝')
    expect(commaSeparated.transactions).toHaveLength(2)
    expect(commaSeparated.transactions[0].account).toBe('微信')
    expect(commaSeparated.transactions[1].account).toBe('支付宝')
  })

  it('creates a linked meaningful event and worthy flag', () => {
    const parsed = parseNaturalLanguage('和朋友吃火锅88元，聊得很开心，值得')
    expect(parsed.transactions[0].worthy).toBe(true)
    expect(parsed.journals.length).toBeGreaterThan(0)
    expect(parsed.journals.some((journal) => journal.highlight)).toBe(true)
  })

  it('routes a question to QueryDSL without calculating money in the parser', () => {
    const parsed = parseNaturalLanguage('本月餐饮花了多少？')
    expect(parsed.kind).toBe('query')
    expect(parsed.query?.aggregation).toBe('sum')
    expect(parsed.query?.categoryNames).toEqual(['餐饮'])
    expect(parseQueryDSL('近7天有几笔值得的花费').aggregation).toBe('count')
  })
})
