import { toCents } from '../money'

/**
 * 从一句话里找出钱。做法是找出全部数字再逐个判断，而不是取第一个：
 * 带货币单位的一定是钱；后面跟量词、前面是编号的不是钱；剩下没单位的看位置，位置也说明不了就标成拿不准。
 */
export interface AmountHit {
  start: number
  end: number
  cents: number
  /** unit 带货币单位；bare 没单位但位置明确；unsure 拿不准，要用户核对 */
  kind: 'unit' | 'bare' | 'unsure'
  /** 满减、优惠这类数字，不是实付金额 */
  discount?: boolean
}

const DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 }
const CD = '零〇一二两三四五六七八九'
const CN = `${CD}十百千万`

export function parseChineseNumber(input: string): number | null {
  if (/^\d+(?:\.\d+)?$/.test(input)) return Number(input)
  if (!input) return null
  const [whole, decimal] = input.split('点')
  if (decimal !== undefined) {
    const integer = parseChineseNumber(whole)
    const tail = [...decimal].map((char) => DIGITS[char])
    return integer === null || !tail.length || tail.some((digit) => digit === undefined) ? null : Number(`${integer}.${tail.join('')}`)
  }
  if ([...input].every((char) => char in DIGITS)) return Number([...input].map((char) => DIGITS[char]).join(''))
  let total = 0
  let section = 0
  let number = 0
  let lastUnit = 1
  for (const char of input) {
    if (char in DIGITS) {
      number = DIGITS[char]
      // 「一百零二」的二是个位，「一百二」的二是二十
      if (char === '零' || char === '〇') lastUnit = 1
      continue
    }
    const unit = UNITS[char]
    if (!unit) return null
    if (unit === 10000) { total += (section + number || 1) * unit; section = 0 } else section += (number || 1) * unit
    number = 0
    lastUnit = unit
  }
  return total + section + number * (lastUnit >= 100 ? lastUnit / 10 : 1)
}

/** 全角转半角，去掉千分位逗号。中文标点保持原样，后面要靠它分句。 */
export function normalizeText(input: string): string {
  return input
    .replace(/[０-９Ａ-Ｚａ-ｚ．％]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/￥/g, '¥')
    .replace(/(^|[^\d.])(\d{1,3}(?:,\d{3})+)(?!\d)/g, (_, before: string, number: string) => before + number.replace(/,/g, ''))
    .replace(/(^|[^\d.])(\d{1,3}(?:，\d{3})+)(?=\s*[元块])/g, (_, before: string, number: string) => before + number.replace(/，/g, ''))
    .trim()
}

