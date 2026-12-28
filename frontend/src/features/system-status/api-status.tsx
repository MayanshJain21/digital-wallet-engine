import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type ApiStatus as Status, useApiStatus } from './use-api-status';

const LABELS: Record<Status, string> = {
  checking: 'Checking API',
  online: 'API online',
  offline: 'API unreachable',
};

const DOT_COLORS: Record<Status, string> = {
  checking: 'bg-muted-foreground',
  online: 'bg-primary',
  offline: 'bg-destructive',
};

export function ApiStatus() {
  const { status, recheck } = useApiStatus();

  return (
    <div className="flex h-8 items-center gap-3 text-sm">
      <p role="status" className="flex items-center gap-2">
        <span aria-hidden="true" className={cn('size-2 rounded-full', DOT_COLORS[status])} />
        {LABELS[status]}
      </p>
      {status === 'offline' && (
        <Button variant="outline" size="sm" onClick={recheck}>
          Try again
        </Button>
      )}
    </div>
  );
}
