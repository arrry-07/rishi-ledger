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
  ['餐饮', /餐|饭|下午茶|吃|喝|菜|面包|面条|拉面|泡面|炒面|米线|粉丝|螺蛳粉|水果|苹果|香蕉|西瓜|牛奶|酸奶|豆浆|包子|饺子|零食|奶茶|咖啡|火锅|烧烤|烤肉|砂锅|外卖|蛋糕|饼|饮料|矿泉水|食堂|夜宵|宵夜|早点(?!睡|起|回|休)|炸鸡|汉堡|麦当劳|肯德基|kfc|瑞幸|星巴克|蜜雪|粥|寿司|小吃|零嘴|伙食/i],
  ['学习成长', /书|课|学费|文具|铅笔|中性笔|钢笔|笔芯|笔记|本子|打印|复印|考试|报名费|教材|资料|四六级|培训|学习|论文/],
  ['日用数码', /超市|淘宝|京东|拼多多|快递|购物/]
]
const INCOME: Array<[category: string, words: RegExp]> = [
  ['生活费', /生活费/], ['奖学金', /奖学金/], ['报销', /报销/], ['退款', /退款|退了|退回/], ['红包', /红包|压岁钱/], ['工资', /工资|薪|兼职|家教|实习/]
]
const INCOME_NAMES = [...INCOME.map(([name]) => name), '其他收入']

export const CATEGORY_NAMES = [...new Set(EXPENSE.map(([name]) => name)), ...INCOME_NAMES]

export function categoryNames(context: NLPContext, history = false, flow?: 'income' | 'expense'): string[] {
  return context.categoryRows?.filter(row => (history || !row.deletedAt) && (!flow || flow === row.flow))
    .map(row => row.name.trim()) ?? context.categories ?? CATEGORY_NAMES
}

export function customCategory(text: string, flow: 'income' | 'expense', context: NLPContext, history = false) {
  const custom = context.categoryRows
    ?.filter(row => (history || !row.deletedAt) && !Object.hasOwn(CATEGORY_LOOKS, row.id) && row.name.trim() && text.includes(row.name.trim()))
    .sort((a, b) => b.name.trim().length - a.name.trim().length || Number(b.flow === flow) - Number(a.flow === flow))[0]
  return custom && { flow: custom.flow, name: custom.name.trim() }
}

/** 用户自己的分类名出现在话里就直接用；否则查关键词，账本里没有的分类落到「其他」。 */
export function matchCategory(text: string, type: 'income' | 'expense', names?: string[]): string | undefined {
  const known = names ?? CATEGORY_NAMES
  const own = known.find((name) => !['其他', '其他收入', '内部转账'].includes(name) && INCOME_NAMES.includes(name) === (type === 'income') && text.includes(name))
  if (own) return own
  const found = (type === 'income' ? INCOME : EXPENSE).find(([, words]) => words.test(text))?.[0]
  return found && known.includes(found) ? found : undefined
}
