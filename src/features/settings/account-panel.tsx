import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Pick, Row, submit } from '../../components/kit'
import { LedgerRuleError, snapshotEpoch } from '../../db/repository'
import { account, AccountError, type AccountErrorCode, type LoginChoice, type LoginResult } from '../../domain/sync/account'
import { SyncCryptoError } from '../../domain/sync/cloudCrypto'
import { cloudSync } from '../../domain/sync/cloudSync'
import { qrDataUrl } from '../../domain/sync/qrTransfer'
import { apiUrl, isNativeApiMode } from '../../lib/apiBase'
import { reason, saveZip } from './shared'

/** 账号界面：登录、注册、忘记密码、补设账号、恢复码、两份账的选择。协议见 docs/login-design.md。 */

const MESSAGES: Record<Exclude<AccountErrorCode, 'locked'>, string> = {
  invalid_username: '用户名要 2 到 32 个字，只能用文字、数字、_ 和 -。改一下再试。',
  weak_password: '密码至少 10 个字符，换一个长一点的。',
  missing_setup_code: '还没填开启口令。填上部署网站时设的那个。',
  invalid_setup_code: '开启口令不对。核对部署网站时设的那个，再试一次。',
  setup_code_unconfigured: '网站还没配置开启口令。先到部署后台设好 SETUP_CODE。',
  username_taken: '这个用户名有人用了，换一个。',
  ledger_has_account: '这本账已经设过账号了。忘了密码就退出后点「忘记密码」。',
  invalid_credentials: '用户名或密码不对。再核对一下，记不起来就点「忘记密码」。',
  invalid_recovery_code: '用户名和恢复码对不上。把 43 个字符整串复制过来，再核对用户名。',
  connection_changed: '同步状态在别处变过了。刷新页面再试。',
  another_ledger: '这台正在同步另一本账。先退出，再登录。',
  merge_forbidden: '这两本账不能合并。改选替换，或者取消。',
  storage_error: '本机存不进去。看看浏览器的存储空间够不够，再试。',
  decrypt_failed: '云端那份解不开，可能数据坏了。本机没动，可以从还有数据的设备重新建立。',
  corrupt_envelope: '账号里存的钥匙读不出来。点「忘记密码」用恢复码重设一次。',
  ledger_missing: '云端找不到这本账了，可能已经删掉。本机的账还在，可以重新注册。',
  offline: '连不上服务器。检查网络后再试。',
  timeout: '连接服务器超时，请检查网络或代理后再试。',
  insecure_context: '当前页面不是 HTTPS 安全环境，浏览器禁用了加密接口。请改用 HTTPS 线上地址、localhost 或正式安装包。',
  api_unavailable: '当前页面没有可用的账号接口。请使用线上地址或正式安装包。',
  server_error: '服务器出错了，过几分钟再试。',
  sync_failed: '同步没成功。本机的账还在，稍后再试。'
}

const VAULT_MESSAGES: Partial<Record<SyncCryptoError['code'], string>> = {
  vault_invalid: '云端 API Key 密文格式不正确或已损坏，未覆盖本机 Key。请核对同步状态或重新开启并保存。',
  vault_decrypt_failed: '云端 API Key 密文无法解密（密钥不匹配或密文已损坏），未覆盖本机 Key。',
  vault_encrypt_failed: 'API Key 独立加密失败，未上传本机 Key，请稍后重试。',
  crypto_unavailable: '当前页面不是 HTTPS 安全环境，浏览器禁用了加密接口。请改用 HTTPS 线上地址、localhost 或正式安装包。'
}

function apiEndpointHint(): string {
  if (!isNativeApiMode()) {
    const host = typeof location !== 'undefined' ? location.host : ''
    return host ? `当前接口：本站同源（${host}）` : '当前接口：本站同源'
  }
  try {
    return `当前接口：${new URL(apiUrl('/api/account')).host}`
  } catch {
    return '当前接口：独立服务端'
  }
}

function explain(error: unknown, mode?: Mode): string {
  if (error instanceof SyncCryptoError && VAULT_MESSAGES[error.code]) return VAULT_MESSAGES[error.code]!
  if (!(error instanceof AccountError)) return '没成功。本机的账还在，过一会儿再试。'
  if (error.code === 'locked') {
    const minutes = Math.ceil(error.retryAfter! / 60)
    return `试错次数太多，这个用户名暂时锁住了。还要等 ${minutes} 分钟，急用就点「忘记密码」重设。`
  }
  const base = mode === 'login' && error.code === 'weak_password'
    ? '密码至少 10 个字符，请检查是否输错。'
    : MESSAGES[error.code] + (error.detail ? `（${error.detail}）` : '')
  if (error.passwordChanged) {
    return `新密码已经生效，但连接云端账本没成功：${base} 不用再重设，稍后直接用新密码登录即可。`
  }
  if (error.code === 'api_unavailable' || error.code === 'timeout' || error.code === 'offline') {
    return `${base}（${apiEndpointHint()}）`
  }
  return base
}

