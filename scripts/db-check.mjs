import { createClient } from '@libsql/client';

try {
  process.loadEnvFile?.('.env');
} catch {
  // .env optional
}

const rawUrl = process.env.TURSO_DATABASE_URL || '';
const url = rawUrl || 'file:local.db';
const expected = ['admins', 'admin_sessions', 'rate_limits', 'devices', 'limits', 'override_requests', 'transactions', 'audit_log'];

console.log(`URL kind: ${!rawUrl ? 'missing (fallback file:local.db)' : rawUrl.startsWith('libsql://') || rawUrl.startsWith('https://') ? 'remote' : rawUrl.startsWith('file:') ? 'local-file' : 'unknown'}`);
console.log(`Token configured: ${Boolean(process.env.TURSO_AUTH_TOKEN)}`);

const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
try {
  const res = await client.execute("SELECT name FROM sqlite_master WHERE type='table'");
  const tables = res.rows.map((r) => String(r.name)).sort();
  const missing = expected.filter((t) => !tables.includes(t));
  console.log('Tables:', tables.join(', ') || '(kosong)');
  if (missing.length) {
    console.log('MISSING:', missing.join(', '));
    console.log('=> Jalankan `npm run db:init` dengan env Turso yang sama.');
    process.exitCode = 1;
  } else {
    console.log('Schema OK.');
  }
} catch (err) {
  console.error('DB ERROR:', err.name || 'Error', err.code || '', err.message || err);
  process.exitCode = 1;
} finally {
  client.close();
}
