export type ReleaseInline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'em'; text: string }
  | { kind: 'code'; text: string }

export type ReleaseBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'list'; ordered: boolean; items: ReleaseInline[][] }
  | { kind: 'paragraph'; runs: ReleaseInline[] }
  | { kind: 'quote'; runs: ReleaseInline[] }

/** 剥离常见开发者噪音（如 GitHub 自动生成的 Full Changelog 链接、纯 PR 号噪音）并规范换行。 */
function cleanMarkdownSource(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const kept: string[] = []
  let inCodeFence = false
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence
      continue
    }
    if (inCodeFence) {
      if (trimmed) kept.push(trimmed)
      continue
    }
    // 去掉常见 GitHub 自动追加的纯英文对比链接行
    if (/^\*{0,2}Full Changelog\*{0,2}\s*:/i.test(trimmed)) continue
    // 去掉裸水平分割线
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      kept.push('')
      continue
    }
    kept.push(rawLine)
  }
  return kept.join('\n').trim()
}

/** 将常见面向普通用户无意义的裸标点/标记转成自然展示文本，绝不裸露 Markdown 语法。 */
function normalizePlainText(text: string): string {
  return text
    // Markdown 链接 [文字](https://...) -> 只保留易读文字（或纯域名前缀）
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => alt.trim())
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
    // 去掉尾部开发者 PR/commit 括号噪音，如 (#123) 或 ([abc1234](...))
    .replace(/\s*\(#\d+\)\s*$/g, '')
    // 反转义常见 Markdown 转义字符
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, '$1')
    // 去掉未配对的残留粗体/删除线标记
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
}

/** 解析行内样式（加粗、斜体、行内代码、链接文本），返回纯数据结构，避免 dangerouslySetInnerHTML。 */
export function parseReleaseInline(raw: string): ReleaseInline[] {
  const prepared = raw
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => alt.trim())
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s*\(#\d+\)\s*$/g, '')
    .trim()

  if (!prepared) return []
  const runs: ReleaseInline[] = []
  const token = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*(?!\s)[^*]+(?<!\s)\*)/g
  let cursor = 0
  let match: RegExpExecArray | null

  const pushText = (value: string) => {
    const clean = normalizePlainText(value)
    if (!clean) return
    const prev = runs[runs.length - 1]
    if (prev && prev.kind === 'text') prev.text += clean
    else runs.push({ kind: 'text', text: clean })
  }

  while ((match = token.exec(prepared)) !== null) {
    if (match.index > cursor) pushText(prepared.slice(cursor, match.index))
    const seg = match[0]
    if (seg.startsWith('`') && seg.endsWith('`')) {
      const inner = seg.slice(1, -1).trim()
      if (inner) runs.push({ kind: 'code', text: inner })
    } else if ((seg.startsWith('**') && seg.endsWith('**')) || (seg.startsWith('__') && seg.endsWith('__'))) {
      const inner = normalizePlainText(seg.slice(2, -2).trim())
      if (inner) runs.push({ kind: 'strong', text: inner })
    } else if (seg.startsWith('*') && seg.endsWith('*')) {
      const inner = normalizePlainText(seg.slice(1, -1).trim())
      if (inner) runs.push({ kind: 'em', text: inner })
    }
    cursor = match.index + seg.length
  }
  if (cursor < prepared.length) pushText(prepared.slice(cursor))
  return runs
}

