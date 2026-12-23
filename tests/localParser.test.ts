import { describe, expect, it } from 'vitest'
import { parseChineseNumber, parseNaturalLanguage, parseQueryDSL } from '../src/domain/nlp/localParser'
import { systemPrompt } from '../src/domain/nlp/aiAdapter'

describe('local natural language parser', () => {
  const named = { categoryRows: [
    ...['水', '书', '花', '校园', '咖啡', '猫咖', '星巴'].map(name => ({ id: name, name, flow: 'expense' as const, deletedAt: null })),
    ...Object.entries({ 'cat-food': '餐饮', 'cat-housing': '居住', 'cat-digital': '日用数码', 'cat-learning': '学习成长' })
      .map(([id, name]) => ({ id, name, flow: 'expense' as const, deletedAt: null }))
  ] }
  it.each([
    ['校园网 30 元', '居住'], ['咖啡 15 元', '咖啡'], ['水果 15 元', '餐饮'], ['水电费 120 元', '居住'],
    ['书包 120 元', '日用数码'], ['二手书 45 元', '学习成长'], ['书 45', '书'], ['书45元', '书'],
    ['喝星巴克 25 元', '餐饮'], ['书四十五元', '书'],
    ['午饭花了 25 元', '餐饮'], ['花了 25 元', '其他'], ['花 25 元', '其他']
  ])('分类按词长且单字须独立 %s', (text, category) => {
    expect(parseNaturalLanguage(text, named).transactions[0].category).toBe(category)
  })

  it.each([
    ['本月花了多少钱', undefined], ['本月餐饮花了多少', '餐饮'], ['本月书花了多少', '书'],
    ['本月的书一共多少', '书'], ['本月二手书花了多少', '学习成长'], ['本月校园网花了多少', '居住']
  ])('查账套话与独立分类 %s', (text, category) => {
    expect(parseNaturalLanguage(text, named).query?.categoryNames).toEqual(category ? [category] : undefined)
  })

  const directions = { categoryRows: [
    { id: 'cafe', name: '猫咖', flow: 'expense', deletedAt: null },
    { id: 'side', name: '副业', flow: 'income', deletedAt: null },
    { id: 'rent', name: '租', flow: 'income', deletedAt: null },
    { id: 'books', name: '卖书', flow: 'expense', deletedAt: null },
    { id: 'cat-housing', name: '居住', flow: 'expense', deletedAt: null },
    { id: 'cat-learning', name: '学习成长', flow: 'expense', deletedAt: null }
  ] as const }

  it.each([
    ['收到猫咖退款 25 元', 'income', '其他收入'],
    ['猫咖退了 25 元', 'income', '其他收入'],
    ['收到猫咖 25 元', 'income', '其他收入'],
    ['花了 50 元买副业资料', 'expense', '学习成长'],
    ['副业花 50 元', 'expense', '其他'],
    ['副业付 50 元', 'expense', '其他'],
    ['买副业资料花了 50 元', 'expense', '学习成长'],
    ['交房租花了 2000 元', 'expense', '居住'],
    ['买书退款到账 35 元', 'income', '其他收入'],
    ['收入转到银行卡 500 元', 'income', '其他收入'],
    ['副业收入转到支付宝 200 元', 'income', '副业'],
    ['猫咖报销 25 元', 'income', '其他收入'],
    ['猫咖兼职 200 元', 'income', '其他收入'],
    ['副业付款 50 元', 'expense', '其他'],
    ['副业开销 50 元', 'expense', '其他'],
    ['副业用了 50 元', 'expense', '其他'],
    ['副业 50 元', 'income', '副业']
  ])('明确的收支不能被分类反转 %s', (text, type, category) => {
    expect(parseNaturalLanguage(text, directions).transactions[0]).toMatchObject({ type, category })
  })

  it('仅由自定义收入分类推断方向时提示核对', () => {
    const parse = (text: string) => parseNaturalLanguage(text, directions)
    expect(parse('副业 500 元').transactions[0]).toMatchObject({ type: 'income', category: '副业', check: expect.stringContaining('核对') })
    expect(parse('副业到账 500 元').transactions[0].check).toBeUndefined()
    expect(parse('本月副业有几笔').notices?.[0]).toContain('核对')
    expect(parse('本月副业多少')).toMatchObject({ query: { flow: 'income', categoryNames: ['副业'] }, notices: [expect.stringContaining('核对')] })
  })

  it.each([
    ['本月买书收入多少', 'income'],
    ['本月工资花了多少', 'expense'],
    ['本月卖书赚了多少', 'income'],
    ['本月红包发了多少', 'expense'],
    ['本月工资发了多少', 'income'],
    ['奖金发了几笔', 'income'],
    ['本月红包收了多少', 'income'],
    ['本月收入花销多少', 'expense'],
    ['本月收入花了大概多少', 'expense'],
    ['本月花销收入多少', 'income']
  ])('查账方向以离问词最近的收支词为准 %s', (text, flow) => {
    expect(parseNaturalLanguage(text, directions).query?.flow).toBe(flow)
    expect(parseNaturalLanguage(text).query?.flow).toBe(flow)
  })

  it.each([
    ['买菜花了几块', 'query'], ['打车几块钱', 'entry'], ['花了几块钱买水', 'query'],
    ['本月发了多少红包', 'entry']
  ])('保留原有记账和查账判定 %s', (text, kind) => {
    expect(parseNaturalLanguage(text).kind).toBe(kind)
  })

  it('动作单字分类不自动识别，也不影响其余词匹配', () => {
    const actions = '花买卖付收用赚交充还存取转借'
    const context = { categoryRows: [
      ...[...actions].map(name => ({ id: `act-${name}`, name, flow: 'expense' as const, deletedAt: null })),
      { id: 'cat-food', name: '餐饮', flow: 'expense' as const, deletedAt: null },
      { id: 'cat-digital', name: '日用数码', flow: 'expense' as const, deletedAt: null }
    ] }
    for (const text of ['今天花多少钱', '本月一共花多少', '本月花几笔']) {
      const result = parseNaturalLanguage(text, context)
      expect(result.query?.categoryNames).toBeUndefined()
      expect(result.notices).toBeUndefined()
    }
    expect(parseNaturalLanguage('花 25 买菜', context).transactions[0].category).toBe('餐饮')
    expect(parseNaturalLanguage('花 15 吃饭', context).transactions[0].category).toBe('餐饮')
    expect(parseNaturalLanguage('花 120 买鞋', context).transactions[0].category).toBe('日用数码')
    for (const ch of actions) {
      expect(parseNaturalLanguage(`${ch} 25 元`, context).transactions[0].category).not.toBe(ch)
    }
  })

  it('与内置分类比长短时包含内置全名', () => {
    const context = { categoryRows: [
      { id: 'c1', name: '聚餐', flow: 'expense' as const, deletedAt: null },
      { id: 'c2', name: '学习', flow: 'expense' as const, deletedAt: null },
      { id: 'cat-social', name: '社交聚餐', flow: 'expense' as const, deletedAt: null },
      { id: 'cat-learning', name: '学习成长', flow: 'expense' as const, deletedAt: null }
    ] }
    expect(parseNaturalLanguage('社交聚餐 100 元', context).transactions[0].category).toBe('社交聚餐')
    expect(parseNaturalLanguage('学习成长 80 元', context).transactions[0].category).toBe('学习成长')
    expect(parseNaturalLanguage('聚餐 100 元', context).transactions[0].category).toBe('聚餐')
  })

  it.each([
    ['本月猫咖收入多少', 'income', '猫咖'],
    ['本月猫咖收了多少', 'income', '猫咖'],
    ['本月猫咖退款多少', 'income', '猫咖'],
    ['本月卖书赚了多少', 'income', '卖书'],
    ['本月副业买了多少', 'expense', '副业'],
    ['本月副业用了几笔', 'expense', '副业'],
    ['本月副业花了多少', 'expense', '副业'],
    ['本月副业用了多少', 'expense', '副业'],
    ['本月副业花销多少', 'expense', '副业'],
    ['本月副业花销几块', 'expense', '副业'],
    ['本月副业花出去多少', 'expense', '副业'],
    ['本月副业花几块', 'expense', '副业']
  ])('查账保留明确方向并提示未匹配的反向分类 %s', (text, flow, name) => {
    const result = parseNaturalLanguage(text, directions)
    expect(result.query).toMatchObject({ flow, categoryNames: undefined })
    expect(result.notices?.[0]).toContain(name)
  })

  it.each([
    ['本月支付宝副业有几笔', 'income', '副业'],
    ['本月副业有几笔', 'income', '副业']
  ])('保留查账中明确指定的方向和分类 %s', (text, flow, name) => {
    expect(parseNaturalLanguage(text, directions).query).toMatchObject({ flow, categoryNames: [name] })
  })

  it('自定义直接命中优先，长名字优先，收入按真实方向，记账和模型提示词排除已删除', () => {
    const context = { categoryRows: [
      { id: 'cat-food', name: '餐饮', flow: 'expense', deletedAt: null },
      { id: 'a', name: '猫', flow: 'expense', deletedAt: null },
      { id: 'b', name: '猫咖', flow: 'expense', deletedAt: null },
      { id: 'c', name: '猫咖兼职', flow: 'income', deletedAt: null },
      { id: 'd', name: '宠物医院', flow: 'expense', deletedAt: 100 },
      { id: 'cat-transport', name: '交通出行', flow: 'expense', deletedAt: 100 }
    ] as const }
    const parse = (text: string) => parseNaturalLanguage(text, context)
    expect(parse('猫咖喝咖啡 25 元').transactions[0].category).toBe('猫咖')
    expect(parse('猫咖兼职 250 元').transactions[0]).toMatchObject({ type: 'income', category: '猫咖兼职' })
    expect(parse('宠物医院 20 元').transactions[0].category).toBe('其他')
    expect(parse('地铁 2 元').transactions[0].category).toBe('其他')
    expect(parse('本月猫咖花了多少').query?.categoryNames).toEqual(['猫咖'])
    expect(parse('本月宠物医院花了多少').query?.categoryNames).toEqual(['宠物医院'])
    expect(parseQueryDSL('本月地铁花了多少', new Date(), context).categoryNames).toEqual(['交通出行'])
    expect(parseQueryDSL('本月猫咖兼职有几笔', new Date(), context)).toMatchObject({ flow: 'income', categoryNames: ['猫咖兼职'] })
    expect(systemPrompt(context)).toContain('猫咖兼职')
    expect(systemPrompt(context)).not.toContain('宠物医院')
  })

  it.each(['看了三体 2', '高数 90', '看完流浪地球 2', '英语 87', '看完了三体 2'])('编号或成绩不能直接当成金额 %s', text => {
    const result = parseNaturalLanguage(text)
    expect(result.transactions.length).toBeLessThanOrEqual(1)
    expect(result.transactions.filter(row => !row.check)).toEqual([])
    expect(result.journals.length + result.transactions.length).toBeGreaterThan(0)
  })

  it('单独的付款方式补齐本句前面的每笔并提示核对，保留明确的渠道', () => {
    const result = parseNaturalLanguage('早餐 8 元，地铁 3 元，用支付宝。午餐 15 元')
    expect(result.transactions.map(row => row.account)).toEqual(['支付宝', '支付宝', '微信'])
    expect(result.transactions.map(row => Boolean(row.check))).toEqual([true, true, false])
    const explicit = parseNaturalLanguage('现金早餐 8 元，地铁 3 元，用支付宝')
    expect(explicit.transactions.map(row => row.account)).toEqual(['现金', '支付宝'])
    expect(parseNaturalLanguage('高数 90 元').transactions[0]).toMatchObject({ amountCents: 9000, check: undefined })
  })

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