type Choice = Extract<LoginResult, { status: 'choice_required' }>
type Busy = '' | 'login' | 'register' | 'reset' | 'setup' | 'code' | LoginChoice

/** 只放在内存里：切到别的设置项、被隐私锁挡一下，进行中的操作和没存的恢复码都还在。 */
let flow: {
  busy: Busy
  /** 刚注册完、还没点「我已经存好」的那本账的恢复码 */
  recovery: string
  who: { code: string; name: string | null } | null
  choice: { result: Choice; reset: boolean; epoch: string } | null
} = { busy: '', recovery: '', who: null, choice: null }
let flowEpoch = 0
const listeners = new Set<() => void>()
const setFlow = (patch: Partial<typeof flow>) => { flow = { ...flow, ...patch }; listeners.forEach((listener) => listener()) }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** 忘 PIN 清本机时重置内存里的账号流程与未完成 choice，并让在途请求结果作废。 */
export function resetAccountFlow(): void {
  flowEpoch++
  flow = { busy: '', recovery: '', who: null, choice: null }
  listeners.forEach((listener) => listener())
}

/** 同一时间只做一件事，连点和两个入口一起点都拦得住。 */
export async function exclusive(busy: Exclude<Busy, ''>, work: () => Promise<void>): Promise<void> {
  if (flow.busy) return
  const epoch = flowEpoch
  setFlow({ busy })
  try { await work() } finally { if (flowEpoch === epoch) setFlow({ busy: '' }) }
}

const EMPTY = { name: '', password: '', again: '', setupCode: '', recoveryCode: '' }
export type Mode = 'login' | 'register' | 'forgot'

