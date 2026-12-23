import type { UndoAction } from '../db/repository'

/** held：打开弹层时留下来的那条，等弹层关了再开始计时，免得没看见就没了。 */
export interface Notice { id: number; message: string; action?: UndoAction; after?: Notice; held?: boolean }

/** 打开弹层时收起当前提示；整本撤销和排在后面的「已自动入账」留下来接着显示。 */
export function dismissed(current: Notice | null): Notice | null {
  if (current?.action?.scope === 'ledger') return current.held ? current : { ...current, held: true }
  if (current?.after) return { ...current.after, held: true }
  return current?.held ? current : null
}
