import { useApp } from '../../app-context'
import { Button, Card, Row } from '../../components/kit'
import { DEFAULT_GITHUB_REPO, formatBytes, openExternalUrl, releasesPageUrl } from '../../lib/appUpdate'
import { dayLabel, toISO } from '../../lib/date'
import { isNativeAndroid } from '../../lib/nativeAndroid'

function formatPublishedDate(iso: string | null): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '' : dayLabel(toISO(parsed))
}

export function AboutPanel() {
  const { appVersion, appBuild, appUpdate, checkingUpdate, checkUpdate, dismissUpdate, dismissedUpdateVersion } = useApp()
  const nativeAndroid = isNativeAndroid()
  const releasesUrl = appUpdate?.releasesUrl ?? releasesPageUrl(DEFAULT_GITHUB_REPO)
  const latest = appUpdate && (appUpdate.status === 'update-available' || appUpdate.status === 'up-to-date') ? appUpdate.latest : null
  const published = latest ? formatPublishedDate(latest.publishedAt) : ''
  const apkSize = latest?.apk ? formatBytes(latest.apk.size) : ''
  const downloadTarget = latest?.apk?.downloadUrl ?? latest?.htmlUrl ?? releasesUrl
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
        GitHub Releases 还没有正式发布版本。
      </p>}
      {appUpdate?.status === 'error' && <p className="msg bad" role="alert">
        {appUpdate.message}
      </p>}
    </Card>

    {appUpdate?.status === 'update-available' && latest && <Card title={`发现新版本 v${latest.version}`}>
      <Row
        wide
        title={latest.apk ? latest.apk.name : latest.name}
        hint={[published && `发布于 ${published}`, apkSize && `大小 ${apkSize}`].filter(Boolean).join(' · ') || '可前往 GitHub Releases 下载安装包'}
      >
        <Button kind="pri" onClick={() => openExternalUrl(downloadTarget)}>
          {latest.apk ? '下载安装包' : '前往下载'}
        </Button>
        <Button onClick={() => openExternalUrl(latest.htmlUrl)}>查看发布页</Button>
        {dismissedUpdateVersion !== latest.version && (
          <Button kind="ghost" onClick={() => dismissUpdate(latest.version)}>暂不提醒</Button>
        )}
      </Row>
      {latest.body && <pre className="release-notes">{latest.body}</pre>}
      {nativeAndroid && <p className="foot-note">下载完成后点击 APK 安装包即可覆盖升级，本机账本与设置会保留。</p>}
    </Card>}

    <Card title="发布渠道">
      <Row title="GitHub Releases" hint={DEFAULT_GITHUB_REPO}>
        <Button onClick={() => openExternalUrl(releasesUrl)}>打开发布页</Button>
      </Row>
    </Card>
  </>
}
