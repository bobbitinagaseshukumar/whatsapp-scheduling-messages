import { runLivePgVerificationSql } from './verifyPgRunner';

void runLivePgVerificationSql({
  sqlFilename: 'verify_prompt_08_scheduling_rls.sql',
  label: 'live PostgreSQL scheduling verification',
  successMessage:
    'SUCCESS: Prompt 08 live PostgreSQL scheduling, idempotency, internal delivery log protection, and RLS verification passed.',
  failurePrefix: 'FAILED: Prompt 08 live PostgreSQL verification failed',
});
