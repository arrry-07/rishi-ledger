import { findAccounts } from './accounts'

/** 钱是往外走的，即使句子里有「红包」「工资」「报销」。 */
const CLEARLY_OUT = /垫付|年费|封皮|手续费|发.{0,3}红包|给(?!我|了我).{1,8}(?:红包|转|发)|借给(?!了?我)|还给(?!了?我)|转(?:账|钱)?给(?!了?我)/
const CLEARLY_IN = /给了?我(?!买|带|点|做|送|们)|(?:转|还|发)(?:账|钱)?(?:给|到)?了?我|到账|进账|退(?:款|了|回|还|押金|钱|费)|中了\s*\d|卖了|卖掉|卖出|赚|打(?:钱|款)?(?:过)?来(?!了?(?:电话|视频|语音))/
/** 自己卖东西收了钱。「外卖」「卖家」「卖菜的阿姨」收钱是别人收我的，不算。 */
const SOLD = /(?<!外)卖(?!家|方|场|[^，。]{0,6}的(?:人|阿姨|大妈|大爷|大叔|老板|收了))[^，。]{0,12}收了(?!我)/
const SPENDING = /花了|花费|付了|支付(?!宝)|买|交了|交(?:学费|房租)|支出|消费|充值|请客/
const USUALLY_IN = /工资|奖学金|奖金|报销|红包|稿费|兼职|家教|生活费|收益|利息|压岁钱|补贴|中奖/

export function inferFlow(text: string, categoryFlow?: 'income' | 'expense'): 'income' | 'expense' {
  if (CLEARLY_OUT.test(text)) return 'expense'
  if (/花了|付了/.test(text)) return 'expense'
  if (CLEARLY_IN.test(text) || SOLD.test(text)) return 'income'
  if (SPENDING.test(text)) return 'expense'
  if (/收入|收到/.test(text)) return 'income'
  if (categoryFlow) {
    if (/[花付]\s*[¥\d零一二两三四五六七八九十百千万]/.test(text)) return 'expense'
    return categoryFlow
  }
  return USUALLY_IN.test(text) ? 'income' : 'expense'
}

const MOVE = /转|提现|存|取|充|划|还/
const REPAY = /(?:信用卡|花呗).*还|还.*(?:信用卡|花呗)/
const PERSON = /[妈爸爷奶姐哥弟妹]|同学|朋友|室友|同事|老师|公司|老板|[他她]/

/** 只有钱在自己的两个账户之间挪才算内部转账，不计入收支。方向看「从 / 到」，没有就按先后。 */
export function readTransfer(text: string, accounts: string[] = ['微信', '支付宝', '银行卡', '现金']): { from: string; to: string; sure: boolean } | undefined {
  if (/给了?我|转(?:账|钱)?了?我/.test(text) || PERSON.test(text) && /到我/.test(text)) return undefined
  const mentioned = findAccounts(text, accounts)
  const names = [...new Set(mentioned.map((item) => item.name))]
  const other = (name: string) => ['银行卡', '微信', '支付宝', '现金'].find((item) => item !== name && accounts.includes(item)) ?? accounts.find((item) => item !== name)
  const build = (from: string | undefined, to: string | undefined, sure: boolean) => from && to && from !== to ? { from, to, sure } : undefined
  if (REPAY.test(text)) {
    // 花呗、信用卡不是单独的账户，钱还到它所属的账户里
    const credit = mentioned.find((item) => /信用卡|花呗/.test(item.word))?.name
    const from = names.find((name) => name !== credit)
    return credit ? build(from ?? other(credit), credit, Boolean(from)) : undefined
  }
  if (names.length >= 2 && MOVE.test(text)) {
    const target = mentioned.find((item) => /(?:到|进|入|给|往|至)\s*(?:我的?)?$/.test(text.slice(0, item.index)))
    const source = mentioned.find((item) => item.name !== target?.name && /(?:从|把|由|用)\s*(?:我的?)?$/.test(text.slice(0, item.index)))
    const from = source?.name ?? names.find((name) => name !== target?.name)
    return build(from, target?.name ?? names.find((name) => name !== from), true)
  }
  if (/提现/.test(text)) {
    const target = mentioned.find((item) => /(?:到|进|入)\s*(?:我的?)?$/.test(text.slice(0, item.index)))?.name
    const from = names.find((name) => name !== target) ?? ['微信', '支付宝'].find((name) => accounts.includes(name) && name !== target)
    return build(from, target ?? '银行卡', names.length > 0)
  }
  if (/取现|取.{0,4}现金|取钱/.test(text) && accounts.includes('现金')) return build(names.find((name) => name !== '现金') ?? other('现金'), '现金', true)
  // 转到余额宝、存进银行卡：只说了去处，来源要用户核对；工资转到银行卡是收入
  if (names.length === 1 && /[转存](?:到|入|进)/.test(text) && !USUALLY_IN.test(text)) return build(other(names[0]), names[0], false)
  return undefined
}
