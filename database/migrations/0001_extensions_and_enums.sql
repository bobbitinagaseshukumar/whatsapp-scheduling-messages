-- ==============================================================================
-- Migration 0001: Foundational Extensions, Utility Triggers, and Core Enums
-- Prompt 01/10 — Feature tables are created in their dedicated implementation
-- prompts (Prompts 03-09) after schema dependencies are finalized.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- Shared updated_at timestamp trigger function for all mutable tables
CREATE OR REPLACE FUNCTION set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Platform user role enum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role_enum') THEN
    CREATE TYPE user_role_enum AS ENUM (
      'SUPER_ADMIN',
      'ADMIN',
      'USER',
      'SUPPORT'
    );
  END IF;
END
$$;

-- User lifecycle status enum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'account_status_enum') THEN
    CREATE TYPE account_status_enum AS ENUM (
      'EMAIL_VERIFICATION_PENDING',
      'PENDING_APPROVAL',
      'APPROVED',
      'REJECTED',
      'SUSPENDED'
    );
  END IF;
END
$$;
