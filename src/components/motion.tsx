import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { sampleSpringKeyframes, type SpringPreset } from '../lib/spring'

/**
 * 全站共用动效，由 kit.tsx 一起导出。弹性交互走 spring.ts 采样关键帧，只动 transform、opacity、clip-path，
 * 展开收起动 grid 行高。规则见 docs/DESIGN_SPEC.md。
 */
const EASE = 'cubic-bezier(.2, .7, .2, 1)'
const IN = 220

const springCache = new Map<string, { values: number[]; duration: number }>()
function cachedSpring(preset: SpringPreset, from: number, to: number, velocity = 0) {
  const key = `${preset}:${from}:${to}:${velocity}`
  let hit = springCache.get(key)
  if (!hit) {
    hit = sampleSpringKeyframes(preset, { from, to, velocity })
    springCache.set(key, hit)
  }
  return hit
}
const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 和 App.tsx 里的全局快捷键是同一张表；在输入框里打字不算，Esc 关弹层照常淡出也不算。 */
function isShortcut(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey) return /^(k|enter)$/i.test(event.key)
  const field = (event.target as Element | null)?.closest?.('input, textarea, select')
  return !event.altKey && !field?.matches(':not([type=radio], [type=checkbox], [type=range])') && /^([1-6/?nst]|ArrowLeft|ArrowRight)$/i.test(event.key)
}
// 快捷键触发的变化不加动画：从按下起，到下一次点按或别的按键为止。样式里的动画由 base.css 的 data-hush 关掉
const root = document.documentElement
// data-pointer：最后一次操作是点按还是键盘，base.css 用它决定脚本挪过去的焦点画不画框；初始默认不画，直到发生键盘操作
root?.setAttribute?.('data-pointer', '')
window.addEventListener('keydown', (event) => {
  if (/^(Control|Shift|Alt|Meta)$/.test(event.key)) return
  root.toggleAttribute('data-hush', isShortcut(event))
  root.removeAttribute('data-pointer')
}, true)
window.addEventListener('pointerdown', () => { root.removeAttribute('data-hush'); root?.setAttribute?.('data-pointer', '') }, true)

/** 现在不该有动画：系统要求减弱，或者是快捷键触发的。 */
export const quiet = () => still() || root.hasAttribute('data-hush')

/** 播一段动画。同一个节点上同名的上一段先停掉，连点时直接打断，不排队。 */
export function play(node: Element | null | undefined, frames: Keyframe[], { name = 'play', duration = IN, delay = 0, easing = EASE }: { name?: string; duration?: number; delay?: number; easing?: string } = {}): Animation | undefined {
  if (!node || quiet()) return undefined
  for (const running of node.getAnimations()) if (running.id === name) running.cancel()
  return node.animate(frames, { id: name, duration, delay, easing, fill: 'backwards' })
}

/** 选中时轻弹一下：星标、心情。 */
export const pop = (node: Element | null | undefined) => {
  const { values, duration } = cachedSpring('pop', 1, 1, 6.8)
  const frames: Keyframe[] = values.map((scale, index) => ({
    transform: index === 0 || index === values.length - 1 ? 'none' : `scale(${scale.toFixed(4)})`
  }))
  return play(node, frames, { name: 'pop', duration, easing: 'linear' })
}

/** 换日期、换月时内容按方向轻移。只动 data-slip 标出来的部分，箭头留在原地，连点才点得准。 */
export function useSlip<T extends HTMLElement>(key: string): RefObject<T | null> {
  const ref = useRef<T>(null)
  const last = useRef(key)
  useLayoutEffect(() => {
    const from = last.current
    last.current = key
    if (from === key) return
    const by = key > from ? 18 : -18
    const { values, duration } = cachedSpring('snappy', 1, 0)
    const frames: Keyframe[] = values.map((progress, index) => ({
      transform: index === values.length - 1 ? 'none' : `translateX(${(by * progress).toFixed(2)}px)`,
      opacity: index === values.length - 1 ? 1 : Number(clamp01(1 - progress).toFixed(3))
    }))
    for (const node of ref.current?.querySelectorAll('[data-slip]') ?? []) play(node, frames, { name: 'slip', duration, easing: 'linear' })
  }, [key])
  return ref
}

interface Box { left: number; top: number; width: number; height: number }
/**
 * 选中块滑过去。选中的样子画在 [aria-pressed=true] 或 [aria-current] 的 ::before 上，
 * 位置始终由样式决定，这里只补从上一个滑过来的过程；连点时从半路接着走。
 */
