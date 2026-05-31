import { type InboxFilter } from '@/components/tickets/axiom-ticket-inbox-filters';

export function readPersistedInboxFilters(
  storageKey: string,
  fallback: InboxFilter[],
  validFilters: InboxFilter[]
) {
  if (typeof window === 'undefined') {
    return fallback;
  }

  const rawValue = window.localStorage.getItem(storageKey);
  if (!rawValue) {
    return fallback;
  }

  const parsed = rawValue
    .split(',')
    .map((value) => value.trim())
    .filter((value): value is InboxFilter => validFilters.includes(value as InboxFilter));

  return parsed.length > 0 ? Array.from(new Set(parsed)) : fallback;
}

export function persistInboxFilters(storageKey: string, filters: InboxFilter[]) {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(storageKey, filters.join(','));
}

export function areInboxFiltersEqual(left: InboxFilter[], right: InboxFilter[]) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}
