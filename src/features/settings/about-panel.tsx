import { useApp } from '../../app-context'
import { Button, Card, Row } from '../../components/kit'
import { ReleaseNotes } from '../../components/ReleaseNotes'
import { formatReleasePublishedDate, UpdateInstallControls } from '../../components/UpdateDrawer'
import { DEFAULT_GITHUB_REPO, formatBytes } from '../../lib/appUpdate'
import { isNativeAndroid } from '../../lib/nativeAndroid'

export function AboutPanel() {
  const {
    appVersion,
    appBuild,
    appUpdate,
    checkingUpdate,
    checkUpdate,
    dismissUpdate,
    dismissedUpdateVersion,
    updateInstallState,
    startInAppUpdate,
    cancelInAppUpdate,
    retryInAppInstall,
    openInstallPermission,
    openUpdateDrawer
  } = useApp()
  const nativeAndroid = isNativeAndroid()
  const latest = appUpdate && (appUpdate.status === 'update-available' || appUpdate.status === 'up-to-date') ? appUpdate.latest : null
  const published = latest ? formatReleasePublishedDate(latest.publishedAt) : ''
  const apkSize = latest?.apk ? formatBytes(latest.apk.size) : ''
  const versionHint = nativeAndroid
    ? `Android 应用${appBuild ? ` · 构建号 ${appBuild}` : ''}`
    : '网页版 · 访问线上地址会自动同步最新页面'

  return <>
    <Card>
      <Row title={`日拾 v${appVersion}`} hint={versionHint}>
        <Button kind="pri" disabled={checkingUpdate} onClick={() => void checkUpdate()}>
          {checkingUpdate ? '正在检查…' : '检查更新'}
        </Button>
      </Row>
      {appUpdate?.status === 'up-to-date' && <p className="msg" role="status">
        当前已是最新版本（v{appUpdate.latest.version}{published ? `，发布于 ${published}` : ''}）。
      </p>}
      {appUpdate?.status === 'no-release' && <p className="msg" role="status">
        当前暂无正式发布版本。
      </p>}
      {appUpdate?.status === 'error' && <p className="msg bad" role="alert">
        {appUpdate.message}
      </p>}
    </Card>

    {appUpdate?.status === 'update-available' && latest && <Card
      title={appUpdate.isMajor ? `发现重大更新 v${latest.version}` : `发现新版本 v${latest.version}`}
      extra={appUpdate.isMajor && <span className="upd-badge">重大更新</span>}
    >
      <Row
        wide
        title={latest.apk ? latest.apk.name : latest.name}
        hint={[published && `发布于 ${published}`, apkSize && `大小 ${apkSize}`].filter(Boolean).join(' · ') || '可直接在应用内完成更新'}
      >
        <Button onClick={() => openUpdateDrawer()}>更新详情</Button>
        {dismissedUpdateVersion !== latest.version && (
          <Button kind="ghost" onClick={() => dismissUpdate(latest.version)}>暂不提醒</Button>
        )}
      </Row>
      {latest.body && <ReleaseNotes body={latest.body} />}
      <UpdateInstallControls
        release={latest}
        state={updateInstallState}
        onStart={() => void startInAppUpdate(latest)}
        onCancel={cancelInAppUpdate}
        onOpenPermission={() => void openInstallPermission()}
        onRetryInstall={() => void retryInAppInstall()}
      />
      <p className="foot-note">全程在应用内检查、下载并唤起系统安装，不跳转外部浏览器；覆盖升级会自动保留本机账本与设置。</p>
    </Card>}

    <Card title="应用内更新说明">
      <Row
        wide
        title="自动检查与大版本推送"
        hint={`来源仓库 ${DEFAULT_GITHUB_REPO}。有重大更新时进入主页会推送提示一次；点击「立即更新」即可在应用内下载 APK 并调起系统安装。`}
      />
    </Card>
  </>
}
