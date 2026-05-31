'use client';

import { useState } from 'react';
import {
  Download,
  Eye,
  FileArchive,
  FileSpreadsheet,
  FileText,
  ImageIcon,
  Paperclip,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { type TicketAttachmentResponse } from '@/lib/tickets';
import { cn } from '@/lib/utils';

type AttachmentType = 'pdf' | 'image' | 'spreadsheet' | 'archive' | 'other';

function getAttachmentType(attachment: TicketAttachmentResponse): AttachmentType {
  const contentType = attachment.content_type?.toLowerCase() ?? '';
  const fileName = attachment.file_name.toLowerCase();

  if (contentType.includes('pdf') || fileName.endsWith('.pdf')) return 'pdf';
  if (
    contentType.startsWith('image/') ||
    /\.(png|jpg|jpeg|gif|webp|bmp|svg)$/.test(fileName)
  ) {
    return 'image';
  }
  if (
    contentType.includes('spreadsheet') ||
    contentType.includes('excel') ||
    /\.(xlsx?|csv|tsv)$/.test(fileName)
  ) {
    return 'spreadsheet';
  }
  if (
    contentType.includes('zip') ||
    contentType.includes('archive') ||
    /\.(zip|rar|7z|tar|gz)$/.test(fileName)
  ) {
    return 'archive';
  }
  return 'other';
}

function getFileIcon(type: AttachmentType) {
  switch (type) {
    case 'pdf':
      return <FileText className="h-5 w-5 text-red-600" />;
    case 'image':
      return <ImageIcon className="h-5 w-5 text-blue-600" />;
    case 'spreadsheet':
      return <FileSpreadsheet className="h-5 w-5 text-green-600" />;
    case 'archive':
      return <FileArchive className="h-5 w-5 text-amber-600" />;
    default:
      return <FileText className="h-5 w-5 text-muted-foreground" />;
  }
}

function getFileIconBg(type: AttachmentType) {
  switch (type) {
    case 'pdf':
      return 'bg-red-50';
    case 'image':
      return 'bg-blue-50';
    case 'spreadsheet':
      return 'bg-green-50';
    case 'archive':
      return 'bg-amber-50';
    default:
      return 'bg-muted';
  }
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isPreviewable(type: AttachmentType) {
  return type === 'pdf' || type === 'image';
}

interface TicketAttachmentListProps {
  ticketId: string;
  attachments: TicketAttachmentResponse[];
  basePath?: string;
  className?: string;
  showHeading?: boolean;
}

export function TicketAttachmentList({
  ticketId,
  attachments,
  basePath = '/api/vendor',
  className,
  showHeading = true,
}: TicketAttachmentListProps) {
  const [previewAttachment, setPreviewAttachment] =
    useState<TicketAttachmentResponse | null>(null);

  if (attachments.length === 0) return null;

  const previewType = previewAttachment ? getAttachmentType(previewAttachment) : null;
  const previewHref = previewAttachment
    ? `${basePath}/tickets/${ticketId}/attachments/${previewAttachment.attachment_id}`
    : '';

  return (
    <>
      <div className={cn(showHeading ? 'mt-6' : '', className)}>
        {showHeading && (
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Paperclip className="h-4 w-4" />
            <span>Attachments ({attachments.length})</span>
          </div>
        )}
        <div className="mt-3 divide-y divide-border rounded-lg border border-border">
          {attachments.map((attachment) => {
            const href = `${basePath}/tickets/${ticketId}/attachments/${attachment.attachment_id}`;
            const downloadHref = `${href}?download=1`;
            const attachmentType = getAttachmentType(attachment);
            const canPreview = isPreviewable(attachmentType);

            return (
              <div key={attachment.attachment_id} className="flex items-center gap-4 px-4 py-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${getFileIconBg(attachmentType)}`}
                >
                  {getFileIcon(attachmentType)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {attachment.file_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatFileSize(attachment.file_size)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canPreview ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Preview"
                      onClick={() => setPreviewAttachment(attachment)}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="ghost">
                      <a href={href} target="_blank" rel="noreferrer" title="Open in new tab">
                        <Eye className="h-4 w-4" />
                      </a>
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost">
                    <a href={downloadHref} title="Download">
                      <Download className="h-4 w-4" />
                    </a>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Dialog
        open={!!previewAttachment}
        onOpenChange={(open) => !open && setPreviewAttachment(null)}
      >
        <DialogContent className="flex max-h-[90vh] w-full max-w-4xl flex-col p-0">
          <DialogHeader className="px-6 pb-0 pt-6">
            <DialogTitle className="truncate pr-8">{previewAttachment?.file_name}</DialogTitle>
            <DialogDescription>
              {previewAttachment && formatFileSize(previewAttachment.file_size)}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-hidden px-6 pb-4">
            {previewType === 'pdf' && (
              <iframe
                src={previewHref}
                title={previewAttachment?.file_name}
                className="h-[70vh] w-full rounded-md border border-border"
              />
            )}
            {previewType === 'image' && (
              <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-md border border-border bg-muted/20 p-4">
                <img
                  src={previewHref}
                  alt={previewAttachment?.file_name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-3">
            <Button asChild size="sm" variant="outline">
              <a href={`${previewHref}?download=1`}>
                <Download className="mr-2 h-4 w-4" />
                Download
              </a>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
