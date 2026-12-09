import { runLivePgVerificationSql } from './verifyPgRunner';

void runLivePgVerificationSql({
  sqlFilename: 'verify_prompt_07a_contacts_rls.sql',
  label: 'live PostgreSQL contact verification',
  successMessage:
    'SUCCESS: Prompt 07A live PostgreSQL contact deletion, audit immutability, and RLS verification passed.',
  failurePrefix: 'FAILED: Prompt 07A live PostgreSQL verification failed',
});
