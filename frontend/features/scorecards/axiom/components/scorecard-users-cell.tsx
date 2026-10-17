'use client';

import { ChevronDown } from 'lucide-react';
import type { VendorScorecardUser } from '@/lib/vendor-scorecards';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';

function formatRole(role: string) {
  return role
    .replace(/^VENDOR_/, '')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// No initials avatars (Shiv): a status dot + name + role + email carries the
// same information in one text line.
function UserRow({ user }: { user: VendorScorecardUser }) {
  return (
    <li className="flex min-w-0 items-center gap-2">
      <span
        className={`size-1.5 shrink-0 ${
          user.is_active ? 'bg-emerald-500' : 'bg-muted-foreground/40'
        }`}
        title={user.is_active ? 'Active' : 'Inactive'}
        aria-hidden="true"
      />
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          className="truncate text-[13px] font-medium text-foreground"
          title={user.email}
        >
          {user.full_name ?? user.email}
        </span>
        <span className="shrink-0 bg-muted px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {formatRole(user.role)}
        </span>
        {user.full_name ? (
          <span className="truncate text-[11px] text-muted-foreground">
            {user.email}
          </span>
        ) : null}
      </span>
    </li>
  );
}

export function ScorecardUsersCell({ users }: { users: VendorScorecardUser[] | undefined }) {
  const list = users ?? [];

  if (list.length === 0) {
    return <span className="text-xs text-muted-foreground">No users</span>;
  }

  // Single user — show inline, nothing to collapse.
  if (list.length === 1) {
    return (
      <ul className="min-w-[16rem]">
        <UserRow user={list[0]} />
      </ul>
    );
  }

  const activeCount = list.filter((u) => u.is_active).length;

  return (
    <Collapsible className="group/u min-w-[16rem]">
      <CollapsibleTrigger className="flex w-full items-center gap-1.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground">
        {list.length} users · {activeCount} active
        <ChevronDown className="size-3.5 transition-transform group-data-[state=open]/u:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden data-[state=open]:animate-[ax-collapsible-down_200ms_ease-out] data-[state=closed]:animate-[ax-collapsible-up_160ms_ease-in]">
        <ul className="mt-2 space-y-1.5">
          {list.map((user) => (
            <UserRow key={user.user_id} user={user} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