/** 将 GitHub Release Markdown 转为面向普通用户的清晰分组块。 */
export function parseReleaseNotes(raw: string): ReleaseBlock[] {
  const cleaned = cleanMarkdownSource(raw)
  if (!cleaned) return []

  const blocks: ReleaseBlock[] = []
  const lines = cleaned.split('\n')
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) {
      i += 1
      continue
    }

    // 标题：# / ## / ### / 【重大更新】
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed)
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3
      const title = normalizePlainText(headingMatch[2].replace(/`/g, '').trim())
      if (title) blocks.push({ kind: 'heading', level, text: title })
      i += 1
      continue
    }

    if (/^【[^】]{2,20}】$/.test(trimmed)) {
      blocks.push({ kind: 'heading', level: 2, text: trimmed.slice(1, -1).trim() })
      i += 1
      continue
    }

    // 引用块：> ...
    if (/^>\s*/.test(trimmed)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^>\s*/.test(lines[i].trim())) {
        const part = lines[i].trim().replace(/^>\s*/, '').trim()
        if (part) quoteLines.push(part)
        i += 1
      }
      const runs = parseReleaseInline(quoteLines.join(' '))
      if (runs.length) blocks.push({ kind: 'quote', runs })
      continue
    }

    // 无序列表：- / * / + / • / ·
    if (/^[-*+•·]\s+/.test(trimmed)) {
      const items: ReleaseInline[][] = []
      while (i < lines.length) {
        const cur = lines[i].trim()
        if (!cur) break
        const bullet = /^[-*+•·]\s+(.*)$/.exec(cur)
        if (!bullet) break
        // 去掉 GitHub task list 复选框标记 [ ] / [x]
        const itemText = bullet[1].replace(/^\[[ xX]\]\s+/, '').trim()
        const runs = parseReleaseInline(itemText)
        if (runs.length) items.push(runs)
        i += 1
      }
      if (items.length) blocks.push({ kind: 'list', ordered: false, items })
      continue
    }

    // 有序列表：1. / 1) / 1、
    if (/^\d+[.)、]\s+/.test(trimmed)) {
      const items: ReleaseInline[][] = []
      while (i < lines.length) {
        const cur = lines[i].trim()
        if (!cur) break
        const ordered = /^\d+[.)、]\s+(.*)$/.exec(cur)
        if (!ordered) break
        const runs = parseReleaseInline(ordered[1].trim())
        if (runs.length) items.push(runs)
        i += 1
      }
      if (items.length) blocks.push({ kind: 'list', ordered: true, items })
      continue
    }

    // 普通段落：合并连续非空普通行
    const paraLines: string[] = []
    while (i < lines.length) {
      const cur = lines[i].trim()
      if (!cur) break
      if (/^(#{1,6}\s+|>\s*|[-*+•·]\s+|\d+[.)、]\s+|【[^】]{2,20}】$)/.test(cur)) break
      paraLines.push(cur)
      i += 1
    }
    const runs = parseReleaseInline(paraLines.join(' '))
    if (runs.length) blocks.push({ kind: 'paragraph', runs })
  }

  return blocks
}

/** 转为无 Markdown 标记的纯文本，便于摘要与断言检查。 */
export function releaseNotesToPlainText(raw: string): string {
  return parseReleaseNotes(raw)
    .map((block) => {
      if (block.kind === 'heading') return block.text
      if (block.kind === 'list') {
        return block.items
          .map((runs, idx) => `${block.ordered ? `${idx + 1}. ` : '• '}${runs.map((r) => r.text).join('')}`)
          .join('\n')
      }
      return block.runs.map((r) => r.text).join('')
    })
    .filter(Boolean)
    .join('\n')
}

/** 离线或未拉到远端 Release 时的本地可读更新摘要兜底（面向普通用户，无技术术语）。 */
const BUILTIN_WHATS_NEW: Record<string, string> = {
  '0.2.8': [
    '## 本次更新亮点',
    '- 修复手机端界面与下拉选择体验，整体字号、点击热区与滑动流畅度全面升级',
    '- 优化账号登录与云同步稳定性，切后台或弱网时不再悄悄丢改动或卡住状态',
    '- 记账操作新增更清脆的声震反馈，图标与三套主题层次更加统一耐看'
  ].join('\n'),
  '0.2.9': [
    '## 本次更新亮点',
    '- 界面与交互全面焕新，纸本、夜读与瑞士三套主题更有层次与手账质感',
    '- 升级更新提醒与更新说明展示，更新后自动呈献清晰易读的新变化',
    '- 修复登录与云同步偶发卡住的问题，异常与断网均可清晰提示并快速恢复'
  ].join('\n'),
  '0.2.10': [
    '## 本次更新亮点',
    '- 全站视觉细节升级为「宣纸印记 2.0」：纸本、夜读与瑞士三套主题材质层次更清晰，夜读主写台新增柔和顶部微光',
    '- 洞察页长报头金额与百分比改用衬线强调排版，年度明细表在窄屏横滑时固定首列（月份）并补齐右侧 1px 淡分界线',
    '- 移除高频记账确认清单的逐条入场延迟，输入与入账反馈更干脆；新增反模板样式门禁防止后续视觉回退'
  ].join('\n')
}

export function builtinReleaseNotesFor(version: string): string {
  const normalized = version.trim().replace(/^v/i, '')
  return BUILTIN_WHATS_NEW[normalized] ?? '本次更新带来界面交互升级、云同步稳定性改进与多项细节修复，祝你记录顺手。'
}
