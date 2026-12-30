// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMountEffect } from '@/hooks/useMountEffect';
import { Link, useNavigate } from 'react-router-dom';
import { organizationInvitationsApi, organizationsApi, type Organization } from '@/api/client';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useOrganizationInvitations } from '@/hooks/useOrganizationInvitations';
import { WELCOME_QUERY_KEY } from '@/hooks/useWelcomeState';
import { formatDate, readDateFormat } from '@/lib/timeFormat';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';
import { RecentlyDeletedOrganizations } from '@/components/settings/RecentlyDeleted';
import { DeletionNotice } from '@/components/settings/DeletionNotice';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { ReadError } from '@/components/layout/ReadError';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { OrganizationNameField } from '@/components/organizations/OrganizationNameField';
import { useOrganizationName } from '@/components/organizations/useOrganizationName';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Surface } from '@/components/ui/surface';
import { CopyButton } from '@/components/animate-ui/components/buttons/copy';
import { apiErrorDetail } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { Loader2, Building2, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';

export default function Organizations() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [organizationToDelete, setOrganizationToDelete] = useState<Organization | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const name = useOrganizationName();
  const [description, setDescription] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refreshOrganizations, switchOrganization } = useOrganization();
  // Whether this person may create organizations: TFE's `permissions.can-create-organizations`
  // on the account resource, which reflects the deployment's organization-creation setting.
  const { canCreateOrganizations, loading: permissionLoading } = usePlatformAdmin();

  const fetchOrganizations = () => {
    setLoading(true);
    void organizationsApi.list()
      .then((res) => {
        setOrganizations(res.data || []);
        setLoadError(false);
      })
      .catch(() => { setLoadError(true); })
      .finally(() => { setLoading(false); });
  };

  useMountEffect(() => {
    fetchOrganizations();
  });

  /** After joining, creating, deleting or restoring an organization. */
  const reloadOrganizations = async () => {
    // Whether the dashboard is the welcome page depends on it, so its next visit asks again.
    queryClient.removeQueries({ queryKey: WELCOME_QUERY_KEY });
    await refreshOrganizations();
    fetchOrganizations();
  };

  const invitations = useOrganizationInvitations();
  const pendingInvitations = invitations.data ?? [];
  const resolveInvitation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'decline' }) =>
      organizationInvitationsApi[action](id),
    onSuccess: async (_result, { action }) => {
      if (action === 'accept') await reloadOrganizations();
    },
    onError: (error) => { toast.error(error.message); },
    onSettled: async () => { await invitations.refetch(); },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!name.canSubmit) return;

    setCreating(true);
    
    try {
      const newOrg = await organizationsApi.create({
        name: name.name,
        description: description.trim() || undefined,
      });

      // Backend creates default project with owners team access automatically

      // The new org appears in the selector and in this list
      await reloadOrganizations();

      toast.success('Organization and default project created successfully');
      
      setCreateDialogOpen(false);
      name.setTyped('');
      setDescription('');
      
      // Switch to the new organization and navigate to workspaces
      // This will set the current org in context and navigate
      switchOrganization(newOrg.name);
    } catch (err: unknown) {
      // A name somebody took meanwhile is said beside the field.
      if (!name.refuse(err)) toast.error(apiErrorDetail(err, 'Failed to create organization'));
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteClick = (org: Organization) => {
    setOrganizationToDelete(org);
    setConfirmName('');
    setDeleteDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!organizationToDelete) return;

    // Verify the name matches
    if (confirmName !== organizationToDelete.name) {
      toast.error('Organization name does not match');
      return;
    }

    setDeleting(true);
    try {
      await organizationsApi.delete(organizationToDelete.name);
      await queryClient.invalidateQueries({ queryKey: ['deleted-organizations'] });
      toast.success('Organization deleted successfully');
      setDeleteDialogOpen(false);
      setOrganizationToDelete(null);
      setConfirmName('');
      await reloadOrganizations();
      // If we deleted the current org, redirect to organizations page
      void Promise.resolve(navigate('/organizations'));
    } catch (err: unknown) {
      let errorMessage = 'Failed to delete organization';
      if (err && typeof err === 'object') {
        const error = err as { message?: string; error?: string };
        errorMessage = error.message || error.error || errorMessage;
      }
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const createOrganizationAction = (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Create Organization
    </GradientButton>
  );
  // Until the account resource answers, whether to offer creation is unknown, so the page
  // stays in its loading state rather than showing the button or the substitute sentence.
  const pageLoading = loading || permissionLoading;
  const listState = pageLoading ? 'loading' : loadError ? 'error' : organizations.length === 0 ? 'empty' : 'ready';
  const header = (
    <PageHeader
      icon={Building2}
      title="Organizations"
      subtitle="Manage and organize your infrastructure organizations"
      action={!loadError && (pageLoading || canCreateOrganizations) ? createOrganizationAction : undefined}
      listState={listState}
    />
  );

  if (pageLoading) {
    return (
      <Page className="space-y-8">
        {header}
        <div className="flex min-h-[400px] items-center justify-center">
          <div className="text-center space-y-4">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
            <p className="text-muted-foreground">Loading organizations...</p>
          </div>
        </div>
      </Page>
    );
  }

  return (
    <Page className="space-y-8">
      {header}

      {invitations.isError && (
        <div className="flex items-center gap-3" role="alert">
          <span>Could not load invitations.</span>
          <Button variant="outline" size="sm" onClick={() => { void invitations.refetch(); }}>Try again</Button>
        </div>
      )}
      {pendingInvitations.length > 0 && (
        <section aria-labelledby="organization-invitations" className="space-y-3">
          <h2 id="organization-invitations" className="text-lg font-semibold">Invitations</h2>
          <ul className="space-y-2">
            {pendingInvitations.map(({ id, organizationName, createdAt }) => (
              <Surface asChild key={id} variant="panel" className="flex flex-wrap items-center justify-between gap-3 p-4">
                <li>
                  <div>
                    <h3 className="font-medium">{organizationName}</h3>
                    <time dateTime={createdAt} className="text-sm text-muted-foreground">
                      {formatDate(createdAt.slice(0, 10), readDateFormat())}
                    </time>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" className="h-10 max-sm:h-11" disabled={resolveInvitation.isPending}
                      onClick={() => resolveInvitation.mutate({ id, action: 'decline' })}>
                      Decline
                    </Button>
                    <GradientButton ramp="app" emphasis="secondary" className="w-auto" disabled={resolveInvitation.isPending}
                      onClick={() => resolveInvitation.mutate({ id, action: 'accept' })}>
                      Accept
                    </GradientButton>
                  </div>
                </li>
              </Surface>
            ))}
          </ul>
        </section>
      )}

      {loadError && <ReadError message="Could not load organizations" retry={fetchOrganizations} fetching={loading} />}
      {/* Organizations Grid */}
      {organizations.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-6">
          {organizations.map((org) => (
            <Surface key={org.id} variant="panel" glow="blue" interactive="lift-border" className="group relative overflow-hidden p-6">
              <Link
                className="flex flex-1 flex-col rounded-xl after:absolute after:inset-0 focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                to={`/app/${org.name}/workspaces`}
              >
                <div className="flex items-start justify-between mb-4 pr-12">
                  <div className="flex items-center space-x-3 flex-1 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 group-hover:from-blue-500/30 group-hover:to-indigo-500/30 transition-all duration-300 shrink-0">
                      <Building2 className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-lg group-hover:text-primary transition-colors duration-200 truncate">
                        {org.name}
                      </h3>
                    </div>
                  </div>
                </div>

                {org.description && (
                  <p className="text-sm text-muted-foreground line-clamp-2 mb-4">
                    {org.description}
                  </p>
                )}

                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>View Details</span>
                  <span className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity duration-200">
                    →
                  </span>
                </div>
              </Link>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete organization ${org.name}`}
                className={cn(
                  dangerGhostIcon,
                  "absolute right-6 top-6 z-10 h-8 w-8 p-0 opacity-0 max-sm:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity"
                )}
                onClick={() => handleDeleteClick(org)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </Surface>
          ))}
        </div>
      ) : !loadError && (
        <PageEmptyState
          icon={Building2}
          title="No Organizations Found"
          description={
            canCreateOrganizations
              ? 'Get started by creating your first organization.'
              : pendingInvitations.length === 0 && 'Organizations on this installation are created by a platform administrator. Ask yours to create one and add you to it.'
          }
          action={canCreateOrganizations ? createOrganizationAction : undefined}
        />
      )}

      {/* Create Organization Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <form onSubmit={(e) => { void handleCreate(e); }}>
            <DialogHeader>
              <DialogTitle>Create Organization</DialogTitle>
              <DialogDescription>
                Create a new organization to group your projects and manage access.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <OrganizationNameField organization={name} disabled={creating} autoFocus />
              <div className="grid gap-2">
                <Label htmlFor="description">Description</Label>
                <Input
                  id="description"
                  value={description}
                  onChange={(e) => { setDescription(e.target.value); }}
                  placeholder="Optional description"
                  maxLength={500}
                  disabled={creating}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateDialogOpen(false)}
                disabled={creating}
              >
                Cancel
              </Button>
              <GradientButton ramp="app" type="submit" disabled={creating || !name.canSubmit} className="w-auto px-4 py-2">
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create
              </GradientButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <RecentlyDeletedOrganizations onChanged={reloadOrganizations} />

      {/* Delete Organization Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Organization</DialogTitle>
            <DialogDescription asChild>
              <div className="text-sm text-muted-foreground">
                {organizationToDelete?.deletion_retention_days === undefined ? (
                  <>This action cannot be undone. This will permanently delete the organization &quot;{organizationToDelete?.name}&quot;
                    and all associated resources including:</>
                ) : (
                  <>Delete the organization &quot;{organizationToDelete.name}&quot; and revoke its API keys and agent pool tokens.
                    {' '}<DeletionNotice days={organizationToDelete.deletion_retention_days} />
                    {' '}Purge removes the retained resources, including:</>
                )}
                <ul className="list-disc list-inside mt-2 space-y-1 text-sm">
                  <li>All projects and workspaces</li>
                  <li>All runs, state versions, and configuration versions</li>
                  <li>All VCS connections</li>
                  <li>All variable sets</li>
                  <li>All registry modules and providers</li>
                  <li>All Ansible resources (workflows, inventories, credentials, schedules)</li>
                  <li>All GPG keys and API keys</li>
                </ul>
                <p className="mt-4 font-semibold">To confirm, please type the organization name below:</p>
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-slate-300/70 bg-slate-100/80 py-1 pl-3 pr-1 dark:border-white/10 dark:bg-white/5">
                  <code className="min-w-0 flex-1 truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {organizationToDelete?.name}
                  </code>
                  <CopyButton
                    content={organizationToDelete?.name ?? ''}
                    variant="ghost"
                    size="xs"
                    aria-label="Copy organization name"
                    onCopiedChange={(isCopied) => {
                      if (isCopied) toast.success('Organization name copied');
                    }}
                  />
                </div>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="confirm-name">Organization Name</Label>
              <Input
                id="confirm-name"
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={organizationToDelete?.name}
                disabled={deleting}
                mono
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
                setOrganizationToDelete(null);
                setConfirmName('');
              }}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDelete(); }}
              disabled={deleting || confirmName !== organizationToDelete?.name}
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete Organization
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
