interface BarcodeDetectorLike { detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>> }
interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike
  getSupportedFormats?: () => Promise<string[]>
}
type ReadFrame = (video: HTMLVideoElement) => string | undefined

const SCAN_INTERVAL_MS = 150
/** 送去 JS 解码的画面长边上限。分片二维码很密，再小就认不出了。 */
const MAX_FRAME_SIDE = 1280
const NATIVE_ERROR_LIMIT = 3
const PASTE_HINT = '也可以改为手动粘贴同步码或口令。'

async function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector
  if (!Detector) return null
  try {
    if (Detector.getSupportedFormats && !(await Detector.getSupportedFormats()).includes('qr_code')) return null
    return new Detector({ formats: ['qr_code'] })
  } catch {
    return null
  }
}

/** iOS Safari 等没有原生识别时用。解码库用到才下载。 */
async function jsReader(): Promise<ReadFrame> {
  const { default: decodeQR } = await import('qr/decode.js')
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('canvas 不可用')
  return (video) => {
    const scale = Math.min(1, MAX_FRAME_SIDE / Math.max(video.videoWidth, video.videoHeight))
    const width = Math.round(video.videoWidth * scale)
    const height = Math.round(video.videoHeight * scale)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    context.drawImage(video, 0, 0, width, height)
    const frame = context.getImageData(0, 0, width, height)
    try {
      return decodeQR(frame)
    } catch {
      return undefined // 这一帧没认出二维码时，库用抛异常表示
    }
  }
}

/** 逐帧识别，直到认出内容；被叫停时返回 undefined。 */
async function scan(video: HTMLVideoElement, isStopped: () => boolean): Promise<string | undefined> {
  let native = await nativeDetector()
  let read: ReadFrame | undefined
  let nativeErrors = 0
  while (!isStopped()) {
    // 视频还没出画面时跳过
    if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
      let value: string | undefined
      if (native) {
        try {
          value = (await native.detect(video))[0]?.rawValue
          nativeErrors = 0
        } catch {
          nativeErrors += 1
          if (nativeErrors >= NATIVE_ERROR_LIMIT) native = null
        }
      } else {
        read ??= await jsReader()
        if (isStopped()) break
        value = read(video)
      }
      if (isStopped()) break
      if (value) return value
    }
    await new Promise((resolve) => setTimeout(resolve, SCAN_INTERVAL_MS))
  }
  return undefined
}

function openErrorReason(error: unknown): string {
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return '没有相机权限，请在浏览器或系统设置里允许后重试。'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '没有找到可用的相机。'
  if (name === 'NotReadableError' || name === 'AbortError') return '相机打不开，可能正被别的应用占用。'
  return '相机打不开。'
}

/**
 * 打开相机扫二维码。onDetected 最多调用一次；返回的函数用来停止，停止后两个回调都不再触发。
 */
export function startQrCamera(video: HTMLVideoElement, onDetected: (value: string) => void, onError: (message: string) => void): () => void {
  let stopped = false
  let stream: MediaStream | undefined
  const stop = () => {
    stopped = true
    stream?.getTracks().forEach((track) => track.stop())
    if (stream && video.srcObject === stream) video.srcObject = null
  }
  const fail = (reason: string) => {
    if (stopped) return
    stop()
    onError(`${reason}${PASTE_HINT}`)
  }
  void (async () => {
    if (window.isSecureContext === false) return fail('页面不是 HTTPS，浏览器不允许打开相机。')
    if (!navigator.mediaDevices?.getUserMedia) return fail('这个浏览器不支持网页调用相机。')
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
    } catch (error) {
      return fail(openErrorReason(error))
    }
    // 等授权的时候弹窗已经关了：相机刚打开就要关掉
    if (stopped) return stop()
    try {
      video.srcObject = stream
      await video.play()
    } catch {
      return fail('相机画面没有播放出来。')
    }
    let value: string | undefined
    try {
      value = await scan(video, () => stopped)
    } catch {
      return fail('二维码识别没能运行，请检查网络后重试。')
    }
    if (value === undefined) return
    stop()
    onDetected(value)
  })()
  return stop
}
