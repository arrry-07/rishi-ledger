import QRCode from 'qrcode'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateSyncCode } from '../src/domain/sync/cloudCrypto'
import { startQrCamera } from '../src/domain/sync/qrCamera'
import { encodeQrChunksWithPassword } from '../src/domain/sync/qrTransfer'

const FRAME_WIDTH = 1280
const FRAME_HEIGHT = 720

/** 用 qrcode 库排出真实模块，画成一帧相机画面：深灰背景、居中、静区宽度和应用里生成的图一样只有 1 格。 */
function frameWith(text: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const scale = Math.floor(600 / (modules.size + 2))
  const side = (modules.size + 2) * scale
  const left = Math.floor((FRAME_WIDTH - side) / 2)
  const top = Math.floor((FRAME_HEIGHT - side) / 2)
  const data = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4)
  for (let y = 0; y < FRAME_HEIGHT; y += 1) {
    for (let x = 0; x < FRAME_WIDTH; x += 1) {
      const inside = x >= left && x < left + side && y >= top && y < top + side
      const column = Math.floor((x - left) / scale) - 1
      const row = Math.floor((y - top) / scale) - 1
      const dark = inside && column >= 0 && row >= 0 && column < modules.size && row < modules.size && modules.get(row, column)
      const shade = !inside ? 60 : dark ? 24 : 249
      data.set([shade, shade, shade, 255], (y * FRAME_WIDTH + x) * 4)
    }
  }
  return { data, width: FRAME_WIDTH, height: FRAME_HEIGHT }
}

interface SetupOptions {
  detector?: unknown
  frame?: ReturnType<typeof frameWith>
  getUserMedia?: () => Promise<unknown>
  secure?: boolean
}

function setup(options: SetupOptions = {}) {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] }
  const getUserMedia = vi.fn(options.getUserMedia ?? (async () => stream))
  const drawImage = vi.fn()
  const getImageData = vi.fn(() => options.frame ?? frameWith('unused'))
  vi.stubGlobal('window', { isSecureContext: options.secure ?? true, BarcodeDetector: options.detector })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage, getImageData }) }) })
  const video = { readyState: 4, videoWidth: 1920, videoHeight: 1080, srcObject: null as unknown, play: vi.fn(async () => undefined) }
  const onDetected = vi.fn()
  const onError = vi.fn()
  const start = (start = startQrCamera) => start(video as unknown as HTMLVideoElement, onDetected, onError)
  return { track, stream, getUserMedia, drawImage, getImageData, video, onDetected, onError, start }
}

const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 4_000, interval: 20 })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function detectorReturning(detect: () => Promise<Array<{ rawValue: string }>>, formats = ['qr_code']) {
  return class {
    static getSupportedFormats = async () => formats
    detect = detect
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('qr/decode.js')
  vi.resetModules()
})

