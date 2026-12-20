import { FolioDB } from './schema'

export const db = new FolioDB()

export async function openDatabase(database: FolioDB = db): Promise<void> {
  await database.open()
  const version = await database.meta.get('schemaVersion')
  if (!version || version.value !== 2) await database.meta.put({ key: 'schemaVersion', value: 2, updatedAt: Date.now() })
}
