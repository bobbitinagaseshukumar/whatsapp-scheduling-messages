export const USER_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  USER: 'USER',
  SUPPORT: 'SUPPORT',
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const ADMIN_ROLES: readonly UserRole[] = [USER_ROLES.SUPER_ADMIN, USER_ROLES.ADMIN];

export function isAdminRole(role: UserRole): boolean {
  return ADMIN_ROLES.includes(role);
}
