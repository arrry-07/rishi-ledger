import { hasLayer, layerHistoryPending } from '../components/ui'

/** 窄于这个宽度，设置先看目录再进详情。 */
export const NARROW = '(max-width: 1180px)'
const INDEX = '#settings'
const isDetail = (hash: string) => hash.startsWith(`${INDEX}/`)

/**
 * 每次新到一个设置详情，记下「它下面是不是目录」。
 * 窄屏上从别处直接跳进来时，在下面垫一层目录，系统返回键才会先回目录。
 * 弹层历史（ui.tsx 的 folioDepth）还在退栈时先等它结束；这里只改当前这一项，不碰它的深度。
 */
export function settleDetail(cameFrom?: string): void {
  const here = location.hash
  const run = () => {
    if (location.hash !== here || !isDetail(here)) return
    if (layerHistoryPending()) { requestAnimationFrame(run); return }
    if (hasLayer() || history.state?.fromIndex !== undefined) return
    if (cameFrom === INDEX) history.replaceState({ ...history.state, fromIndex: true }, '')
    else if (matchMedia(NARROW).matches) {
      const state = history.state
      history.replaceState(state, '', INDEX)
      history.pushState({ ...state, fromIndex: true }, '', here)
    } else history.replaceState({ ...history.state, fromIndex: false }, '')
  }
  run()
}

/** 详情左上角的「设置」：下面垫着目录就后退，没有就原地换成目录。 */
export function backToIndex(): void {
  if (history.state?.fromIndex) history.back()
  else location.replace(INDEX)
}
