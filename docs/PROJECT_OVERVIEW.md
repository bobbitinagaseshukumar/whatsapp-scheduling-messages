# Project Overview — WhatsApp Scheduler

## 1. Product Summary

**WhatsApp Scheduler** is a commercial-style, multi-tenant SaaS platform enabling approved users to connect their own eligible **WhatsApp Business Account** via the **Official Meta WhatsApp Business Platform**, manage consented contacts, compose messages or approved templates, schedule dispatches across timezones (stored in UTC), and track real delivery statuses reported by Meta webhooks.

This platform is **not** a personal WhatsApp Web scraper, QR-code extractor, or single-user n8n script. Every user operates inside an isolated account workspace protected by email verification, administrator approval, role-based access control, encrypted credential storage, and database-level ownership enforcement.

---

## 2. End-to-End 20-Step User Journey

1. Visitor opens the public landing website (`/`).
2. Visitor reviews features, workflow, pricing structure, and official WhatsApp Business requirements.
3. Visitor registers with full name, email, phone number, country code, and strong password (`/register`).
4. Visitor verifies email ownership via a time-limited Brevo OTP (`/verify-email`).
5. Verified registration enters `PENDING_APPROVAL` and creates an administrator review request.
6. An authorized `ADMIN` or `SUPER_ADMIN` reviews the request and approves or rejects it (`/admin/approvals`).
7. Upon approval, the user receives a Brevo approval notification and can access the authenticated user dashboard.
8. Approved user opens their personal dashboard (`/dashboard`).
9. User initiates official Meta Embedded Signup to authorize an eligible WhatsApp Business Account (`/dashboard/whatsapp`).
10. User selects one of their verified WhatsApp Business sending phone numbers.
11. User chooses consented contacts, saved contact groups, or enters E.164 recipient phone numbers.
12. User writes message content or selects a Meta-approved WhatsApp message template.
13. User selects target date, time, and IANA timezone (converted accurately to UTC with DST awareness).
14. User submits the schedule request to the Express API.
15. Backend validates consent, eligibility, and schedule time, then persists `scheduled_messages`, `message_recipients`, and `message_jobs` in Supabase PostgreSQL.
16. External n8n dispatcher polls/claims due `SCHEDULED` jobs when `scheduled_for_utc <= NOW()`.
17. Backend executes Meta Cloud API send using encrypted user WABA credentials and an idempotency key.
18. Backend updates job status (`SUBMITTED`) and later updates `SENT`, `DELIVERED`, `READ`, or `FAILED` solely from verified Meta webhook events.
19. Users can view, edit, or cancel eligible pending jobs before dispatch begins.
20. Users inspect full message history, delivery receipts, and retry eligible failed messages safely.

---

## 3. Complete Platform Modules

| Domain                   | Modules                                                                                                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Public Website**       | Home, Features, How It Works, Pricing, FAQ, About, Contact, Privacy Policy, Terms & Conditions, Login, Registration                                                                                                                                               |
| **Authentication**       | Registration, Login, Email OTP verification, Forgot password, Reset password OTP, Session management, Account status gates                                                                                                                                        |
| **Admin Portal**         | Admin login, Dashboard telemetry, Approval queue, User management, Suspend/Reactivate/Reject actions, Activity & Audit logs, Platform settings                                                                                                                    |
| **User Dashboard**       | Overview, Schedule message composer, Scheduled messages, Sent/Failed/Cancelled history, Calendar (Month/Week/Day), Contacts, Contact groups, Consent records, WhatsApp connections, Message templates, Notifications, Profile & Security settings, Help & Support |
| **WhatsApp Integration** | Meta Embedded Signup OAuth, WABA & phone number discovery, Encrypted token lifecycle, Health verification, Webhook signature verification, Cloud API dispatch, Delivery status tracking                                                                           |
| **Automation (n8n)**     | Due-job claiming (`SKIP LOCKED`), Background processing, Duplicate-send prevention, Exponential retry handling, Failure alerts                                                                                                                                    |

---

## 4. User Roles & Permissions

| Role          | Scope & Authority                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPER_ADMIN` | Complete platform governance: manage admins and users, configure platform settings, review audit logs.                                          |
| `ADMIN`       | Review registration requests, approve/reject/suspend/reactivate users, view permitted platform statistics and audit records.                    |
| `USER`        | Manage personal profile, contacts, consent records, WhatsApp Business connections, scheduled messages, templates, and personal message history. |
| `SUPPORT`     | Future optional role restricted strictly to explicitly permitted support tickets and troubleshooting views.                                     |

> **Backend Authority Rule:** Frontend route guards only improve UX. Every sensitive operation enforces authentication, role permissions, and `account_status === 'APPROVED'` on the Express backend.

---

## 5. Official Meta WhatsApp Business Eligibility Policy

- Ordinary personal WhatsApp accounts **cannot** be connected by simply typing a phone number.
- Sending requires an eligible **WhatsApp Business Account (WABA)** and business phone number authorized via Meta's official **Embedded Signup** and **WhatsApp Business Cloud API**.
- Outside the 24-hour customer service window, businesses must use **Meta-approved message templates**.
- Message delivery depends on Meta policies, template compliance, recipient opt-in consent, and WhatsApp network conditions; **delivery is never guaranteed** and is tracked strictly via verified Meta status webhooks.