export function useAccount() {
  const { snapshot, syncState, refresh, toast } = useApp()
  const { busy, recovery, who, choice } = useSyncExternalStore(subscribe, () => flow)
  const [fields, setFields] = useState(EMPTY)
  const [mode, setMode] = useState<Mode>('login')
  const [error, setError] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [attempt, setAttempt] = useState(0)

  const code = syncState.enabled ? syncState.syncCode : null
  /** 字符串是已登录，null 是这本账还没设账号，undefined 是还不知道（在查或查不到） */
  const username = who && who.code === code
    ? who.name
    : (!lookupError && code && syncState.cachedUsername ? syncState.cachedUsername : undefined)
  // 只在下一次同步完成后补查。不能因刚写入查询错误就再触发一轮请求。
  const previousPhase = useRef(syncState.phase)
  useEffect(() => {
    if (lookupError && previousPhase.current === 'syncing' && syncState.phase === 'idle') setAttempt(n => n + 1)
    previousPhase.current = syncState.phase
  }, [lookupError, syncState.phase])
  useEffect(() => {
    if (!code || busy) return
    if (attempt === 0 && who && who.code === code && who.name !== undefined) return
    let alive = true
    const epoch = flowEpoch
    account.currentUsername().then(
      (name) => {
        if (alive && flowEpoch === epoch) {
          setFlow({ who: { code, name } })
          setLookupError('')
          if (name) setError('')
        }
      },
      (failure: unknown) => {
        if (alive && flowEpoch === epoch) {
          setLookupError(
            failure instanceof AccountError && (failure.code === 'offline' || failure.code === 'timeout')
              ? '现在连不上服务器，查不到用户名。账目照常记，连上后会再查。'
              : `暂时查不到用户名。${explain(failure)}`
          )
        }
      }
    )
    return () => { alive = false }
  }, [code, busy, attempt, who])

  const set = (patch: Partial<typeof EMPTY>) => setFields((current) => ({ ...current, ...patch }))
  const clear = () => { setFields(EMPTY); setError(''); setMode('login') }
  const switchMode = (next: Mode) => { if (flow.busy) return; setMode(next); setError(''); set({ password: '', again: '' }) }
  const mismatch = () => {
    if (flow.busy) return true
    if (fields.password === fields.again) return false
    setError('两遍密码不一样，重新输一下。')
    return true
  }
  const act = (
    name: Exclude<Busy, ''>,
    work: (epoch: number) => Promise<void>,
    failed?: (failure: unknown) => void
  ) =>
    exclusive(name, async () => {
      const epoch = flowEpoch
      setError('')
      try {
        await work(epoch)
      } catch (failure) {
        if (flowEpoch !== epoch) return
        if (failure instanceof AccountError && (failure.code === 'another_ledger' || failure.code === 'connection_changed')) {
          void cloudSync.refreshConnectionFromStorage().then(() => refresh())
        }
        if (failure instanceof AccountError && failure.passwordChanged) {
          setMode('login')
          set({ password: '', again: '', recoveryCode: '' })
          setError(explain(failure, 'login'))
          return
        }
        if (failed) failed(failure)
        else setError(explain(failure, name === 'login' ? 'login' : undefined))
      }
    })

  const finish = async (result: LoginResult, reset: boolean, epoch: number) => {
    if (flowEpoch !== epoch) return
    if (result.status === 'choice_required') { setFlow({ choice: { result, reset, epoch: snapshotEpoch(snapshot) } }); return }
    setFlow({ choice: null, who: { code: cloudSync.getState().syncCode!, name: result.username } })
    clear()
    await refresh()
    toast(result.pendingUpload ? '已登录，合并结果将在联网后自动同步' : '已登录')
  }

  const create = async (kind: 'register' | 'setup') => {
    if (mismatch()) return
    const had = syncState.enabled
    await act(kind, async (epoch) => {
      const made = await account.register(fields.name, fields.password, had ? '' : fields.setupCode)
      if (flowEpoch !== epoch) return
      setFlow({ recovery: made.recoveryCode, who: { code: made.recoveryCode, name: made.username } })
      clear()
      await refresh()
    }, (failure) => {
      const now = cloudSync.getState()
      if (failure instanceof AccountError && failure.code === 'ledger_has_account') setAttempt((n) => n + 1)
      if (had || !now.enabled || !now.syncCode) return setError(explain(failure))
      // 账本建好了、账号没建成：换到补设账号的表单，填过的内容留着
      setFlow({ who: { code: now.syncCode, name: null } })
      setError(`同步已经开好，账号还没建成。不用再填开启口令。${explain(failure)}`)
      void refresh()
    })
  }

  return {
    busy, username, fields, set, mode, switchMode, error, lookupError, clear,
    recovery: recovery && recovery === code ? recovery : '',
    choice: choice && (!syncState.enabled || busy) ? choice : null,
    /** 登录和注册中途同步状态就会变成已开启，这时仍停在表单上等结果 */
    connecting: busy === 'login' || busy === 'register' || busy === 'reset',
    lookUp: () => setAttempt((n) => n + 1),
    stored: () => setFlow({ recovery: '' }),
    cancel: () => { setFlow({ choice: null }); setError(''); set({ password: '', again: '' }) },
    login: () => act('login', async (epoch) => finish(await account.login(fields.name, fields.password), false, epoch)),
    register: () => create('register'),
    setup: () => create('setup'),
    reset: () => mismatch() ? Promise.resolve() : act('reset', async (epoch) => finish(await account.resetPassword(fields.name, fields.recoveryCode, fields.password), true, epoch)),
    proceed: (selection: LoginChoice) => act(selection, async (epoch) => { if (flow.choice) await finish(await flow.choice.result.proceed(selection), flow.choice.reset, epoch) })
  }
}

export type AccountFlow = ReturnType<typeof useAccount>

function Field({ id, title, hint, type = 'password', autoComplete, value, disabled, onChange }: { id: string; title: string; hint?: string; type?: 'text' | 'password'; autoComplete: string; value: string; disabled?: boolean; onChange: (value: string) => void }) {
  return <Row wide title={title} hint={hint} htmlFor={id}><input id={id} name={autoComplete === 'off' ? id : autoComplete} type={type} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} /></Row>
}

/** 提交按钮：进行中换字、禁用。 */
function Submit({ flow: { busy }, when, ready, doing, children }: { flow: AccountFlow; when: Busy; ready: boolean; doing: string; children: ReactNode }) {
  return <Button kind="pri" type="submit" disabled={Boolean(busy) || !ready} aria-busy={busy === when}>{busy === when ? doing : children}</Button>
}

const Problem = ({ text }: { text: string }) => text ? <p className="msg bad" role="alert">{text}</p> : null

const NAME_RULE = '2 到 32 个字，可用文字、数字、_ 和 -。定了不能改'
const PASSWORD_RULE = '至少 10 个字符'

function NameField({ flow, fresh }: { flow: AccountFlow; fresh?: boolean }) {
  return <Field id="account-name" title="用户名" hint={fresh ? NAME_RULE : undefined} type="text" autoComplete="username" disabled={Boolean(flow.busy)} value={flow.fields.name} onChange={(name) => flow.set({ name })} />
}

