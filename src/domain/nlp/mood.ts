const NEGATED = /(?:不|没有?|并不|算不上|谈不上)(?:太|很|怎么|那么|是很|算|是特别)?(?:开心|高兴|快乐|满足|舒服|顺利|值得|感动|难忘)/g

/** 去掉「不开心」「不值得」这类被否定的词，剩下的再去找正面词。 */
export const withoutNegated = (text: string) => text.replace(NEGATED, '')
export const isHighlight = (text: string) => /值得|高光|难忘|感动|开心/.test(withoutNegated(text))

/** 返回的词要能被 lib/ledger 的 moodFromWord 认出档位。 */
export function readMood(text: string): string | undefined {
  const plain = withoutNegated(text)
  if (/崩溃|糟糕|糟透|绝望/.test(plain)) return '很糟'
  if (text.replace(/(?:不|没有?).{0,2}(?:值得|难忘|感动)/g, '') !== plain || /难过|伤心|郁闷|沮丧|委屈|失落|低落|想哭/.test(plain)) return '低落'
  if (/开心|高兴|快乐|幸福|激动|兴奋/.test(plain)) return '开心'
  if (/充实|感动|满足|轻松|期待|温暖/.test(plain)) return plain.match(/充实|感动|满足|轻松|期待|温暖/)?.[0]
  if (/焦虑|烦(?!请)|生气|压力/.test(plain)) return '焦虑'
  if (/累|疲惫|困死|好困/.test(plain.replace(/积累|累计|累积/g, ''))) return '累'
  return /平静|安静/.test(plain) ? '平静' : undefined
}
