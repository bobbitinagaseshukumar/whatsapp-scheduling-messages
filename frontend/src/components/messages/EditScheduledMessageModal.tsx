import { useEffect, useState } from 'react';
import { Button, Input, Modal, Select } from '../common';
import { useEditMessage } from '../../hooks/useMessages';
import { SCHEDULING_TIMEZONE_OPTIONS } from '../../constants/messages';
import type { SafeScheduledMessageItem } from '../../types/messages';

function extractDatePartsForTimezone(
  isoUtc: string,
  timeZone: string,
): { date: string; time: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(isoUtc));
    const lookup: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') lookup[p.type] = p.value;
    }
    return {
      date: `${lookup.year}-${lookup.month}-${lookup.day}`,
      time: `${lookup.hour}:${lookup.minute}`,
    };
  } catch {
    return { date: '', time: '' };
  }
}

export function EditScheduledMessageModal({
  message,
  onClose,
}: {
  message: SafeScheduledMessageItem | null;
  onClose: () => void;
}) {
  const editMutation = useEditMessage();
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (!message) return;
    const tz = message.timezone || 'Asia/Kolkata';
    const localParts = extractDatePartsForTimezone(message.scheduledForUtc, tz);
    setTimezone(tz);
    setScheduledDate(localParts.date);
    setScheduledTime(localParts.time);
    setMessageBody(message.renderedBody);
    setEditError(null);
  }, [message]);

  const handleSave = async () => {
    if (!message) return;
    setEditError(null);
    if (!scheduledDate || !scheduledTime) {
      setEditError('Select both date and time before saving.');
      return;
    }
    try {
      await editMutation.mutateAsync({
        id: message.id,
        payload: {
          scheduledDate,
          scheduledTime,
          timezone,
          ...(message.messageType === 'SESSION_TEXT' ? { messageBody } : {}),
        },
      });
      onClose();
    } catch (error) {
      setEditError(
        error instanceof Error && error.message
          ? error.message
          : 'Could not update scheduled message.',
      );
    }
  };

  return (
    <Modal
      isOpen={Boolean(message)}
      onClose={onClose}
      title="Edit Scheduled Message"
      description={
        message ? `Recipient: ${message.recipientName} (${message.recipientPhoneE164})` : undefined
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleSave()}
            isLoading={editMutation.isPending}
          >
            Save Changes
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {editError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {editError}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Scheduled Date"
            type="date"
            value={scheduledDate}
            onChange={(e) => setScheduledDate(e.target.value)}
          />
          <Input
            label="Scheduled Time"
            type="time"
            value={scheduledTime}
            onChange={(e) => setScheduledTime(e.target.value)}
          />
        </div>
        <Select
          label="Timezone"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          options={SCHEDULING_TIMEZONE_OPTIONS}
        />
        {message?.messageType === 'SESSION_TEXT' ? (
          <div className="space-y-1">
            <label htmlFor="edit-msg-body" className="text-sm font-medium text-navy-900">
              Message Text
            </label>
            <textarea
              id="edit-msg-body"
              rows={4}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-navy-900 focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none"
            />
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            Template message body is locked to Meta-approved template{' '}
            <strong>{message?.templateName}</strong>. You may update the schedule date, time, or
            timezone before dispatch.
          </div>
        )}
      </div>
    </Modal>
  );
}
