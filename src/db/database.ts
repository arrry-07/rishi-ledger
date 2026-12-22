import { FolioDB, SCHEMA_VERSION } from './schema'

export const db = new FolioDB()

export async function openDatabase(database: FolioDB = db): Promise<void> {
  await database.open()
  const version = await database.meta.get('schemaVersion')
  if (!version || version.value !== SCHEMA_VERSION) await database.meta.put({ key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: Date.now() })
}
