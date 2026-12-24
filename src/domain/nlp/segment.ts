import { accountPattern, findAccounts } from './accounts'
import { findAmounts, type AmountHit } from './amount'
import { withoutNegated } from './mood'

/** 一笔账：text 是属于它的原话，note 是去掉金额和付款方式后的备注。 */
export interface MoneyPart { kind: 'money'; text: string; note: string; cents: number; account?: string; worthy: boolean; check?: string }
/** 一条记事：after 指向同一句里紧挨在前面的那笔账。 */
export interface NotePart { kind: 'note'; text: string; after?: MoneyPart }
export type Part = MoneyPart | NotePart

const JOINER = /^(?:[\s，,、]|和(?!朋友|同学|室友|家人|他|她|我)|跟(?!朋友|同学|室友|家人|他|她|我)|然后|接着|还有|另外|以及|加上|再|又)+/
const LEAD = /^(?:[\s，,、]|今天|刚刚|刚才|早上|上午|中午|下午(?!茶)|晚上|傍晚|凌晨|(?:\d{1,2}|[一二两三四五六七八九十]{1,3})点(?:半|钟|\d{1,2}分?)?|我(?!们)|花了|花费|花(?=买)|支出|消费|买了|支付(?!宝)|付了|付款|收到|收入|到账|记一笔|记账|一共|总共|合计|共(?!享|同)|人均|每人|的|钱)+/
const TRAIL = /(?:[\s，,、]|花了|花费|消费|支付|付了|付款|付|收入|收到|买了|只要|人均|每人|一共|总共|合计|共|整|左右|的|钱|用了?)+$/
const TOTAL = /^(?:一共|总共|合计|共|总计)/
const WORTH_ONLY = /^(?:很|真|超|挺|非常|特别|太)?(?:值得|值|划算)[了的啊！!]*$/
const FEELING = /开心|高兴|快乐|难过|伤心|累|烦|感动|满足|值得|难忘|好吃|难吃|聊|幸福|舒服/
/** 这些说法要理解意思才算得对，规则只负责提醒。 */
const HALF = /一半/
const SPLIT = /平摊|各\s*\d|每人/
const PRICE_MOD = /原价|满\d+减/
const SKIP_BUY = /没买|没舍得|忍住/
const BARE_SPLIT = /^(?:[\s了的只就也都]|(?:[一二两三四五六七八九十\d]+个?人)?(?:平摊|均摊)|每人|各|[出付分摊]|一半)*$/
const BUYING = /买|吃|喝|点了|下单/

export const CHECK_UNSURE = '这个数字不确定是不是金额'
const CHECK_TRICKY = '这句话要自己算一下实付多少'
const CHECK_DISCOUNT = '只看到优惠，没看到实付金额'

const isWorthy = (text: string) => /值得|高光|难忘|开心|朋友(?!圈)|家人/.test(withoutNegated(text))

function payment(accounts?: string[]) {
  const name = accountPattern(accounts)
  const phrase = `(?:(?:用|刷|走|通过|拿)(?:的)?${name}(?:里的?钱)?(?:支付|付款|付|扫码|结账|买单)?|${name}(?:支付|付款|付|扫码|结账|买单)|付${name})(?:的|了)?`
  return {
    anywhere: new RegExp(phrase, 'g'),
    edge: new RegExp(`^\\s*${name}(?!转|提现|到账|收|充|还)|${name}\\s*$`, 'g'),
    only: new RegExp(`^(?:都|全部?|均|也)?是?(?:${phrase}|${name})(?:的|了)*$`),
    after: new RegExp(`^\\s*(?:整|左右)?\\s*(?:${phrase})?`)
  }
}

function tidy(text: string, pay: ReturnType<typeof payment>): string {
  return text.replace(/满\d*减\d*/, '').replace(pay.anywhere, '').replace(pay.edge, '').replace(LEAD, '').replace(TRAIL, '').replace(/[，,]{2,}/g, '，').replace(/\s+/g, ' ').trim()
}

/** 有确定的金额时，拿不准的和优惠数字都让位。 */
function pick(text: string): AmountHit[] {
  const hits = findAmounts(text)
  const real = hits.filter((hit) => !hit.discount)
  if (!real.some((hit) => hit.kind !== 'unsure')) return real.length ? real : hits.slice(0, 1)
  // 奶茶15包子8元：两个数字之间只隔着一样东西，前一个多半也是钱，留着让用户核对
  return real.filter((hit, index) => hit.kind !== 'unsure' || Boolean(real[index + 1] && /^(?![的花打买付])[\u4e00-\u9fff]{1,4}$/.test(text.slice(hit.end, real[index + 1].start))))
}

/** 一小段里有几个金额就切几份。先说事再说钱的切在金额后，先说钱再说事的切在金额前。 */
function cut(text: string, hits: AmountHit[], pay: ReturnType<typeof payment>): Array<{ text: string; hit: AmountHit }> {
  const moneyFirst = !tidy(text.slice(0, hits[0].start), pay)
  let from = 0
  return hits.map((hit, index) => {
    const next = hits[index + 1]
    let to = text.length
    if (next && moneyFirst) to = next.start - (text.slice(hit.end, next.start).match(/(?:又|再|然后|和)?(?:花了|付了|用了)?\s*$/)?.[0].length ?? 0)
    else if (next) to = hit.end + (text.slice(hit.end, next.start).match(pay.after)?.[0].length ?? 0)
    const raw = text.slice(from, to)
    const skip = index ? raw.match(JOINER)?.[0].length ?? 0 : 0
    const part = { text: raw.slice(skip), hit: { ...hit, start: hit.start - from - skip, end: hit.end - from - skip } }
    from = to
    return part
  })
}

