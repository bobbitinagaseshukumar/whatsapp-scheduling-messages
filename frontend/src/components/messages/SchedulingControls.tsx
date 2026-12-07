import { CalendarClock, Send } from 'lucide-react';
import { SCHEDULING_TIMEZONE_OPTIONS } from '../../constants/messages';
import { Card, Input, Select } from '../common';

export interface SchedulingControlsProps {
  scheduleMode: 'NOW' | 'LATER';
  scheduledDate: string;
  scheduledTime: string;
  timezone: string;
  onChangeMode: (mode: 'NOW' | 'LATER') => void;
  onChangeDate: (date: string) => void;
  onChangeTime: (time: string) => void;
  onChangeTimezone: (tz: string) => void;
  validationError?: string | null;
  previewLocalLabel: string;
}

export function SchedulingControls({
  scheduleMode,
  scheduledDate,
  scheduledTime,
  timezone,
  onChangeMode,
  onChangeDate,
  onChangeTime,
  onChangeTimezone,
  validationError,
  previewLocalLabel,
}: SchedulingControlsProps) {
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <Card className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-navy-900">
          3. Delivery Schedule &amp; Timezone
        </h3>
        <p className="text-xs text-slate-500">
          Choose immediate dispatch or schedule for a future date and time. All schedules execute
          against authoritative server UTC timestamps.
        </p>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onChangeMode('LATER')}
          className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            scheduleMode === 'LATER'
              ? 'border-brand-600 bg-brand-50/70 text-navy-900'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <span className="rounded-lg bg-brand-100 p-2 text-brand-700">
            <CalendarClock className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold">Schedule for Date &amp; Time</p>
            <p className="text-xs text-slate-500">Set exact future date, time, and timezone</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChangeMode('NOW')}
          className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            scheduleMode === 'NOW'
              ? 'border-brand-600 bg-brand-50/70 text-navy-900'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <span className="rounded-lg bg-sky-100 p-2 text-sky-700">
            <Send className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold">Send Now</p>
            <p className="text-xs text-slate-500">Queue immediately for dispatcher execution</p>
          </div>
        </button>
      </div>

      {scheduleMode === 'LATER' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label="Scheduled Date"
            type="date"
            min={todayIso}
            value={scheduledDate}
            onChange={(e) => onChangeDate(e.target.value)}
          />
          <Input
            label="Scheduled Time"
            type="time"
            value={scheduledTime}
            onChange={(e) => onChangeTime(e.target.value)}
          />
          <Select
            label="Timezone"
            value={timezone}
            onChange={(e) => onChangeTimezone(e.target.value)}
            options={SCHEDULING_TIMEZONE_OPTIONS}
          />
        </div>
      )}

      {scheduleMode === 'NOW' && (
        <Select
          label="Display Timezone"
          value={timezone}
          onChange={(e) => onChangeTimezone(e.target.value)}
          options={SCHEDULING_TIMEZONE_OPTIONS}
        />
      )}

      {validationError && (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {validationError}
        </p>
      )}

      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Scheduled preview: <strong className="text-navy-900">{previewLocalLabel}</strong>
      </div>
    </Card>
  );
}
