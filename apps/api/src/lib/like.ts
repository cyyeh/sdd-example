import { sql } from 'drizzle-orm'
import type { SQLWrapper } from 'drizzle-orm'

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => '\\' + character)
}

export function containsText(column: SQLWrapper, text: string) {
  return sql`${column} ilike ${`%${escapeLike(text)}%`} escape ${'\\'}`
}
