export const PUBLIC_ROUTES = {
  HOME: '/',
  FEATURES: '/features',
  HOW_IT_WORKS: '/how-it-works',
  PRICING: '/pricing',
  FAQ: '/faq',
  ABOUT: '/about',
  CONTACT: '/contact',
  PRIVACY: '/privacy',
  TERMS: '/terms',
  UNAUTHORIZED: '/unauthorized',
} as const;

export const AUTH_ROUTES = {
  LOGIN: '/login',
  REGISTER: '/register',
  VERIFY_EMAIL: '/verify-email',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  ACCOUNT_PENDING: '/account-pending',
  ACCOUNT_REJECTED: '/account-rejected',
  ACCOUNT_SUSPENDED: '/account-suspended',
} as const;

export const ADMIN_ROUTES = {
  LOGIN: '/admin/login',
  DASHBOARD: '/admin/dashboard',
  USERS: '/admin/users',
  USER_DETAIL_PATTERN: '/admin/users/:userId',
  userDetail: (userId: string) => `/admin/users/${userId}`,
  APPROVALS: '/admin/approvals',
  AUDIT_LOGS: '/admin/audit-logs',
  MESSAGES: '/admin/messages',
  ARCHIVED: '/admin/archived',
  NOTIFICATIONS: '/admin/notifications',
  ACTIVITY: '/admin/activity',
  SETTINGS: '/admin/settings',
} as const;

export const USER_ROUTES = {
  DASHBOARD: '/dashboard',
  OVERVIEW: '/dashboard/overview',
  ACCOUNT: '/dashboard/account',
  SECURITY: '/dashboard/security',
  NOTIFICATIONS: '/dashboard/notifications',
  ARCHIVED: '/dashboard/archived',
  HELP: '/dashboard/help',
  ACTIVITY: '/dashboard/activity',
  MESSAGES: '/dashboard/messages',
  MESSAGES_COMPOSE: '/dashboard/messages/compose',
  MESSAGES_SCHEDULED: '/dashboard/messages/scheduled',
  MESSAGES_DRAFTS: '/dashboard/messages/drafts',
  MESSAGES_SENT: '/dashboard/messages/sent',
  MESSAGES_FAILED: '/dashboard/messages/failed',
  MESSAGES_HISTORY: '/dashboard/messages/history',
  SCHEDULE: '/dashboard/schedule',
  SCHEDULED: '/dashboard/scheduled',
  CALENDAR: '/dashboard/calendar',
  CONTACTS: '/dashboard/contacts',
  GROUPS: '/dashboard/groups',
  WHATSAPP: '/dashboard/whatsapp',
  SENT: '/dashboard/sent',
  FAILED: '/dashboard/failed',
  TEMPLATES: '/dashboard/templates',
  SETTINGS: '/dashboard/settings',
} as const;

export const ALL_PLANNED_ROUTES = {
  PUBLIC: PUBLIC_ROUTES,
  AUTH: AUTH_ROUTES,
  ADMIN: ADMIN_ROUTES,
  USER: USER_ROUTES,
} as const;
