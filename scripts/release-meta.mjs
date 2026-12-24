import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

export function parseSemver(raw) {
  const match = SEMVER_RE.exec(String(raw ?? '').trim())
  if (!match) throw new Error(`无效的语义化版本号：${raw}`)
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  const prerelease = match[4] ?? ''
  if (minor >= 100 || patch >= 100) {
    throw new Error(`版本号 minor/patch 需小于 100 以保证 versionCode 单调递增：${raw}`)
  }
  return {
    major,
    minor,
    patch,
    prerelease,
    version: `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ''}`,
    baseVersion: `${major}.${minor}.${patch}`
  }
}

export function computeVersionCode(raw) {
  const { major, minor, patch } = parseSemver(raw)
  return major * 10000 + minor * 100 + patch
}

export function resolveReleaseMeta({ packageVersion, tag }) {
  const pkg = parseSemver(packageVersion)
  const target = tag ? parseSemver(tag) : pkg
  if (tag && !String(tag).trim().startsWith('v')) {
    throw new Error(`发布标签必须以 v 开头（例如 v${pkg.version}），收到：${tag}`)
  }
  if (tag && target.version !== pkg.version) {
    throw new Error(`发布标签 ${tag} 与 package.json 版本 ${pkg.version} 不一致，请先同步版本号再打标`)
  }
  const versionCode = computeVersionCode(target.version)
  return {
    version: target.version,
    tag: `v${target.version}`,
    versionCode,
    prerelease: Boolean(target.prerelease),
    apkFilename: `rishi-android-v${target.version}.apk`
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
  const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
  const meta = resolveReleaseMeta({ packageVersion: pkg.version, tag: tag || undefined })
  if (githubOutput) {
    const lines = [
      `version=${meta.version}`,
      `tag=${meta.tag}`,
      `version_code=${meta.versionCode}`,
      `prerelease=${meta.prerelease}`,
      `apk_filename=${meta.apkFilename}`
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
