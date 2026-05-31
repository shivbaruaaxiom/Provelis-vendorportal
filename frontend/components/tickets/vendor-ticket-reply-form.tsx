'use client';

import { useRef, useState, type RefObject } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Send,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useReplyToVendorTicket } from '@/features/tickets/vendor/hooks/use-reply-to-vendor-ticket';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { type TicketStatus } from '@/lib/tickets';

interface VendorTicketReplyFormProps {
  ticketId: string;
  ticketStatus: TicketStatus;
}

export function VendorTicketReplyForm({
  ticketId,
  ticketStatus,
}: VendorTicketReplyFormProps) {
  const [message, setMessage] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replyMutation = useReplyToVendorTicket(ticketId);
  const isClosed = ticketStatus === 'CLOSED';

  function mergeAttachments(selectedFiles: File[]) {
    setAttachments((currentFiles) => {
      const deduped = new Map<string, File>();
      [...currentFiles, ...selectedFiles].forEach((file) => {
        deduped.set(`${file.name}-${file.size}-${file.lastModified}`, file);
      });
      return Array.from(deduped.values()).slice(0, 5);
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (message.trim().length === 0) return;
    setError(null);
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.set('message_text', message.trim());
      attachments.forEach((file) => formData.append('attachments', file));

      await replyMutation.mutateAsync(formData);

      setMessage('');
      setAttachments([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Failed to send reply.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isClosed) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/30 px-4 py-3 text-sm">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />
        <div>
          <p className="font-medium text-foreground">Ticket is closed</p>
          <p className="mt-0.5 text-muted-foreground">
            Reopen it from the actions above before sending another reply.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {ticketStatus === 'RESOLVED' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">This ticket has been marked as resolved.</p>
            <p className="mt-0.5 opacity-90">
              If your issue is resolved, please confirm by closing the ticket.
              Otherwise, reply below to reopen it.
            </p>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-2xl border border-sky-200/60 bg-gradient-to-br from-sky-50/40 via-background to-background p-3 transition-all focus-within:border-sky-300 focus-within:ring-2 focus-within:ring-sky-200 dark:border-sky-900/40 dark:from-sky-950/10 dark:focus-within:border-sky-700 dark:focus-within:ring-sky-900"
      >
        {/* Visibility chip */}
        <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
          <Eye className="size-3" />
          Visible to Axiom
        </div>

        {/* Textarea */}
        <Textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Write your reply… (Cmd+Enter to send)"
          disabled={isSubmitting}
          className="min-h-[7rem] resize-y border-transparent bg-background/80 shadow-none focus-visible:ring-0"
          onKeyDown={(event) => {
            if (
              (event.metaKey || event.ctrlKey) &&
              event.key === 'Enter' &&
              message.trim().length > 0 &&
              !isSubmitting
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />

        {/* Attachments */}
        <AttachmentDropZone
          id="vendor-reply-files"
          inputRef={fileInputRef}
          attachments={attachments}
          disabled={isSubmitting}
          onAddFiles={mergeAttachments}
          onRemoveFile={(fileKey) =>
            setAttachments((current) =>
              current.filter(
                (file) => `${file.name}-${file.size}-${file.lastModified}` !== fileKey,
              ),
            )
          }
        />

        {/* Error */}
        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Sparkles className="size-3" />
            Sent immediately to Axiom
          </p>
          <div className="flex items-center gap-2">
            {message.length > 0 && (
              <span className="text-[10px] tabular-nums text-muted-foreground/70">
                {message.length} chars
              </span>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || message.trim().length === 0}
              className="gap-1.5 bg-sky-600 text-white hover:bg-sky-600/90"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="size-3.5" />
                  Send reply
                </>
              )}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

interface AttachmentDropZoneProps {
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  attachments: File[];
  disabled: boolean;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (fileKey: string) => void;
}

function AttachmentDropZone({
  id,
  inputRef,
  attachments,
  disabled,
  onAddFiles,
  onRemoveFile,
}: AttachmentDropZoneProps) {
  const totalMb =
    attachments.reduce((sum, file) => sum + file.size, 0) / (1024 * 1024);
  const [isDragActive, setIsDragActive] = useState(false);

  if (attachments.length === 0) {
    return (
      <div>
        <input
          id={id}
          ref={inputRef}
          type="file"
          multiple
          disabled={disabled}
          onChange={(event) => onAddFiles(Array.from(event.target.files ?? []))}
          className="sr-only"
        />
        <label
          htmlFor={id}
          className={cn(
            'flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border/70 bg-background/50 px-3 py-2.5 text-xs text-muted-foreground transition-colors',
            !disabled && 'hover:border-sky-300 dark:hover:border-sky-700',
            isDragActive &&
              'border-sky-400 bg-sky-50/60 dark:border-sky-600 dark:bg-sky-950/30',
            disabled && 'cursor-not-allowed opacity-50',
          )}
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setIsDragActive(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsDragActive(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragActive(false);
            if (disabled) return;
            onAddFiles(Array.from(event.dataTransfer.files ?? []));
          }}
        >
          <Upload className="size-3.5" />
          <span>
            <span className="font-medium text-foreground">
              Drop files here
            </span>{' '}
            or click to attach · up to 5 files, 6 MB each
          </span>
        </label>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-border/60 bg-background/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <Paperclip className="size-3" />
          {attachments.length} file{attachments.length !== 1 ? 's' : ''} ·{' '}
          {totalMb.toFixed(2)} MB
        </p>
        <label
          htmlFor={id}
          className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/5"
        >
          + Add more
        </label>
        <input
          id={id}
          ref={inputRef}
          type="file"
          multiple
          disabled={disabled}
          onChange={(event) => onAddFiles(Array.from(event.target.files ?? []))}
          className="sr-only"
        />
      </div>
      <ul className="space-y-1.5">
        {attachments.map((file) => {
          const fileKey = `${file.name}-${file.size}-${file.lastModified}`;
          const isImage = file.type.startsWith('image/');
          return (
            <li
              key={fileKey}
              className="group flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-sm"
            >
              <div className="flex min-w-0 items-center gap-2">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  {isImage ? (
                    <ImageIcon className="size-3.5" />
                  ) : (
                    <FileText className="size-3.5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-foreground">
                    {file.name}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {(file.size / (1024 * 1024)).toFixed(2)} MB
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="rounded-md p-1 text-muted-foreground opacity-0 transition-all hover:bg-muted hover:text-destructive group-hover:opacity-100"
                onClick={() => onRemoveFile(fileKey)}
                aria-label={`Remove ${file.name}`}
              >
                <X className="size-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
