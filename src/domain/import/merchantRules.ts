import type { NLPContext } from '../nlp/types'
import type { ImportCandidate } from './types'

type Rule = [words: RegExp, categories: string[]]

const expenseRules: Rule[] = [
  [/医院|药店|诊所|药房|挂号|体检|看病|医保|医疗|叮当快药|大参林|老百姓大药房/, ['医疗', '医疗健康', '医药', '健康', '其他']],
  [/房租|物业|水电|电费|燃气|自来水|水费|国家电网|南方电网|宿舍费|住房|链家|贝壳找房|宽带|校园网/, ['居住', '住房', '房租水电', '生活缴费']],
  [/话费|充流量|流量包|中国移动|中国联通|中国电信|手机充值|通信费/, ['通讯', '通信', '话费', '数码', '日用数码', '居住']],
  [/滴滴|网约车|打车|出租车|曹操出行|高德打车|哈啰|青桔|地铁|公交|铁路|高铁|动车|车票|机票|航空|航旅|中石油|中石化|加油|油费|停车|过路费|etc|12306/i, ['交通出行', '交通', '出行', '汽车']],
  [/红包|随礼|份子钱|送礼|转账给|转出给/, ['红包', '人情往来', '转账', '社交聚餐', '社交']],
  [/聚餐|聚会|团建|请客/, ['社交聚餐', '社交', '餐饮', '美食']],
  [/美团外卖|饿了么|京东外卖|外卖|餐饮|早餐|午[饭餐]|晚[饭餐]|食堂|餐厅|饭店|盒饭|面馆|小吃|快餐|咖啡|奶茶|瑞幸|星巴克|蜜雪|霸王茶姬|喜茶|奈雪|麦当劳|肯德基|海底捞|火锅|烧烤|烤肉|炸鸡|汉堡|包子|米粉|沙县|甜品|kfc|manner/i, ['餐饮', '美食', '吃喝', '饮食', '食品饮料']],
  [/电影院|影城|电影|猫眼|淘票票|游戏|网吧|steam|psn|爱奇艺|优酷|腾讯视频|哔哩哔哩|网易云音乐|qq音乐|订阅|会员|演唱会|桌游|剧本杀|密室|游乐园/i, ['娱乐', '休闲娱乐', '影音游戏', '订阅']],
  [/书店|书城|图书|教材|当当|微信读书|课程|学费|考[试证]|培训|学习|文具|打印|复印|慕课|网课/, ['学习成长', '学习', '教育', '书籍']],
  [/优衣库|衣服|服[饰装]|裤子|衬衫|外套|鞋[店袜子]|袜子|耐克|阿迪达斯|李宁|nike|adidas|uniqlo/i, ['服饰', '服装', '衣服', '穿搭', '日用数码']],
  [/数码|耳机|电脑|键盘|鼠标|手机|充电[器宝]|平板|小米之家|华为商城|apple|iphone|ipad|京东自营/i, ['数码', '电子产品', '日用数码']],
  [/超市|商超|便利店|杂货|罗森|全家便利|沃尔玛|山姆|盒马|永辉|便利蜂|美宜佳|七鲜|屈臣氏|日用|牙膏|纸巾|洗衣|洗发|沐浴|美团闪购|美团买菜|小象超市|叮咚买菜|多多买菜|淘宝|天猫|京东商城|拼多多|7[ -]?eleven/i, ['日用百货', '商超', '日用', '购物', '日用数码']]
]

const incomeRules: Rule[] = [
  [/退款|退回|退货|冲正|取消订单返还|refund/i, ['退款', '退款返现', '退货退款', '其他收入']],
  [/奖学金|助学金|助学补助/, ['奖学金', '助学金', '补贴', '其他收入']],
  [/工资|薪资|薪酬|代发薪|发薪|奖金|劳务|兼职|家教|实习/, ['工资', '薪资', '工资奖金', '薪酬', '工作收入']],
  [/红包|压岁钱|随礼/, ['红包', '礼金', '人情往来', '其他收入']],
  [/生活费|家里给/, ['生活费', '家庭支持', '其他收入']],
  [/报销|垫付返还/, ['报销', '其他收入']],
  [/利息|结息|分红|理财收益/, ['利息', '投资收益', '理财收益', '其他收入']],
  [/转账|转入|收款/, ['转账', '转账收入', '其他收入']]
]

const fallbackNames = new Set(['', '其他', '其他收入'])
const genericNames = new Set([...fallbackNames, '内部转账', '收入', '支出'])
const expenseAliases: [RegExp, string][] = [
  [/^(生活日用|购物|穿搭美容|生活服务)$/, '日用数码'],
  [/^(交通|爱车|酒店旅行)$/, '交通出行'],
  [/^(休闲玩乐|运动)$/, '娱乐'],
  [/^人情社交$/, '社交聚餐']
]

/** 在审核创建前补齐通用分类。审核中的 categoryId 由用户编辑流程维护。 */
export function classifyMerchantLocally(candidate: ImportCandidate, context?: NLPContext): ImportCandidate {
  if (!context) return candidate
  const { type } = candidate
  const available = context.categoryRows?.filter(row => {
    const transfer = row.id === 'cat-transfer' || row.name === '内部转账'
    return !row.deletedAt && (type === 'transfer' ? transfer : !transfer && row.flow === type)
  }).map(row => row.name.trim()) ?? context.categories ?? []
  const names = new Set(available)
  if (!fallbackNames.has(candidate.category) && names.has(candidate.category)) return candidate
  if (type === 'transfer') return names.has('内部转账') ? { ...candidate, category: '内部转账' } : candidate
  const description = [candidate.category, candidate.counterparty, candidate.note].join(' ').normalize('NFKC').toLowerCase()
  const explicit = [...names].filter(name => name.length >= 2 && !genericNames.has(name) && description.includes(name.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0]
  const rules = type === 'income' ? incomeRules : expenseRules
  const rule = rules.find(([words]) => words.test(description))
  const alias = type === 'expense' ? expenseAliases.find(([pattern, name]) => pattern.test(candidate.category) && names.has(name)) : undefined
  const category = explicit ?? alias?.[1] ?? rule?.[1].find(name => names.has(name))
  return category && category !== candidate.category ? { ...candidate, category } : candidate
}
