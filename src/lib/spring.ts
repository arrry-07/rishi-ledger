export const SPRINGS = {
  interactive: { mass: 1, stiffness: 380, damping: 33.5 },
  snappy: { mass: 1, stiffness: 520, damping: 37.4 },
  slow: { mass: 1, stiffness: 260, damping: 29 },
  press: { mass: 1, stiffness: 620, damping: 42 },
  pop: { mass: 1, stiffness: 500, damping: 28 },
  critical: { mass: 1, stiffness: 420, damping: 41 }
} as const

export type SpringPreset = keyof typeof SPRINGS

// 解析解按实际经过的秒数采样，速度单位为「值/秒」，掉帧也不累积积分误差。
function trajectory(preset: SpringPreset, from: number, to: number, velocity: number) {
  if (![from, to, velocity].every(Number.isFinite)) throw new RangeError('Spring inputs must be finite')
  const { mass, stiffness, damping } = SPRINGS[preset]
  const decay = damping / (2 * mass)
  const delta = stiffness / mass - decay ** 2
  const frequency = Math.sqrt(Math.abs(delta))
  const x = from - to
  const b = velocity + decay * x

  return (seconds: number) => {
    let cos, sin
    if (delta > 0) {
      const envelope = Math.exp(-decay * seconds)
      cos = envelope * Math.cos(frequency * seconds)
      sin = envelope * Math.sin(frequency * seconds) / frequency
    } else {
      // critical 取整后两根为 -20、-21，分开求指数避免后台长暂停时 cosh 溢出。
      const slow = Math.exp((-decay + frequency) * seconds)
      const fast = Math.exp((-decay - frequency) * seconds)
      cos = (slow + fast) / 2
      sin = (slow - fast) / (2 * frequency)
    }
    const offset = x * cos + b * sin
    const speed = b * cos - delta * x * sin - decay * offset
    const done = Math.abs(offset) < 1e-3 && Math.abs(speed) < 1e-3
    return done ? { value: to, velocity: 0, done } : { value: to + offset, velocity: speed, done }
  }
}

/** 60Hz 等间隔，duration 为毫秒。可直接用 element.animate({ opacity: values }, duration)。 */
export function sampleSpringKeyframes(
  preset: SpringPreset = 'interactive',
  { from = 0, to = 1, velocity = 0 } = {}
): { values: number[]; duration: number } {
  const sample = trajectory(preset, from, to, velocity)
  const values: number[] = []
  for (let frame = 0; frame <= 60 * 5; frame++) {
    const point = sample(frame / 60)
    values.push(point.value)
    if (point.done) return { values, duration: frame * 1000 / 60 }
  }
  throw new RangeError('Spring did not settle within 5 seconds')
}

export class SpringDriver {
  private frame: number | null = null
  private speed = 0

  constructor(
    private position: number,
    private readonly onUpdate: (value: number, velocity: number) => void,
    private readonly onStop?: (finished: boolean) => void
  ) {}

  get value() { return this.position }
  get velocity() { return this.speed }

  /** 运行中改目标时从上一个显示帧接续；传入手势速度可覆盖惯性。 */
  start(to: number, preset: SpringPreset = 'interactive', velocity = this.speed): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.speed = velocity
    const sample = trajectory(preset, this.position, to, velocity)
    const start = performance.now()
    const tick = (time: number) => {
      const point = sample(Math.max(0, time - start) / 1000)
      this.position = point.value
      this.speed = point.velocity
      this.frame = point.done ? null : requestAnimationFrame(tick)
      this.onUpdate(point.value, point.velocity)
      if (point.done) this.onStop?.(true)
    }
    this.frame = requestAnimationFrame(tick)
  }

  /** 改目标不会触发停止回调。手动停止回调 false，自然收敛回调 true。 */
  stop(): void {
    if (this.frame === null) return
    cancelAnimationFrame(this.frame)
    this.frame = null
    this.speed = 0
    this.onStop?.(false)
  }
}

const resistance = 0.42

export function applyRubberBand(rawDelta: number, threshold: number, maxDrag: number): number {
  const excess = Math.abs(rawDelta) - threshold
  if (excess <= 0) return rawDelta
  return Math.sign(rawDelta) * Math.min(maxDrag, threshold + excess * resistance)
}

/** 到达上限后无法恢复超出的距离，返回刚好到达上限的原始位移。 */
export function undoRubberBand(displayed: number, threshold: number, maxDrag: number): number {
  if (Math.abs(displayed) <= threshold) return displayed
  const excess = Math.min(Math.abs(displayed), maxDrag) - threshold
  return Math.sign(displayed) * (threshold + excess / resistance)
}

export function isEdgeBackGesture(clientX: number, viewportWidth: number, edgeWidth = 32): boolean {
  return clientX < edgeWidth || clientX > viewportWidth - edgeWidth
}
