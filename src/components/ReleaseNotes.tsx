import { Fragment } from 'react'
import { parseReleaseNotes, type ReleaseInline } from '../lib/releaseNotes'

function InlineRuns({ runs }: { runs: ReleaseInline[] }) {
  return <>
    {runs.map((run, idx) => {
      if (run.kind === 'strong') return <strong key={idx}>{run.text}</strong>
      if (run.kind === 'em') return <em key={idx}>{run.text}</em>
      if (run.kind === 'code') return <code key={idx} className="rn-code">{run.text}</code>
      return <Fragment key={idx}>{run.text}</Fragment>
    })}
  </>
}

/** 面向普通用户的更新说明渲染器：将 Markdown 转为结构化语义节点，绝不裸露 md 标记，也不使用 dangerouslySetInnerHTML。 */
export function ReleaseNotes({ body, fallback }: { body?: string | null; fallback?: string }) {
  const blocks = parseReleaseNotes(body ?? '')
  if (!blocks.length) {
    return <div className="release-notes rn-empty">
      <p className="rn-p">{fallback ?? '本次更新包含功能改进与稳定性优化，建议及时体验。'}</p>
    </div>
  }
  return <div className="release-notes">
    {blocks.map((block, index) => {
      if (block.kind === 'heading') {
        return <h3 key={index} className={`rn-h rn-h${block.level}`}>{block.text}</h3>
      }
      if (block.kind === 'quote') {
        return <blockquote key={index} className="rn-quote"><InlineRuns runs={block.runs} /></blockquote>
      }
      if (block.kind === 'list') {
        const Tag = block.ordered ? 'ol' : 'ul'
        return <Tag key={index} className={`rn-list ${block.ordered ? 'is-ordered' : ''}`}>
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx}><InlineRuns runs={item} /></li>
          ))}
        </Tag>
      }
      return <p key={index} className="rn-p"><InlineRuns runs={block.runs} /></p>
    })}
  </div>
}
