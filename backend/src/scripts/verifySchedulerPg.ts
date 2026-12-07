import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import '../config/env';

async function main(): Promise<void> {
  const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(
      'ERROR: TEST_DATABASE_URL or DATABASE_URL must be set to execute live PostgreSQL scheduler verification.',
    );
    process.exit(1);
  }

  const sqlPath = path.resolve(
    process.cwd(),
    '..',
    'database',
    'verification',
    'verify_prompt_09_cron_scheduler_rls.sql',
  );
  const verificationSql = fs.readFileSync(sqlPath, 'utf8');

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: process.env.DATABASE_SSL_CA
      ? { ca: process.env.DATABASE_SSL_CA, rejectUnauthorized: true }
      : { rejectUnauthorized: false },
  });

  const client = await pool.connect();
  try {
    client.on('notice', (msg) => {
      if (msg.message) {
        console.log(`[pg notice] ${msg.message}`);
      }
    });
    await client.query(verificationSql);
    console.log(
      'SUCCESS: Prompt 09 live PostgreSQL cron schedule, least-privilege scheduler_executor RLS, SKIP LOCKED concurrency, compliance, and idempotency verification passed.',
    );
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('FAILED: Prompt 09 live PostgreSQL verification failed:', error);
  process.exit(1);
});
