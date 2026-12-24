import { useEffect, useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Pick, Row } from '../../components/kit'
import { Seg } from '../../components/ui'
import { repository } from '../../db/repository'
import { DEEPSEEK_EFFORTS, EMPTY_CONFIG, localPoint, MAGPIE, modeOf, OFFLINE, OFFLINE_EFFORTS, testAIConnection, ZHIPU, zhipuPoint, type AIConfig, type Endpoint, type LocalPreset, type ParseMode } from '../../domain/nlp/aiAdapter'
import { isNativeAndroid } from '../../lib/nativeAndroid'

const ZHIPU_KEYS_URL = 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys'
const MODES: ReadonlyArray<readonly [ParseMode, string, string]> = [
  ['zhipu', '智谱', '免费，更懂「AA 了 120 我出一半」。点「记下」时那段话、点「读取图片」时图片和文字会发给智谱，由本站转发，不保存。没填 Key 就一直用本地规则。'],
  ['rules', '本地规则', '不联网，什么都不发，边写边列。绕一点的说法会请你核对。'],
  ['local', '本机接口', '转发到这台电脑上的模型服务。要用 npm run dev 或 npm run preview 打开页面才能转发。'],
  ['custom', '自己的 Key', '接任何兼容 OpenAI 格式、允许浏览器直连的接口。那段话会发给你填的接口。']
]
const PRESET_NOTE: Record<LocalPreset, string> = {
  magpie: '用这台电脑上 Magpie 里的 DeepSeek，不用填 Key。DeepSeek 在云端运行，那段话会由 Magpie 发出去。',
  model: '用在这台电脑上运行的模型，装好 Ollama、LM Studio 这类工具后填地址和模型名，那段话不出这台电脑。应用不会替你安装或下载模型。'
}
const PRESETS = [['magpie', 'Magpie DeepSeek'], ['model', '本地模型']] as const

const MODE_NAMES: Record<ParseMode, string> = { zhipu: '智谱', rules: '本地规则', local: '本机接口', custom: '自己的 Key' }
const filled = (saved: AIConfig | undefined): AIConfig => saved ? { ...EMPTY_CONFIG, ...saved, mode: modeOf(saved), zhipu: zhipuPoint(saved) } : EMPTY_CONFIG

