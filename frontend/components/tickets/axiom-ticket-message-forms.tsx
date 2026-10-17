'use client';

import { useRef, useState, type RefObject } from 'react';
import {
  Eye,
  FileText,
  Image as ImageIcon,
  Lock,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { useSendAxiomInternalNote } from '@/features/tickets/axiom/hooks/use-send-axiom-internal-note';
import { useSendAxiomPublicMessage } from '@/features/tickets/axiom/hooks/use-send-axiom-public-message';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface AxiomTicketMessageFormsProps {
  ticketId: string;
}

type ComposerMode = 'public' | 'internal';

export function AxiomTicketMessageForms({
  ticketId,
}: AxiomTicketMessageFormsProps) {
  const [mode, setMode] = useState<ComposerMode>('public');

  const [publicReply, setPublicReply] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [publicAttachments, setPublicAttachments] = useState<File[]>([]);
  const [internalAttachments, setInternalAttachments] = useState<File[]>([]);
  const [publicError, setPublicError] = useState<string | null>(null);
  const [internalError, setInternalError] = useState<string | null>(null);
  const [isSendingPublic, setIsSendingPublic] = useState(false);
  const [isSendingInternal, setIsSendingInternal] = useState(false);

  const publicFileInputRef = useRef<HTMLInputElement | null>(null);
  const internalFileInputRef = useRef<HTMLInputElement | null>(null);

  const sendPublicMessageMutation = useSendAxiomPublicMessage(ticketId);
  const sendInternalNoteMutation = useSendAxiomInternalNote(ticketId);

  const isPublic = mode === 'public';
  const text = isPublic ? publicReply : internalNote;
  const setText = isPublic ? setPublicReply : setInternalNote;
  const attachments = isPublic ? publicAttachments : internalAttachments;
  const setAttachments = isPublic
    ? setPublicAttachments
    : setInternalAttachments;
  const error = isPublic ? publicError : internalError;
  const isSending = isPublic ? isSendingPublic : isSendingInternal;
  const fileInputRef = isPublic ? publicFileInputRef : internalFileInputRef;

  function mergeAttachments(currentFiles: File[], selectedFiles: File[]) {
    const deduped = new Map<string, File>();
    [...currentFiles, ...selectedFiles].forEach((file) => {
      deduped.set(`${file.name}-${file.size}-${file.lastModified}`, file);
    });
    return Array.from(deduped.values()).slice(0, 5);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim().length === 0) return;

    if (isPublic) {
      setPublicError(null);
      setIsSendingPublic(true);
      try {
        const formData = new FormData();
        formData.set('message_text', publicReply.trim());
        publicAttachments.forEach((file) => formData.append('attachments', file));
        await sendPublicMessageMutation.mutateAsync(formData);
        setPublicReply('');
        setPublicAttachments([]);
        if (publicFileInputRef.current) publicFileInputRef.current.value = '';
      } catch (submitError) {
        setPublicError(
          submitError instanceof Error
            ? submitError.message
            : 'Failed to send public reply.',
        );
      } finally {
        setIsSendingPublic(false);
      }
    } else {
      setInternalError(null);
      setIsSendingInternal(true);
      try {
        const formData = new FormData();
        formData.set('message_text', internalNote.trim());
        internalAttachments.forEach((file) =>
          formData.append('attachments', file),
        );
        await sendInternalNoteMutation.mutateAsync(formData);
        setInternalNote('');
        setInternalAttachments([]);
        if (internalFileInputRef.current)
          internalFileInputRef.current.value = '';
      } catch (submitError) {
        setInternalError(
          submitError instanceof Error
            ? submitError.message
            : 'Failed to send internal note.',
        );
      } finally {
        setIsSendingInternal(false);
      }
    }
  }

  const channelAccent = isPublic
    ? {
        caption: 'text-sky-700 dark:text-sky-400',
        ring: 'focus-within:border-sky-300 focus-within:ring-sky-200/60 dark:focus-within:border-sky-700 dark:focus-within:ring-sky-900/50',
        send: 'bg-sky-600 text-white hover:bg-sky-600/90',
      }
    : {
        caption: 'text-amber-700 dark:text-amber-400',
        ring: 'focus-within:border-amber-300 focus-within:ring-amber-200/60 dark:focus-within:border-amber-700 dark:focus-within:ring-amber-900/50',
        send: 'bg-amber-600 text-white hover:bg-amber-600/90',
      };

  return (
    <div className="space-y-2.5">
      {/* Mode tabs */}
      <div
        className="flex items-center border-b border-border"
        role="tablist"
        aria-label="Composer mode"
      >
        <ModeTab
          icon={<MessageSquare className="size-3.5" />}
          label="Public reply"
          isActive={isPublic}
          activeUnderline="border-sky-500"
          onClick={() => setMode('public')}
        />
        <ModeTab
          icon={<Lock className="size-3.5" />}
          label="Internal note"
          isActive={!isPublic}
          activeUnderline="border-amber-500"
          onClick={() => setMode('internal')}
        />
        <span
          className={cn(
            'ml-auto inline-flex items-center gap-1 pr-0.5 text-[11px] font-medium',
            channelAccent.caption,
          )}
        >
          {isPublic ? <Eye className="size-3" /> : <Lock className="size-3" />}
          {isPublic ? 'Visible to vendor' : 'Internal · Axiom only'}
        </span>
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className={cn(
          'space-y-2.5 rounded border border-border bg-card p-2.5 transition-colors focus-within:ring-2',
          channelAccent.ring,
        )}
      >
        {/* Textarea */}
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={
            isPublic
              ? 'Reply to the vendor… (Cmd+Enter to send)'
              : 'Add a private note for Axiom teammates…'
          }
          disabled={isSending}
          className="min-h-[5.5rem] resize-y border-transparent bg-transparent p-0 shadow-none focus-visible:ring-0"
          onKeyDown={(event) => {
            if (
              (event.metaKey || event.ctrlKey) &&
              event.key === 'Enter' &&
              text.trim().length > 0 &&
              !isSending
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />

        {/* Attachments */}
        <AttachmentDropZone
          id={isPublic ? 'axiom-public-files' : 'axiom-internal-files'}
          inputRef={fileInputRef}
          attachments={attachments}
          disabled={isSending}
          accent={isPublic ? 'sky' : 'amber'}
          onAddFiles={(files) =>
            setAttachments((current) => mergeAttachments(current, files))
          }
          onRemoveFile={(fileKey) =>
            setAttachments((current) =>
              current.filter(
                (file) =>
                  `${file.name}-${file.size}-${file.lastModified}` !== fileKey,
              ),
            )
          }
        />

        {/* Error */}
        {error && (
          <div className="rounded border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {/* Footer with send button */}
        <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-2">
          {text.length > 0 && (
            <span className="mr-auto text-[10px] tabular-nums text-muted-foreground/70">
              {text.length} chars
            </span>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={isSending || text.trim().length === 0}
            className={cn('gap-1.5', channelAccent.send)}
          >
            {isSending ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send className="size-3.5" />
                {isPublic ? 'Send reply' : 'Add note'}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

function ModeTab({
  icon,
  label,
  isActive,
  activeUnderline,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  activeUnderline: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={onClick}
      className={cn(
        '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
        isActive
          ? cn(activeUnderline, 'text-foreground')
          : 'border-transparent text-muted-foreground hover:text-foreground',
      )}
    >
      {icon}
      {label}
    </button>
  );
}

interface AttachmentDropZoneProps {
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  attachments: File[];
  disabled: boolean;
  accent: 'sky' | 'amber';
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (fileKey: string) => void;
}

function AttachmentDropZone({
  id,
  inputRef,
  attachments,
  disabled,
  accent,
  onAddFiles,
  onRemoveFile,
}: AttachmentDropZoneProps) {
  const totalMb =
    attachments.reduce((sum, file) => sum + file.size, 0) / (1024 * 1024);
  const [isDragActive, setIsDragActive] = useState(false);

  const accentBorder =
    accent === 'sky'
      ? 'hover:border-sky-300 dark:hover:border-sky-700'
      : 'hover:border-amber-300 dark:hover:border-amber-700';
  const activeBorder =
    accent === 'sky'
      ? 'border-sky-400 bg-sky-50/60 dark:border-sky-600 dark:bg-sky-950/30'
      : 'border-amber-400 bg-amber-50/60 dark:border-amber-600 dark:bg-amber-950/30';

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
            'flex cursor-pointer items-center justify-center gap-2 rounded border border-dashed border-border/70 bg-background/50 px-3 py-2.5 text-xs text-muted-foreground transition-colors',
            !disabled && accentBorder,
            isDragActive && activeBorder,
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
    <div className="space-y-2 rounded border border-border/60 bg-background/50 p-2.5">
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
              className="group flex items-center justify-between gap-2 rounded border border-border/60 bg-background px-2.5 py-1.5 text-sm"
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
