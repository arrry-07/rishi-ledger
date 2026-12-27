import { useEffect, useRef, useState } from 'react'
import { useApp } from '../../app-context'
import { AI_PROVIDER_NAMES, AIProfileSelect } from '../../components/composer'
import { Icon } from '../../components/icons'
import { Button, Card, Pick, Row } from '../../components/kit'
import { Seg } from '../../components/ui'
import { repository, snapshotEpoch } from '../../db/repository'
import {
  DEEPSEEK_EFFORTS,
  duplicateAIProfile,
  getActiveAIProfile,
  MAGPIE,
  modeOf,
  normalizeAIConfig,
  OFFLINE,
  OFFLINE_EFFORTS,
  removeAIProfile,
  setActiveAIProfile,
  testAIConnection,
  upsertAIProfile,
  ZHIPU,
  type AIConfig,
  type AIProfile,
  type AIProviderKind,
  type LocalPreset,
  type NormalizedAIConfig,
  type ParseMode
} from '../../domain/nlp/aiAdapter'
import { uid } from '../../lib/format'
import { stagePendingAIConfig } from '../../lib/localSettingsStore'
import { isNativeAndroid } from '../../lib/nativeAndroid'

const ZHIPU_KEYS_URL = 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys'
const MODES: ReadonlyArray<readonly [ParseMode, string, string]> = [
  ['zhipu', '智谱', '免费，更懂「AA 了 120 我出一半」。点「记下」时那段话、点「读取图片」时图片和文字会发给智谱，由本站转发，不保存。没填 Key 就一直用本地规则。'],
  ['rules', '本地规则', '不联网，什么都不发，边写边列。绕一点的说法会请你核对。'],
  ['local', '本机接口', '转发到这台电脑上的模型服务。要用 npm run dev 或 npm run preview 打开页面才能转发。'],
  ['custom', '自己的 Key', '接任何兼容 OpenAI 格式的 HTTPS 接口。测试和文字识别经本站转发，不保存内容和 Key；读图仍由浏览器直连。']
]
const PRESET_NOTE: Record<LocalPreset, string> = {
  magpie: '用这台电脑上 Magpie 里的 DeepSeek，不用填 Key。DeepSeek 在云端运行，那段话会由 Magpie 发出去。',
  model: '用在这台电脑上运行的模型，装好 Ollama、LM Studio 这类工具后填地址和模型名，那段话不出这台电脑。应用不会替你安装或下载模型。'
}
const PRESETS = [['magpie', 'Magpie DeepSeek'], ['model', '本地模型']] as const
const PROVIDER_OPTIONS: ReadonlyArray<readonly [AIProviderKind, string]> = [
  ['zhipu', '智谱'],
  ['openai_compatible', '自定义接口'],
  ['local_magpie', 'Magpie'],
  ['local_model', '本地模型'],
  ['rules', '本地规则']
]
const MODE_NAMES: Record<ParseMode, string> = { zhipu: '智谱', rules: '本地规则', local: '本机接口', custom: '自己的 Key' }

function defaultProfile(providerKind: AIProviderKind, id: string, name?: string): AIProfile {
  const baseName = name?.trim() || AI_PROVIDER_NAMES[providerKind]
  const updatedAt = Date.now()
  switch (providerKind) {
    case 'zhipu':
      return { id, name: baseName, providerKind, baseUrl: '', model: ZHIPU.model, imageModel: ZHIPU.imageModel, apiKey: '', updatedAt }
    case 'local_magpie':
      return { id, name: baseName, providerKind, baseUrl: MAGPIE.baseUrl, model: MAGPIE.model, apiKey: MAGPIE.apiKey, effort: MAGPIE.effort, updatedAt }
    case 'local_model':
      return { id, name: baseName, providerKind, baseUrl: OFFLINE.baseUrl, model: OFFLINE.model, apiKey: OFFLINE.apiKey, effort: OFFLINE.effort, updatedAt }
    case 'rules':
      return { id, name: baseName, providerKind, baseUrl: '', model: '', apiKey: '', updatedAt }
    case 'openai_compatible':
      return { id, name: baseName, providerKind, baseUrl: '', model: '', apiKey: '', updatedAt }
  }
}