/** 紧跟在数字后面就说明它不是钱。括号里是会和别的词撞上的情况，例如「20 回家」「15 包子」。 */
const COUNTER = new RegExp(`^\\s*(?:${[
  '小时', '分钟', '公里', '厘米', '毫米', '千米', '公斤', '千克', '毫升', '单词', '世纪', '学分', '星期', '礼拜',
  '点(?!外卖|餐|单)', '分(?!期|享|给)', '天(?!猫|津)', '月(?!卡|票|饼)', '日(?!用|常|料)', '周(?!末|边)', '米(?!饭|线|粉)', '度(?!假)', '本(?!来|月|周|子)', '人(?!参|民)',
  '只(?!有|是|花|要|能)', '双(?!十)', '包(?!子|装|邮|月|车|间)', '盒(?!饭|马)', '支(?!付|出|持)', '楼(?!下|上)', '门(?!口|票)', '节(?!日|省)', '道(?!具)', '首(?!饰|付|先)', '部(?!分|门)', '台(?!灯)',
  '排(?!骨)', '场(?!地)', '回(?!家|来|去|学|宿|校|到|寝)', '班(?!长)', '晚(?!饭|餐|上|安)', '夜(?!宵)', '代(?!购|付|买|驾)', '期(?!末|中|待)', '行(?!李)', '星(?!巴)', '套(?!餐|装)', '项(?!链)', '口(?!红|罩|香)',
  '手(?!机|表|套|办|工|续)', '路(?!上|边|过)', '平(?!时|安)', '头(?!发|盔)', '对(?!象|了)',
  '[个次号年页里斤克吨升折杯件位条张瓶袋根把碗份顿趟站层岁届课题集章篇辆间室列步秒刻倍遍级组寸字词颗串箱桶罐种款段胎线区栋名群粒滴朵棵匹句声轮局关副卷枚片]'
].join('|')})`)
/** 数量词：三块面包、两角蛋糕里的「块 / 角」不是钱。 */
const PIECE = /^(?:面包|蛋糕|饼|橡皮|肉|糖|巧克力|布|手表|石头|木|肥皂|香皂|地|豆腐|屏|电池|硬盘|砖|披萨|西瓜|排骨|鸡)/
/** 前面是这些词时，数字是编号、成绩或体征。 */
const LABEL_BEFORE = /(?:第|单号|手机号|电话|号码|尾号|学号|编号|房间|密码|验证码|账号|考了?|得分|体重|身高|气温|温度|心率|血压|排名|名次|版本|步数|倒计时|还有|跑了?)\s*(?:是|为|:|：)?\s*[A-Za-z]*\s*$/
const SPEND_BEFORE = /(?:花了?|花费|付了?|赚了?|共|合计|总计|收到|收入|支出|消费|到账|充了?|充值|交了?|(?:给|转|还|发|借)(?:了|给)?我?|退了?|卖了?|中了|红包|人均|工资|奖金|生活费|价格|价钱|只要|垫付|提现|存了?|取了?|还了?)\s*$/
/** 余额不是一笔收支，放进确认卡让用户决定。 */
const BALANCE_BEFORE = /(?:还剩|剩下?|余额(?:是|还有)?)\s*$/
const DISCOUNT_BEFORE = /(?:满|减|立减|优惠了?|便宜了?|省了?)\s*$/
const END = /^\s*(?:$|[，,、。；;！!？?）)…~/]|(?:整|左右|吧|啊|了|呢)\s*$|(?:和|跟|与|然后|再|又|还有|另外|以及|加上)|(?:用|刷)?(?:微信|支付宝|银行卡|现金|花呗|信用卡))/
const IDLE = /^(?:旦|宵|素|气|年|件|神|老|首|月)/

/** 日期、时刻、星期里的数字整段跳过。 */
const CLOCK = [
  /\d{2,4}\s*年/g,
  /\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/g,
  /\d{1,2}[:：]\d{2}/g,
  new RegExp(`(?:\\d{1,2}|[${CN}]{1,3})月(?:(?:\\d{1,2}|[${CN}]{1,3})[日号])?(?:\\s*[到至~-]\\s*(?:\\d{1,2}月)?\\d{1,2}[日号])?`, 'g'),
  new RegExp(`(?:\\d{1,2}|[${CN}]{1,3})点(?!外卖|餐|单|[${CN}]+\\s*[元块万千])(?:半|钟|整|[一三]刻|(?:\\d{1,2}|[${CN}]{1,3})分?(?![\\d.元块毛]))?`, 'g'),
  /(?:周|星期|礼拜)[一二三四五六日天1-7]/g
]

const NUMBER = new RegExp(`\\d+(?:\\.\\d+)?|[${CN}]+点[${CD}]+(?=\\s*[元块万千kK])|[${CN}]+`, 'g')

function readTail(after: string, scale: number): { cents: number; length: number } {
  const cut = (match: RegExpMatchArray | null) => match ? { digit: parseChineseNumber(match[1]) ?? 0, match } : null
  const mao = cut(after.match(new RegExp(`^\\s*(\\d|[${CD}])\\s*[毛角](?:(\\d|[${CD}])分?)?`)))
  if (mao) return { cents: mao.digit * 10 + (mao.match[2] ? parseChineseNumber(mao.match[2]) ?? 0 : 0), length: mao.match[0].length }
  // 八块五、12块5、12块50；后面还跟着量词或单位时，它属于下一个词（五块一杯）
  const short = cut(after.match(new RegExp(`^(\\d{1,2}|[${CD}])(?![\\d.${CN}元块毛角])`)))
  if (!short || COUNTER.test(after.slice(short.match[0].length)) || scale !== 1) return { cents: 0, length: 0 }
  return { cents: short.digit * (short.match[1].length === 2 ? 1 : 10), length: short.match[0].length }
}

