interface BarcodeHit { rawValue: string }
interface BarcodeDetectorLike { detect(source: HTMLVideoElement): Promise<BarcodeHit[]> }
interface BarcodeDetectorConstructor { new (options?: { formats?: string[] }): BarcodeDetectorLike }

export function startQrCamera(video: HTMLVideoElement, onDetected: (value: string) => void, onError: (message: string) => void): () => void {
  const BarcodeDetector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector
  if (!BarcodeDetector) { onError('当前浏览器没有原生二维码识别，可粘贴二维码口令继续'); return () => undefined }
  let stopped = false
  let stream: MediaStream | undefined
  const stop = () => { stopped = true; stream?.getTracks().forEach((track) => track.stop()); video.srcObject = null }
  void (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      if (stopped) { stream.getTracks().forEach((track) => track.stop()); return }
      video.srcObject = stream
      await video.play()
      const detector = new BarcodeDetector({ formats: ['qr_code'] })
      while (!stopped) {
        const hits = await detector.detect(video)
        const value = hits[0]?.rawValue
        if (value) { onDetected(value); stop(); return }
        await new Promise((resolve) => window.setTimeout(resolve, 120))
      }
    } catch {
      stop()
      onError('相机不可用，请检查权限或改用粘贴口令')
    }
  })()
  return stop
}
