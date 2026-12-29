// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2, MoreVertical, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { RecentlyDeletedOrganizations } from '@/components/settings/RecentlyDeleted';
import { PlatformNotFound } from '@/components/platform/PlatformNotFound';
import { isNotFound, retryUnlessNotFound } from '@/components/platform/notFound';
import { adminOrganizationsApi, adminUsageApi, organizationsApi, type AdminOrganization } from '@/api/client';
import { parseRegistryStorageLimit } from '@/lib/runPlacement';
import { toast } from '@/lib/toast';
import { glassDivider } from '@/lib/surfaces';
import { Surface } from '@/components/ui/surface';
import { UsageLoadError, UsageLoading, UsageSummaryPanel } from '@/components/usage/UsageSummaryPanel';
import { usageSummaryQuery } from '@/lib/usageQueries';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;

function formatDate(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
}

function OrganizationUsage({ id }: { id: string }) {
  const { data, isError, refetch } = useQuery(usageSummaryQuery('platform', id));
  if (isError) return <UsageLoadError retry={() => { void refetch(); }} />;
  if (!data) return <UsageLoading />;
  return <UsageSummaryPanel current={data} scope="platform" organization={id} />;
}

function StorageLimitDialog({ name, limit, onClose }: { name: string; limit: number; onClose: () => void }) {
  const client = useQueryClient();
  const [value, setValue] = useState(limit > 0 ? String(limit / 1024 ** 3) : '');
  const { bytes, error: validation } = parseRegistryStorageLimit(value);
  const save = useMutation({
    mutationFn: (bytes: number) => adminOrganizationsApi.update(name, { registryStorageLimit: bytes }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['platform-organizations'] }),
        client.invalidateQueries({ queryKey: ['orgSettings', name] }),
        client.invalidateQueries({ queryKey: ['organization', name] }),
        client.invalidateQueries({ queryKey: ['registry-storage', name] }),
      ]);
      onClose();
      toast.success('Registry storage limit saved');
    },
  });
  const canSave = bytes !== undefined && bytes !== limit && !save.isPending;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
      <PageDialogContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) save.mutate(bytes);
          }}
        >
          <DialogHeader>
            <DialogTitle>Registry storage limit for {name}</DialogTitle>
            <DialogDescription>Set how much storage this organization can use for registry files.</DialogDescription>
          </DialogHeader>
          <Field
            label="Storage limit (GiB)"
            hint="Leave empty to use the deployment default."
            error={validation ?? save.error?.message}
          >
            <Input
              inputMode="decimal"
              value={value}
              onChange={(event) => { setValue(event.target.value); save.reset(); }}
              disabled={save.isPending}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <GradientButton ramp="app" type="submit" className="w-auto" disabled={!canSave}>Save storage limit</GradientButton>
          </DialogFooter>
        </form>
      </PageDialogContent>
    </Dialog>
  );
}

