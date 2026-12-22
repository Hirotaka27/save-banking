import { createClient, type Client, type InArgs, type Row } from '@libsql/client';
import schemaSql from '../../db/schema.sql?raw';

type GlobalDb = { client?: Client; schemaReady?: Promise<void> };
const g = globalThis as unknown as { __sbDb?: GlobalDb };
const store: GlobalDb = (g.__sbDb ??= {});

function dbUrl(): string {
  return process.env.TURSO_DATABASE_URL || 'file:local.db';
}

export function db(): Client {
  if (!store.client) {
    store.client = createClient({
      url: dbUrl(),
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
  }
  return store.client;
}

export async function ensureDb(): Promise<void> {
  // Idempotent (CREATE TABLE IF NOT EXISTS): aman untuk lokal maupun Turso remote.
  store.schemaReady ??= db().executeMultiple(schemaSql).catch((err) => {
    store.schemaReady = undefined;
    throw err;
  });
  await store.schemaReady;
}

export const nowMs = () => Date.now();
export const newId = () => crypto.randomUUID();

export async function all<T>(sql: string, args: InArgs = []): Promise<T[]> {
  const res = await db().execute({ sql, args });
  return res.rows as unknown as T[];
}

export async function one<T>(sql: string, args: InArgs = []): Promise<T | null> {
  const res = await db().execute({ sql, args });
  const row = res.rows[0] as unknown as Row | undefined;
  return row ? (row as unknown as T) : null;
}

export async function run(sql: string, args: InArgs = []): Promise<number> {
  const res = await db().execute({ sql, args });
  return Number(res.rowsAffected ?? 0);
}

export async function batch(statements: { sql: string; args?: InArgs }[]): Promise<void> {
  await db().batch(statements.map((s) => ({ sql: s.sql, args: s.args ?? [] })), 'write');
}
