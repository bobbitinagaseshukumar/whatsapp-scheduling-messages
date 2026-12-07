# Deployment Architecture

## 1. Environment Separation

Maintain strictly isolated **Development**, **Staging (optional)**, and **Production** deployments across Vercel, Render, Supabase, and n8n—never sharing production secrets, production Meta webhooks, or production databases with local development.

---

## 2. Frontend Deployment (Vercel)

- **Root Directory:** `frontend`
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **SPA Routing:** Configured in `frontend/vercel.json` rewriting all routes (`/(.*)`) to `/index.html`.
- **Environment Variables:**
  - `VITE_APP_NAME`
  - `VITE_API_BASE_URL` (pointing to Render backend `https://<api-domain>/api/v1`)
  - `VITE_FIREBASE_API_KEY` (required for Firebase Authentication Web SDK; public non-secret key)
  - `VITE_FIREBASE_AUTH_DOMAIN` (required for Firebase Authentication Web SDK, e.g. `<project>.firebaseapp.com`)
  - `VITE_FIREBASE_PROJECT_ID` (required for Firebase Authentication Web SDK; must match backend `FIREBASE_PROJECT_ID`)
  - `VITE_FIREBASE_APP_ID` (required for Firebase Authentication Web SDK)
  - `VITE_FIREBASE_STORAGE_BUCKET` (optional Firebase config field)
  - `VITE_FIREBASE_MESSAGING_SENDER_ID` (optional Firebase config field)
  - `VITE_META_APP_ID` (optional public Meta App ID; backend `/api/v1/whatsapp/connections/initiate` also supplies it)
  - `VITE_META_CONFIG_ID` (optional public Meta Embedded Signup Configuration ID)
  - `VITE_META_GRAPH_API_VERSION` (optional, default `v22.0`)

---

## 3. Backend Deployment (Render)

- **Root Directory:** _(leave blank / monorepo root so `npm ci` uses the root `package-lock.json`)_
- **Build Command:** `npm ci --include=dev && npm --workspace=backend run build`
- **Start Command:** `npm --workspace=backend run start` (`node dist/server.js` via root `render.yaml`) — **never** run `npm run dev` on Render
- **Health Check Path:** `/api/v1/health`
- **Readiness Endpoint:** `/api/v1/health/ready`
- **Required Encryption, Firebase & Brevo Environment Variables:**
  - `WHATSAPP_TOKEN_ENCRYPTION_KEY` _(32-byte key; must match Supabase Edge Secrets)_ and `WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION=v1`
  - `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (`\n`-escaped PEM), and `FIREBASE_WEB_API_KEY`
  - `BREVO_API_KEY`, verified `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME`
- **Production Security & Cross-Origin Cookie Settings (Vercel ↔ Render):**
  Because Vercel (`https://<app>.vercel.app` or custom web origin) and Render (`https://<api>.onrender.com`) typically run on **different origins/sites**:
  - `NODE_ENV=production`
  - `TRUST_PROXY=true` (required behind Render TLS reverse proxy so rate limiters and secure cookies work accurately)
  - `FRONTEND_URL` set to your exact Vercel origin(s) (comma-separated if multiple, trailing slashes trimmed automatically)
  - `COOKIE_SECURE=true`
  - `COOKIE_SAME_SITE=none` (required when Vercel and Render do not share the same eTLD+1 parent domain; if using subdomains like `app.yourdomain.com` + `api.yourdomain.com`, `COOKIE_SAME_SITE=lax` with `COOKIE_DOMAIN=.yourdomain.com` is supported)
  - `SESSION_SECRET` and `CSRF_SECRET` set to independent 32+ character cryptographically random strings
  - Frontend uses `fetch(..., { credentials: 'include' })` and attaches `X-CSRF-Token` from `/api/v1/auth/login` or `/api/v1/auth/me` memory (never reading cross-origin cookies from JS).

---

## 4. Database & Storage (Supabase)

- **Database:** Supabase PostgreSQL accessed via `DATABASE_URL` (transaction-capable pooler or direct connection) and backend-only `SUPABASE_SERVICE_ROLE_KEY`.
- **Migrations:** Execute numbered SQL files under `database/migrations/` sequentially (`0001_extensions_and_enums.sql` through `0009_firebase_auth_and_password_change_otps.sql`) via `npm --workspace=backend run db:migrate` against your target Supabase project **before** starting or deploying the backend server.
- **Initial `SUPER_ADMIN` Provisioning:** Run the one-time server-side CLI script with environment credentials set securely in your deployment shell (never committed):
  ```bash
  ADMIN_BOOTSTRAP_EMAIL="admin@yourdomain.com" ADMIN_BOOTSTRAP_PASSWORD="..." npm --workspace=backend run bootstrap:admin
  ```
- **Storage:** Private bucket (`SUPABASE_STORAGE_BUCKET=whatsapp-media`) accessed strictly through signed URLs or backend-mediated uploads for authorized media templates.

---

## 5. Automation Environment (n8n)

- Deploy n8n in its own environment (n8n Cloud or dedicated container service).
- Configure `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`, and `N8N_DISPATCH_API_KEY` identically on Render backend and n8n credential store.
- Never point local development n8n instances at production Render APIs.