// Settings -> Organizations lists every organization on the installation.
// Members can open the organization's workspaces. The Usage button uses the platform routes
// to read the summary by the organization's immutable ID.
export default function PlatformOrganizations() {
  const queryClient = useQueryClient();
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedUsage, setExpandedUsage] = useState<string>();
  const [editing, setEditing] = useState<AdminOrganization>();

  const { data, isLoading: loading, isError: loadFailed, error, refetch } = useQuery({
    queryKey: ['platform-organizations', currentPage, searchQuery],
    queryFn: () => adminOrganizationsApi.list({ search: searchQuery || undefined, page: currentPage, pageSize: PAGE_SIZE }),
    retry: retryUnlessNotFound,
  });
  const organizations = data?.data ?? [];
  const totalPages = data?.pagination?.['total-pages'] ?? 1;
  const totalCount = data?.pagination?.['total-count'] ?? 0;

  // The viewer's own organizations, under the key the organization picker already shares.
  const { data: memberOf = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: async () => (await organizationsApi.list()).data || [],
    enabled: !!data,
  });
  const memberNames = new Set(memberOf.map((o) => o.name));

  // An empty recorded-name query checks the route without relying on any organization.
  const usageProbe = useQuery({
    queryKey: ['usage-organizations', ''],
    queryFn: () => adminUsageApi.organizations(''),
    enabled: !!data,
    retry: retryUnlessNotFound,
  });
  const showUsage = usageProbe.isFetched && !isNotFound(usageProbe.error);
  const recordedName = searchQuery.trim();
  const recorded = useQuery({
    queryKey: ['usage-organizations', recordedName],
    queryFn: () => adminUsageApi.organizations(recordedName),
    enabled: !!data,
    retry: retryUnlessNotFound,
  });
  const recordedOrganizations = (recorded.data ?? []).filter(({ organizationId, name }) =>
    !organizations.some((org) => org.external_id === organizationId && org.name === name),
  );
  const hasRecordedMatches = recordedOrganizations.length > 0;

  function usageToggle(key: string, name: string) {
    const expanded = expandedUsage === key;
    return (
      <Button
        variant="outline"
        size="sm"
        aria-label={`Usage for ${name}`}
        aria-expanded={expanded}
        onClick={() => { setExpandedUsage(expanded ? undefined : key); }}
      >
        Usage
      </Button>
    );
  }

  const header = (
    <PageHeader
      icon={Building2}
      title="Organizations"
      subtitle={isNotFound(error) ? undefined : 'Every organization on this installation. Open one you are a member of from its row.'}
      backTo={{ to: '/settings', label: 'Back to Settings' }}
    />
  );

  // The admin route answers 404 to anyone who is not a platform administrator.
  if (isNotFound(error)) {
    return (
      <Page ramp="platform" className="space-y-8">
        {header}
        <PlatformNotFound />
      </Page>
    );
  }

  const filtered = searchQuery !== '';

  return (
    <Page ramp="platform" className="space-y-8">
      {header}

      <SearchField

        className="max-w-sm"
        placeholder="Search organizations..."
        aria-label="Search organizations"
        value={searchQuery}
        onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
      />

      {loading ? (
        <Surface variant="glass" className="p-2" data-testid="organizations-skeleton">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-6 p-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-12" />
            </div>
          ))}
        </Surface>
      ) : loadFailed ? (
        <Surface variant="glass" className="flex flex-col items-center gap-4 p-8 text-center">
          <p className="text-sm text-muted-foreground">
            {error instanceof Error ? error.message : 'Failed to load the organizations.'}
          </p>
          <Button variant="outline" onClick={() => { void refetch(); }}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry
          </Button>
        </Surface>
      ) : filtered && organizations.length === 0 && recorded.isPending ? (
        <UsageLoading />
      ) : organizations.length === 0 ? (
        filtered ? (recorded.isSuccess || hasRecordedMatches) && (
          <PageEmptyState
            icon={Building2}
            title={hasRecordedMatches ? 'No matching current organizations' : 'No organizations'}
            description={hasRecordedMatches ? 'Recorded usage is listed below.' : 'No organizations match your search.'}
            filtered
            onClearFilters={() => { setSearchQuery(''); setCurrentPage(1); }}
          />
        ) : (
          <PageEmptyState
            icon={Building2}
            title="No organizations"
            description="No organization has been created on this installation yet."
          />
        )
      ) : (
        <>
          <Surface variant="glass">
            <div className="@container relative overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className={cn('border-b text-left text-sm text-muted-foreground', glassDivider)}>
                    <th scope="col" className="px-4 py-3 font-medium">Name</th>
                    <th scope="col" className="px-4 py-3 font-medium">Admin email</th>
                    <th scope="col" className="px-4 py-3 font-medium text-right">Members</th>
                    <th scope="col" className="px-4 py-3 font-medium text-right">Workspaces</th>
                    <th scope="col" className="px-4 py-3 font-medium">Created</th>
                    <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Access</span></th>
                  </tr>
                </thead>
                <tbody>
                  {organizations.map((org) => {
                    const isMember = memberNames.has(org.name);
                    const usageKey = `live:${org.name}`;
                    const usageId = showUsage ? org.external_id : undefined;
                    return (
                      <Fragment key={org.name}>
                        <tr className={cn('border-b last:border-0 text-sm', glassDivider)}>
                          <td className="px-4 py-3 font-medium">
                            {isMember ? (
                              <Link to={`/app/${encodeURIComponent(org.name)}/workspaces`} className="touch-target hover:underline underline-offset-2">
                                {org.name}
                              </Link>
                            ) : (
                              org.name
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{org.notification_email || 'Not set'}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{org.member_count}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{org.workspace_count}</td>
                          <td className="px-4 py-3 text-muted-foreground">{formatDate(org.created_at)}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                              {usageId && usageToggle(usageKey, org.name)}
                              {isMember ? (
                                <Button asChild variant="outline" size="sm">
                                  <Link to={`/app/${encodeURIComponent(org.name)}/workspaces`} aria-label={`Open ${org.name}`}>Open</Link>
                                </Button>
                              ) : (
                                <span className="text-xs text-muted-foreground">Not a member</span>
                              )}
                              {org.registry_storage_limit !== undefined && (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" aria-label={`Actions for ${org.name}`}>
                                      <MoreVertical className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onSelect={() => { setEditing(org); }}>
                                      Set registry storage limit
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )}
                            </div>
                          </td>
                        </tr>
                        {usageId && expandedUsage === usageKey && (
                          <tr className={cn('border-b last:border-0', glassDivider)}>
                            <td colSpan={6} className="p-2 sm:p-4">
                              {/* The table scrolls sideways on a phone; the summary keeps to the part in view. */}
                              <div className="sticky left-2 w-[calc(100cqw-1rem)] sm:left-4 sm:w-[calc(100cqw-2rem)]"><OrganizationUsage id={usageId} /></div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Surface>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>{totalCount} organization{totalCount !== 1 ? 's' : ''}</span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => { setCurrentPage((p) => p - 1); }}
                >
                  Previous
                </Button>
                <span className="flex items-center px-2">Page {currentPage} of {totalPages}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => { setCurrentPage((p) => p + 1); }}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {filtered && recorded.isError && !isNotFound(recorded.error) && (
        <UsageLoadError retry={() => { void recorded.refetch(); }} />
      )}
      {hasRecordedMatches && (
        <section aria-labelledby="recorded-usage-heading" className="space-y-3">
          <h2 id="recorded-usage-heading" className="text-lg font-semibold">Recorded usage</h2>
          <p className="text-sm text-muted-foreground">These results can include current, renamed, and deleted organizations.</p>
          <Surface variant="glass">
            <ul>
              {recordedOrganizations.map(({ id, organizationId, name }) => (
                <li key={id} className={cn('space-y-3 border-b p-4 last:border-0', glassDivider)}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 wrap-break-word font-medium">{name}</span>
                    {usageToggle(id, name)}
                  </div>
                  {expandedUsage === id && <OrganizationUsage id={organizationId} />}
                </li>
              ))}
            </ul>
          </Surface>
        </section>
      )}
      {editing?.registry_storage_limit !== undefined && (
        <StorageLimitDialog name={editing.name} limit={editing.registry_storage_limit} onClose={() => { setEditing(undefined); }} />
      )}
      {data && <RecentlyDeletedOrganizations onChanged={async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['usage-summary', 'platform'] }),
          queryClient.invalidateQueries({ queryKey: ['usage-organizations'] }),
        ]);
      }} />}
    </Page>
  );
}
