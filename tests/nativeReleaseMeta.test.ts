import { describe, expect, it } from 'vitest'
import { parseVersionProperties, resolveNativeReleaseMeta } from '../scripts/native-release-meta.mjs'

describe('scripts/native-release-meta.mjs', () => {
  it('computes strictly monotonic versionCode for next and prod releases', () => {
    const next1 = resolveNativeReleaseMeta({
      propsContent: 'versionMajor=1\nversionMinor=0\nversionPatch=0\nprereleaseTag=next.1\nprereleaseSeq=1\n',
      tag: 'v1.0.0-next.1',
    })
    const next2 = resolveNativeReleaseMeta({
      propsContent: 'versionMajor=1\nversionMinor=0\nversionPatch=0\nprereleaseTag=next.2\nprereleaseSeq=2\n',
      tag: 'v1.0.0-next.2',
    })
    const prod = resolveNativeReleaseMeta({
      propsContent: 'versionMajor=1\nversionMinor=0\nversionPatch=0\nprereleaseTag=\nprereleaseSeq=99\n',
      tag: 'v1.0.0',
    })

    expect(next1.versionCode).toBe(1_000_001)
    expect(next2.versionCode).toBe(1_000_002)
    expect(prod.versionCode).toBe(1_000_099)
    expect(next1.applicationId).toBe('dev.rishi.ledger.next')
    expect(prod.applicationId).toBe('dev.rishi.ledger')
    expect(next1.prerelease).toBe(true)
    expect(prod.prerelease).toBe(false)
    expect(next1.versionCode).toBeLessThan(next2.versionCode)
    expect(next2.versionCode).toBeLessThan(prod.versionCode)
  })

  it('rejects tag mismatch and invalid prerelease sequence', () => {
    expect(() =>
      resolveNativeReleaseMeta({
        propsContent: 'versionMajor=1\nversionMinor=0\nversionPatch=0\nprereleaseTag=\nprereleaseSeq=99\n',
        tag: 'v1.0.1',
      }),
    ).toThrow('不一致')

    expect(() =>
      parseVersionProperties('versionMajor=1\nversionMinor=0\nversionPatch=0\nprereleaseTag=next.99\nprereleaseSeq=100\n'),
    ).toThrow('prereleaseSeq')
  })
})
