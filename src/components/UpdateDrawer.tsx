import { useApp, type InAppUpdateState } from '../app-context'
import { Button, FootBar } from './kit'
import { ReleaseNotes } from './ReleaseNotes'
import { Drawer } from './ui'
import { canUseInAppNativeInstaller, formatBytes, type PostUpdateNotice, type ReleaseInfo } from '../lib/appUpdate'
import { dayLabel, toISO } from '../lib/date'
import { builtinReleaseNotesFor } from '../lib/releaseNotes'

export function formatReleasePublishedDate(iso: string | null): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '' : dayLabel(toISO(parsed))
}

export function UpdateInstallControls({
  release,
  state,
  onStart,
  onCancel,
  onOpenPermission,
  onRetryInstall
}: {
  release: ReleaseInfo
  state: InAppUpdateState
  onStart: () => void
  onCancel: () => void
  onOpenPermission: () => void
  onRetryInstall: () => void
}) {
  const nativeCapable = canUseInAppNativeInstaller()
  const active = state.version === release.version
  const phase = active ? state.phase : 'idle'
  const progress = active ? state.progress : null
  const percent = progress?.percent ?? null
  const receivedLabel = progress ? formatBytes(progress.receivedBytes) : ''
  const totalLabel = progress && progress.totalBytes > 0
    ? formatBytes(progress.totalBytes)
    : (release.apk ? formatBytes(release.apk.size) : '')

  return <div className="upd-box">
    {phase === 'downloading' && <div className="upd-progress" role="status" aria-live="polite">
      <div className="upd-progress-head">
        <span>正在应用内下载安装包…</span>
        <span className="num">{percent !== null ? `${percent}%` : (receivedLabel || '准备中')}</span>
      </div>
      <div className="upd-track" aria-hidden="true">
        <div className={`upd-fill ${percent === null ? 'indet' : ''}`} style={percent !== null ? { transform: `scaleX(${Math.max(0, Math.min(100, percent)) / 100})` } : undefined} />
      </div>
      {(receivedLabel || totalLabel) && <p className="mu sm">
        {receivedLabel || '0 B'}{totalLabel ? ` / ${totalLabel}` : ''} · 下载完成后将自动唤起系统安装
      </p>}
    </div>}

    {phase === 'permission-required' && <div className="upd-perm" role="status">
      <p><b>安装包已下载完成，需开启安装权限</b></p>
      <p className="mu sm">请前往系统设置允许「日拾」安装未知来源应用，返回后点击「继续安装」即可直接覆盖升级，无需重新下载。</p>
    </div>}

    {phase === 'installer-launched' && <p className="msg" role="status">
      已唤起系统安装界面，请按系统提示完成升级（本机账本与设置会自动保留）。
    </p>}

    {phase === 'web-downloaded' && <p className="msg" role="status">
      更新包 {state.fileName || release.apk?.name || ''} 已下载到本机；Android 手机内打开安装包可直接升级，网页版刷新即可同步最新页面。
    </p>}

    {phase === 'error' && state.error && <p className="msg bad" role="alert">
      {state.error}
    </p>}

    <div className="do-row upd-actions">
      {phase === 'downloading' ? (
        <Button onClick={onCancel}>取消下载</Button>
      ) : phase === 'permission-required' ? (
        <>
          <Button kind="pri" onClick={onOpenPermission}>去开启安装权限</Button>
          <Button onClick={onRetryInstall}>已授权，继续安装</Button>
        </>
      ) : phase === 'installer-launched' ? (
        <>
          <Button kind="pri" onClick={onRetryInstall}>再次打开安装器</Button>
          <Button kind="ghost" onClick={onStart}>重新下载</Button>
        </>
      ) : (
        <Button kind="pri" disabled={!release.apk} onClick={onStart}>
          {phase === 'error'
            ? '重试应用内下载'
            : nativeCapable
              ? '立即更新（下载并安装）'
              : '应用内下载安装包'}
        </Button>
      )}
    </div>
  </div>
}

export function UpdateDrawer({ pushed = false, onClose }: { pushed?: boolean; onClose: () => void }) {
  const {
    appVersion,
    appUpdate,
    updateInstallState,
    startInAppUpdate,
    cancelInAppUpdate,
    retryInAppInstall,
    openInstallPermission,
    dismissUpdate
  } = useApp()

  if (appUpdate?.status !== 'update-available') return null
  const { latest, isMajor } = appUpdate
  const published = formatReleasePublishedDate(latest.publishedAt)
  const apkSize = latest.apk ? formatBytes(latest.apk.size) : ''
  const downloading = updateInstallState.phase === 'downloading' && updateInstallState.version === latest.version

  return <Drawer
    wide
    inlineFeedback={false}
    title={isMajor ? `重大更新 v${latest.version}` : `发现新版本 v${latest.version}`}
    sub={`当前版本 v${appVersion} → 最新版本 v${latest.version}`}
    onClose={() => { if (!downloading) onClose() }}
  >
    <div className="upd-drawer" data-update-major={isMajor ? 'true' : 'false'} data-update-pushed={pushed ? 'true' : 'false'}>
      <div className="upd-meta">
        {isMajor && <span className="upd-badge">重大更新</span>}
        {latest.apk && <span className="mu sm">{latest.apk.name}</span>}
        {apkSize && <span className="mu sm">{apkSize}</span>}
        {published && <span className="mu sm">发布于 {published}</span>}
      </div>

      <ReleaseNotes
        body={latest.body}
        fallback="本次更新包含功能改进与稳定性优化，建议及时升级。"
      />

      <UpdateInstallControls
        release={latest}
        state={updateInstallState}
        onStart={() => void startInAppUpdate(latest)}
        onCancel={cancelInAppUpdate}
        onOpenPermission={() => void openInstallPermission()}
        onRetryInstall={() => void retryInAppInstall()}
      />

      <p className="foot-note">全程在应用内下载并唤起系统安装，无需跳转外部浏览器；覆盖安装会完整保留本机账本与设置。</p>

      <FootBar>
        {!downloading && (
          <Button kind="ghost" onClick={() => { dismissUpdate(latest.version); onClose() }}>
            暂不提醒此版本
          </Button>
        )}
        <span className="sp" />
        <Button disabled={downloading} onClick={onClose}>稍后再说</Button>
      </FootBar>
    </div>
  </Drawer>
}

export function PostUpdateDrawer({ notice, onClose }: { notice: PostUpdateNotice; onClose: () => void }) {
  const published = formatReleasePublishedDate(notice.release?.publishedAt ?? null)
  const body = notice.release?.body?.trim() || builtinReleaseNotesFor(notice.currentVersion)

  return <Drawer
    wide
    inlineFeedback={false}
    title={`已更新至 v${notice.currentVersion}`}
    sub={`从 v${notice.previousVersion} 升级完成${published ? ` · 发布于 ${published}` : ''}`}
    onClose={onClose}
  >
    <div className="upd-drawer upd-whats-new" data-update-post="true" data-update-version={notice.currentVersion}>
      <div className="upd-meta">
        <span className="upd-badge upd-badge-done">已完成更新</span>
        <span className="mu sm">本机账本、图片与个人设置均已完整保留</span>
      </div>

      <ReleaseNotes
        body={body}
        fallback="本次更新包含体验优化与稳定性修复，祝你记录顺手。"
      />

      <FootBar>
        <span className="sp" />
        <Button kind="pri" onClick={onClose}>知道了，开始使用</Button>
      </FootBar>
    </div>
  </Drawer>
}
