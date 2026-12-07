# WhatsApp Scheduler

A multi-user **WhatsApp Message Scheduling SaaS** built on the **Official Meta WhatsApp Business Platform**, **React + Vite + TypeScript**, **Node.js + Express + TypeScript**, **Supabase PostgreSQL**, **Brevo transactional email**, and **n8n automation**.

> **Current Phase:** Prompt 01/10 — Project Foundation, System Architecture, Database Planning, and Design System.  
> Feature pages (public landing, auth flows, admin approval portal, user dashboard, Meta Embedded Signup, contacts, message composer, calendar, and settings) are scheduled for Prompts 02–10.

---

## Core Technology Stack

| Layer               | Technologies                                                                                            | Target Host  |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ------------ |
| Frontend            | React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Lucide React | Vercel       |
| Backend             | Node.js, Express.js, TypeScript, Zod, Argon2id (Prompt 03), Helmet, CORS, Rate Limiting                 | Render       |
| Database & Storage  | Supabase PostgreSQL, Row Level Security (RLS), Supabase Storage (where appropriate), SQL Migrations     | Supabase     |
| Messaging           | Official Meta WhatsApp Business Platform (Cloud API, Embedded Signup, Webhooks, Approved Templates)     | Meta         |
| Transactional Email | Brevo API (Email OTP, approval notices, password reset, delivery/failure alerts)                        | Brevo        |
| Automation          | n8n scheduled dispatcher, job claiming, retry orchestration, webhook forwarding                         | External n8n |

---

## Repository Layout

```text
├── frontend/          # React + Vite + TypeScript SPA & SaaS design system
├── backend/           # Express + TypeScript REST API & integration boundaries
├── database/          # Versioned SQL migrations, seeds, RLS policies & schema docs
├── automation/        # n8n workflow definitions & dispatcher architecture docs
├── docs/              # Full architecture, schema, API, security & deployment docs
├── package.json       # npm workspaces monorepo scripts
└── render.yaml        # Render backend deployment blueprint
```

---

## Quick Start (Local Development)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables (do not commit `.env` files):**
   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env
   ```
3. **Run development servers:**

   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API health check: `http://localhost:4000/api/v1/health`

4. **Run full verification suite:**
   ```bash
   npm run verify
   ```

---

## Architecture & Planning Documentation

- [Project Overview](docs/PROJECT_OVERVIEW.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Schema Design](docs/DATABASE_SCHEMA.md)
- [API Documentation](docs/API_DOCUMENTATION.md)
- [Security Architecture](docs/SECURITY.md)
- [Environment Variables](docs/ENVIRONMENT_VARIABLES.md)
- [Deployment Architecture](docs/DEPLOYMENT.md)
- [Development Roadmap (Prompts 01–10)](docs/DEVELOPMENT_ROADMAP.md)
- [n8n Automation Architecture](automation/README.md)
