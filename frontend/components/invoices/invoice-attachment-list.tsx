'use client';

import { useState } from 'react';
import { Download, Eye, FileArchive, FileSpreadsheet, FileText, ImageIcon, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface InvoiceFileItem {
  file_id: string;
  file_name: string;
  content_type: string | null;
  file_size_bytes: number | null;
  attachment_type: string;
  uploaded_at: string;
}

type FileKind = 'pdf' | 'image' | 'spreadsheet' | 'archive' | 'other';

function getFileKind(file: InvoiceFileItem): FileKind {
  const ct = file.content_type?.toLowerCase() ?? '';
  const name = file.file_name.toLowerCase();
  if (ct.includes('pdf') || name.endsWith('.pdf')) return 'pdf';
  if (ct.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp|bmp|svg)$/.test(name)) return 'image';
  if (ct.includes('spreadsheet') || ct.includes('excel') || /\.(xlsx?|csv|tsv)$/.test(name)) return 'spreadsheet';
  if (ct.includes('zip') || ct.includes('archive') || /\.(zip|rar|7z|tar|gz)$/.test(name)) return 'archive';
  return 'other';
}

function FileIcon({ kind }: { kind: FileKind }) {
  switch (kind) {
    case 'pdf': return <FileText className="h-5 w-5 text-red-600" />;
    case 'image': return <ImageIcon className="h-5 w-5 text-blue-600" />;
    case 'spreadsheet': return <FileSpreadsheet className="h-5 w-5 text-green-600" />;
    case 'archive': return <FileArchive className="h-5 w-5 text-amber-600" />;
    default: return <FileText className="h-5 w-5 text-muted-foreground" />;
  }
}

function iconBg(kind: FileKind) {
  switch (kind) {
    case 'pdf': return 'bg-red-50';
    case 'image': return 'bg-blue-50';
    case 'spreadsheet': return 'bg-green-50';
    case 'archive': return 'bg-amber-50';
    default: return 'bg-muted';
  }
}

function formatBytes(bytes: number | null) {
  if (bytes === null || bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatAttachmentType(type: string) {
  switch (type.toUpperCase()) {
    case 'INVOICE_PDF': return 'Invoice PDF';
    case 'TIMESHEET': return 'Timesheet';
    case 'OTHER': return 'Supporting document';
    default: return type;
  }
}

interface InvoiceAttachmentListProps {
  invoiceId: string;
  files: InvoiceFileItem[];
  /** API base path — use '/api/vendor/invoices' for vendor context, '/api/axiom/vendor-invoices' for Axiom. */
  basePath: string;
  /** Render the built-in "Attachments (N)" heading + top margin. Off when the parent supplies its own header. */
  showHeading?: boolean;
}

export function InvoiceAttachmentList({
  invoiceId,
  files,
  basePath,
  showHeading = true,
}: InvoiceAttachmentListProps) {
  const [preview, setPreview] = useState<InvoiceFileItem | null>(null);

  if (files.length === 0) return null;

  const previewKind = preview ? getFileKind(preview) : null;
  const previewHref = preview
    ? `${basePath}/${encodeURIComponent(invoiceId)}/attachments/${encodeURIComponent(preview.file_id)}`
    : '';

  return (
    <>
      <div className={showHeading ? 'mt-6' : ''}>
        {showHeading && (
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Paperclip className="h-4 w-4" />
            <span>Attachments ({files.length})</span>
          </div>
        )}
        <div
          className={`${showHeading ? 'mt-3 ' : ''}divide-y divide-border rounded-lg border border-border`}
        >
          {files.map((file) => {
            const kind = getFileKind(file);
            const href = `${basePath}/${encodeURIComponent(invoiceId)}/attachments/${encodeURIComponent(file.file_id)}`;
            const downloadHref = `${href}?download=1`;
            const canPreview = kind === 'pdf' || kind === 'image';

            return (
              <div key={file.file_id} className="flex items-center gap-3 px-3 py-2.5">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${iconBg(kind)}`}>
                  <FileIcon kind={kind} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{file.file_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatAttachmentType(file.attachment_type)}
                    {file.file_size_bytes !== null && file.file_size_bytes > 0
                      ? ` · ${formatBytes(file.file_size_bytes)}`
                      : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canPreview ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Preview"
                      onClick={() => setPreview(file)}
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

      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="flex max-h-[90vh] w-full max-w-4xl flex-col p-0">
          <DialogHeader className="px-6 pt-6 pb-0">
            <DialogTitle className="truncate pr-8">{preview?.file_name}</DialogTitle>
            <DialogDescription>
              {preview && formatAttachmentType(preview.attachment_type)}
              {preview?.file_size_bytes ? ` · ${formatBytes(preview.file_size_bytes)}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-hidden px-6 pb-4">
            {previewKind === 'pdf' && (
              <iframe
                src={previewHref}
                title={preview?.file_name}
                className="h-[70vh] w-full rounded-md border border-border"
              />
            )}
            {previewKind === 'image' && (
              <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-md border border-border bg-muted/20 p-4">
                <img
                  src={previewHref}
                  alt={preview?.file_name}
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
