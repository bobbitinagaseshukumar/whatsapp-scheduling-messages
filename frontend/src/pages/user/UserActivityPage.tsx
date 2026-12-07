import { Activity, Shield, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { PaginationBar } from '../../components/admin/PaginationBar';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Select,
  Skeleton,
} from '../../components/common';
import { useUserActivity } from '../../hooks/useUserDashboard';
import type { UserActivityCategory } from '../../types/userDashboard';

function getCategoryBadgeTone(category: UserActivityCategory) {
  if (category === 'SECURITY') return 'warning';
  if (category === 'ADMIN') return 'info';
  return 'success';
}

function getCategoryIcon(category: UserActivityCategory) {
  if (category === 'SECURITY') return <Shield className="h-4 w-4 text-amber-600" />;
  if (category === 'ADMIN') return <UserCheck className="h-4 w-4 text-sky-600" />;
  return <Activity className="h-4 w-4 text-brand-600" />;
}

export function UserActivityPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [category, setCategory] = useState<'ALL' | UserActivityCategory>('ALL');

  const { data, isLoading, isError, refetch } = useUserActivity({
    page,
    pageSize,
    category,
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader
          title="Account & Security Activity Log"
          description="Chronological log of sign-ins, profile updates, password changes, session revocations, and account status decisions."
          actions={
            <div className="w-48">
              <Select
                aria-label="Filter activity category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as 'ALL' | UserActivityCategory);
                  setPage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Categories' },
                  { value: 'SECURITY', label: 'Security Events' },
                  { value: 'ACCOUNT', label: 'Account Updates' },
                  { value: 'ADMIN', label: 'Administrator Actions' },
                ]}
              />
            </div>
          }
        />

        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : isError || !data ? (
          <EmptyState
            title="Could not load activity log"
            description="Unable to load your account activity history right now."
            action={<Button onClick={() => void refetch()}>Retry</Button>}
          />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={<Activity className="h-6 w-6" />}
            title="No matching activity entries"
            description="No account events match the selected category filter yet."
          />
        ) : (
          <div className="space-y-3">
            {data.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200">
                    {getCategoryIcon(item.category)}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-navy-900">{item.summary}</p>
                      <Badge tone={getCategoryBadgeTone(item.category)}>{item.category}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Event: {item.action}</p>
                  </div>
                </div>
                <p className="shrink-0 text-xs font-medium text-slate-500">
                  {new Date(item.createdAt).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {data && data.totalCount > 0 && (
        <PaginationBar
          page={data.page}
          pageSize={data.pageSize}
          totalCount={data.totalCount}
          totalPages={data.totalPages}
          onPageChange={setPage}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