function NewPassword({ flow, noun = '密码' }: { flow: AccountFlow; noun?: string }) {
  const locked = Boolean(flow.busy)
  return <>
    <Field id="account-password" title={noun} hint={PASSWORD_RULE} autoComplete="new-password" disabled={locked} value={flow.fields.password} onChange={(password) => flow.set({ password })} />
    <Field id="account-again" title={`再输一次${noun}`} autoComplete="new-password" disabled={locked} value={flow.fields.again} onChange={(again) => flow.set({ again })} />
  </>
}

/** 没连接时：登录、注册、忘记密码。 */
export function AccountEntry({ flow }: { flow: AccountFlow }) {
  const { fields, mode } = flow
  const locked = Boolean(flow.busy)
  const filled = Boolean(fields.name.trim() && fields.password)
  if (mode === 'forgot') return <Card title="用恢复码重设密码">
    <form onSubmit={submit(flow.reset)}>
      <NameField flow={flow} />
      <Field id="account-recovery" title="恢复码" hint="注册时让你存的那串，也就是同步码" autoComplete="off" disabled={locked} value={fields.recoveryCode} onChange={(recoveryCode) => flow.set({ recoveryCode })} />
      <NewPassword flow={flow} noun="新密码" />
      <div className="do-row">
        <Submit flow={flow} when="reset" doing="重设中…" ready={filled && Boolean(fields.again && fields.recoveryCode.trim())}>重设并登录</Submit>
        <Button kind="ghost" disabled={locked} onClick={() => flow.switchMode('login')}>返回登录</Button>
      </div>
      <Problem text={flow.error} />
    </form>
  </Card>
  return <>
    <Card className="acct-pick"><Pick name="account-way" label="账号" value={mode} options={[['login', '登录', '已有账号，连接云端'], ['register', '注册', '初次注册，需填口令']]} onChange={flow.switchMode} /></Card>
    <Card>
      {mode === 'login' ? <form onSubmit={submit(flow.login)}>
        <NameField flow={flow} />
        <Field id="account-password" title="密码" autoComplete="current-password" disabled={locked} value={fields.password} onChange={(password) => flow.set({ password })} />
        <div className="do-row">
          <Submit flow={flow} when="login" doing="登录中…" ready={filled}>登录</Submit>
          <Button kind="ghost" disabled={locked} onClick={() => flow.switchMode('forgot')}>忘记密码</Button>
        </div>
        <Problem text={flow.error} />
      </form> : <form onSubmit={submit(flow.register)}>
        <NameField flow={flow} fresh />
        <NewPassword flow={flow} />
        <Field id="account-setup" title="开启口令" hint="部署网站时设的口令" autoComplete="off" disabled={locked} value={fields.setupCode} onChange={(setupCode) => flow.set({ setupCode })} />
        <div className="do-row"><Submit flow={flow} when="register" doing="注册中…" ready={filled && Boolean(fields.again && fields.setupCode.trim())}>注册</Submit></div>
        <Problem text={flow.error} />
      </form>}
    </Card>
  </>
}

/** 已经在同步、还没账号。不问开启口令。 */
export function AccountSetup({ flow }: { flow: AccountFlow }) {
  const { fields } = flow
  return <Card title="给这本账设用户名和密码">
    <p className="acct-say">设好以后，别的设备用用户名和密码登录，不用再抄同步码。</p>
    <form onSubmit={submit(flow.setup)}>
      <NameField flow={flow} fresh />
      <NewPassword flow={flow} />
      <div className="do-row"><Submit flow={flow} when="setup" doing="设置中…" ready={Boolean(fields.name.trim() && fields.password && fields.again)}>设置账号</Submit></div>
      <Problem text={flow.error} />
    </form>
  </Card>
}

