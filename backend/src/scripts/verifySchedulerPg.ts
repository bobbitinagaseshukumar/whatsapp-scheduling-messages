import { runLivePgVerificationSql } from './verifyPgRunner';

void runLivePgVerificationSql({
  sqlFilename: 'verify_prompt_09_cron_scheduler_rls.sql',
  label: 'live PostgreSQL scheduler verification',
  successMessage:
    'SUCCESS: Prompt 09 live PostgreSQL cron schedule, least-privilege scheduler_executor RLS, SKIP LOCKED concurrency, compliance, and idempotency verification passed.',
  failurePrefix: 'FAILED: Prompt 09 live PostgreSQL verification failed',
});