/** 顿号前面没有金额时，它只是在列举（苹果、香蕉 20 元），要和后面合起来。 */
function pieces(sentence: string): string[] {
  const out: string[] = []
  let held = ''
  for (const token of sentence.split(/([，,、])/)) {
    if (/^[，,]$/.test(token)) { if (held.trim()) out.push(held.trim()); held = '' }
    else if (token === '、') { if (findAmounts(held).length) { out.push(held.trim()); held = '' } else if (held.trim()) held += token }
    else held += token
  }
  if (held.trim()) out.push(held.trim().replace(/、$/, ''))
  return out
}

/** 把整段话拆成一笔笔账和一条条记事。入参要先经过 normalizeText。 */
export function splitParts(text: string, accounts?: string[]): Part[] {
  const pay = payment(accounts)
  const parts: Part[] = []
  for (const sentence of text.split(/[。；;！!？?\n]+/)) {
    const bills: MoneyPart[] = []
    let notes: string[] = []
    let pending: string | undefined
    const flush = () => {
      const joined = notes.join('，')
      notes = []
      if (joined.length < 2) return
      const last = bills.at(-1)
      if (last && isWorthy(joined)) last.worthy = true
      if (last && WORTH_ONLY.test(joined)) return
      parts.push({ kind: 'note', text: joined, after: last && (last.worthy || FEELING.test(joined)) ? last : undefined })
    }
    const list = pieces(sentence)
    const pieceBills: MoneyPart[][] = list.map(() => [])
    list.forEach((piece, index) => {
      let hits = pick(piece)
      const next = list[index + 1]
      if (hits.length && next && hits.every((hit) => hit.kind !== 'unit')) {
        // 看了复联 4，花了 45 元：后一段只有钱没有事，前一段没单位的数字就不是钱
        const later = pick(next)
        if (later.length === 1 && later[0].kind === 'unit' && !TOTAL.test(next) && !tidy(next.slice(0, later[0].start) + next.slice(later[0].end), pay)) hits = []
      }
      if (!hits.length) {
        if (pay.only.test(piece)) {
          const account = findAccounts(piece, accounts)[0]?.name
          if (!bills.length) pending = account
          else for (const bill of bills) {
            if (bill.account) continue
            bill.account = account
            if (bills.length > 1 && !/^(?:都|全|均)/.test(piece)) bill.check ??= '请核对这几笔是否用了同一付款方式'
          }
          return
        }
        const words = tidy(piece, pay)
        if (!words) return
        const last = bills.at(-1)
        // 花了 26 元，午餐：先说钱后说事
        if (last && !last.note && !notes.length && parts.at(-1) === last && !FEELING.test(piece)) { last.note = words; last.text += `，${piece}` } else notes.push(piece)
        return
      }
      if (hits.length === 1 && TOTAL.test(piece) && bills.length && bills.reduce((sum, bill) => sum + bill.cents, 0) === hits[0].cents) return
      const segments = cut(piece, hits, pay)
      segments.forEach((segment, order) => {
        const { hit } = segment
        let { text: body } = segment
        let rest = body.slice(hit.end)
        // 午餐 26 元 下午去图书馆：空格后面是另一件事
        const aside = order === segments.length - 1 && hit.kind === 'unit' && tidy(body.slice(0, hit.start), pay) ? rest.match(/^\s+(\S.{2,})$/)?.[1] : undefined
        const apart = aside && !pay.only.test(aside.trim()) ? aside.trim() : undefined
        if (apart) { rest = ''; body = body.slice(0, hit.end) }
        let note = tidy(body.slice(0, hit.start) + rest, pay)
        // 衣服退了，到账 129 元：这一段只有钱，前一段才是事由
        const reason = (!note || note === '退款') && notes.length && !FEELING.test(notes.at(-1) ?? '') ? notes.pop() : undefined
        if (reason) { note = tidy(reason, pay); body = `${reason}，${body}` }
        flush()
        const bill: MoneyPart = {
          kind: 'money', text: body, note, cents: hit.discount ? 0 : hit.cents, account: findAccounts(body, accounts)[0]?.name ?? pending, worthy: isWorthy(body),
          check: hit.discount ? CHECK_DISCOUNT : hit.kind === 'unsure' ? CHECK_UNSURE : undefined
        }
        if (hit.discount && !BUYING.test(sentence)) { notes.push(body); return }
        pending = undefined
        bills.push(bill)
        pieceBills[index].push(bill)
        parts.push(bill)
        if (apart) notes.push(apart)
      })
    })
    const markCheck = (targets: MoneyPart[]) => {
      for (const bill of targets) bill.check ??= CHECK_TRICKY
    }
    list.forEach((piece, index) => {
      const own = pieceBills[index]
      if (!HALF.test(piece) && !SKIP_BUY.test(piece) && !SPLIT.test(piece) && !PRICE_MOD.test(piece)) return
      const prev = pieceBills.slice(0, index).flat()
      const next = pieceBills.slice(index + 1).flat()
      const neighbor = prev.at(-1) ?? next[0]
      if (HALF.test(piece) || SKIP_BUY.test(piece)) {
        if (own.length) {
          markCheck(own)
          if (HALF.test(piece) && own.length === 1 && BARE_SPLIT.test(own[0].note) && neighbor) markCheck([neighbor])
        } else if (neighbor) markCheck([neighbor])
      }
      if (SPLIT.test(piece)) {
        if (own.length) {
          markCheck(own)
          if (own.length === 1 && BARE_SPLIT.test(own[0].note) && neighbor) markCheck([neighbor])
        } else markCheck(prev.length ? prev : next)
      }
      if (PRICE_MOD.test(piece)) markCheck([...(pieceBills[index - 1] ?? []), ...own, ...(pieceBills[index + 1] ?? [])])
    })
    flush()
  }
  return parts
}
