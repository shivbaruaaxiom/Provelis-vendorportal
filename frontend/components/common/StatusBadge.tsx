import { cn } from '@/lib/utils';

interface StatusBadgeProps {
  status: string;
  label?: string;
  size?: 'sm' | 'md';
  variant?: 'solid' | 'outline';
}

const statusConfig = {
  pending: {
    label: 'Pending',
    class: 'status-badge status-pending',
  },
  unknown: {
    label: 'Unknown',
    class: 'status-badge status-warning',
  },
  approved: {
    label: 'Approved',
    class: 'status-badge status-success',
  },
  rejected: {
    label: 'Rejected',
    class: 'status-badge status-error',
  },
  paid: {
    label: 'Paid',
    class: 'status-badge status-success',
  },
  'in-review': {
    label: 'In Review',
    class: 'status-badge status-warning',
  },
  'needs-action': {
    label: 'Needs Action',
    class: 'status-badge status-error',
  },
  open: {
    label: 'Open',
    class: 'status-badge status-warning',
  },
  resolved: {
    label: 'Resolved',
    class: 'status-badge status-success',
  },
  closed: {
    label: 'Closed',
    class: 'status-badge status-success',
  },
};

export function StatusBadge({
  status,
  label,
  size = 'md',
  variant = 'solid',
}: StatusBadgeProps) {
  const normalizedStatus =
    status in statusConfig ? (status as keyof typeof statusConfig) : 'unknown';
  const config = statusConfig[normalizedStatus];
  const displayLabel = label || config.label;

  return (
    <span
      className={cn(
        config.class,
        size === 'sm' && 'px-2 py-1 text-xs',
        size === 'md' && 'px-2.5 py-1 text-sm'
      )}
    >
      {displayLabel}
    </span>
  );
}
