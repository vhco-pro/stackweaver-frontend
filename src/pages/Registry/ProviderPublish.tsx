// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Loader2, MoreVertical, Trash2, Upload } from 'lucide-react';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { organizationsApi, registryApi, registryProvidersApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { formatBytes } from '@/lib/runPlacement';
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

export default function ProviderPublish() {
  // A provider is addressed by the composite (registry_name, namespace, name): the same name can
  // exist under `private` and under `public`, so the name alone does not identify one.
  const { orgName, registryName, namespace, providerName } = useParams<{ orgName: string; registryName: string; namespace: string; providerName: string }>();
  return (
    <ProviderPage
      key={`${orgName}/${registryName}/${namespace}/${providerName}`}
      orgName={orgName}
      registryName={registryName}
      namespace={namespace}
      providerName={providerName}
    />
  );
}

function ProviderPage(
  { orgName, registryName, namespace, providerName }: { orgName?: string; registryName?: string; namespace?: string; providerName?: string },
) {
  const [versionToDelete, setVersionToDelete] = useState<string>();
  const [retryingOrganization, setRetryingOrganization] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [version, setVersion] = useState('');
  const [os, setOs] = useState('');
  const [arch, setArch] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const providerKey = ['provider', orgName, registryName, namespace, providerName];
  const versionsKey = ['provider-versions', orgName, registryName, namespace, providerName];
  const storageKey = ['registry-storage', orgName];

  const { data: provider = null, isLoading: loading } = useQuery({
    queryKey: providerKey,
    queryFn: async () => {
      return await registryApi.providers.get(orgName!, registryName!, namespace!, providerName!);
    },
    enabled: !!orgName && !!registryName && !!namespace && !!providerName,
  });

  const organization = useQuery({
    queryKey: ['organization', orgName],
    queryFn: () => organizationsApi.get(orgName!),
    enabled: !!orgName,
  });
  const showVersions = organization.data?.registry_storage_limit !== undefined;
  const showOrganizationRetry = !showVersions && (organization.isError || retryingOrganization);
  const versions = useQuery({
    queryKey: versionsKey,
    queryFn: () => registryProvidersApi.listVersions(orgName!, registryName!, namespace!, providerName!),
    enabled: showVersions && !!provider,
  });

  const removeVersion = useMutation({
    mutationFn: (selectedVersion: string) =>
      registryProvidersApi.deleteVersion(orgName!, registryName!, namespace!, providerName!, selectedVersion),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: versionsKey }),
        queryClient.invalidateQueries({ queryKey: storageKey, refetchType: 'all' }),
      ]);
      setVersionToDelete(undefined);
      toast.success('Provider version deleted');
    },
  });

  const retryOrganization = async () => {
    if (retryingOrganization) return;
    setRetryingOrganization(true);
    try {
      await organization.refetch();
    } finally {
      setRetryingOrganization(false);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!version.trim() || !os || !arch || !file) {
      toast.error('Version, OS, architecture, and file are required');
      return;
    }

    if (!orgName || !registryName || !namespace || !providerName) return;

    setUploading(true);
    try {
      await registryApi.providers.publishPlatform(
        orgName, registryName, namespace, providerName, version, os, arch, file,
      );
      toast.success('Provider binary uploaded successfully');
      setVersion('');
      setOs('');
      setArch('');
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      void queryClient.invalidateQueries({ queryKey: providerKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: versionsKey });
      void queryClient.invalidateQueries({ queryKey: storageKey });
    } catch (err: unknown) {
      console.error('Failed to upload provider binary:', err);
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to upload provider binary';
      toast.error(errorMessage);
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading provider...
        </div>
      </div>
    );
  }

  if (!provider) {
    return (
      <div className="p-8">
        <p className="text-muted-foreground">Provider not found</p>
      </div>
    );
  }

  return (
    <Page className="sm:p-8">
      <PageHeader
        backTo={{ to: `/app/${orgName}/registry/providers`, label: 'Back to providers' }}
        title={provider.name}
        subtitle={
          <div className="flex flex-wrap items-center gap-2">
            {provider.registry_name === 'public' ? (
              <Badge variant="secondary">Public</Badge>
            ) : (
              <Badge variant="default" className="bg-blue-500">Private</Badge>
            )}
            {/* The address a practitioner puts in a required_providers block. */}
            <span className="text-lg font-mono">
              {provider.namespace}/{provider.name}
            </span>
          </div>
        }
      />

      {/* Upload Form */}
      <div className="border rounded-lg p-4 sm:p-6 space-y-6">
        <h2 className="text-xl font-semibold">Publish Provider Binary</h2>
        <form onSubmit={(e) => { void handleUpload(e); }} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Version *" hint="Semantic version (MAJOR.MINOR.PATCH)" hintSize="sm">
              <Input
                id="version"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="e.g., 1.0.0"
                required
              />
            </Field>
            <div>
              <Label htmlFor="os">Operating System *</Label>
              <Select value={os} onValueChange={setOs} required>
                <SelectTrigger id="os">
                  <SelectValue placeholder="Select OS" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="linux">Linux</SelectItem>
                  <SelectItem value="darwin">macOS</SelectItem>
                  <SelectItem value="windows">Windows</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="arch">Architecture *</Label>
              <Select value={arch} onValueChange={setArch} required>
                <SelectTrigger id="arch">
                  <SelectValue placeholder="Select Arch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="amd64">amd64</SelectItem>
                  <SelectItem value="arm64">arm64</SelectItem>
                  <SelectItem value="386">386</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Field label="Provider Binary (ZIP) *" hint="Upload the provider binary as a ZIP file" hintSize="sm">
            <Input
              ref={fileInput}
              id="file"
              type="file"
              accept=".zip"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              required
            />
          </Field>
          <GradientButton ramp="app" className="w-auto" type="submit" disabled={uploading || !version || !os || !arch || !file}>
            {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            <Upload className="h-4 w-4 mr-2" />
            Upload Binary
          </GradientButton>
        </form>
      </div>

      {(showVersions || showOrganizationRetry) && (
        <Surface variant="glass" className="space-y-4 p-4 sm:p-6">
          <h2 className="text-xl font-semibold">Published Versions</h2>
          {showOrganizationRetry ? (
            <div className="flex flex-wrap items-center gap-3">
              {retryingOrganization ? (
                <div role="status" aria-label="Loading organization settings" className="w-48 max-w-full">
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : (
                <p role="alert" className="text-sm text-muted-foreground">{organization.error?.message}</p>
              )}
              <Button
                variant="outline"
                aria-disabled={retryingOrganization}
                className="aria-disabled:opacity-50"
                onClick={() => { void retryOrganization(); }}
              >
                Retry
              </Button>
            </div>
          ) : versions.isError ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-muted-foreground">{versions.error.message}</p>
              <Button variant="outline" onClick={() => { void versions.refetch(); }}>Retry</Button>
            </div>
          ) : !versions.data ? (
            <div role="status" aria-label="Loading provider versions">
              <Skeleton className="h-8 w-full" />
            </div>
          ) : versions.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No versions published.</p>
          ) : (
            <Table className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Published</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {versions.data.map((published) => (
                  <TableRow key={published.id}>
                    <TableCell className="font-medium">{published.version}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{formatBytes(published.size_bytes)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {published.created_at && new Date(published.created_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {published.can_delete && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for version ${published.version}`}>
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem className="text-destructive" onSelect={() => {
                              removeVersion.reset();
                              setVersionToDelete(published.version);
                            }}>
                              <Trash2 className="h-4 w-4" />
                              Delete version
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Surface>
      )}
      <ConfirmDialog
        open={versionToDelete !== undefined}
        onOpenChange={(open) => {
          if (!open && !removeVersion.isPending) setVersionToDelete(undefined);
        }}
        title={`Delete version ${versionToDelete ?? ''}?`}
        description="This removes the provider version and all its platforms. Storage is freed once the files are removed. This action cannot be undone."
        confirmLabel="Delete version"
        variant="destructive"
        loading={removeVersion.isPending}
        error={removeVersion.error?.message}
        onConfirm={() => {
          if (versionToDelete !== undefined) removeVersion.mutate(versionToDelete);
        }}
      />
    </Page>
  );
}
