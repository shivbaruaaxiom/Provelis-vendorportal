import { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionSecondary?: {
    label: string;
    onClick: () => void;
  };
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  actionSecondary,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 rounded-lg border border-border bg-card/50">
      {Icon && (
        <div className="mb-4 p-3 rounded-full bg-primary/10">
          <Icon className="w-8 h-8 text-primary" />
        </div>
      )}

      <h3 className="text-lg font-semibold text-foreground mb-2">{title}</h3>

      {description && (
        <p className="text-sm text-muted-foreground max-w-sm text-center mb-6">
          {description}
        </p>
      )}

      {(actionLabel || actionSecondary) && (
        <div className="flex items-center gap-3">
          {actionLabel && (
            <Button onClick={onAction} className="gap-2">
              {actionLabel}
            </Button>
          )}
          {actionSecondary && (
            <Button variant="outline" onClick={actionSecondary.onClick}>
              {actionSecondary.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
