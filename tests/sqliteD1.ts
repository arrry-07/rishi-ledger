import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { D1Database } from '@cloudflare/workers-types'

type SQLInputValue = string | number | bigint | Uint8Array | null
export interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): {
    get(...params: SQLInputValue[]): Record<string, unknown> | undefined
    all(...params: SQLInputValue[]): Array<Record<string, unknown>>
    run(...params: SQLInputValue[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  }
}
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDatabase }

function toD1Value(value: unknown): unknown {
  if (value instanceof Uint8Array) return Array.from(value)
  return value
}

function toD1Row<T>(row: T): T {
  if (!row || typeof row !== 'object') return row
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    out[key] = toD1Value(value)
  }
  return out as T
}

function normalizeSqlInput(param: unknown): SQLInputValue {
  if (param instanceof ArrayBuffer) return new Uint8Array(param)
  if (ArrayBuffer.isView(param)) return new Uint8Array(param.buffer, param.byteOffset, param.byteLength)
  return param as SQLInputValue
}

export function createSqliteD1(): { db: D1Database; raw: SqliteDatabase } {
  const raw = new DatabaseSync(':memory:')
  const migrationsDir = resolve(process.cwd(), 'migrations')
  const files = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort()
  for (const file of files) {
    raw.exec(readFileSync(resolve(migrationsDir, file), 'utf8'))
  }

  const makeStatement = (sql: string, params: unknown[] = []) => ({
    bind: (...next: unknown[]) => makeStatement(sql, next),
    first: async <T = unknown>(col?: string): Promise<T | null> => {
      const row = raw.prepare(sql).get(...params.map(normalizeSqlInput))
      if (!row) return null
      const converted = toD1Row(row) as Record<string, unknown>
      if (col) return (converted[col] ?? null) as T | null
      return converted as T
    },
    execute: () => {
      if (/^\s*SELECT/i.test(sql)) {
        const results = raw.prepare(sql).all(...params.map(normalizeSqlInput)).map(toD1Row)
        return { success: true, results, meta: {} }
      }
      const info = raw.prepare(sql).run(...params.map(normalizeSqlInput))
      return {
        success: true,
        results: [],
        meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) }
      }
    },
    run: async () => makeStatement(sql, params).execute()
  })

  const db = {
    prepare: (sql: string) => makeStatement(sql),
    batch: async (statements: ReturnType<typeof makeStatement>[]) => {
      raw.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.execute())
        raw.exec('COMMIT')
        return results
      } catch (error) {
        raw.exec('ROLLBACK')
        throw error
      }
    }
  } as unknown as D1Database

  return { db, raw }
}