function providerOfMode(mode: ParseMode, preset: LocalPreset): AIProviderKind {
  if (mode === 'custom') return 'openai_compatible'
  if (mode === 'local') return preset === 'model' ? 'local_model' : 'local_magpie'
  return mode
}

function modeForKind(kind: AIProviderKind): ParseMode {
  if (kind === 'openai_compatible') return 'custom'
  if (kind === 'local_magpie' || kind === 'local_model') return 'local'
  return kind
}

function profileChanged(a: AIProfile, b: AIProfile): boolean {
  return a.name !== b.name
    || a.baseUrl !== b.baseUrl
    || a.model !== b.model
    || a.apiKey !== b.apiKey
    || (a.imageModel ?? '') !== (b.imageModel ?? '')
    || (a.effort ?? '') !== (b.effort ?? '')
}

export function ReadPanel() {
  const { snapshot, refresh, toast } = useApp()
  const epoch = snapshotEpoch(snapshot)
  const epochRef = useRef(epoch)
  const known = snapshot.meta.find((item) => item.key === 'aiConfig')?.value as AIConfig | undefined
  const [saved, setSaved] = useState<NormalizedAIConfig>(() => normalizeAIConfig(known))
  const [config, setConfig] = useState<NormalizedAIConfig>(() => normalizeAIConfig(known))
  // 仅保存尚未点「保存」的字段草稿（按 profile id 隔离），写库永远基于最新持久化 NormalizedAIConfig
  const [drafts, setDrafts] = useState<Record<string, AIProfile>>({})
  const draftVerRef = useRef<Record<string, number>>({})
  const [message, setMessage] = useState('')
  const [models, setModels] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newKind, setNewKind] = useState<AIProviderKind>('openai_compatible')
  const [autoSavedId, setAutoSavedId] = useState<string | null>(null)
  const seqRef = useRef(0)

  const knownKey = JSON.stringify(known ?? null)
  // 账本代次变化（如别处清空/换账本）：立即重置旧配置与未保存草稿
  useEffect(() => {
    if (epochRef.current === epoch) return
    epochRef.current = epoch
    seqRef.current += 1
    draftVerRef.current = {}
    setDrafts({})
    setAutoSavedId(null)
    const next = normalizeAIConfig(known)
    setSaved(next)
    setConfig(next)
    setMessage('')
  }, [epoch, knownKey])

  // 另一个标签页或导入抽屉可能刚改过：以库里规范化后的为准
  useEffect(() => {
    let alive = true
    const seq = seqRef.current
    void repository.getMeta<AIConfig>('aiConfig').then((latest) => {
      if (!alive || seqRef.current !== seq) return
      const next = normalizeAIConfig(latest)
      setSaved(next)
      setConfig(next)
    })
    return () => { alive = false }
  }, [knownKey])

  const persist = async (next: NormalizedAIConfig, seq = ++seqRef.current): Promise<NormalizedAIConfig | null> => {
    const ok = await repository.setMeta('aiConfig', next, { expectedEpoch: epochRef.current })
    if (!ok) {
      seqRef.current += 1
      draftVerRef.current = {}
      setDrafts({})
      const [latestEpoch, latest] = await Promise.all([
        repository.localEpoch(),
        repository.getMeta<AIConfig>('aiConfig')
      ])
      epochRef.current = latestEpoch
      const fresh = normalizeAIConfig(latest)
      setSaved(fresh)
      setConfig(fresh)
      await refresh()
      const tip = '账本已在别处更换或清除，旧草稿未写入，请重新确认'
      setMessage(tip)
      toast(tip)
      return null
    }
    const persisted = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    if (seqRef.current === seq) {
      setSaved(persisted)
      setConfig(persisted)
    }
    await refresh()
    return persisted
  }

  const savedActive = getActiveAIProfile(saved)
  const activeBase = getActiveAIProfile(config)
  const active = activeBase ? (drafts[activeBase.id] ?? activeBase) : undefined
  const activeKind: AIProviderKind = active?.providerKind ?? 'rules'
  const mode: ParseMode = active ? modeForKind(activeKind) : 'rules'
  const preset: LocalPreset = activeKind === 'local_model' ? 'model' : 'magpie'
  const offline = activeKind === 'local_model'
  const fieldsDirty = Boolean(active && savedActive && active.id === savedActive.id && profileChanged(active, savedActive))
    || Boolean(active && !savedActive)

  useEffect(() => {
    if (!fieldsDirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [fieldsDirty])

  const editActive = (patch: Partial<AIProfile>) => {
    if (!active) return
    draftVerRef.current[active.id] = (draftVerRef.current[active.id] ?? 0) + 1
    const next: AIProfile = { ...active, ...patch }
    setDrafts((current) => ({ ...current, [active.id]: next }))
    setAutoSavedId(null)
    setMessage('')
  }

  const clearDraft = (id: string) => {
    setDrafts((current) => {
      if (!(id in current)) return current
      const copy = { ...current }
      delete copy[id]
      return copy
    })
  }

  const switchProfile = async (profileId: string, tipPrefix?: string) => {
    const seq = ++seqRef.current
    // 同步切换受控表单态并同代次暂存镜像，避免 WebKit 0ms 刷新丢切项
    setConfig((current) => {
      const staged = setActiveAIProfile(current, profileId)
      stagePendingAIConfig(staged, epochRef.current)
      return staged
    })
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const next = setActiveAIProfile(latest, profileId)
    const persisted = await persist(next, seq)
    if (!persisted) return
    const switched = getActiveAIProfile(persisted)
    if (switched && seqRef.current === seq) {
      const tip = tipPrefix ?? `已切换到${switched.name}`
      setMessage(tip)
      toast(tip)
    }
  }

  const switchProvider = async (kind: AIProviderKind, tipOverride?: string) => {
    const seq = ++seqRef.current
    setConfig((current) => {
      const canonical = current.profiles.find((item) => item.id === kind && item.providerKind === kind)
      const target = canonical ?? current.profiles.find((item) => item.providerKind === kind)
      const staged = target
        ? setActiveAIProfile(current, target.id)
        : setActiveAIProfile(upsertAIProfile(current, defaultProfile(kind, kind)), kind)
      stagePendingAIConfig(staged, epochRef.current)
      return staged
    })
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const canonical = latest.profiles.find((item) => item.id === kind && item.providerKind === kind)
    const target = canonical ?? latest.profiles.find((item) => item.providerKind === kind)
    let next: NormalizedAIConfig
    if (target) {
      next = setActiveAIProfile(latest, target.id)
    } else {
      const created = defaultProfile(kind, kind)
      next = setActiveAIProfile(upsertAIProfile(latest, created), created.id)
    }
    const persisted = await persist(next, seq)
    if (!persisted) return
    if (seqRef.current === seq) {
      const tip = tipOverride ?? `已改用${MODE_NAMES[modeOf(persisted)]}`
      setMessage(tip)
      toast(tip)
    }
  }

  const switchMode = async (nextMode: ParseMode) => {
    const targetKind = providerOfMode(nextMode, config.preset === 'model' ? 'model' : 'magpie')
    await switchProvider(targetKind, `已改用${MODE_NAMES[nextMode]}`)
  }

  const save = async () => {
    if (!active) return
    const trimmedName = active.name.trim() || AI_PROVIDER_NAMES[active.providerKind]
    if (active.providerKind !== 'rules' && active.providerKind !== 'zhipu' && (!active.baseUrl.trim() || !active.model.trim())) {
      setMessage('请先填写接口地址和模型名')
      return
    }
    const saveId = active.id
    const saveVer = draftVerRef.current[saveId] ?? 0
    const saveMode = mode
    const seq = ++seqRef.current
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const cleaned: AIProfile = {
      ...active,
      name: trimmedName,
      baseUrl: active.baseUrl.trim(),
      model: active.providerKind === 'zhipu' ? (active.model.trim() || ZHIPU.model) : active.model.trim(),
      imageModel: active.providerKind === 'zhipu' ? (active.imageModel?.trim() || ZHIPU.imageModel) : active.imageModel?.trim(),
      apiKey: active.apiKey.trim(),
      updatedAt: Date.now()
    }
    const next = setActiveAIProfile(upsertAIProfile(latest, cleaned), cleaned.id)
    const persisted = await persist(next, seq)
    if (!persisted) return
    if ((draftVerRef.current[saveId] ?? 0) === saveVer) {
      clearDraft(saveId)
    }
    setAutoSavedId(null)
    if (seqRef.current === seq) {
      setMessage({
        zhipu: cleaned.apiKey ? '已保存。之后先问智谱，没回应就用本地规则。' : '已保存。还没填智谱 API Key，先用本地规则。',
        rules: '已保存，只用本地规则。',
        local: '已保存。之后先问本机接口，没回应就用本地规则。',
        custom: '已保存。之后先问你填的接口，没回应就用本地规则。'
      }[saveMode])
    }
  }

  const createProfile = async () => {
    const seq = ++seqRef.current
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const id = uid('ai')
    const profile = defaultProfile(newKind, id, newName)
    const next = setActiveAIProfile(upsertAIProfile(latest, profile), id)
    const persisted = await persist(next, seq)
    if (!persisted) return
    setAdding(false)
    setNewName('')
    if (seqRef.current === seq) {
      setMessage(`已新增「${profile.name}」`)
      toast(`已新增「${profile.name}」`)
    }
  }

  const duplicateCurrent = async () => {
    if (!active) return
    const seq = ++seqRef.current
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const newId = uid('ai')
    const copyName = `${active.name} 副本`
    const duped = duplicateAIProfile(latest, active.id, newId, copyName, Date.now())
    const next = setActiveAIProfile(duped, newId)
    const persisted = await persist(next, seq)
    if (!persisted) return
    if (seqRef.current === seq) {
      setMessage(`已复制为「${copyName}」`)
      toast(`已复制为「${copyName}」`)
    }
  }

  const deleteCurrent = async () => {
    if (!active) return
    const seq = ++seqRef.current
    const deletedId = active.id
    const deletedName = active.name
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const next = removeAIProfile(latest, deletedId)
    const persisted = await persist(next, seq)
    if (!persisted) return
    clearDraft(deletedId)
    const fallback = getActiveAIProfile(persisted)
    if (seqRef.current === seq) {
      const tip = fallback ? `已删除「${deletedName}」，已切到「${fallback.name}」` : `已删除「${deletedName}」，当前使用本地规则`
      setMessage(tip)
      toast(tip)
    }
  }

  const test = async () => {
    if (!active) return
    const seq = ++seqRef.current
    const testId = active.id
    const testVer = draftVerRef.current[testId] ?? 0
    const wasDirty = fieldsDirty
    setMessage(offline ? '正在测试，第一次要等模型载入' : '正在测试')
    const temp = setActiveAIProfile(upsertAIProfile(config, active), active.id)
    const result = await testAIConnection(temp, mode)
    if (seqRef.current !== seq) return
    if (result.ok && wasDirty) {
      const cleaned: AIProfile = {
        ...active,
        name: active.name.trim() || AI_PROVIDER_NAMES[active.providerKind],
        baseUrl: active.baseUrl.trim(),
        model: active.providerKind === 'zhipu' ? (active.model.trim() || ZHIPU.model) : active.model.trim(),
        imageModel: active.providerKind === 'zhipu' ? (active.imageModel?.trim() || ZHIPU.imageModel) : active.imageModel?.trim(),
        apiKey: active.apiKey.trim(),
        updatedAt: Date.now()
      }
      const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
      const next = setActiveAIProfile(upsertAIProfile(latest, cleaned), cleaned.id)
      const persisted = await persist(next, seq)
      if (!persisted || seqRef.current !== seq) return
      if ((draftVerRef.current[testId] ?? 0) === testVer) clearDraft(testId)
      setAutoSavedId(testId)
      setMessage('连接正常，已自动保存到本机，可以开始用了')
      return
    }
    setMessage(result.message)
  }

  const nativeAndroid = isNativeAndroid()
  const showLocal = (!nativeAndroid && typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname)) || mode === 'local'
  const modes = showLocal ? MODES : MODES.filter(([id]) => id !== 'local')
  const providerOptions = showLocal ? PROVIDER_OPTIONS : PROVIDER_OPTIONS.filter(([id]) => id !== 'local_magpie' && id !== 'local_model')
  const localUnavailable = nativeAndroid && mode === 'local'

  return <>
    <Card>
      <div className="ai-head">
        <label htmlFor="ai-profile-select" className="ai-head-label">当前 API 配置</label>
        <AIProfileSelect id="ai-profile-select" config={config} label="当前 API 配置" onChange={(id) => void switchProfile(id)} />
      </div>
      <div className="do-row ai-profile-actions">
        <Button onClick={() => setAdding((open) => !open)}>{adding ? '收起新增' : '新增'}</Button>
        <Button disabled={!active} onClick={() => void duplicateCurrent()}>复制</Button>
        <Button kind="danger" disabled={!active} onClick={() => void deleteCurrent()}>删除</Button>
      </div>
      {adding && <div className="ai-add-box">
        <Row wide title="配置名" htmlFor="ai-new-name"><input id="ai-new-name" type="text" placeholder="例如：备用智谱 / 公司网关" value={newName} onChange={(event) => setNewName(event.target.value)} /></Row>
        <Row wide title="提供商" htmlFor="ai-new-kind">
          <span className="ai-sel-wrap">
            <select id="ai-new-kind" className="ai-sel" aria-label="新配置提供商" value={newKind} onChange={(event) => setNewKind(event.target.value as AIProviderKind)}>
              {providerOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <span className="ai-sel-arrow" aria-hidden="true"><Icon name="down" small /></span>
          </span>
        </Row>
        <div className="do-row">
          <Button kind="pri" onClick={() => void createProfile()}>确认新增</Button>
          <Button onClick={() => { setAdding(false); setNewName('') }}>取消</Button>
        </div>
      </div>}
    </Card>
    <Card><Pick name="read-mode" label="识别方式" value={mode} options={modes} onChange={(value) => void switchMode(value)} /></Card>
    {nativeAndroid && mode !== 'local' && <p className="aside">「本机接口」只在电脑运行网页时转发本机模型，安卓应用里不可用；手机上请使用「智谱」「本地规则」或「自己的 Key」。</p>}
    <Card>
      {localUnavailable && <p className="msg bad" role="alert">「本机接口」只在电脑运行网页时转发本机模型，安卓应用里不可用。请改选「智谱」「本地规则」或「自己的 Key」。</p>}
      {!active && <Row title="当前没有可用配置" hint="将使用本地规则，点上方「新增」或选识别方式即可恢复" />}
      {active && <Row wide title="配置名" htmlFor="ai-profile-name"><input id="ai-profile-name" type="text" placeholder={AI_PROVIDER_NAMES[active.providerKind]} value={active.name} onChange={(event) => editActive({ name: event.target.value })} /></Row>}
      {active && activeKind === 'zhipu' && <>
        <Row wide title="智谱 Key" hint="默认仅存本机；可在「账号和同步」单独开启加密同步" htmlFor="ai-zhipu-key"><input id="ai-zhipu-key" type="password" autoComplete="off" placeholder="粘贴到这里" value={active.apiKey} onChange={(event) => editActive({ apiKey: event.target.value })} /><a className="btn" href={ZHIPU_KEYS_URL} target="_blank" rel="noreferrer">去申请</a></Row>
        <details open={models} onToggle={(event) => setModels(event.currentTarget.open)}><summary>换模型</summary>
          <Row wide title="文字模型" htmlFor="ai-zhipu-model"><input id="ai-zhipu-model" type="text" placeholder={ZHIPU.model} value={active.model} onChange={(event) => editActive({ model: event.target.value })} /></Row>
          <Row wide title="图片模型" htmlFor="ai-zhipu-image"><input id="ai-zhipu-image" type="text" placeholder={ZHIPU.imageModel} value={active.imageModel ?? ZHIPU.imageModel} onChange={(event) => editActive({ imageModel: event.target.value })} /></Row>
        </details>
      </>}
      {active && activeKind === 'rules' && <Row title="不用填任何东西" hint="识别不了图片" />}
      {active && mode === 'local' && <Row wide title="预设" hint={PRESET_NOTE[preset]}><Seg label="本机接口预设" value={preset} options={PRESETS} onChange={(value) => void switchProvider(value === 'model' ? 'local_model' : 'local_magpie', `已切换到${value === 'model' ? '本地模型' : 'Magpie DeepSeek'}`)} /></Row>}
      {active && (mode === 'local' || mode === 'custom') && <>
        <Row wide title="接口地址" htmlFor="ai-url"><input id="ai-url" type="url" placeholder={offline ? 'http://127.0.0.1:11434/v1' : mode === 'local' ? MAGPIE.baseUrl : 'https://api.example.com'} value={active.baseUrl} onChange={(event) => editActive({ baseUrl: event.target.value })} /></Row>
        <Row wide title="模型名" htmlFor="ai-model"><input id="ai-model" type="text" placeholder={offline ? '工具里显示的模型名' : mode === 'local' ? MAGPIE.model : '模型名'} value={active.model} onChange={(event) => editActive({ model: event.target.value })} /></Row>
        <Row wide title="Key" hint="默认仅存本机；可在「账号和同步」单独开启加密同步" htmlFor="ai-key"><input id="ai-key" type="password" autoComplete="off" placeholder={mode === 'local' ? '可以不填' : '粘贴到这里'} value={active.apiKey} onChange={(event) => editActive({ apiKey: event.target.value })} /></Row>
        {mode === 'local' && <Row wide title="思考强度" hint={offline ? '模型不支持就选「不指定」' : '越高越慢，默认「中」'}><Seg label="思考强度" value={active.effort ?? ''} options={offline ? OFFLINE_EFFORTS : DEEPSEEK_EFFORTS} onChange={(effort) => editActive({ effort })} /></Row>}
      </>}
      <div className="do-row">
        {fieldsDirty && <span className="mu sm unsaved">有改动还没保存</span>}
        <Button kind="pri" disabled={(!fieldsDirty && autoSavedId !== active?.id) || localUnavailable || !active} onClick={() => void save()}>保存</Button>
        {active && mode !== 'rules' && <Button disabled={localUnavailable} onClick={() => void test()}>测试连接</Button>}
        {active && activeKind === 'zhipu' && <Button onClick={() => { editActive({ model: ZHIPU.model, imageModel: ZHIPU.imageModel }); setModels(true); setMessage('已换回默认模型，点「保存」生效。') }}>恢复默认模型</Button>}
        {active && mode === 'local' && <Button onClick={() => editActive(offline ? { baseUrl: OFFLINE.baseUrl, model: OFFLINE.model, apiKey: OFFLINE.apiKey, effort: OFFLINE.effort } : { baseUrl: MAGPIE.baseUrl, model: MAGPIE.model, apiKey: MAGPIE.apiKey, effort: MAGPIE.effort })}>{offline ? '清空' : '恢复默认'}</Button>}
      </div>
      {message && <p className="msg" role="status">{message}</p>}
      {!message && active && activeKind === 'zhipu' && !active.apiKey.trim() && <p className="msg" role="status">还没填智谱 API Key，先用本地规则。</p>}
    </Card>
  </>
}
