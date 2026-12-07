import { CalendarClock, CheckCheck, ShieldCheck } from 'lucide-react';
import { Badge, Card } from '../common';
import type { MessageType } from '../../types/messages';

export interface WhatsAppPreviewCardProps {
  businessDisplayName?: string;
  displayPhoneNumber?: string | null;
  messageType: MessageType;
  renderedText: string;
  templateName?: string | null;
  scheduleMode: 'NOW' | 'LATER';
  scheduleSummaryLabel: string;
  utcSummaryLabel: string | null;
  recipientCount: number;
}

export function WhatsAppPreviewCard({
  businessDisplayName = 'WhatsApp Business',
  displayPhoneNumber,
  messageType,
  renderedText,
  templateName,
  scheduleMode,
  scheduleSummaryLabel,
  utcSummaryLabel,
  recipientCount,
}: WhatsAppPreviewCardProps) {
  return (
    <Card className="sticky top-22">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-navy-900">Live WhatsApp Preview</h3>
          <p className="text-xs text-slate-500">
            Visual approximation of recipient delivery bubble
          </p>
        </div>
        <Badge tone={messageType === 'TEMPLATE' ? 'success' : 'warning'}>
          {messageType === 'TEMPLATE' ? 'Approved Template' : '24h Session Window'}
        </Badge>
      </div>

      {/* WhatsApp Phone Header + Chat Canvas */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-[#efeae2]">
        <div className="flex items-center justify-between bg-[#075e54] px-4 py-3 text-white">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{businessDisplayName}</p>
            <p className="truncate text-[11px] text-emerald-100">
              {displayPhoneNumber || 'Connect WhatsApp Business number'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium">
            <ShieldCheck className="h-3 w-3" />
            Official API
          </span>
        </div>

        <div className="min-h-[180px] space-y-3 p-4">
          {templateName && messageType === 'TEMPLATE' && (
            <div className="inline-block rounded-full bg-white/80 px-2.5 py-0.5 text-[10px] font-medium text-slate-600 shadow-2xs">
              Template: {templateName}
            </div>
          )}

          <div className="ml-auto max-w-[90%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] px-3.5 py-2.5 text-sm text-slate-900 shadow-xs">
            <p className="wrap-break-word whitespace-pre-wrap leading-relaxed">
              {renderedText.trim() ||
                'Start typing your WhatsApp message or select an approved template...'}
            </p>
            <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-slate-500">
              <span>{scheduleMode === 'NOW' ? 'Now' : 'Scheduled'}</span>
              <CheckCheck className="h-3.5 w-3.5 text-sky-600" />
            </div>
          </div>
        </div>
      </div>

      {/* Dispatch Metadata Summary */}
      <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        <div className="flex items-center justify-between">
          <span className="font-medium text-slate-500">Eligible recipients selected</span>
          <span className="font-semibold text-navy-900">{recipientCount}</span>
        </div>
        <div className="flex items-start justify-between gap-2">
          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
            <CalendarClock className="h-3.5 w-3.5" />
            Schedule
          </span>
          <span className="text-right font-medium text-navy-900">{scheduleSummaryLabel}</span>
        </div>
        {utcSummaryLabel && (
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Server UTC execution</span>
            <span className="font-mono">{utcSummaryLabel}</span>
          </div>
        )}
      </div>
    </Card>
  );
}
