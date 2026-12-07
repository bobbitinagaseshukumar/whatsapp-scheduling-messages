# System Architecture

## 1. High-Level Topology

```mermaid
flowchart TB
    Browser["Browser Client (React + Vite + Tailwind)\nHosted on Vercel"]
    API["Express.js REST API (Node.js + TypeScript)\nHosted on Render"]
    SupaDB["Supabase PostgreSQL + RLS\n+ Supabase Storage"]
    Brevo["Brevo Transactional Email API"]
    Meta["Official Meta WhatsApp Business Platform\n(Embedded Signup, Cloud API, Webhooks)"]
    N8N["External n8n Automation\n(Cron Dispatcher & Retries)"]

    Browser -->|"HTTPS REST + HttpOnly Cookie + CSRF"| API
    API -->|"Parameterized SQL (pg) & Service Role Client"| SupaDB
    API -->|"OTP, Approval & Alert Emails"| Brevo
    API <-->|"OAuth Exchange, Templates & Cloud API"| Meta
    Meta -->|"Signed Delivery Webhooks (HMAC)"| API
    N8N <-->|"Authenticated Dispatch & Status Callbacks"| API
```

---

## 2. Core Architectural Boundaries

1. **Zero Privileged Credentials in Browser:**
   - The React SPA communicates exclusively with the Express backend API (`VITE_API_BASE_URL`).
   - `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `ENCRYPTION_KEY`, `BREVO_API_KEY`, `META_APP_SECRET`, and `N8N_WEBHOOK_SECRET` live strictly on the backend.
2. **Backend Layered Architecture (`backend/src/`):**
   - `routes/`: Express route definitions and validation/auth middleware bindings.
   - `validators/`: Zod schemas validating `body`, `query`, and `params`.
   - `controllers/`: HTTP translation layer extracting validated payloads and returning unified JSON envelopes.
   - `services/`: Business logic, transaction boundaries, encryption orchestration, and audit logging.
   - `repositories/`: Parameterized database access scoped by `userId` for multi-tenant isolation.
   - `integrations/`: Isolated SDK/API clients for Supabase, Brevo, Meta Cloud API, and n8n.
3. **Frontend Layered Architecture (`frontend/src/`):**
   - `pages/`: Route-level screen components organized into `public/`, `auth/`, `admin/`, and `user/`.
   - `layouts/`: Responsive shell layouts (`PublicShellLayout`, `DashboardShellLayout`).
   - `components/`: Reusable primitives (`common/`), forms (`forms/`), navigation (`navigation/`), dashboard widgets (`dashboard/`).
   - `api/` & `services/` & `hooks/`: Typed fetch wrapper (`credentials: 'include'`) paired with TanStack Query hooks.
   - `schemas/` & `types/`: Zod form validation schemas (paired with React Hook Form) and TypeScript interfaces.

---

## 3. Planned Frontend Route Map

| Group      | Routes                                                                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Public** | `/`, `/features`, `/how-it-works`, `/pricing`, `/faq`, `/about`, `/contact`, `/privacy`, `/terms`                                                                                                                                                                        |
| **Auth**   | `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/account-pending`, `/account-rejected`, `/account-suspended`                                                                                                                             |
| **Admin**  | `/admin/login`, `/admin/dashboard`, `/admin/users`, `/admin/approvals`, `/admin/activity`, `/admin/settings`                                                                                                                                                             |
| **User**   | `/dashboard`, `/dashboard/schedule`, `/dashboard/scheduled`, `/dashboard/calendar`, `/dashboard/contacts`, `/dashboard/groups`, `/dashboard/whatsapp`, `/dashboard/sent`, `/dashboard/failed`, `/dashboard/templates`, `/dashboard/notifications`, `/dashboard/settings` |

---

## 4. Scheduled Message Dispatch Lifecycle

```mermaid
sequenceDiagram
    participant User as Approved User
    participant API as Express Backend
    participant DB as Supabase PostgreSQL
    participant N8N as n8n Dispatcher
    participant Meta as Meta Cloud API

    User->>API: POST /api/v1/messages/schedule
    API->>DB: Insert scheduled_message + message_recipients + message_jobs (UTC)
    DB-->>API: Committed Job IDs
    API-->>User: 201 Created (Confirmed DB Persistence)

    loop Every 1 Minute
        N8N->>API: POST /api/v1/automation/jobs/claim (HMAC signed)
        API->>DB: Claim due jobs (FOR UPDATE SKIP LOCKED)
        DB-->>API: Claimed jobs + idempotency keys
        API-->>N8N: Dispatch batch
        N8N->>API: POST /api/v1/automation/jobs/:id/execute
        API->>Meta: POST /{phoneNumberId}/messages (Decrypted WABA Token)
        Meta-->>API: Accepted (wamid) or Error
        API->>DB: Update status to SUBMITTED or FAILED + log message_attempts
    end

    Meta->>API: POST /api/v1/webhooks/meta (X-Hub-Signature-256)
    API->>DB: Insert message_status_events & update job (SENT / DELIVERED / READ / FAILED)
```
