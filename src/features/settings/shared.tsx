import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from '../../components/kit'
import { Drawer } from '../../components/ui'
import { startQrCamera } from '../../domain/sync/qrCamera'

export const reason = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

export function FileButton({ accept, onFile, kind, children }: { accept: string; onFile: (file: File) => void; kind?: 'pri'; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><Button kind={kind} onClick={() => ref.current?.click()}>{children}</Button><input ref={ref} type="file" accept={accept} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onFile(file) }} /></>
}

export function Camera({ onFound, onClose, onFail }: { onFound: (value: string) => void; onClose: () => void; onFail: (message: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const handlers = useRef({ onFound, onFail })
  handlers.current = { onFound, onFail }
  useEffect(() => video.current ? startQrCamera(video.current, (value) => handlers.current.onFound(value), (message) => handlers.current.onFail(message)) : undefined, [])
  return <Drawer title="扫描二维码" onClose={onClose}><div className="cam"><video ref={video} muted playsInline /><p className="mu" style={{ margin: '12px 0' }}>把二维码放进画面，认出后会自动填进输入框。一片一片地扫。</p><Button onClick={onClose}>结束扫描</Button></div></Drawer>
}
