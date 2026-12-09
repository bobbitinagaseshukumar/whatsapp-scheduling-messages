import {
  AlertCircle,
  CalendarClock,
  Eraser,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Smile,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Input, Select } from '../common';
import { USER_ROUTES } from '../../constants/routes';
import { useContactsList, useContactTags } from '../../hooks/useContacts';
import {
  useEligibilityCheck,
  useMessageTemplates,
  useSaveDraft,
  useScheduleMessage,
  useSyncTemplates,
} from '../../hooks/useMessages';
import type { MessageType, SafeDraftCampaignItem } from '../../types/messages';
import { RecipientSelector } from './RecipientSelector';
import { SchedulingControls } from './SchedulingControls';
import { WhatsAppPreviewCard } from './WhatsAppPreviewCard';

const BUSINESS_EMOJIS = ['👋', '✅', '📅', '🎉', '📦', '🙏', '⏰', '💬'] as const;
const MAX_BODY_CHARS = 4096;

function buildDefaultFutureDateTime(): { date: string; time: string } {
  const future = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(future);
  const lookup: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') lookup[p.type] = p.value;
  }
  return {
    date: `${lookup.year}-${lookup.month}-${lookup.day}`,
    time: `${lookup.hour}:${lookup.minute}`,
  };
}

function renderPreviewBody(raw: string, vars: string[]): string {
  return raw.replace(/\{\{\s*(\d+)\s*\}\}/g, (_full, rawIdx: string) => {
    const idx = Number(rawIdx) - 1;
    const val = vars[idx];
    return val && val.trim() ? val : `{{${rawIdx}}}`;
  });
}

export interface MessageComposerProps {
  initialDraft: SafeDraftCampaignItem | null;
  onClearDraftEditing: () => void;
  onScheduledSuccess: () => void;
  onDraftSavedSuccess: () => void;
}

