import { FolioDB } from './schema'

export const db = new FolioDB()

export async function openDatabase(): Promise<void> {
  await db.open()
  const version = await db.meta.get('schemaVersion')
  if (!version || version.value !== 2) await db.meta.put({ key: 'schemaVersion', value: 2, updatedAt: Date.now() })
}