export function findAmounts(text: string): AmountHit[] {
  const blocked = CLOCK.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => [match.index, match.index + match[0].length]))
  const hits: AmountHit[] = []
  let cursor = 0
  for (const match of text.matchAll(NUMBER)) {
    const start = match.index
    if (start < cursor) continue
    let end = start + match[0].length
    if (blocked.some(([from, to]) => start < to && end > from)) continue
    const before = text.slice(0, start)
    const arabic = /^\d/.test(match[0])
    let value = parseChineseNumber(match[0])
    if (value === null) continue

    const scaled = arabic ? text.slice(end).match(/^\s*(万|千(?![米克瓦])|百|[kKwW](?![a-zA-Z]))/) : null
    if (scaled) { value *= { 万: 10000, w: 10000, 千: 1000, k: 1000, 百: 100 }[scaled[1].toLowerCase()] ?? 1; end += scaled[0].length }
    const about = text.slice(end).match(/^\s*(?:多(?![喝吃睡点])|(?:来|几|余)(?=\s*(?:元|块|$|[，,、。])))/)
    if (about) end += about[0].length
    const after = text.slice(end)
    const push = (kind: AmountHit['kind'], cents: number, from = start, to = end) => {
      cursor = to
      if (cents > 0) hits.push({ start: from, end: to, cents, kind: kind !== 'unsure' && (about || /[几好]$/.test(before) || BALANCE_BEFORE.test(before)) ? 'unsure' : kind, discount: DISCOUNT_BEFORE.test(before) || undefined })
    }

    const prefix = before.match(/(?:¥|RMB|人民币)\s*$/i)
    if (prefix) { const unit = after.match(/^\s*(?:元|块钱?)/); push('unit', toCents(value), start - prefix[0].length, end + (unit?.[0].length ?? 0)); continue }
    const yuan = after.match(/^\s*(元|圆|块钱|块|RMB|人民币)/i)
    if (yuan) {
      const rest = after.slice(yuan[0].length)
      // 「一块」多半是一起：一块去吃饭、一块蛋糕；后面没有别的字才当 1 元
      const together = yuan[1] === '块' && match[0] === '一' && new RegExp(`^(?![${CD}])[\\u4e00-\\u9fff]`).test(rest)
      if (together || yuan[1] === '块' && PIECE.test(rest) || yuan[1] === '元' && IDLE.test(rest)) continue
      const tail = yuan[1] === '块钱' ? { cents: 0, length: 0 } : readTail(rest, about ? 0 : 1)
      push('unit', toCents(value) + tail.cents, start, end + yuan[0].length + tail.length)
      continue
    }
    const mao = after.match(new RegExp(`^\\s*[毛角](?![衣巾病孩笔毯线豆度形落色])(?:(\\d|[${CD}])分?)?`))
    if (mao) { push('unit', toCents(value / 10) + (mao[1] ? parseChineseNumber(mao[1]) ?? 0 : 0), start, end + mao[0].length); continue }

    // 到这里都没有货币单位
    if (COUNTER.test(after) || /^\s*(?:[a-zA-Z%℃°]|[:：]\d|[-~到至]\s*\d)/.test(after)) continue
    if (scaled && (/跑(?:了|步)?\s*$/.test(before) || /^\s*(?:屏|视频|电视|显示器)/.test(after))) continue
    if (LABEL_BEFORE.test(before) || /[\d][.:：/-]$/.test(before) || /月\s*$/.test(before) && value <= 31) continue
    const letters = before.match(/([A-Za-z]+)(\s?)$/)
    if (letters && !/^(?:AA|KFC|KTV)$/i.test(letters[1]) && !letters[2]) continue
    if (arabic && match[0].length >= 8) continue
    const triggered = SPEND_BEFORE.test(before)
    const ended = END.test(after) || /^\s+[^\d，,。]{1,8}\d/.test(after)
    if (!arabic) {
      // 中文数字容易是成语或序数，至少要像「三十」「一百二」这样带十百千万
      if (!/[十百千万]/.test(match[0]) || /^[百千万]/.test(match[0]) || match[0].length < 2 || /[之初]$/.test(before)) continue
      if (!triggered && !ended && match[0].startsWith('十')) continue
    }
    // 片名后可能是续集编号，科目后可能是成绩。
    const sequel = !match[0].includes('.') && value <= 12 && /(?:[看读][了完过]|追[了完到])\s*[^，,。；;\s][^，,。；;]*$/.test(before)
    const score = value <= 150 && /(?:高数|线代|大学物理|语文|数学|英语|物理|化学|生物|历史|政治|地理|成绩)\s*[:：]?\s*$/.test(before)
      && !/买|交|报|补|花|充|付|消费|开销/.test(before)
    push((triggered || ended && !sequel && !score) && !letters?.[2] ? 'bare' : 'unsure', toCents(value))
  }
  return hits
}
