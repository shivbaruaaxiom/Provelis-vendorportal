import { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  label: string;
  value: string | number;
  icon?: LucideIcon;
  trend?: {
    value: number;
    direction: 'up' | 'down';
  };
  color?: 'primary' | 'success' | 'warning' | 'error' | 'info';
  onClick?: () => void;
}

const colorConfig = {
  primary: 'text-primary',
  success: 'text-status-success',
  warning: 'text-status-warning',
  error: 'text-status-error',
  info: 'text-primary',
};

export function StatCard({
  label,
  value,
  icon: Icon,
  trend,
  color = 'primary',
  onClick,
}: StatCardProps) {
  return (
    <Card
      className={cn('relative overflow-hidden p-6 card-hover', onClick && 'cursor-pointer')}
      onClick={onClick}
    >
      <div className="absolute -right-12 -top-12 h-24 w-24 rounded-full bg-primary/5" />

      <div className="relative z-10 space-y-4">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-sm font-medium text-muted-foreground">{label}</p>
            <p className="text-3xl font-bold text-foreground">{value}</p>
          </div>
          {Icon && (
            <div className={cn('rounded-lg bg-card p-3', colorConfig[color])}>
              <Icon className="h-6 w-6" />
            </div>
          )}
        </div>

        {trend && (
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1 text-sm font-medium',
                trend.direction === 'up' ? 'text-status-success' : 'text-status-error'
              )}
            >
              {trend.direction === 'up' ? '+' : '-'} {trend.value}%
            </span>
            <span className="text-xs text-muted-foreground">vs last month</span>
          </div>
        )}
      </div>
    </Card>
  );
}
