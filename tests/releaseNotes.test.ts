import { describe, expect, it } from 'vitest'
import { builtinReleaseNotesFor, parseReleaseNotes, releaseNotesToPlainText } from '../src/lib/releaseNotes'

describe('ReleaseNotes Markdown 解析与可读化', () => {
  it('将 Markdown 标题、列表、加粗、行内代码、链接与引用转为结构化块且不残留裸语法', () => {
    const raw = [
      '## ✨ 本次更新亮点',
      '',
      '- **界面焕新**：优化了 `首页` 卡片层级与呼吸感 (#42)',
      '- 支持 [应用内更新](https://github.com/arrry-07/rishi-ledger/releases) 与 *离线兜底*',
      '- [x] 修复 `登录中` 偶发卡住问题',
      '',
      '### 体验说明',
      '> 升级后原有账本与图片会自动保留。',
      '',
      '1. 先检查网络',
      '2. 再点击同步',
      '',
      '---',
      '**Full Changelog**: https://github.com/arrry-07/rishi-ledger/compare/v0.2.7...v0.2.8'
    ].join('\n')

    const blocks = parseReleaseNotes(raw)
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'list', 'heading', 'quote', 'list'])
    expect(blocks[0]).toEqual({ kind: 'heading', level: 2, text: '✨ 本次更新亮点' })
    expect(blocks[1].kind === 'list' && blocks[1].ordered).toBe(false)
    expect(blocks[4].kind === 'list' && blocks[4].ordered).toBe(true)

    const plain = releaseNotesToPlainText(raw)
    expect(plain).toContain('本次更新亮点')
    expect(plain).toContain('界面焕新：优化了 首页 卡片层级与呼吸感')
    expect(plain).toContain('支持 应用内更新 与 离线兜底')
    expect(plain).toContain('修复 登录中 偶发卡住问题')
    expect(plain).toContain('升级后原有账本与图片会自动保留。')
    expect(plain).not.toContain('##')
    expect(plain).not.toContain('**')
    expect(plain).not.toContain('`')
    expect(plain).not.toContain('Full Changelog')
    expect(plain).not.toContain('https://')
    expect(plain).not.toContain('(#42)')
    expect(plain).not.toContain('[x]')
  })

  it('内置版本兜底文案面向普通用户且无裸露 Markdown', () => {
    const notes = builtinReleaseNotesFor('0.2.8')
    const plain = releaseNotesToPlainText(notes)
    expect(plain).toContain('本次更新亮点')
    expect(plain).not.toContain('##')
    expect(plain).not.toContain('**')
  })
})
