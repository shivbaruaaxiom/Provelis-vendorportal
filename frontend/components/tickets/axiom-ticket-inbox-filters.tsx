'use client';

import { useEffect, useState } from 'react';
import { Check, Filter, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { persistInboxFilters } from '@/features/tickets/shared/inbox-filter-persistence';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

export type InboxFilter =
  | 'waiting-on-axiom'
  | 'waiting-on-vendor'
  | 'open'
  | 'resolved'
  | 'closed'
  | 'all';

interface FilterOption {
  value: InboxFilter;
  label: string;
  count: number;
}

interface AxiomTicketInboxFiltersProps {
  options: FilterOption[];
  selectedFilters: InboxFilter[];
  defaultFilter?: InboxFilter;
  persistenceKey?: string;
  onFiltersChange?: (filters: InboxFilter[]) => void;
}

export function AxiomTicketInboxFilters({
  options,
  selectedFilters,
  defaultFilter = 'waiting-on-axiom',
  persistenceKey,
  onFiltersChange,
}: AxiomTicketInboxFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [pendingFilters, setPendingFilters] = useState<InboxFilter[]>(selectedFilters);

  useEffect(() => {
    setPendingFilters(selectedFilters);
  }, [selectedFilters]);

  function updateFilters(nextFilters: InboxFilter[]) {
    const params = new URLSearchParams(searchParams.toString());
    persistSelection(nextFilters);
    onFiltersChange?.(nextFilters);

    // Clear URL params when matching the default view
    const isDefault =
      nextFilters.length === 1 &&
      nextFilters[0] === defaultFilter;

    if (nextFilters.length === 0 || isDefault) {
      params.delete('filters');
      params.delete('filter');
    } else {
      params.set('filters', nextFilters.join(','));
      params.delete('filter');
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function persistSelection(nextFilters: InboxFilter[]) {
    if (!persistenceKey) {
      return;
    }

    persistInboxFilters(persistenceKey, nextFilters);
  }

  function toggleFilter(filter: InboxFilter) {
    // "All tickets" is exclusive — selecting it clears everything else
    if (filter === 'all') {
      setPendingFilters(['all']);
      return;
    }

    // For any other filter, toggle it in/out of the pending set
    const withoutAll = pendingFilters.filter((value) => value !== 'all');

    const next = withoutAll.includes(filter)
      ? withoutAll.filter((value) => value !== filter)
      : [...withoutAll, filter];

    // Fall back to the default filter when nothing is left
    setPendingFilters(next.length > 0 ? next : [defaultFilter]);
  }

  function handleApply() {
    updateFilters(pendingFilters);
    setOpen(false);
  }

  function handleReset() {
    setPendingFilters([defaultFilter]);
  }

  function removeSelectedFilter(filter: InboxFilter) {
    const nextFilters = selectedFilters.filter((v) => v !== filter);
    updateFilters(nextFilters.length > 0 ? nextFilters : [defaultFilter]);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
      {selectedFilters.map((filter) => {
        const option = options.find((item) => item.value === filter);
        if (!option) {
          return null;
        }

        return (
          <Badge
            key={filter}
            variant="outline"
            className="flex items-center gap-1.5 border-primary/30 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/10"
          >
            {option.label}
            <button
              type="button"
              className="ml-1 rounded-full p-0.5 hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
              onClick={() => removeSelectedFilter(filter)}
            >
              <X className="h-3.5 w-3.5" />
              <span className="sr-only">Remove {option.label}</span>
            </button>
          </Badge>
        );
      })}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="flex h-auto min-h-9 items-center gap-2 border-dashed border-primary/30 px-4 py-1.5 hover:border-primary/50 hover:bg-primary/5"
          >
            <Filter className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium text-primary">Filters</span>
            {selectedFilters.length > 0 && (
              <span className="ml-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs text-primary">
                {selectedFilters.length}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[22rem] p-0" sideOffset={8}>
        <Command>
          <CommandList>
            <CommandEmpty>No filters found.</CommandEmpty>
            <CommandGroup heading="Ticket states">
              {options.map((option) => {
                const isSelected = pendingFilters.includes(option.value);
                return (
                  <CommandItem
                    key={option.value}
                    onSelect={() => toggleFilter(option.value)}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded-sm border',
                          isSelected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background text-transparent'
                        )}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                      <span className="text-sm text-foreground">{option.label}</span>
                    </div>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      {option.count}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
        <Separator />
        <div className="flex items-center justify-between gap-3 p-3">
          <Button type="button" variant="ghost" onClick={handleReset}>
            Reset
          </Button>
          <Button type="button" onClick={handleApply}>
            Apply filters
          </Button>
        </div>
      </PopoverContent>
    </Popover>
    </div>
  );
}
