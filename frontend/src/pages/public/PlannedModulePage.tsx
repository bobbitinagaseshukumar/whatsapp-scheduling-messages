import { Layers } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, EmptyState } from '../../components/common';
import { PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function PlannedModulePage({
  title,
  promptStage,
  description,
}: {
  title: string;
  promptStage: string;
  description: string;
}) {
  usePageMeta({
    title: `${title} — WhatsApp Scheduler`,
    description,
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <Badge tone="info">{promptStage}</Badge>
          <span className="text-xs text-slate-400">Planned Route Placeholder</span>
        </div>
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title={title}
          description={description}
          action={
            <Link
              to={PUBLIC_ROUTES.HOME}
              className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              Return to Home
            </Link>
          }
        />
      </Card>
    </div>
  );
}
