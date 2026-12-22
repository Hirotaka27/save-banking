import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { createClient } from '@libsql/client';
import { hash } from '@node-rs/argon2';
import { generateSecret, generateSync, generateURI } from 'otplib';

try {
  process.loadEnvFile?.('.env');
} catch {
  // .env optional
}

const now = Date.now();
const expectedTables = ['admins', 'admin_sessions', 'rate_limits', 'devices', 'limits', 'override_requests', 'transactions', 'audit_log'];

function fail(msg) {
  console.error(`\n[GAGAL] ${msg}\n`);
  process.exit(1);
}

const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD || '';
if (!email || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) fail('SEED_ADMIN_EMAIL wajib dan harus valid.');
if (password.length < 12 || password.length > 128) fail('SEED_ADMIN_PASSWORD wajib, 12-128 karakter.');
if (password.normalize('NFKC').toLowerCase() === email) fail('Password tidak boleh sama dengan email.');

const mfaKeySource = process.env.MFA_ENCRYPTION_KEY || process.env.SESSION_SECRET || '';
if (!mfaKeySource) fail('Set MFA_ENCRYPTION_KEY (64 hex) atau SESSION_SECRET (min 32 karakter) yang SAMA dengan env Vercel.');

const rawUrl = process.env.TURSO_DATABASE_URL || '';
const isRemote = rawUrl.startsWith('libsql://') || rawUrl.startsWith('https://');
if (isRemote && process.env.SEED_ALLOW_REMOTE !== '1') {
  fail('Target adalah database remote. Set SEED_ALLOW_REMOTE=1 jika benar-benar ingin menulis ke Turso production.');
}
const url = rawUrl || 'file:local.db';

let hostLabel = 'local file';
if (isRemote) {
  try {
    hostLabel = `remote (${new URL(rawUrl).host})`;
  } catch {
    hostLabel = 'remote';
  }
}

function sha256hex(v) {
  return createHash('sha256').update(v).digest('hex');
}

function encryptSecret(plain) {
  const key = /^[0-9a-fA-F]{64}$/.test(mfaKeySource)
    ? Buffer.from(mfaKeySource, 'hex')
    : createHash('sha256').update(mfaKeySource).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}`;
}

const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });

try {
  const tablesRes = await client.execute("SELECT name FROM sqlite_master WHERE type='table'");
  const tables = tablesRes.rows.map((r) => String(r.name));
  const missing = expectedTables.filter((t) => !tables.includes(t));
  if (missing.length) {
    fail(`Skema belum lengkap (missing: ${missing.join(', ')}). Jalankan "npm run db:init" dengan env yang sama dulu.`);
  }

  const countRes = await client.execute('SELECT COUNT(*) AS c FROM admins');
  const adminCount = Number(countRes.rows[0]?.c ?? 0);
  if (adminCount > 0) {
    fail('Sudah ada admin di database. Script ini tidak menimpa admin (tanpa --force). Hapus admin manual via SQL jika ingin reset.');
  }

  const passwordHash = await hash(password.normalize('NFKC'), {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const secret = process.env.SEED_ADMIN_MFA_SECRET || generateSecret();
  const backupPlain = [];
  const backupHashed = [];
  for (let i = 0; i < 8; i++) {
    const code = randomBytes(5).toString('hex');
    backupPlain.push(`${code.slice(0, 5)}-${code.slice(5)}`);
    backupHashed.push(sha256hex(code));
  }

  const id = crypto.randomUUID();
  await client.execute({
    sql: `INSERT INTO admins (id, email, password_hash, mfa_secret_enc, mfa_enabled, backup_codes,
            failed_attempts, locked_until, last_totp_step, created_at, updated_at)
          VALUES (?, ?, ?, ?, 1, ?, 0, NULL, NULL, ?, ?)`,
    args: [id, email, passwordHash, encryptSecret(secret), JSON.stringify(backupHashed), now, now],
  });
  await client.execute({
    sql: `INSERT INTO audit_log (id, actor_type, actor_id, action, target_type, target_id, meta, created_at)
          VALUES (?, 'system', NULL, 'admin_seed_script', 'admin', ?, ?, ?)`,
    args: [crypto.randomUUID(), id, JSON.stringify({ email, target: hostLabel }), now],
  });

  const uri = generateURI({ issuer: 'SaveBanking', label: email, secret });
  const currentCode = generateSync({ secret });

  console.log('\n=== Admin berhasil dibuat ===');
  console.log(`Target     : ${hostLabel}`);
  console.log(`Email      : ${email}`);
  console.log(`Admin ID   : ${id}`);
  console.log(`MFA        : aktif (TOTP)`);
  console.log('\nTambahkan ke authenticator (secret base32):');
  console.log(`  ${secret}`);
  console.log('\notpauth URI:');
  console.log(`  ${uri}`);
  console.log(`\nKode TOTP saat ini: ${currentCode}`);
  console.log('\nBackup code (masing-masing sekali pakai):');
  for (const c of backupPlain) console.log(`  ${c}`);
  console.log('\nPENTING: output ini berisi secret. Simpan di tempat aman, jangan dibagikan.');
  console.log('Login di /login dengan email + password + kode TOTP (atau backup code).\n');
} catch (err) {
  console.error('\n[DB ERROR]', err?.name || 'Error', err?.code || '', err?.message || err);
  process.exitCode = 1;
} finally {
  client.close();
}