/** 同步码的显示、复制、二维码。有账号时它叫恢复码。plain：直接摊开，不用点「显示」。 */
export function CodeShare({ code, noun, title, hint, plain }: { code: string; noun: '同步码' | '恢复码'; title?: string; hint?: string; plain?: boolean }) {
  const { toast } = useApp()
  const [reveal, setReveal] = useState(false)
  const [qrUrl, setQrUrl] = useState('')
  const [message, setMessage] = useState('')
  const copy = async () => {
    setMessage('')
    try {
      await navigator.clipboard.writeText(code)
      toast(`${noun}已复制`)
    } catch {
      setReveal(true)
      setMessage(plain ? '浏览器不让复制，请手动选中上面那串复制。' : `浏览器不让复制，已为你显示${noun}，请手动复制。`)
    }
  }
  const toggleQr = async () => {
    if (qrUrl) return setQrUrl('')
    try {
      setQrUrl(await qrDataUrl({ index: 0, total: 1, payload: code }))
    } catch {
      setMessage(`二维码没有生成出来，请改用复制${noun}。`)
    }
  }
  const text = <p className="code">{code}</p>
  const buttons = <>
    {!plain && <Button onClick={() => setReveal((value) => !value)}>{reveal ? '隐藏' : '显示'}</Button>}
    <Button onClick={() => void copy()}>复制</Button>
    <Button onClick={() => void toggleQr()}>{qrUrl ? '收起二维码' : '二维码'}</Button>
  </>
  return <>
    {plain ? <>{text}<div className="do-row">{buttons}</div></> : <><Row wide title={title} hint={hint}>{buttons}</Row>{reveal && text}</>}
    {qrUrl && <div className="qr"><img src={qrUrl} alt={`${noun}二维码`} width="220" height="220" /><span className="mu sm">在另一台设备打开「用同步码」，选「另一台已经开了」，扫码或粘贴。</span></div>}
    {message && <p className="msg" role="status">{message}</p>}
  </>
}

/** 这一步换掉整块内容，焦点和视线跟过来。 */
function Step({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return <div ref={ref} className="acct-step" tabIndex={-1}>{children}</div>
}

export function RecoveryStep({ flow }: { flow: AccountFlow }) {
  return <Step><Card title="账号建好了，先把恢复码存好">
    <p className="acct-say">用户名 <b className="who">{flow.username}</b>。忘记密码时靠下面这串恢复码。<strong>密码和恢复码都丢了，云端那份就打不开，谁也找不回。</strong></p>
    <CodeShare code={flow.recovery} noun="恢复码" plain />
    <div className="do-row"><Button kind="pri" onClick={flow.stored}>我已经存好</Button></div>
  </Card></Step>
}

export function ChoiceCard({ flow }: { flow: AccountFlow }) {
  const { refresh, toast } = useApp()
  const [confirming, setConfirming] = useState(false)
  const [exporting, setExporting] = useState(false)
  const { result, reset, epoch: sourceEpoch } = flow.choice!
  const busy = Boolean(flow.busy) || exporting
  const exportZip = async () => {
    if (busy) return
    setExporting(true)
    try {
      const saved = await saveZip({ expectedEpoch: sourceEpoch })
      if (!saved) { flow.cancel(); await refresh(); toast('账本已在别处更换，请刷新后重新操作'); return }
      await refresh()
      toast('ZIP 已导出，图片在里面')
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        flow.cancel()
        await refresh()
        toast('账本已在别处更换，请刷新后重新操作')
        return
      }
      toast(reason(error, 'ZIP 没有导出来'))
    } finally { setExporting(false) }
  }
  return <Step><Card title={confirming ? '确定替换这台上的账？' : '这台设备上有另一份账'}>
    {confirming ? <>
      <p className="acct-say">这台现有的账目和记事会换成账号 <b className="who">{result.username}</b> 云端那份。<strong>只在这台的照片和还没记下的草稿会没掉，找不回来。</strong></p>
      <p className="acct-say">先导出一份 ZIP：账目、记事、照片都在里面，草稿不在。</p>
      <div className="do-row">
        <Button disabled={busy} onClick={() => void exportZip()}>导出 ZIP</Button>
        <Button kind="danger" disabled={busy} aria-busy={flow.busy === 'replace'} onClick={() => { if (!exporting) void flow.proceed('replace') }}>{flow.busy === 'replace' ? '替换中…' : '确认替换'}</Button>
        <Button kind="ghost" disabled={busy} onClick={() => setConfirming(false)}>返回</Button>
      </div>
    </> : <>
      <p className="acct-say">{result.canMerge
        ? '这台的账还没连过云端。合并是两边都留下，替换是只留云端那份。现在什么都还没改。'
        : '这台记的是另一本云端账本，两本不能合并。可以用云端的替换这台，或者取消。现在什么都还没改。'}</p>
      {reset && <p className="acct-say">新密码已经生效，这里取消也不会改回旧密码。</p>}
      <div className="do-row">
        {result.canMerge && <Button kind="pri" disabled={busy} aria-busy={flow.busy === 'merge'} onClick={() => void flow.proceed('merge')}>{flow.busy === 'merge' ? '合并中…' : '合并'}</Button>}
        <Button kind="danger" disabled={busy} onClick={() => setConfirming(true)}>用云端的替换这台</Button>
        <Button kind="ghost" disabled={busy} onClick={flow.cancel}>取消</Button>
      </div>
    </>}
    <Problem text={flow.error} />
  </Card></Step>
}
