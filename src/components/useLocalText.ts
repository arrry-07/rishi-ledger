import { useEffect, useState } from 'react'

/** 输入框里的文字：打字时自己管，外面的值变了就跟着变。 */
export function useLocalText(value: string) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return [text, setText] as const
}
