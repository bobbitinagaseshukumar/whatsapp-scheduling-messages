import { Calendar, CheckCircle2, Clock, Send, Users } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../common';
import { cn } from '../../utils/cn';

type PreviewTab = 'queue' | 'composer' | 'timeline';

interface SampleScheduleRow {
  id: string;
  recipientGroup: string;
  recipientCount: string;
  messageSnippet: string;
  scheduledAt: string;
  timezone: string;
  status: 'Scheduled' | 'Delivered (Webhook)' | 'Template Ready';
  tone: 'info' | 'success' | 'neutral';
}

const SAMPLE_SCHEDULES: SampleScheduleRow[] = [
  {
    id: 'sample-1',
    recipientGroup: 'Opted-In Renewal Cohort',
    recipientCount: '18 recipients',
    messageSnippet: 'Template: renewal_reminder_v2 — Friendly notice for upcoming service window.',
    scheduledAt: 'Tomorrow, 09:30 AM',
    timezone: 'Asia/Kolkata',
    status: 'Scheduled',
    tone: 'info',
  },
  {
    id: 'sample-2',
    recipientGroup: 'Appointment Confirmations',
    recipientCount: '6 recipients',
    messageSnippet:
      'Template: booking_confirmation — Confirmed slot details and rescheduling info.',
    scheduledAt: 'Dec 10, 02:00 PM',
    timezone: 'UTC',
    status: 'Template Ready',
    tone: 'neutral',
  },
  {
    id: 'sample-3',
    recipientGroup: 'Onboarding Follow-Up',
    recipientCount: '12 recipients',
    messageSnippet:
      'Template: welcome_checklist — Quick documentation links for approved accounts.',
    scheduledAt: 'Dec 05, 11:00 AM',
    timezone: 'America/New_York',
    status: 'Delivered (Webhook)',
    tone: 'success',
  },
];

export function ProductPreview() {
  const [activeTab, setActiveTab] = useState<PreviewTab>('queue');

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-200/60 overflow-hidden">
      {/* Window Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300" aria-hidden="true" />
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300" aria-hidden="true" />
          <span className="h-2.5 w-2.5 rounded-full bg-brand-500" aria-hidden="true" />
          <span className="ml-2 text-xs font-medium text-slate-600">Workspace Preview</span>
        </div>
        <Badge tone="neutral">Sample Preview — Demo Data</Badge>
      </div>

      {/* Preview Tabs */}
      <div
        role="tablist"
        aria-label="Dashboard preview views"
        className="flex border-b border-slate-200 bg-white px-4 pt-2 gap-1 overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'queue'}
          onClick={() => setActiveTab('queue')}
          className={cn(
            'inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
            activeTab === 'queue'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-slate-500 hover:text-navy-900',
          )}
        >
          <Clock className="h-3.5 w-3.5" />
          Scheduled Queue
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'composer'}
          onClick={() => setActiveTab('composer')}
          className={cn(
            'inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
            activeTab === 'composer'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-slate-500 hover:text-navy-900',
          )}
        >
          <Send className="h-3.5 w-3.5" />
          Message Composer
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          onClick={() => setActiveTab('timeline')}
          className={cn(
            'inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
            activeTab === 'timeline'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-slate-500 hover:text-navy-900',
          )}
        >
          <Calendar className="h-3.5 w-3.5" />
          Schedule Timeline
        </button>
      </div>

      {/* Tab Content */}
      <div className="p-4 sm:p-5">
        {activeTab === 'queue' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Connected WABA: Business Operations (Sample)</span>
              <span>UTC Storage Enabled</span>
            </div>
            {SAMPLE_SCHEDULES.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 transition-colors hover:border-slate-300"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users className="h-4 w-4 shrink-0 text-brand-600" />
                    <span className="truncate text-sm font-semibold text-navy-900">
                      {item.recipientGroup}
                    </span>
                    <span className="text-xs text-slate-500">({item.recipientCount})</span>
                  </div>
                  <Badge tone={item.tone}>{item.status}</Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {item.messageSnippet}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" /> {item.scheduledAt}
                  </span>
                  <span>Timezone: {item.timezone}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'composer' && (
          <div className="space-y-3.5 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Sending Account
                </p>
                <p className="mt-1 font-medium text-navy-900">Verified Business Number</p>
                <p className="text-xs text-slate-500">Meta WABA Authorization</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Recipients</p>
                <p className="mt-1 font-medium text-navy-900">Opted-In Contacts Group</p>
                <p className="text-xs text-brand-700">Consent status required</p>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">
                Message / Approved Template
              </p>
              <p className="mt-1.5 rounded-md border border-slate-200 bg-white p-2.5 text-xs text-navy-800">
                Hello {'{{1}}'}, this is a scheduled reminder for your upcoming consultation on{' '}
                {'{{2}}'} at {'{{3}}'}.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50/70 px-3 py-2.5 text-xs text-brand-800">
              <span>Target Schedule: 2026-12-15 10:00 (Asia/Kolkata → Stored in UTC)</span>
              <span className="font-semibold">Demo Layout</span>
            </div>
          </div>
        )}

        {activeTab === 'timeline' && (
          <ol className="space-y-3">
            {[
              {
                time: '09:00 UTC',
                label: 'Scheduled Job Created in Database',
                detail: 'Separate recipient job rows stored with idempotency keys.',
              },
              {
                time: '14:00 UTC',
                label: 'Due Job Claimed by Automation',
                detail: 'Dispatcher claims eligible pending job cleanly without duplicate sends.',
              },
              {
                time: '14:00 UTC',
                label: 'Submitted to Meta Cloud API',
                detail: 'Status reflects Meta API acceptance and verified delivery webhook events.',
              },
            ].map((step) => (
              <li
                key={step.label}
                className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-brand-700">{step.time}</span>
                    <span className="text-sm font-semibold text-navy-900">{step.label}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
