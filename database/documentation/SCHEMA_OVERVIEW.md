# Database Architecture Overview

- **Engine:** Supabase PostgreSQL
- **Migration Strategy:** Forward-only numbered SQL migration scripts under `database/migrations/` executed via Supabase CLI or parameterized migration runner during deployment.
- **Timestamp Standard:** All `TIMESTAMPTZ` columns store **UTC**. User timezone identifiers (IANA format such as `America/New_York`, `Asia/Kolkata`) are stored on `user_profiles` and `scheduled_messages` for accurate DST-aware display conversion.
- **Complete 24-Table Design Specification:** See [docs/DATABASE_SCHEMA.md](../../docs/DATABASE_SCHEMA.md).
