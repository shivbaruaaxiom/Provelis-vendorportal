'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface PaginationFooterProps {
  page: number;
  totalPages: number;
  pageSize: number;
  totalCount: number;
  rangeStart: number;
  rangeEnd: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions: readonly number[];
  itemLabel?: string;
}

function buildPageList(current: number, total: number): (number | 'gap')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const result: (number | 'gap')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) result.push('gap');
  for (let i = left; i <= right; i += 1) result.push(i);
  if (right < total - 1) result.push('gap');
  result.push(total);
  return result;
}

export function PaginationFooter({
  page,
  totalPages,
  pageSize,
  totalCount,
  rangeStart,
  rangeEnd,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions,
  itemLabel = 'item',
}: PaginationFooterProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const pages = buildPageList(page, totalPages);
  const canPrev = page > 1;
  const canNext = page < totalPages;

  return (
    <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="tabular-nums">
          Showing{' '}
          <span className="font-semibold text-foreground">{rangeStart}</span>–
          <span className="font-semibold text-foreground">{rangeEnd}</span> of{' '}
          <span className="font-semibold text-foreground">{totalCount}</span>{' '}
          {itemLabel}
          {totalCount === 1 ? '' : 's'}
        </span>
        <div className="hidden h-4 w-px bg-border sm:block" />
        <div className="hidden items-center gap-2 sm:flex">
          <span>Rows per page</span>
          {mounted ? (
            <Select
              value={String(pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger size="sm" className="h-7 w-[70px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div className="h-7 w-[70px] rounded-md border border-input bg-transparent text-xs" />
          )}
        </div>
      </div>

      <nav
        aria-label="Pagination"
        className="flex items-center gap-1"
      >
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          aria-label="First page"
          disabled={!canPrev}
          onClick={() => onPageChange(1)}
        >
          <ChevronsLeft className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          aria-label="Previous page"
          disabled={!canPrev}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-3.5" />
        </Button>

        <div className="flex items-center gap-1 px-1">
          {pages.map((p, i) =>
            p === 'gap' ? (
              <span
                key={`gap-${i}`}
                className="px-1 text-xs text-muted-foreground"
                aria-hidden
              >
                …
              </span>
            ) : (
              <Button
                key={p}
                type="button"
                variant={p === page ? 'default' : 'ghost'}
                size="sm"
                aria-current={p === page ? 'page' : undefined}
                aria-label={`Page ${p}`}
                className={cn(
                  'h-8 min-w-8 px-2 text-xs tabular-nums',
                  p === page && 'pointer-events-none',
                )}
                onClick={() => onPageChange(p)}
              >
                {p}
              </Button>
            ),
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          aria-label="Next page"
          disabled={!canNext}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          aria-label="Last page"
          disabled={!canNext}
          onClick={() => onPageChange(totalPages)}
        >
          <ChevronsRight className="size-3.5" />
        </Button>
      </nav>
    </div>
  );
}
