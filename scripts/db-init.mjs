import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

try {
  process.loadEnvFile?.('.env');
} catch {
  // .env optional
}

const url = process.env.TURSO_DATABASE_URL || 'file:local.db';
const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
const sql = readFileSync(fileURLToPath(new URL('../db/schema.sql', import.meta.url)), 'utf8');

const client = createClient({ url, authToken });
await client.executeMultiple(sql);
console.log(`Schema applied to ${url}`);
client.close();
