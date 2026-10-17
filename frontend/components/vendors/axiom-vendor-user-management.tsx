'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import { Copy, Mail, Pencil, SendHorizonal, Trash2, UserRoundPlus } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatVendorDateTime,
  type AxiomVendorDetail,
  type VendorUserCreateRequest,
  type VendorUserUpdateRequest,
  type VendorUserSummary,
} from '@/lib/vendors';
import { useCreateAxiomVendorUser } from '@/features/vendors/axiom/hooks/use-create-axiom-vendor-user';
import { useDeactivateAxiomVendorUser } from '@/features/vendors/axiom/hooks/use-deactivate-axiom-vendor-user';
import { useGenerateAxiomVendorUserInvite } from '@/features/vendors/axiom/hooks/use-generate-axiom-vendor-user-invite';
import { useUpdateAxiomVendorUser } from '@/features/vendors/axiom/hooks/use-update-axiom-vendor-user';

interface AxiomVendorUserManagementProps {
  vendor: AxiomVendorDetail;
}

interface InfoRowProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: ReactNode;
}

const ROLE_OPTIONS = [
  { value: 'VENDOR_ADMIN', label: 'Admin' },
  { value: 'VENDOR_BILLING', label: 'Billing' },
] as const;

function humanizeRole(role: string) {
  const map: Record<string, string> = {
    VENDOR_ADMIN: 'Admin',
    VENDOR_BILLING: 'Billing',
  };
  return map[role] || role.replace(/^VENDOR_/, '').replace(/_/g, ' ');
}

function UserStatusBadge({ active }: { active: boolean }) {
  return (
    <Badge
      variant="outline"
      className={
        active
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
          : 'border-muted text-muted-foreground'
      }
    >
      {active ? 'Active' : 'Inactive'}
    </Badge>
  );
}

function InfoRow({ icon: Icon, label, children }: InfoRowProps) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm text-foreground">{children}</p>
      </div>
    </div>
  );
}

function getInviteLabel(user: VendorUserSummary) {
  if (user.is_active) return 'ACTIVE ACCOUNT';
  if (!user.latest_invite) return null;
  return `${user.latest_invite.status} / ${formatVendorDateTime(user.latest_invite.last_sent_at)}`;
}

function getInviteActionLabel(user: VendorUserSummary) {
  if (!user.latest_invite) return 'Send Invite';
  if (user.latest_invite.status === 'PENDING') return 'Resend Invite';
  return 'Send Invite';
}

function getSuggestedRole(vendor: AxiomVendorDetail) {
  return vendor.user_count === 0 ? 'VENDOR_ADMIN' : 'VENDOR_BILLING';
}

