import { Laptop, Lock, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Skeleton } from '../common';
import { useRevokeUserSession, useUserSessions } from '../../hooks/useUserDashboard';
import type { UserSessionItem } from '../../types/userDashboard';

function formatSessionTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function ActiveSessionsCard() {
  const {
    data: sessionsData,
    isLoading: sessionsLoading,
    isError: sessionsError,
    refetch,
  } = useUserSessions();
  const revokeSession = useRevokeUserSession();
  const [sessionToRevoke, setSessionToRevoke] = useState<UserSessionItem | null>(null);

  const sessions = sessionsData?.sessions ?? [];

  const handleConfirmRevoke = async () => {
    if (!sessionToRevoke) return;
    await revokeSession.mutateAsync(sessionToRevoke.id);
    setSessionToRevoke(null);
  };

  return (
    <>
      <Card>
        <CardHeader
          title="Active Login Sessions"
          description="Monitor devices currently signed in to your account and revoke any unrecognized sessions."
        />

        {sessionsLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        ) : sessionsError ? (
          <EmptyState
            title="Could not load active sessions"
            description="Please retry fetching your active sessions."
            action={<Button onClick={() => void refetch()}>Retry</Button>}
          />
        ) : sessions.length === 0 ? (
          <EmptyState
            title="No active sessions found"
            description="Your session details will appear here when signed in."
          />
        ) : (
          <div className="space-y-3">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <Laptop className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-navy-900">
                        {session.userAgent || 'Browser session'}
                      </p>
                      {session.isCurrent ? (
                        <Badge tone="success">Current Session</Badge>
                      ) : (
                        <Badge tone="neutral">Active</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      IP Address:{' '}
                      <span className="font-medium">{session.ipAddress || 'Unavailable'}</span>
                      {' · '}
                      Last active: {formatSessionTimestamp(session.lastSeenAt)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Started {formatSessionTimestamp(session.createdAt)} · Expires{' '}
                      {formatSessionTimestamp(session.expiresAt)}
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  {session.isCurrent ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <Lock className="h-3.5 w-3.5" />
                      Active browser
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash2 className="h-4 w-4 text-rose-600" />}
                      onClick={() => setSessionToRevoke(session)}
                    >
                      Revoke Session
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        isOpen={Boolean(sessionToRevoke)}
        onClose={() => setSessionToRevoke(null)}
        title="Revoke active session?"
        description="That browser or device will be signed out immediately and must log in again."
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setSessionToRevoke(null)}
              disabled={revokeSession.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={revokeSession.isPending}
              onClick={() => void handleConfirmRevoke()}
            >
              Confirm Revoke
            </Button>
          </div>
        }
      >
        {sessionToRevoke && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-semibold text-navy-900">
              {sessionToRevoke.userAgent || 'Browser session'}
            </p>
            <p className="mt-1">IP: {sessionToRevoke.ipAddress || 'Unavailable'}</p>
            <p className="mt-0.5">
              Last seen: {formatSessionTimestamp(sessionToRevoke.lastSeenAt)}
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}
