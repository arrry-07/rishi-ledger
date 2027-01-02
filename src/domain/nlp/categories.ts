import { CATEGORY_LOOKS } from '../../lib/categoryLook'
import type { NLPContext } from './types'

/** 支出分类的关键词。从上往下先中先得，窄的、容易撞词的放前面（吃药不是餐饮，书包不是学习）。 */
const EXPENSE: Array<[category: string, words: RegExp]> = [
  ['其他', /药|医院|看病|挂号|体检|理发|剪头|年费|手续费/],
  ['居住', /房租|水电|电费|水费|燃气|话费|流量|校园网|宽带|网费|宿舍费|物业/],
  ['社交聚餐', /聚餐|聚会|团建|生日|礼物|送了?(?:他|她)|份子|随礼|红包|请.{0,6}(?:吃|喝|饭|奶茶|咖啡)|(?:朋友(?!圈)|同学|室友|社团|同事|家人).*(?:吃|喝|饭|火锅|烧烤|烤肉|砂锅|奶茶|咖啡)/],
  ['交通出行', /打车|拼车|滴滴|出租车|网约车|顺风车|地铁|公交|火车|高铁|动车|机票|飞机|单车|车票|船票|车费|路费|停车|加油站|油费|交通/],
  ['娱乐', /电影|游戏|演唱会|音乐节|ktv|唱歌|唱k|门票|会员|桌游|剧本杀|健身|游泳|景区|旅游|娱乐/i],
  ['日用数码', /书包|书架|书桌|台灯|手机|耳机|电脑|键盘|鼠标|充电|数据线|平板|iphone|ipad|数码|洗衣|洗发|沐浴|牙膏|牙刷|纸巾|卫生纸|毛巾|日用|衣服|裤子|鞋|袜|外套|雨伞|护肤|口红/i],
  ['餐饮', /餐|饭|下午茶|吃|喝|菜|面包|面条|拉面|泡面|炒面|米线|粉丝|螺蛳粉|水果|苹果|香蕉|西瓜|草莓|葡萄|橘子|橙子|樱桃|芒果|蓝莓|牛奶|酸奶|豆浆|包子|饺子|零食|奶茶|咖啡|火锅|烧烤|烤肉|砂锅|外卖|蛋糕|饼|饮料|矿泉水|食堂|夜宵|宵夜|早点(?!睡|起|回|休)|炸鸡|汉堡|麦当劳|肯德基|kfc|瑞幸|星巴克|蜜雪|粥|寿司|小吃|零嘴|伙食/i],
  ['学习成长', /书|课|学费|文具|铅笔|中性笔|钢笔|笔芯|笔记|本子|打印|复印|考试|报名费|教材|资料|四六级|培训|学习|论文/],
  ['日用数码', /超市|淘宝|京东|拼多多|快递|购物/]
]
const INCOME: Array<[category: string, words: RegExp]> = [
  ['生活费', /生活费/], ['奖学金', /奖学金/], ['报销', /报销/], ['退款', /退款|退了|退回|退还|退我|退给我|退掉|退货|退押金|退钱|退费/], ['红包', /红包|压岁钱/], ['工资', /工资|薪|兼职|家教|实习/]
]
const INCOME_NAMES = [...INCOME.map(([name]) => name), '其他收入']

export const CATEGORY_NAMES = [...new Set(EXPENSE.map(([name]) => name)), ...INCOME_NAMES]

export function categoryNames(context: NLPContext, history = false): string[] {
  return context.categoryRows?.filter(row => history || !row.deletedAt)
    .map(row => row.name.trim()) ?? context.categories ?? CATEGORY_NAMES
}

const ACTION_CHARS = new Set('花买卖付收用赚交充还存取转借')

function mentions(text: string, name: string): boolean {
  if (name.length !== 1) return name.length > 0 && text.includes(name)
  if (ACTION_CHARS.has(name)) return false
  // 先把套话当分隔符，避免把「花了」拆成分类「花」。
  const words = text.replace(/花了|花费|花掉|付了|用了|一共|总共|合计|总计|多少|有?几笔|支出|收入|的|[零一二两三四五六七八九十百千万]+(?=[元块毛角])/g, ' ')
  return words.split(/[\s\p{P}\d¥￥元块毛角]+/u).includes(name)
}

export function customCategory(text: string, flow: 'income' | 'expense' | undefined, context: NLPContext, history = false) {
  const custom = context.categoryRows
    ?.filter(row => (history || !row.deletedAt) && (!flow || row.flow === flow) && !Object.hasOwn(CATEGORY_LOOKS, row.id) && mentions(text, row.name.trim()))
    .sort((a, b) => b.name.trim().length - a.name.trim().length)[0]
  if (!custom) return
  const name = custom.name.trim()
  const builtins = (context.categoryRows ?? []).filter(row => (history || !row.deletedAt) && row.flow === custom.flow && Object.hasOwn(CATEGORY_LOOKS, row.id))
  if (builtins.some(row => {
    const full = row.name.trim()
    return !['其他', '其他收入', '内部转账'].includes(full) && full.length > name.length && text.includes(full)
  })) return
  // 同一分类可能先命中「喝」再命中「星巴克」，比较时不能只看第一个词。
  for (const [category, pattern] of custom.flow === 'income' ? INCOME : EXPENSE) {
    if (!builtins.some(row => row.name.trim() === category)) continue
    for (const [word] of text.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))) {
      if (word.length > name.length) return
    }
  }
  return { flow: custom.flow, name }
}

export const CHECK_INCOME = '按分类推测为收入，请核对收支方向'

export function matchCategory(text: string, type: 'income' | 'expense', context: NLPContext, history = false): string | undefined {
  // 新调用的自定义分类已按方向和词界筛过，不能再按子串命中。
  const known = context.categoryRows
    ?.filter(row => (history || !row.deletedAt) && row.flow === type && Object.hasOwn(CATEGORY_LOOKS, row.id))
    .map(row => row.name.trim()) ?? context.categories ?? CATEGORY_NAMES
  const own = known.find((name) => !['其他', '其他收入', '内部转账'].includes(name) && INCOME_NAMES.includes(name) === (type === 'income') && text.includes(name))
  if (own) return own
  const found = (type === 'income' ? INCOME : EXPENSE).find(([, words]) => words.test(text))?.[0]
  return found && known.includes(found) ? found : undefined
}
