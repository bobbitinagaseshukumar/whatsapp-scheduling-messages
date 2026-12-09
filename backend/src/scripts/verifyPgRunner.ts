import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import '../config/env';
import { buildPgPoolSslConfig, withPgTransientRetry } from '../database/pgPool';

export async function runLivePgVerificationSql(params: {
  sqlFilename: string;
  label: string;
  successMessage: string;
  failurePrefix: string;
}): Promise<void> {
  const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(
      `ERROR: TEST_DATABASE_URL or DATABASE_URL must be set to execute ${params.label}.`,
    );
    process.exit(1);
  }

  const sqlPath = path.resolve(process.cwd(), '..', 'database', 'verification', params.sqlFilename);
  const verificationSql = fs.readFileSync(sqlPath, 'utf8');

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: buildPgPoolSslConfig(
      databaseUrl,
      process.env.NODE_ENV ?? 'development',
      process.env.DATABASE_SSL_CA,
    ),
  });

  try {
    const client = await withPgTransientRetry(() => pool.connect(), `${params.label} connect`);
    try {
      client.on('notice', (msg) => {
        if (msg.message) {
          console.log(`[pg notice] ${msg.message}`);
        }
      });
      await withPgTransientRetry(
        () => client.query(verificationSql),
        `${params.label} SQL execution`,
      );
      console.log(params.successMessage);
    } finally {
      client.release();
    }
  } catch (error) {
    console.error(`${params.failurePrefix}:`, error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}