export function MessageComposer({
  initialDraft,
  onClearDraftEditing,
  onScheduledSuccess,
  onDraftSavedSuccess,
}: MessageComposerProps) {
  const defaults = useMemo(() => buildDefaultFutureDateTime(), []);

  const [draftId, setDraftId] = useState<string | undefined>(initialDraft?.id);
  const [title, setTitle] = useState(initialDraft?.title ?? '');
  const [messageType, setMessageType] = useState<MessageType>(
    initialDraft?.messageType ?? 'TEMPLATE',
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState(initialDraft?.templateId ?? '');
  const [templateVariables, setTemplateVariables] = useState<string[]>(
    initialDraft?.templateVariables ?? [],
  );
  const [messageBody, setMessageBody] = useState(initialDraft?.messageBody ?? '');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>(
    initialDraft?.targetContactIds ?? [],
  );
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(
    initialDraft?.selectedTagIds ?? [],
  );
  const [scheduleMode, setScheduleMode] = useState<'NOW' | 'LATER'>(
    initialDraft?.scheduleMode === 'NOW' ? 'NOW' : 'LATER',
  );
  const [scheduledDate, setScheduledDate] = useState(defaults.date);
  const [scheduledTime, setScheduledTime] = useState(defaults.time);
  const [timezone, setTimezone] = useState(initialDraft?.timezone || 'Asia/Kolkata');
  const [formError, setFormError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialDraft) return;
    setDraftId(initialDraft.id);
    setTitle(initialDraft.title ?? '');
    setMessageType(initialDraft.messageType);
    setSelectedTemplateId(initialDraft.templateId ?? '');
    setTemplateVariables(initialDraft.templateVariables ?? []);
    setMessageBody(initialDraft.messageBody ?? '');
    setSelectedContactIds(initialDraft.targetContactIds ?? []);
    setSelectedTagIds(initialDraft.selectedTagIds ?? []);
    setTimezone(initialDraft.timezone || 'Asia/Kolkata');
    setScheduleMode(initialDraft.scheduleMode === 'NOW' ? 'NOW' : 'LATER');
  }, [initialDraft]);

  const { data: contactsData, isLoading: contactsLoading } = useContactsList({
    page: 1,
    pageSize: 100,
    consentStatus: 'ALL',
    validationStatus: 'ALL',
  });
  const { data: tagsData } = useContactTags();
  const { data: templatesData } = useMessageTemplates();

  const { data: eligibilityData } = useEligibilityCheck({
    contactIds: selectedContactIds,
    tagIds: selectedTagIds,
    messageType,
    templateId: messageType === 'TEMPLATE' && selectedTemplateId ? selectedTemplateId : undefined,
  });

  const syncTemplatesMutation = useSyncTemplates();
  const saveDraftMutation = useSaveDraft();
  const scheduleMutation = useScheduleMessage();

  const templates = templatesData?.templates ?? [];
  const approvedTemplates = templates.filter((t) => t.status === 'APPROVED');
  const activeTemplate = templates.find((t) => t.id === selectedTemplateId) ?? null;

  const renderedPreviewText = useMemo(() => {
    if (messageType === 'TEMPLATE') {
      if (activeTemplate) {
        return renderPreviewBody(activeTemplate.bodyText, templateVariables);
      }
      return messageBody;
    }
    return messageBody;
  }, [messageType, activeTemplate, templateVariables, messageBody]);

  const { previewLocalLabel, utcSummaryLabel } = useMemo(() => {
    if (scheduleMode === 'NOW') {
      return {
        previewLocalLabel: `Send immediately (${timezone})`,
        utcSummaryLabel: 'Evaluated at dispatch time (UTC)',
      };
    }
    if (!scheduledDate || !scheduledTime) {
      return { previewLocalLabel: 'Select date and time', utcSummaryLabel: null };
    }
    return {
      previewLocalLabel: `${scheduledDate} ${scheduledTime} (${timezone})`,
      utcSummaryLabel: 'Converted & verified in UTC on server',
    };
  }, [scheduleMode, scheduledDate, scheduledTime, timezone]);

  const handleInsertEmoji = (emoji: string) => {
    if (messageType === 'TEMPLATE') {
      if (activeTemplate && activeTemplate.variableCount > 0) {
        const next = [...templateVariables];
        next[0] = `${next[0] ?? ''}${emoji}`;
        setTemplateVariables(next);
      } else {
        setMessageBody((prev) => `${prev}${emoji}`);
      }
      return;
    }
    setMessageBody((prev) =>
      prev.length + emoji.length <= MAX_BODY_CHARS ? `${prev}${emoji}` : prev,
    );
  };

  const handleClear = () => {
    setDraftId(undefined);
    setTitle('');
    setSelectedTemplateId('');
    setTemplateVariables([]);
    setMessageBody('');
    setSelectedContactIds([]);
    setSelectedTagIds([]);
    setFormError(null);
    setScheduleError(null);
    onClearDraftEditing();
  };

  const handleSaveDraft = async () => {
    setFormError(null);
    try {
      await saveDraftMutation.mutateAsync({
        draftId,
        title: title.trim() || null,
        messageType,
        messageBody: renderedPreviewText.trim() || null,
        templateId: messageType === 'TEMPLATE' && selectedTemplateId ? selectedTemplateId : null,
        templateVariables,
        contactIds: selectedContactIds,
        tagIds: selectedTagIds,
        scheduledDate: scheduleMode === 'LATER' ? scheduledDate : null,
        scheduledTime: scheduleMode === 'LATER' ? scheduledTime : null,
        timezone,
      });
      handleClear();
      onDraftSavedSuccess();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message ? error.message : 'Unable to save draft right now.',
      );
    }
  };

  const handleScheduleSubmit = async () => {
    setFormError(null);
    setScheduleError(null);

    if (eligibilityData && !eligibilityData.connectionReady) {
      setFormError(
        eligibilityData.connectionIssue ||
          'Connect an active WhatsApp Business account before scheduling.',
      );
      return;
    }

    if (messageType === 'TEMPLATE') {
      if (!activeTemplate) {
        setFormError('Select an approved Meta WhatsApp template.');
        return;
      }
      if (activeTemplate.status !== 'APPROVED') {
        setFormError(`Template "${activeTemplate.name}" must have APPROVED status before sending.`);
        return;
      }
      for (let i = 0; i < activeTemplate.variableCount; i++) {
        if (!templateVariables[i] || !templateVariables[i]!.trim()) {
          setFormError(`Provide value for template variable {{${i + 1}}}.`);
          return;
        }
      }
    } else if (!messageBody.trim()) {
      setFormError('Enter a WhatsApp message body.');
      return;
    }

    const eligibleIds = eligibilityData?.eligibleRecipients.map((r) => r.contactId) ?? [];
    if (eligibleIds.length === 0) {
      setFormError('Select at least one eligible contact with recorded WhatsApp opt-in consent.');
      return;
    }

    if (scheduleMode === 'LATER') {
      if (!scheduledDate || !scheduledTime) {
        setScheduleError('Choose both scheduled date and time.');
        return;
      }
    }

    try {
      await scheduleMutation.mutateAsync({
        draftId,
        title: title.trim() || null,
        messageType,
        messageBody: renderedPreviewText.trim(),
        templateId: messageType === 'TEMPLATE' ? selectedTemplateId : null,
        templateVariables: messageType === 'TEMPLATE' ? templateVariables : [],
        contactIds: eligibleIds,
        tagIds: selectedTagIds,
        scheduleMode,
        scheduledDate: scheduleMode === 'LATER' ? scheduledDate : undefined,
        scheduledTime: scheduleMode === 'LATER' ? scheduledTime : undefined,
        timezone,
      });

      handleClear();
      onScheduledSuccess();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message
          ? error.message
          : 'Unable to schedule message right now.',
      );
    }
  };

  const connectionReady =
    templatesData?.connectionReady ?? eligibilityData?.connectionReady ?? false;
  const connectionIssue =
    templatesData?.connectionIssue ??
    eligibilityData?.connectionIssue ??
    'Check your WhatsApp Business connection status.';

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      {/* Left Column: Composer Workflow */}
      <div className="space-y-6 xl:col-span-2">
        {/* WhatsApp Business Connection Check */}
        {!connectionReady ? (
          <div
            role="alert"
            className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">WhatsApp Business Account Required to Send</p>
                <p className="mt-0.5 text-xs text-amber-800">{connectionIssue}</p>
              </div>
            </div>
            <Link to={USER_ROUTES.WHATSAPP}>
              <Button size="sm" variant="outline">
                Manage Connection
              </Button>
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-950">
            <span>
              Sending from{' '}
              <strong>
                {eligibilityData?.connectionSummary?.businessDisplayName || 'WhatsApp Business'}
              </strong>{' '}
              ({eligibilityData?.connectionSummary?.displayPhoneNumber || 'Verified'})
            </span>
            <Badge tone="success">Connected via Meta Cloud API</Badge>
          </div>
        )}

        {/* Section 1: Recipients */}
        <RecipientSelector
          contacts={contactsData?.items ?? []}
          tags={tagsData?.tags ?? []}
          selectedContactIds={selectedContactIds}
          selectedTagIds={selectedTagIds}
          onChangeContactIds={setSelectedContactIds}
          onChangeTagIds={setSelectedTagIds}
          eligibility={eligibilityData}
          isLoadingContacts={contactsLoading}
        />

        {/* Section 2: Message Content & Meta Compliance */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-navy-900">
                2. Message Content &amp; Meta Compliance
              </h3>
              <p className="text-xs text-slate-500">
                Choose an approved WhatsApp Business template or 24-hour customer service window
                text.
              </p>
            </div>
            {draftId && <Badge tone="info">Editing Saved Draft</Badge>}
          </div>

          <Input
            label="Campaign Title (optional internal label)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Weekly Appointment Reminders"
            maxLength={150}
          />

          {/* Message Type Compliance Tabs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMessageType('TEMPLATE')}
              className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                messageType === 'TEMPLATE'
                  ? 'border-brand-600 bg-brand-50/70 text-navy-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Approved WhatsApp Template</p>
                <Badge tone="success">Recommended</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Permitted by Meta for business-initiated notifications and follow-ups.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMessageType('SESSION_TEXT')}
              className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                messageType === 'SESSION_TEXT'
                  ? 'border-brand-600 bg-brand-50/70 text-navy-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">24h Session Window Text</p>
                <Badge tone="warning">24h Rule</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Meta permits free-form text only when recipient replied within the last 24 hours.
              </p>
            </button>
          </div>

          {/* Template Controls */}
          {messageType === 'TEMPLATE' ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex-1">
                  <Select
                    label="Approved Meta Template"
                    placeholder={
                      approvedTemplates.length === 0
                        ? 'No approved templates synced yet'
                        : 'Select an approved WhatsApp template...'
                    }
                    value={selectedTemplateId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedTemplateId(nextId);
                      const nextTpl = templates.find((t) => t.id === nextId);
                      setTemplateVariables(
                        nextTpl ? Array.from({ length: nextTpl.variableCount }, () => '') : [],
                      );
                    }}
                    options={templates.map((tpl) => ({
                      value: tpl.id,
                      label: `${tpl.name} (${tpl.language}) — ${tpl.status}`,
                      disabled: tpl.status !== 'APPROVED',
                    }))}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void syncTemplatesMutation.mutateAsync()}
                  isLoading={syncTemplatesMutation.isPending}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Sync Templates
                </Button>
              </div>

              {activeTemplate && activeTemplate.variableCount > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-slate-700">
                    Template Parameter Values ({activeTemplate.variableCount})
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {Array.from({ length: activeTemplate.variableCount }, (_, idx) => (
                      <Input
                        key={idx}
                        label={`Variable {{${idx + 1}}}`}
                        value={templateVariables[idx] ?? ''}
                        onChange={(e) => {
                          const next = [...templateVariables];
                          next[idx] = e.target.value;
                          setTemplateVariables(next);
                        }}
                        placeholder={`Value for {{${idx + 1}}}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {templates.length === 0 && (
                <p className="text-xs text-slate-500">
                  Sync approved templates from your connected Meta WhatsApp Business Account using
                  the Sync Templates button above.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="message-body-editor" className="text-sm font-medium text-navy-900">
                  WhatsApp Message Text
                </label>
                <span className="text-xs text-slate-500">
                  {messageBody.length} / {MAX_BODY_CHARS} characters
                </span>
              </div>
              <textarea
                id="message-body-editor"
                rows={5}
                maxLength={MAX_BODY_CHARS}
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Write a concise reply for contacts within an active 24-hour customer service window..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-navy-900 focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none"
              />
            </div>
          )}

          {/* Emoji Helper Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                <Smile className="h-3.5 w-3.5" />
                Quick Emoji:
              </span>
              {BUSINESS_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleInsertEmoji(emoji)}
                  aria-label={`Insert emoji ${emoji}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-sm hover:bg-slate-100 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            <Button type="button" size="sm" variant="ghost" onClick={handleClear}>
              <Eraser className="mr-1.5 h-3.5 w-3.5" />
              Clear Message
            </Button>
          </div>
        </Card>

        {/* Section 3: Scheduling Controls */}
        <SchedulingControls
          scheduleMode={scheduleMode}
          scheduledDate={scheduledDate}
          scheduledTime={scheduledTime}
          timezone={timezone}
          onChangeMode={setScheduleMode}
          onChangeDate={setScheduledDate}
          onChangeTime={setScheduledTime}
          onChangeTimezone={setTimezone}
          validationError={scheduleError}
          previewLocalLabel={previewLocalLabel}
        />

        {/* Validation & Action Footer */}
        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{formError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleSaveDraft()}
            isLoading={saveDraftMutation.isPending}
          >
            <Save className="mr-1.5 h-4 w-4" />
            Save Draft
          </Button>
          <Button
            type="button"
            onClick={() => void handleScheduleSubmit()}
            isLoading={scheduleMutation.isPending}
          >
            {scheduleMode === 'NOW' ? (
              <>
                <Send className="mr-1.5 h-4 w-4" />
                Send Now
              </>
            ) : (
              <>
                <CalendarClock className="mr-1.5 h-4 w-4" />
                Schedule Message
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Right Column: Live WhatsApp Preview */}
      <div className="xl:col-span-1">
        <WhatsAppPreviewCard
          businessDisplayName={
            eligibilityData?.connectionSummary?.businessDisplayName || 'WhatsApp Business'
          }
          displayPhoneNumber={eligibilityData?.connectionSummary?.displayPhoneNumber}
          messageType={messageType}
          renderedText={renderedPreviewText}
          templateName={activeTemplate?.name}
          scheduleMode={scheduleMode}
          scheduleSummaryLabel={previewLocalLabel}
          utcSummaryLabel={utcSummaryLabel}
          recipientCount={eligibilityData?.summary.eligibleCount ?? 0}
        />
      </div>
    </div>
  );
}
