/**
 * Base multi-tenant repository contract.
 * Every user-owned table repository MUST accept and filter by `userId`
 * so cross-tenant ID enumeration or horizontal privilege escalation is impossible.
 */
export interface UserScopedQueryContext {
  userId: string;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
}
