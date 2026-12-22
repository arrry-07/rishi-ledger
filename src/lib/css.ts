import type { CSSProperties } from 'react'

/** 把 CSS 变量写进 style；React 的类型不认自定义属性。 */
export const cssVars = (vars: Record<string, string | number>) => vars as CSSProperties
