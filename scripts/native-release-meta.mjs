import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-(next)\.(\d+))?$/

export function parseVersionProperties(content) {
  const map = new Map()
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 0) continue
    map.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  const major = Number(map.get('versionMajor'))
  const minor = Number(map.get('versionMinor'))
  const patch = Number(map.get('versionPatch'))
  const prereleaseTag = (map.get('prereleaseTag') ?? '').trim()
  const prereleaseSeq = Number(map.get('prereleaseSeq') ?? (prereleaseTag ? '1' : '99'))
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch) || minor >= 100 || patch >= 100) {
    throw new Error('android-native/version.properties 版本号无效')
  }
  if (!Number.isInteger(prereleaseSeq) || prereleaseSeq < 0 || prereleaseSeq > 99) {
    throw new Error('android-native/version.properties prereleaseSeq 需在 0..99 之间')
  }
  const version = prereleaseTag ? `${major}.${minor}.${patch}-${prereleaseTag}` : `${major}.${minor}.${patch}`
  const versionCode = major * 1_000_000 + minor * 10_000 + patch * 100 + prereleaseSeq
  return { major, minor, patch, prereleaseTag, prereleaseSeq, version, versionCode }
}

export function resolveNativeReleaseMeta({ propsContent, tag }) {
  const base = parseVersionProperties(propsContent)
  const targetRaw = tag ? String(tag).trim() : `v${base.version}`
  if (!targetRaw.startsWith('v')) {
    throw new Error(`发布标签必须以 v 开头（例如 v${base.version}），收到：${targetRaw}`)
  }
  const match = SEMVER_RE.exec(targetRaw)
  if (!match) {
    throw new Error(`不支持的 Android 原生发布标签格式：${targetRaw}（仅支持 vX.Y.Z 或 vX.Y.Z-next.N）`)
  }
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  const isNext = match[4] === 'next'
  const seq = isNext ? Number(match[5]) : 99
  if (seq < 1 || seq > 99 || (isNext && seq >= 99)) {
    throw new Error(`next 预发序号需在 1..98 之间，收到：${targetRaw}`)
  }
  const version = isNext ? `${major}.${minor}.${patch}-next.${seq}` : `${major}.${minor}.${patch}`
  if (tag && version !== base.version) {
    throw new Error(`发布标签 ${targetRaw} 与 android-native/version.properties (${base.version}) 不一致`)
  }
  const versionCode = major * 1_000_000 + minor * 10_000 + patch * 100 + seq
  const flavor = isNext ? 'next' : 'prod'
  const gradleTask = isNext ? ':app:assembleNextRelease' : ':app:assembleProdRelease'
  const gradleLintTask = isNext ? ':app:lintNextRelease' : ':app:lintProdRelease'
  const gradleTestTask = isNext ? 'testNextReleaseUnitTest' : 'testProdReleaseUnitTest'
  const apkRelPath = isNext
    ? 'android-native/app/build/outputs/apk/next/release/app-next-release.apk'
    : 'android-native/app/build/outputs/apk/prod/release/app-prod-release.apk'
  const apkFilename = isNext ? `rishi-android-next-v${version}.apk` : `rishi-android-v${version}.apk`
  return {
    version,
    tag: `v${version}`,
    versionCode,
    prerelease: isNext,
    flavor,
    applicationId: isNext ? 'dev.rishi.ledger.next' : 'dev.rishi.ledger',
    gradleTask,
    gradleLintTask,
    gradleTestTask,
    apkRelPath,
    apkFilename,
  }
}

function main() {
  const args = process.argv.slice(2)
  let tag = ''
  let githubOutput = ''
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--tag') tag = args[++i] ?? ''
    else if (args[i] === '--github-output') githubOutput = args[++i] ?? ''
  }
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const propsContent = readFileSync(path.join(rootDir, 'android-native', 'version.properties'), 'utf8')
  const meta = resolveNativeReleaseMeta({ propsContent, tag: tag || undefined })
  if (githubOutput) {
    const lines = [
      `version=${meta.version}`,
      `tag=${meta.tag}`,
      `version_code=${meta.versionCode}`,
      `prerelease=${meta.prerelease}`,
      `flavor=${meta.flavor}`,
      `application_id=${meta.applicationId}`,
      `gradle_task=${meta.gradleTask}`,
      `gradle_lint_task=${meta.gradleLintTask}`,
      `gradle_test_task=${meta.gradleTestTask}`,
      `apk_rel_path=${meta.apkRelPath}`,
      `apk_filename=${meta.apkFilename}`,
    ]
    appendFileSync(githubOutput, `${lines.join('\n')}\n`, 'utf8')
  }
  console.log(JSON.stringify(meta, null, 2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