describe('扫码相机', () => {
  it('有原生识别时用原生的，只回调一次，随后释放相机', async () => {
    const detect = vi.fn(async () => [{ rawValue: 'native-hit' }])
    const env = setup({ detector: detectorReturning(detect) })
    env.start()
    await waitFor(() => expect(env.onDetected).toHaveBeenCalledWith('native-hit'))
    await sleep(350)
    expect(env.onDetected).toHaveBeenCalledTimes(1)
    expect(detect).toHaveBeenCalledTimes(1)
    expect(env.getImageData).not.toHaveBeenCalled()
    expect(env.track.stop).toHaveBeenCalled()
    expect(env.video.srcObject).toBeNull()
    expect(env.onError).not.toHaveBeenCalled()
  })

  it('没有原生识别时用 JS 解出同步码，画面缩到长边 1280', async () => {
    const code = generateSyncCode()
    const env = setup({ frame: frameWith(code) })
    env.start()
    await waitFor(() => expect(env.onDetected).toHaveBeenCalledWith(code))
    expect(env.drawImage).toHaveBeenCalledWith(env.video, 0, 0, 1280, 720)
    expect(env.track.stop).toHaveBeenCalled()
    expect(env.onError).not.toHaveBeenCalled()
  })

  it('JS 解码能读出「备份与同步」里最密的整片二维码', async () => {
    const meta = Array.from({ length: 80 }, (_, index) => ({ key: `k${index}`, value: crypto.randomUUID() }))
    const [chunk] = await encodeQrChunksWithPassword({ meta }, 'pw')
    expect(chunk.payload.length).toBeGreaterThan(1200)
    const env = setup({ frame: frameWith(chunk.payload) })
    env.start()
    await waitFor(() => expect(env.onDetected).toHaveBeenCalledWith(chunk.payload))
  })

  it.each([
    ['原生不支持 qr_code', detectorReturning(async () => [], ['ean_13'])],
    ['原生构造失败', class { constructor() { throw new Error('boom') } }],
    ['原生识别一直报错', detectorReturning(async () => { throw new Error('boom') })]
  ])('%s 时改用 JS 解码', async (_name, detector) => {
    const env = setup({ detector, frame: frameWith('fallback-hit') })
    env.start()
    await waitFor(() => expect(env.onDetected).toHaveBeenCalledWith('fallback-hit'))
    expect(env.onError).not.toHaveBeenCalled()
  })

  it('视频还没出画面时不取帧', async () => {
    const env = setup({ frame: frameWith('late-hit') })
    env.video.readyState = 0
    const stop = env.start()
    await sleep(350)
    expect(env.getImageData).not.toHaveBeenCalled()
    env.video.readyState = 4
    await waitFor(() => expect(env.onDetected).toHaveBeenCalledWith('late-hit'))
    stop()
  })

  it.each([
    ['NotAllowedError', '没有相机权限'],
    ['NotFoundError', '没有找到可用的相机'],
    ['NotReadableError', '被别的应用占用']
  ])('打开相机报 %s 时说明原因和替代办法', async (name, text) => {
    const env = setup({ getUserMedia: async () => { throw Object.assign(new Error(name), { name }) } })
    env.start()
    await waitFor(() => expect(env.onError).toHaveBeenCalledTimes(1))
    expect(env.onError.mock.calls[0][0]).toContain(text)
    expect(env.onError.mock.calls[0][0]).toContain('粘贴同步码')
    expect(env.onDetected).not.toHaveBeenCalled()
  })

  it('不是 HTTPS 时直接说明，不去请求相机', async () => {
    const env = setup({ secure: false })
    env.start()
    expect(env.onError).toHaveBeenCalledWith(expect.stringContaining('HTTPS'))
    expect(env.getUserMedia).not.toHaveBeenCalled()
  })

  it('浏览器没有 mediaDevices 时直接说明', () => {
    const env = setup()
    vi.stubGlobal('navigator', {})
    env.start()
    expect(env.onError).toHaveBeenCalledWith(expect.stringMatching(/不支持网页调用相机.*粘贴同步码/))
  })

  it('画面播放失败时释放相机', async () => {
    const env = setup()
    env.video.play.mockRejectedValueOnce(new Error('blocked'))
    env.start()
    await waitFor(() => expect(env.onError).toHaveBeenCalledWith(expect.stringContaining('没有播放出来')))
    expect(env.track.stop).toHaveBeenCalled()
  })

  it('等授权时就关掉：授权回来后立刻关相机，不再回调', async () => {
    let grant: () => void = () => undefined
    const env = setup({ getUserMedia: () => new Promise((resolve) => { grant = () => resolve(env.stream) }) })
    const stop = env.start()
    stop()
    grant()
    await waitFor(() => expect(env.track.stop).toHaveBeenCalled())
    expect(env.video.play).not.toHaveBeenCalled()
    expect(env.video.srcObject).toBeNull()
    expect(env.onDetected).not.toHaveBeenCalled()
    expect(env.onError).not.toHaveBeenCalled()
  })

  it('解码库还在加载时关掉：相机已释放，加载完也不取帧不回调', async () => {
    const decode = vi.fn(() => 'should-not-fire')
    let requested = false
    let finishLoading: () => void = () => undefined
    vi.resetModules()
    vi.doMock('qr/decode.js', async () => {
      requested = true
      await new Promise<void>((resolve) => { finishLoading = resolve })
      return { default: decode }
    })
    const camera = await import('../src/domain/sync/qrCamera')
    const env = setup()
    const stop = env.start(camera.startQrCamera)
    await waitFor(() => expect(requested).toBe(true))
    stop()
    expect(env.track.stop).toHaveBeenCalled()
    expect(env.video.srcObject).toBeNull()
    finishLoading()
    await sleep(350)
    expect(decode).not.toHaveBeenCalled()
    expect(env.onDetected).not.toHaveBeenCalled()
    expect(env.onError).not.toHaveBeenCalled()
  })
})