export function AxiomVendorUserManagement({
  vendor,
}: AxiomVendorUserManagementProps) {
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(vendor.qb_primary_email ?? '');
  const [role, setRole] = useState(getSuggestedRole(vendor));
  const [createError, setCreateError] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [setupLink, setSetupLink] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<VendorUserSummary | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<string>(ROLE_OPTIONS[0].value);
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VendorUserSummary | null>(null);
  const [deleteConfirmationEmail, setDeleteConfirmationEmail] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [inviteTarget, setInviteTarget] = useState<VendorUserSummary | null>(null);
  const [emailPreviewOpen, setEmailPreviewOpen] = useState(false);
  const [emailPreviewData, setEmailPreviewData] = useState<{
    userName: string;
    userEmail: string;
    vendorName: string;
    setupLink: string;
    expiresAt: string;
    fromAddress: string;
    fromName: string;
    subject: string;
    supportEmail: string;
    signatureName: string;
    signatureTitle: string;
    invoiceCutoverDate: string;
  } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const createUserMutation = useCreateAxiomVendorUser(vendor.vendor_id);
  const updateUserMutation = useUpdateAxiomVendorUser(
    vendor.vendor_id,
    editingUser?.user_id ?? 'none'
  );
  const deactivateUserMutation = useDeactivateAxiomVendorUser(
    vendor.vendor_id,
    deleteTarget?.user_id ?? 'none'
  );
  const generateInviteMutation = useGenerateAxiomVendorUserInvite(
    vendor.vendor_id,
    inviteTarget?.user_id ?? 'none'
  );
  const isCreating = createUserMutation.isPending;
  const isSavingEdit = updateUserMutation.isPending;
  const isDeleting = deactivateUserMutation.isPending;
  const invitingUserId =
    generateInviteMutation.isPending && inviteTarget ? inviteTarget.user_id : null;

  async function handleCreateUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setInviteError(null);
    setInviteMessage(null);
    setSetupLink(null);

    const payload: VendorUserCreateRequest = {
      email: email.trim(),
      full_name: fullName.trim(),
      role,
    };

    try {
      await createUserMutation.mutateAsync(payload);
      setFullName('');
      if (vendor.user_count > 0) {
        setEmail('');
      }
      setIsAddUserOpen(false);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Failed to create vendor user.');
    }
  }

  async function handleGenerateInvite() {
    if (!inviteTarget) return;

    setInviteError(null);
    setInviteMessage(null);
    setSetupLink(null);

    try {
      const payload = await generateInviteMutation.mutateAsync({
        setupBaseUrl: window.location.origin,
      });

      const invitedUser = vendor.users.find((u) => u.user_id === inviteTarget.user_id);

      setInviteMessage('Invite email sent successfully. You can also copy the setup link below.');
      setSetupLink(payload.setup_link);
      setEmailPreviewData({
        userName: invitedUser?.full_name ?? 'Vendor User',
        userEmail: invitedUser?.email ?? '',
        vendorName: vendor.vendor_name,
        setupLink: payload.setup_link,
        expiresAt: payload.invite.expires_at,
        fromAddress: payload.email_preview.from_address,
        fromName: payload.email_preview.from_name,
        subject: payload.email_preview.subject,
        supportEmail: payload.email_preview.support_email,
        signatureName: payload.email_preview.signature_name,
        signatureTitle: payload.email_preview.signature_title,
        invoiceCutoverDate: payload.email_preview.invoice_cutover_date,
      });
      setLinkCopied(false);
      setInviteMessage('Invite email sent successfully. You can preview the email or copy the setup link below.');
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'Failed to generate invite.');
    } finally {
      setInviteTarget(null);
    }
  }

  function openEditDialog(user: VendorUserSummary) {
    setEditError(null);
    setEditingUser(user);
    setEditFullName(user.full_name);
    setEditEmail(user.email);
    setEditRole(user.role);
  }

  function openDeleteDialog(user: VendorUserSummary) {
    setDeleteConfirmationEmail('');
    setDeleteError(null);
    setDeleteTarget(user);
  }

  function openInviteDialog(user: VendorUserSummary) {
    setInviteError(null);
    setInviteTarget(user);
  }

  async function handleEditUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingUser) return;

    setEditError(null);

    const payload: VendorUserUpdateRequest = {
      email: editEmail.trim(),
      full_name: editFullName.trim(),
      role: editRole,
    };

    try {
      await updateUserMutation.mutateAsync(payload);
      setEditingUser(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Failed to update vendor user.');
    }
  }

  async function handleCopySetupLink() {
    if (!setupLink) return;
    await navigator.clipboard.writeText(setupLink);
    setInviteMessage('Setup link copied to clipboard.');
  }

  async function handleCopyFromPreview() {
    if (!emailPreviewData) return;
    await navigator.clipboard.writeText(emailPreviewData.setupLink);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  }

  async function handleDeactivateUser() {
    if (!deleteTarget) return;

    setDeleteError(null);

    try {
      await deactivateUserMutation.mutateAsync();
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Failed to deactivate vendor user.');
    }
  }

  function formatExpiryDate(isoDate: string) {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return isoDate;
    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  }

  return (
    <section className="space-y-6">
      {inviteError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4">
          <p className="text-sm font-medium text-destructive">{inviteError}</p>
        </div>
      )}
      {setupLink && (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-emerald-200/60 bg-emerald-50/50 p-4 dark:border-emerald-800/40 dark:bg-emerald-950/20">
          <div className="flex items-start gap-3">
            <SendHorizonal className="mt-0.5 size-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-sm font-medium text-emerald-800 dark:text-emerald-400">
                {inviteMessage ?? 'Invite generated successfully'}
              </p>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{setupLink}</p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={handleCopySetupLink}>
              <Copy className="mr-1.5 size-4" />
              Copy link
            </Button>
            {emailPreviewData && (
              <Button variant="outline" size="sm" onClick={() => { setLinkCopied(false); setEmailPreviewOpen(true); }}>
                <Mail className="mr-1.5 size-4" />
                Preview email
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="overflow-hidden border bg-card">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="flex items-baseline gap-3">
            <h2 className="ax-label text-foreground">Vendor users</h2>
            {vendor.users.length > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {vendor.users.length} {vendor.users.length === 1 ? 'user' : 'users'} ·{' '}
                {vendor.users.filter((u) => u.is_active).length} active
              </span>
            )}
          </div>
          <Button onClick={() => setIsAddUserOpen(true)} size="sm" className="h-7 px-2.5 text-xs">
            <UserRoundPlus className="mr-1 size-3.5" />
            Add user
          </Button>
        </div>

        {vendor.users.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">No vendor users yet.</span>{' '}
              Create the first admin user to give this vendor access to the portal.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              onClick={() => setIsAddUserOpen(true)}
            >
              <UserRoundPlus className="mr-1 size-3.5" />
              Onboard first user
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto pb-4">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Invite</TableHead>
                  <TableHead>Last login</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vendor.users.map((user) => (
                  <TableRow key={user.user_id}>
                    <TableCell>
                      <div className="space-y-0.5">
                        <p className="font-medium text-foreground">{user.full_name}</p>
                        <p className="text-xs text-muted-foreground">{user.email}</p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="border-none bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary dark:hover:bg-primary/30">
                        {humanizeRole(user.role)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <UserStatusBadge active={user.is_active} />
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {getInviteLabel(user) || (
                        <span className="italic text-muted-foreground/60">None</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatVendorDateTime(user.last_login_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditDialog(user)}
                        >
                          <Pencil className="mr-1.5 size-3.5" />
                          Edit
                        </Button>
                        {user.is_active && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-amber-300 text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-950/30"
                            onClick={() => openDeleteDialog(user)}
                          >
                            <Trash2 className="mr-1.5 size-3.5" />
                            Deactivate
                          </Button>
                        )}
                        {user.is_active ? (
                          <span className="self-center text-sm text-muted-foreground">Already active</span>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={invitingUserId === user.user_id}
                            onClick={() => openInviteDialog(user)}
                          >
                            {invitingUserId === user.user_id ? 'Generating...' : getInviteActionLabel(user)}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog open={isAddUserOpen} onOpenChange={setIsAddUserOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{vendor.user_count === 0 ? 'Onboard first user' : 'Add vendor user'}</DialogTitle>
            <DialogDescription>
              {vendor.user_count === 0
                ? 'Create the first vendor admin so the vendor can manage future billing users.'
                : 'Add an additional billing user while preserving the existing login setup.'}
            </DialogDescription>
          </DialogHeader>

          <form className="space-y-4 pt-2" onSubmit={handleCreateUser}>
            {vendor.user_count === 0 && vendor.qb_primary_email && (
              <div className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">Suggested email from QuickBooks:</span>{' '}
                {vendor.qb_primary_email}
              </div>
            )}
            
            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">Full name</label>
              <Input
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="e.g. Jane Doe"
                disabled={isCreating}
                required
              />
            </div>
            
            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">Email address</label>
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="e.g. jane@company.com"
                disabled={isCreating}
                required
              />
            </div>
            
            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">Role</label>
              <Select value={role} onValueChange={setRole} disabled={isCreating}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {createError && <p className="text-sm text-destructive">{createError}</p>}

            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" onClick={() => setIsAddUserOpen(false)} disabled={isCreating}>
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating}>
                <UserRoundPlus className="mr-1.5 size-4" />
                {isCreating ? 'Creating...' : 'Create user'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={inviteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setInviteTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {inviteTarget?.latest_invite?.status === 'PENDING' ? 'Resend vendor invite?' : 'Send vendor invite?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {inviteTarget
                ? `This will ${inviteTarget.latest_invite?.status === 'PENDING' ? 'revoke the current pending invite and send a fresh setup link to' : 'send a setup link to'} ${inviteTarget.full_name} (${inviteTarget.email}).`
                : 'This will send a setup link to the selected vendor user.'}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={inviteTarget ? invitingUserId === inviteTarget.user_id : false}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={inviteTarget ? invitingUserId === inviteTarget.user_id : true}
              onClick={(event) => {
                event.preventDefault();
                if (inviteTarget) {
                  void handleGenerateInvite();
                }
              }}
            >
              {inviteTarget && invitingUserId === inviteTarget.user_id
                ? 'Sending...'
                : inviteTarget?.latest_invite?.status === 'PENDING'
                  ? 'Resend invite'
                  : 'Send invite'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={emailPreviewOpen} onOpenChange={setEmailPreviewOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle>Invitation Email Preview</DialogTitle>
            <DialogDescription>
              This matches the vendor onboarding email sent to the user.
            </DialogDescription>
          </DialogHeader>

          {emailPreviewData && (
            <div className="max-h-[60vh] overflow-y-auto rounded-lg border bg-white p-6 text-sm text-gray-800 dark:bg-gray-50 dark:text-gray-900">
              <div className="mb-4 border-b pb-3">
                <p className="text-xs text-gray-500">
                  From: <span className="font-medium">{emailPreviewData.fromName} &lt;{emailPreviewData.fromAddress}&gt;</span>
                </p>
                <p className="text-xs text-gray-500">
                  To: <span className="font-medium">{emailPreviewData.userName} &lt;{emailPreviewData.userEmail}&gt;</span>
                </p>
                <p className="text-xs text-gray-500">
                  Subject: <span className="font-medium">{emailPreviewData.subject}</span>
                </p>
              </div>

              <p className="mb-3">Dear {emailPreviewData.vendorName},</p>

              <p className="mb-3">
                We&apos;re excited to introduce the <strong>Axiom Vendor Portal</strong>, a new platform built
                to make working together more streamlined and transparent.
              </p>

              <p className="mb-3">
                Through the portal, you will be able to:
              </p>

              <ul className="mb-3 list-disc space-y-1 pl-5">
                <li>Submit and track invoices</li>
                <li>Raise and manage service tickets</li>
                <li>Communicate directly with our team in one place</li>
              </ul>

              <p className="mb-3">
                This is not meant to replace the relationship you have with our team. It simply gives us all
                better visibility, cleaner records, and a more organized way to stay on top of everything.
              </p>

              <p className="mb-3 font-medium">Getting started is simple:</p>

              <ol className="mb-3 list-decimal space-y-1 pl-5">
                <li>Click the link below to create your account.</li>
                <li>Set your password and complete your profile.</li>
                <li>Start submitting invoices and tickets through the portal.</li>
              </ol>

              <div className="mb-3 rounded-md border border-blue-200 bg-blue-50 p-3">
                <p className="break-all font-mono text-xs text-blue-800">
                  {emailPreviewData.setupLink}
                </p>
              </div>

              <p className="mb-3 text-xs text-gray-500">
                If the link is not clickable, copy and paste it into your browser.
              </p>

              <p className="mb-3">
                Please note that beginning <strong>{emailPreviewData.invoiceCutoverDate}</strong>, invoices submitted
                by email will no longer be processed. The portal will be the only accepted channel for invoice
                submissions moving forward.
              </p>

              <p className="mb-3">
                We will continue to add features over time to improve how we work together.
              </p>

              <p className="mb-3">
                If you have any questions or need help getting set up, feel free to reach out to us at{' '}
                <strong>{emailPreviewData.supportEmail}</strong>. We are happy to help.
              </p>

              <p className="mb-3">
                Thank you for your partnership. We look forward to continuing to work together.
              </p>

              <p className="mb-1">Best regards,</p>
              <p>
                {emailPreviewData.signatureName}
                <br />
                {emailPreviewData.signatureTitle}
                <br />
                Axiom Global Technologies
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setEmailPreviewOpen(false)}>
              Close
            </Button>
            <Button onClick={handleCopyFromPreview}>
              <Copy className="mr-1.5 size-4" />
              {linkCopied ? 'Copied!' : 'Copy setup link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editingUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingUser(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit vendor user</DialogTitle>
            <DialogDescription>
              Update the selected vendor user&apos;s name, email, or role.
            </DialogDescription>
          </DialogHeader>

          <form className="space-y-3" onSubmit={handleEditUser}>
            <Input
              value={editFullName}
              onChange={(event) => setEditFullName(event.target.value)}
              placeholder="Full name"
              disabled={isSavingEdit}
              required
            />
            <Input
              type="email"
              value={editEmail}
              onChange={(event) => setEditEmail(event.target.value)}
              placeholder="Email"
              disabled={isSavingEdit}
              required
            />
            <Select value={editRole} onValueChange={setEditRole} disabled={isSavingEdit}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a role" />
              </SelectTrigger>
              <SelectContent>
                {ROLE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {editError && <p className="text-sm text-destructive">{editError}</p>}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditingUser(null);
                  setEditError(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingEdit}>
                {isSavingEdit ? 'Saving...' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteConfirmationEmail('');
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate vendor user?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `This will deactivate ${deleteTarget.full_name} (${deleteTarget.email}) and revoke their current access to this vendor. You can send a new invite later to restore access.`
                : 'This will revoke the user access until a new invite is sent.'}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deleteTarget && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Type <span className="font-medium text-foreground">{deleteTarget.email}</span> to confirm deactivation.
              </p>
              <Input
                value={deleteConfirmationEmail}
                onChange={(event) => setDeleteConfirmationEmail(event.target.value)}
                placeholder="Enter user email"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={isDeleting}
              />
            </div>
          )}

          {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={
                isDeleting ||
                !deleteTarget ||
                deleteConfirmationEmail.trim().toLowerCase() !== deleteTarget.email.trim().toLowerCase()
              }
              onClick={(event) => {
                event.preventDefault();
                void handleDeactivateUser();
              }}
            >
              {isDeleting ? 'Deactivating...' : 'Deactivate user'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