export function useGlide<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null)
  const last = useRef<{ node: HTMLElement; run?: Animation; from?: Box; values?: number[] }>(undefined)
  useLayoutEffect(() => {
    const node = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current]')
    const before = last.current
    if (node === before?.node) return
    last.current = node ? { node } : undefined
    if (!node || !before?.node.isConnected || quiet()) return
    const to = node.getBoundingClientRect()
    const rest = before.node.getBoundingClientRect()
    if (!to.width || !rest.width) return
    // 上一段还没走完，就从它现在的弹簧采样位置出发
    const done = before.run?.playState === 'running' ? before.run.effect?.getComputedTiming().progress ?? 1 : 1
    const remain = before.values?.length
      ? before.values[Math.min(before.values.length - 1, Math.round(clamp01(done) * (before.values.length - 1)))]
      : 1 - done
    const at = (key: keyof Box) => rest[key] + remain * ((before.from?.[key] ?? 0))
    const from: Box = { left: at('left') - to.left, top: at('top') - to.top, width: at('width') - to.width, height: at('height') - to.height }
    const { values, duration } = cachedSpring('snappy', 1, 0)
    const frames: Keyframe[] = values.map((progress, index) => {
      if (index === values.length - 1) return { transform: 'none' }
      const scaleProgress = Math.max(0, progress)
      const sx = 1 + (from.width / to.width) * scaleProgress
      const sy = 1 + (from.height / to.height) * scaleProgress
      return {
        transform: `translate(${(from.left * progress).toFixed(2)}px, ${(from.top * progress).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      }
    })
    const run = node.animate(frames, { id: 'glide', duration, easing: 'linear', pseudoElement: '::before' })
    last.current = { node, run, from, values }
  })
  return ref
}

/** 图片现在的样子，画成同样大小的画布。 */
function snapshotOf(image: HTMLImageElement): HTMLCanvasElement {
  const { clientWidth, clientHeight } = image
  const canvas = Object.assign(document.createElement('canvas'), { className: image.className, width: clientWidth * devicePixelRatio, height: clientHeight * devicePixelRatio })
  canvas.style.cssText = `width: ${clientWidth}px; height: ${clientHeight}px`
  if (image.complete && image.naturalWidth) canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** 类名换掉的这些，页面上「有没有弹层、清单、提示条」的判断不会把影子算进去。 */
const RENAMED = ['scrim', 'drw', 'pal', 'lb', 'lock', 'toast', 'review']
/** 正在离开的节点的影子：不能点，去掉 id、名字和角色，读屏和查找都碰不到它。 */
function ghostOf(node: HTMLElement): HTMLElement {
  // 在空白文档里复制，图片不会重新加载；原图的临时地址马上就要释放，直接把现在的画面画下来
  const ghost = document.implementation.createHTMLDocument('').importNode(node, true)
  const copies = ghost.querySelectorAll('img')
  node.querySelectorAll('img').forEach((image, index) => copies[index].replaceWith(snapshotOf(image)))
  // 复制节点不带下拉框当前选中的那项，不补上会在淡出时跳回第一项
  const picks = ghost.querySelectorAll('select')
  node.querySelectorAll('select').forEach((pick, index) => { picks[index].selectedIndex = pick.selectedIndex })
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  for (const item of [ghost, ...ghost.querySelectorAll('*')]) {
    for (const name of RENAMED) if (item.classList.contains(name)) item.classList.replace(name, `${name}-out`)
    for (const name of ['id', 'for', 'role', 'aria-modal', 'aria-label', 'name']) item.removeAttribute(name)
  }
  return ghost
}

/** 撤掉一个影子；容器只有一个，里面空了一起撤。 */
function drop(ghost: Element) {
  const host = ghost.parentElement
  ghost.remove()
  if (!host?.childElementCount) host?.remove()
}

/** 弹层、提示条、锁屏的退场。一关就立刻卸载，历史和焦点按原来的时机处理；这里只留一份影子淡出去。 */
export function useExit(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    // 刚关又打开同一种弹层：上一张还没淡完的影子直接撤掉
    for (const old of document.querySelectorAll(`exit-shadow > .${node.classList[0]}-out`)) drop(old)
    return () => {
      // 本来就藏着的（弹层开着时的提示条）不用淡出
      if (quiet() || document.visibilityState === 'hidden' || getComputedStyle(node).display === 'none') return
      const ghost = ghostOf(node)
      // 开发模式会假卸载一次，节点还在页面上就不用放影子
      queueMicrotask(() => {
        if (node.isConnected) return
        const host = document.querySelector('exit-shadow') ?? document.body.appendChild(document.createElement('exit-shadow'))
        host.append(ghost)
        window.setTimeout(() => drop(ghost), 170)
      })
    }
  }, [ref])
}

interface List { ready: boolean; scope?: string; next?: string; leaving: number }
/** 一次去掉很多行（全部找回）时，只收起最上面这些，其余直接拿掉。 */
const LEAVING_MAX = 12
const ListContext = createContext<List | null>(null)

/**
 * 会增减行的列表，里面每一行用 Grow 包着：后来加的行撑开，去掉的行先淡出再收起。
 * 第一次出现时不动；scope（比如日期）变了算换了一页，也不动。stagger：第一次出现时前 6 行依次浮现。
 */
export function Rows({ scope, stagger, children, ...rest }: ComponentProps<'div'> & { scope?: string; stagger?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const list = useRef<List>({ ready: false, scope, leaving: 0 }).current
  list.next = scope
  useLayoutEffect(() => { list.scope = scope }, [list, scope])
  useLayoutEffect(() => {
    list.ready = true
    if (stagger) {
      const { values, duration } = cachedSpring('interactive', 1, 0)
      const frames: Keyframe[] = values.map((progress, index) => ({
        opacity: index === values.length - 1 ? 1 : Number(clamp01(1 - progress).toFixed(3)),
        transform: index === values.length - 1 ? 'none' : `translateY(${(6 * progress).toFixed(2)}px)`
      }))
      ;[...ref.current?.children ?? []].slice(0, 6).forEach((node, index) => play(node, frames, { name: 'stagger', duration, delay: index * 40, easing: 'linear' }))
    }
    return () => { list.ready = false }
  }, [list])
  return <ListContext value={list}><div ref={ref} {...rest}>{children}</div></ListContext>
}

/** Rows 里的一行。id 用来在撤销时认出还没收完的影子。 */
export function Grow({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const list = useContext(ListContext)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !list) return
    const live = () => list.ready && list.scope === list.next
    for (const item of node.parentElement?.children ?? []) if ((item as HTMLElement).dataset.leaving === id) item.remove()
    if (live()) {
      const { values, duration } = cachedSpring('critical', 0, 1)
      const frames: Keyframe[] = values.map((progress, index) => ({
        gridTemplateRows: index === values.length - 1 ? '1fr' : `${Math.max(0, progress).toFixed(4)}fr`,
        opacity: index === values.length - 1 ? 1 : Number(clamp01(progress).toFixed(3))
      }))
      const run = play(node, frames, { name: 'grow', duration, easing: 'linear' })
      if (run) { node.classList.add('moving'); run.onfinish = run.oncancel = () => { if (!node.getAnimations().some((item) => item.id === 'grow' && item.playState !== 'finished')) node.classList.remove('moving') } }
    }
    return () => {
      if (!live() || quiet() || document.visibilityState === 'hidden' || list.leaving >= LEAVING_MAX) return
      list.leaving++
      const ghost = ghostOf(node)
      ghost.dataset.leaving = id
      ghost.classList.add('moving')
      node.before(ghost)
      queueMicrotask(() => {
        list.leaving--
        // 整页一起走了，或者开发模式的假卸载：不用收
        if (node.isConnected || !ghost.isConnected) { ghost.remove(); return }
        const run = ghost.animate([{ gridTemplateRows: '1fr', opacity: 1 }, { opacity: 0, offset: .6 }, { gridTemplateRows: '0fr', opacity: 0 }], { duration: 160, easing: EASE, fill: 'forwards' })
        run.onfinish = run.oncancel = () => ghost.remove()
      })
    }
  }, [])
  return <div ref={ref} className="grow"><div>{children}</div></div>
}

let inked = false

/** 标题逐字落墨。只在打开应用时播一次，播完换回纯文字，之后切页和换日期不重播。from：排在第几个字后面。 */
export function Ink({ text, from = 0 }: { text: string; from?: number }) {
  const [playing, setPlaying] = useState(() => !quiet() && !inked)
  const first = useRef(text).current
  useEffect(() => { inked = true }, [])
  useEffect(() => { if (text !== first) setPlaying(false) }, [text, first])
  if (!playing || text !== first) return text
  const letters = [...text]
  return letters.map((letter, index) => <span key={index} className="ink" style={{ animationDelay: `${(from + index) * 40}ms` }} onAnimationEnd={index === letters.length - 1 ? () => setPlaying(false) : undefined}>{letter}</span>)
}
