import {
  AlertTriangle,
  CalendarClock,
  FileText,
  History,
  MessageSquarePlus,
  Send,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge, Card } from '../../components/common';
import {
  DraftsTab,
  FailedMessagesTab,
  MessageComposer,
  MessageHistoryTab,
  ScheduledMessagesTab,
  SentMessagesTab,
} from '../../components/messages';
import { useMessagesList } from '../../hooks/useMessages';
import type { MessageTabView, SafeDraftCampaignItem } from '../../types/messages';

const TAB_ITEMS: Array<{ id: MessageTabView; label: string; icon: ReactNode }> = [
  { id: 'compose', label: 'Compose Message', icon: <MessageSquarePlus className="h-4 w-4" /> },
  { id: 'scheduled', label: 'Scheduled Messages', icon: <CalendarClock className="h-4 w-4" /> },
  { id: 'drafts', label: 'Drafts', icon: <FileText className="h-4 w-4" /> },
  { id: 'sent', label: 'Sent Messages', icon: <Send className="h-4 w-4" /> },
  { id: 'failed', label: 'Failed Messages', icon: <AlertTriangle className="h-4 w-4" /> },
  { id: 'history', label: 'Permanent History', icon: <History className="h-4 w-4" /> },
];

export function MessagesPage({ initialTab = 'compose' }: { initialTab?: MessageTabView }) {
  const [activeTab, setActiveTab] = useState<MessageTabView>(initialTab);
  const [editingDraft, setEditingDraft] = useState<SafeDraftCampaignItem | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Share cached default query key with ScheduledMessagesTab to avoid duplicate initial API requests
  const { data: countsQuery } = useMessagesList({
    view: 'SCHEDULED',
    status: 'ALL',
    search: '',
    page: 1,
    pageSize: 20,
  });
  const counts = countsQuery?.counts;

  const badgeCountForTab = (tabId: MessageTabView): number | null => {
    if (!counts) return null;
    switch (tabId) {
      case 'scheduled':
        return counts.scheduledCount;
      case 'drafts':
        return counts.draftsCount;
      case 'sent':
        return counts.sentCount;
      case 'failed':
        return counts.failedCount;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section
        aria-label="Messaging queue summary"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        <Card padding="sm">
          <p className="text-xs font-medium text-slate-500">Scheduled Queue</p>
          <p className="mt-1.5 text-2xl font-bold text-navy-900">{counts?.scheduledCount ?? 0}</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs font-medium text-slate-500">Saved Drafts</p>
          <p className="mt-1.5 text-2xl font-bold text-navy-900">{counts?.draftsCount ?? 0}</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs font-medium text-slate-500">Sent &amp; Delivered</p>
          <p className="mt-1.5 text-2xl font-bold text-brand-700">{counts?.sentCount ?? 0}</p>
        </Card>
        <Card padding="sm">
          <p className="text-xs font-medium text-slate-500">Failed Attempts</p>
          <p className="mt-1.5 text-2xl font-bold text-rose-700">{counts?.failedCount ?? 0}</p>
        </Card>
      </section>

      {/* Responsive Sub-Navigation Tab Bar */}
      <div
        role="tablist"
        aria-label="Messages sections"
        className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xs"
      >
        {TAB_ITEMS.map((tab) => {
          const active = activeTab === tab.id;
          const count = badgeCountForTab(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-brand-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {count !== null && (
                <Badge tone={active ? 'neutral' : 'info'} className="ml-0.5 text-[11px]">
                  {count}
                </Badge>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'compose' && (
        <MessageComposer
          initialDraft={editingDraft}
          onClearDraftEditing={() => setEditingDraft(null)}
          onScheduledSuccess={() => setActiveTab('scheduled')}
          onDraftSavedSuccess={() => setActiveTab('drafts')}
        />
      )}
      {activeTab === 'scheduled' && (
        <ScheduledMessagesTab onGoCompose={() => setActiveTab('compose')} />
      )}
      {activeTab === 'drafts' && (
        <DraftsTab
          onContinueDraft={(draft) => {
            setEditingDraft(draft);
            setActiveTab('compose');
          }}
          onGoCompose={() => setActiveTab('compose')}
        />
      )}
      {activeTab === 'sent' && <SentMessagesTab />}
      {activeTab === 'failed' && <FailedMessagesTab />}
      {activeTab === 'history' && <MessageHistoryTab />}
    </div>
  );
}
