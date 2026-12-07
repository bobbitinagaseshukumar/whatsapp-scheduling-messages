# Database Seeds Plan

Seed scripts will be introduced starting in Prompts 03–04 as idempotent SQL / TypeScript scripts:

- `0001_default_platform_settings.sql` — Baseline configurable platform flags (registration open flag, default rate limits, support contact placeholders).
- `0002_initial_super_admin.ts` — Secure CLI bootstrap script reading initial admin email/password from environment or interactive prompt (never hardcoded passwords) and hashing with Argon2id.

Never commit production credentials or test user passwords into seed files.
