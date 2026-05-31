import {
  Bot,
  Lock,
  MessageSquare,
  MessagesSquare,
} from 'lucide-react';
import { TicketAttachmentList } from '@/components/tickets/ticket-attachment-list';
import {
  formatTicketDate,
  getSenderDisplayName,
  type TicketMessageResponse,
} from '@/lib/tickets';

interface TicketMessageThreadProps {
  ticketId: string;
  messages: TicketMessageResponse[];
  showInternalLabels: boolean;
  viewerType: 'VENDOR' | 'AXIOM_USER';
  basePath?: string;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function senderPalette(name: string) {
  const palettes = [
    'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
    'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
    'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
    'bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

function isSameDay(a: string, b: string) {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function formatDateDivider(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  ) {
    return 'Today';
  }
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year:
      date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

function formatTimeOnly(value: string) {
  return new Date(value).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function MessageRow({
  ticketId,
  message,
  showInternalLabels,
  viewerType,
  basePath,
  isContinuation,
}: {
  ticketId: string;
  message: TicketMessageResponse;
  showInternalLabels: boolean;
  viewerType: 'VENDOR' | 'AXIOM_USER';
  basePath: string;
  isContinuation: boolean;
}) {
  const senderName = getSenderDisplayName(message);
  const initials = getInitials(senderName);
  const isOwnMessage = message.sender_type === viewerType;
  const isInternal = message.message_type === 'INTERNAL_NOTE';
  const isSystem = message.sender_type === 'SYSTEM';

  // ── System message ──────────────────────────────────────────────────────────
  if (isSystem) {
    return (
      <div className="flex w-full justify-center py-1">
        <div className="inline-flex max-w-2xl items-start gap-2.5 rounded-full border border-border/60 bg-muted/40 px-3.5 py-1.5 text-xs">
          <Bot className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/70" />
          <div className="min-w-0">
            <span className="font-medium text-foreground">
              {message.message_text || 'System event'}
            </span>
            <span className="ml-2 text-muted-foreground">
              · {formatTicketDate(message.created_at)}
            </span>
          </div>
        </div>
      </div>
    );
  }

  const alignRight = isOwnMessage;
  const palette = senderPalette(senderName);

  // Channel-specific styling for the message card
  const cardChrome = isInternal
    ? 'border-amber-200/80 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20'
    : alignRight
      ? 'border-sky-200/70 bg-sky-50/60 dark:border-sky-900/40 dark:bg-sky-950/20'
      : 'border-border/60 bg-card';

  const accentBar = isInternal
    ? 'bg-amber-400'
    : alignRight
      ? 'bg-sky-400'
      : 'bg-slate-300 dark:bg-slate-600';

  const channelLabel = isInternal ? 'Internal note' : 'Public reply';
  const channelChip = isInternal
    ? 'border-amber-200 bg-amber-100/70 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
    : 'border-sky-200 bg-sky-100/70 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300';

  return (
    <div
      className={`group flex items-start gap-3 ${alignRight ? 'flex-row-reverse' : 'flex-row'}`}
    >
      {/* Avatar — placeholder when continuation to maintain alignment */}
      <div className="w-9 shrink-0">
        {!isContinuation ? (
          <div
            className={`flex size-9 items-center justify-center rounded-xl text-[11px] font-semibold ${palette}`}
            title={senderName}
            aria-hidden
          >
            {initials}
          </div>
        ) : null}
      </div>

      {/* Message column */}
      <div
        className={`flex min-w-0 max-w-[78%] flex-col gap-1 ${alignRight ? 'items-end' : 'items-start'}`}
      >
        {/* Header — only on first message of a group */}
        {!isContinuation && (
          <div
            className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${alignRight ? 'flex-row-reverse' : ''}`}
          >
            <span className="text-[13px] font-semibold text-foreground">
              {senderName}
            </span>
            {showInternalLabels && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${channelChip}`}
              >
                {isInternal ? (
                  <Lock className="size-2.5" />
                ) : (
                  <MessageSquare className="size-2.5" />
                )}
                {channelLabel}
              </span>
            )}
            <span className="text-muted-foreground">
              {formatTicketDate(message.created_at)}
            </span>
          </div>
        )}

        {/* Card */}
        <div
          className={`relative w-full overflow-hidden rounded-2xl border ${cardChrome} ${
            alignRight ? 'rounded-tr-md' : 'rounded-tl-md'
          }`}
        >
          {/* Accent bar */}
          <span
            className={`absolute inset-y-0 w-[3px] ${accentBar} ${alignRight ? 'right-0' : 'left-0'}`}
            aria-hidden
          />

          {/* Internal banner */}
          {isInternal && showInternalLabels && (
            <div className="flex items-center gap-1.5 border-b border-amber-200/60 bg-amber-100/40 px-3.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
              <Lock className="size-3" />
              Internal · Not visible to vendor
            </div>
          )}

          <div className="px-3.5 py-2.5">
            {!showInternalLabels && (
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
                {channelLabel}
              </p>
            )}
            <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground">
              {message.message_text}
            </p>

            {message.attachments && message.attachments.length > 0 && (
              <div className="mt-2 border-t border-border/40 pt-2">
                <TicketAttachmentList
                  ticketId={ticketId}
                  attachments={message.attachments}
                  basePath={basePath}
                  showHeading={false}
                />
              </div>
            )}
          </div>

          {/* Footer timestamp on continuation messages */}
          {isContinuation && (
            <span
              className={`pointer-events-none absolute bottom-1 text-[10px] tabular-nums text-muted-foreground/50 opacity-0 transition-opacity group-hover:opacity-100 ${alignRight ? 'left-3' : 'right-3'}`}
            >
              {formatTimeOnly(message.created_at)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function DateDivider({ value }: { value: string }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <div className="h-px flex-1 bg-border/60" />
      <span className="rounded-full border border-border/60 bg-background px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
        {formatDateDivider(value)}
      </span>
      <div className="h-px flex-1 bg-border/60" />
    </div>
  );
}

export function TicketMessageThread({
  ticketId,
  messages,
  showInternalLabels,
  viewerType,
  basePath = '/api/vendor',
}: TicketMessageThreadProps) {
  if (messages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-muted/10 py-12 text-center">
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
          <MessagesSquare className="size-5 text-muted-foreground/60" />
        </div>
        <p className="text-sm font-medium text-foreground">
          No messages yet
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Start the conversation below.
        </p>
      </div>
    );
  }

  // Oldest first — latest message closest to the reply box
  const sorted = [...messages].sort(
    (a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  // Group consecutive messages from same sender of same type within 5 min
  const FIVE_MIN = 5 * 60 * 1000;
  return (
    <div className="flex flex-col gap-2">
      {sorted.map((message, index) => {
        const prev = sorted[index - 1];
        const isNewDay =
          !prev || !isSameDay(prev.created_at, message.created_at);
        const isContinuation =
          !!prev &&
          !isNewDay &&
          prev.sender_type === message.sender_type &&
          prev.message_type === message.message_type &&
          prev.sender_type !== 'SYSTEM' &&
          getSenderDisplayName(prev) === getSenderDisplayName(message) &&
          new Date(message.created_at).getTime() -
            new Date(prev.created_at).getTime() <
            FIVE_MIN;

        return (
          <div
            key={message.message_id}
            className={`flex flex-col gap-2 ${isNewDay && index > 0 ? 'pt-2' : ''}`}
          >
            {isNewDay && <DateDivider value={message.created_at} />}
            <MessageRow
              ticketId={ticketId}
              message={message}
              showInternalLabels={showInternalLabels}
              viewerType={viewerType}
              basePath={basePath}
              isContinuation={isContinuation}
            />
          </div>
        );
      })}
    </div>
  );
}
