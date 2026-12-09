import { ArchiveRestore, History, Search } from 'lucide-react';
import { useState } from 'react';
import { PaginationBar } from '../../components/admin';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Skeleton,
  Table,
  type TableColumn,
} from '../../components/common';
import { MessageHistoryModal, MessageStatusBadge } from '../../components/messages';
import { useArchivedContactsList, useRestoreContact } from '../../hooks/useContacts';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useArchivedUserMessages, useRestoreUserMessage } from '../../hooks/useMessages';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { SafeDraftCampaignItem, SafeScheduledMessageItem } from '../../types/messages';

type UserArchiveTab = 'messages' | 'drafts' | 'contacts';

export function UserArchivedPage() {
  usePageMeta({
    title: 'Archived Records — Dashboard',
    description:
      'Review and restore archived WhatsApp messages, drafts, and contacts without data loss.',
  });

  const [activeTab, setActiveTab] = useState<UserArchiveTab>('messages');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [page, setPage] = useState(1);
  const [historyMsg, setHistoryMsg] = useState<SafeScheduledMessageItem | null>(null);

  const archivedMsgsQuery = useArchivedUserMessages({
    search: debouncedSearch.trim() || undefined,
    page,
    pageSize: 20,
  });
  const archivedContactsQuery = useArchivedContactsList({
    search: activeTab === 'contacts' ? debouncedSearch.trim() || undefined : undefined,
    page: activeTab === 'contacts' ? page : 1,
    pageSize: 20,
    enabled: activeTab === 'contacts',
  });

  const restoreMessageMutation = useRestoreUserMessage();
  const restoreContactMutation = useRestoreContact();

  const messages = archivedMsgsQuery.data?.messages ?? [];
  const drafts = archivedMsgsQuery.data?.drafts ?? [];
  const contacts = archivedContactsQuery.data?.items ?? [];

  const msgColumns: Array<TableColumn<SafeScheduledMessageItem>> = [
    {
      key: 'recipient',
      header: 'Original Recipient',
      render: (msg) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">{msg.recipientName}</p>
          <p className="font-mono text-slate-500">{msg.recipientPhoneE164}</p>
        </div>
      ),
    },
    {
      key: 'body',
      header: 'Preserved Snapshot',
      render: (msg) => (
        <p className="line-clamp-2 max-w-xs text-xs text-slate-700">{msg.renderedBody}</p>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (msg) => <MessageStatusBadge status={msg.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (msg) => (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => setHistoryMsg(msg)}>
            <History className="mr-1 h-3.5 w-3.5" />
            History
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            isLoading={restoreMessageMutation.isPending}
            onClick={() => void restoreMessageMutation.mutateAsync(msg.id)}
          >
            <ArchiveRestore className="mr-1 h-3.5 w-3.5" />
            Restore
          </Button>
        </div>
      ),
    },
  ];

  const draftColumns: Array<TableColumn<SafeDraftCampaignItem>> = [
    {
      key: 'title',
      header: 'Draft Campaign',
      render: (d) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">
            {d.title || d.templateName || 'Untitled Draft'}
          </p>
          <Badge tone="neutral">{d.messageType}</Badge>
        </div>
      ),
    },
    {
      key: 'body',
      header: 'Message Preview',
      render: (d) => (
        <p className="line-clamp-2 max-w-xs text-xs text-slate-600">
          {d.messageBody || 'Template draft'}
        </p>
      ),
    },
    {
      key: 'actions',
      header: 'Restore',
      render: (d) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          isLoading={restoreMessageMutation.isPending}
          onClick={() => void restoreMessageMutation.mutateAsync(d.id)}
        >
          <ArchiveRestore className="mr-1 h-3.5 w-3.5" />
          Restore Draft
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Archived Records & Reversible Restore"
          description="Archived messages, drafts, and contacts retain full audit history and can be restored anytime."
        />

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
          <Button
            type="button"
            size="sm"
            variant={activeTab === 'messages' ? 'primary' : 'outline'}
            onClick={() => {
              setActiveTab('messages');
              setPage(1);
            }}
          >
            Archived Messages ({archivedMsgsQuery.data?.totalMessagesCount ?? 0})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeTab === 'drafts' ? 'primary' : 'outline'}
            onClick={() => {
              setActiveTab('drafts');
              setPage(1);
            }}
          >
            Archived Drafts ({archivedMsgsQuery.data?.totalDraftsCount ?? 0})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeTab === 'contacts' ? 'primary' : 'outline'}
            onClick={() => {
              setActiveTab('contacts');
              setPage(1);
            }}
          >
            Archived Contacts ({archivedContactsQuery.data?.totalCount ?? 0})
          </Button>
        </div>

        <div className="relative my-4 max-w-md">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            aria-label="Search archived records"
            placeholder="Search by name, phone, or message content..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            className="pl-9"
          />
        </div>

        {activeTab === 'messages' &&
          (archivedMsgsQuery.isLoading ? (
            <Skeleton className="h-44 w-full rounded-xl" />
          ) : archivedMsgsQuery.isError ? (
            <EmptyState
              title="Could not load archived messages"
              description="Try refreshing your archived workspace view."
              action={<Button onClick={() => void archivedMsgsQuery.refetch()}>Retry</Button>}
            />
          ) : messages.length === 0 ? (
            <EmptyState
              title="No archived messages"
              description="Messages you archive from active views appear here while keeping their permanent timeline intact."
            />
          ) : (
            <Table rowKey={(r) => r.id} data={messages} columns={msgColumns} />
          ))}

        {activeTab === 'drafts' &&
          (archivedMsgsQuery.isLoading ? (
            <Skeleton className="h-44 w-full rounded-xl" />
          ) : drafts.length === 0 ? (
            <EmptyState
              title="No archived drafts"
              description="Archived message drafts appear here cleanly for restoration."
            />
          ) : (
            <Table rowKey={(r) => r.id} data={drafts} columns={draftColumns} />
          ))}

        {activeTab === 'contacts' &&
          (archivedContactsQuery.isLoading ? (
            <Skeleton className="h-44 w-full rounded-xl" />
          ) : archivedContactsQuery.isError ? (
            <EmptyState
              title="Could not load archived contacts"
              description="Unable to load your archived contacts right now."
              action={<Button onClick={() => void archivedContactsQuery.refetch()}>Retry</Button>}
            />
          ) : contacts.length === 0 ? (
            <EmptyState
              title="No archived contacts"
              description="Archived contacts remain protected here with consent history intact."
            />
          ) : (
            <>
              <Table
                rowKey={(c) => c.id}
                data={contacts}
                columns={[
                  {
                    key: 'name',
                    header: 'Contact',
                    render: (c) => (
                      <div className="text-xs">
                        <p className="font-semibold text-navy-900">{c.fullName}</p>
                        <p className="font-mono text-slate-500">{c.phoneE164}</p>
                      </div>
                    ),
                  },
                  {
                    key: 'consent',
                    header: 'Preserved Consent',
                    render: (c) => <Badge tone="neutral">{c.consentStatus}</Badge>,
                  },
                  {
                    key: 'action',
                    header: 'Restore',
                    render: (c) => (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        isLoading={restoreContactMutation.isPending}
                        onClick={() => void restoreContactMutation.mutateAsync(c.id)}
                      >
                        <ArchiveRestore className="mr-1 h-3.5 w-3.5" />
                        Restore Contact
                      </Button>
                    ),
                  },
                ]}
              />
              {archivedContactsQuery.data && (
                <PaginationBar
                  page={archivedContactsQuery.data.page}
                  pageSize={archivedContactsQuery.data.pageSize}
                  totalCount={archivedContactsQuery.data.totalCount}
                  totalPages={archivedContactsQuery.data.totalPages}
                  onPageChange={setPage}
                />
              )}
            </>
          ))}
      </Card>

      <MessageHistoryModal message={historyMsg} onClose={() => setHistoryMsg(null)} />
    </div>
  );
}
