import { CheckCircle2, HelpCircle, ShieldOff } from 'lucide-react';
import { Badge } from '../common';
import type { ContactConsentStatus } from '../../types/contacts';

export function ConsentStatusBadge({ status }: { status: ContactConsentStatus }) {
  if (status === 'OPTED_IN') {
    return (
      <Badge tone="success" className="gap-1">
        <CheckCircle2 className="h-3 w-3" />
        <span>Opted In</span>
      </Badge>
    );
  }
  if (status === 'OPTED_OUT') {
    return (
      <Badge tone="danger" className="gap-1">
        <ShieldOff className="h-3 w-3" />
        <span>Opted Out</span>
      </Badge>
    );
  }
  return (
    <Badge tone="warning" className="gap-1">
      <HelpCircle className="h-3 w-3" />
      <span>Unknown</span>
    </Badge>
  );
}