export function ReadPanel() {
  const { snapshot, refresh, toast } = useApp()
  const known = snapshot.meta.find((item) => item.key === 'aiConfig')?.value as AIConfig | undefined
  const [saved, setSaved] = useState<AIConfig>(() => filled(known))
  const [config, setConfig] = useState<AIConfig>(() => filled(known))
  const [message, setMessage] = useState('')
  const [models, setModels] = useState(false)
  // 另一个标签页可能刚改过：以库里的为准，免得保存时用旧的盖掉
  useEffect(() => {
    let alive = true
    void repository.getMeta<AIConfig>('aiConfig').then((latest) => {
      if (alive && JSON.stringify(latest) !== JSON.stringify(known)) {
        const next = filled(latest)
        setSaved(next)
        setConfig(next)
      }
    })
    return () => { alive = false }
  }, [])
  const mode = modeOf(config)
  const preset = config.preset ?? 'magpie'
  const offline = mode === 'local' && preset === 'model'
  const point = mode === 'local' ? localPoint(config) : config
  const zhipu = { ...ZHIPU, ...config.zhipu }
  const savedPreset = saved.preset ?? 'magpie'
  const savedPoint = mode === 'local' ? localPoint({ ...saved, preset }) : saved
  const savedZhipu = { ...ZHIPU, ...saved.zhipu }
  const fieldsDirty = mode === 'zhipu'
    ? zhipu.apiKey !== savedZhipu.apiKey || zhipu.model !== savedZhipu.model || zhipu.imageModel !== savedZhipu.imageModel
    : mode === 'local'
      ? preset !== savedPreset || point.baseUrl !== savedPoint.baseUrl || point.model !== savedPoint.model || point.apiKey !== savedPoint.apiKey || (point.effort ?? '') !== (savedPoint.effort ?? '')
      : mode === 'custom'
        ? config.baseUrl !== saved.baseUrl || config.model !== saved.model || config.apiKey !== saved.apiKey
        : false
  const put = (patch: Partial<AIConfig>) => { setConfig((current) => ({ ...current, ...patch })); setMessage('') }
  const set = (patch: Partial<Endpoint>) => put(mode !== 'local' ? patch : { [offline ? 'offline' : 'local']: { ...point, ...patch } })
  const setZhipu = (patch: Partial<typeof ZHIPU>) => put({ zhipu: { ...zhipu, ...patch } })
  const switchMode = async (next: ParseMode) => {
    setConfig((current) => ({ ...current, mode: next, enabled: next !== 'rules' }))
    const latest = filled(await repository.getMeta<AIConfig>('aiConfig'))
    const stored: AIConfig = { ...latest, mode: next, enabled: next !== 'rules' }
    await repository.setMeta('aiConfig', stored)
    setSaved(stored)
    await refresh()
    const tip = `已改用${MODE_NAMES[next]}`
    setMessage(tip)
    toast(tip)
  }
  const save = async () => {
    if (mode !== 'rules' && mode !== 'zhipu' && (!point.baseUrl.trim() || !point.model.trim())) { setMessage('请先填写接口地址和模型名'); return }
    const next: AIConfig = { ...config, mode, enabled: mode !== 'rules', zhipu: { ...zhipu, apiKey: zhipu.apiKey.trim() } }
    await repository.setMeta('aiConfig', next)
    setConfig(next)
    setSaved(next)
    await refresh()
    setMessage({ zhipu: next.zhipu!.apiKey.trim() ? '已保存。之后先问智谱，没回应就用本地规则。' : '已保存。还没填智谱 API Key，先用本地规则。', rules: '已保存，只用本地规则。', local: '已保存。之后先问本机接口，没回应就用本地规则。', custom: '已保存。之后先问你填的接口，没回应就用本地规则。' }[mode])
  }
  const test = async () => { setMessage(offline ? '正在测试，第一次要等模型载入' : '正在测试'); setMessage((await testAIConnection(config, mode)).message) }
  const nativeAndroid = isNativeAndroid()
  const showLocal = (!nativeAndroid && typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname)) || mode === 'local'
  const modes = showLocal ? MODES : MODES.filter(([id]) => id !== 'local')
  const localUnavailable = nativeAndroid && mode === 'local'
  return <>
    <Card><Pick name="read-mode" label="识别方式" value={mode} options={modes} onChange={(value) => void switchMode(value)} /></Card>
    {nativeAndroid && mode !== 'local' && <p className="aside">「本机接口」只在电脑运行网页时转发本机模型，安卓应用里不可用；手机上请使用「智谱」「本地规则」或「自己的 Key」。</p>}
    <Card>
      {localUnavailable && <p className="msg bad" role="alert">「本机接口」只在电脑运行网页时转发本机模型，安卓应用里不可用。请改选「智谱」「本地规则」或「自己的 Key」。</p>}
      {mode === 'zhipu' && <>
        <Row wide title="智谱 Key" hint="只存在这台设备上，不进备份和同步，其他设备要各填一次" htmlFor="ai-zhipu-key"><input id="ai-zhipu-key" type="password" autoComplete="off" placeholder="粘贴到这里" value={zhipu.apiKey} onChange={(event) => setZhipu({ apiKey: event.target.value })} /><a className="btn" href={ZHIPU_KEYS_URL} target="_blank" rel="noreferrer">去申请</a></Row>
        <details open={models} onToggle={(event) => setModels(event.currentTarget.open)}><summary>换模型</summary>
          <Row wide title="文字模型" htmlFor="ai-zhipu-model"><input id="ai-zhipu-model" type="text" placeholder={ZHIPU.model} value={zhipu.model} onChange={(event) => setZhipu({ model: event.target.value })} /></Row>
          <Row wide title="图片模型" htmlFor="ai-zhipu-image"><input id="ai-zhipu-image" type="text" placeholder={ZHIPU.imageModel} value={zhipu.imageModel} onChange={(event) => setZhipu({ imageModel: event.target.value })} /></Row>
        </details>
      </>}
      {mode === 'rules' && <Row title="不用填任何东西" hint="识别不了图片" />}
      {mode === 'local' && <Row wide title="预设" hint={PRESET_NOTE[preset]}><Seg label="本机接口预设" value={preset} options={PRESETS} onChange={(value) => put({ preset: value })} /></Row>}
      {(mode === 'local' || mode === 'custom') && <>
        <Row wide title="接口地址" htmlFor="ai-url"><input id="ai-url" type="url" placeholder={offline ? 'http://127.0.0.1:11434/v1' : mode === 'local' ? MAGPIE.baseUrl : 'https://api.example.com'} value={point.baseUrl} onChange={(event) => set({ baseUrl: event.target.value })} /></Row>
        <Row wide title="模型名" htmlFor="ai-model"><input id="ai-model" type="text" placeholder={offline ? '工具里显示的模型名' : mode === 'local' ? MAGPIE.model : '模型名'} value={point.model} onChange={(event) => set({ model: event.target.value })} /></Row>
        <Row wide title="Key" hint="只存在这台设备上，不进备份和同步" htmlFor="ai-key"><input id="ai-key" type="password" autoComplete="off" placeholder={mode === 'local' ? '可以不填' : '粘贴到这里'} value={point.apiKey} onChange={(event) => set({ apiKey: event.target.value })} /></Row>
        {mode === 'local' && <Row wide title="思考强度" hint={offline ? '模型不支持就选「不指定」' : '越高越慢，默认「中」'}><Seg label="思考强度" value={point.effort ?? ''} options={offline ? OFFLINE_EFFORTS : DEEPSEEK_EFFORTS} onChange={(effort) => set({ effort })} /></Row>}
      </>}
      <div className="do-row">{fieldsDirty && <span className="mu sm unsaved">有改动还没保存</span>}<Button kind="pri" disabled={!fieldsDirty || localUnavailable} onClick={() => void save()}>保存</Button>{mode !== 'rules' && <Button disabled={localUnavailable} onClick={() => void test()}>测试连接</Button>}{mode === 'zhipu' && <Button onClick={() => { setZhipu({ model: ZHIPU.model, imageModel: ZHIPU.imageModel }); setModels(true); setMessage('已换回默认模型，点「保存」生效。') }}>恢复默认模型</Button>}{mode === 'local' && <Button onClick={() => put(offline ? { offline: OFFLINE } : { local: MAGPIE })}>{offline ? '清空' : '恢复默认'}</Button>}</div>
      {message && <p className="msg" role="status">{message}</p>}
      {!message && mode === 'zhipu' && !zhipu.apiKey.trim() && <p className="msg" role="status">还没填智谱 API Key，先用本地规则。</p>}
    </Card>
  </>
}
