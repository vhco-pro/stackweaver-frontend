// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReadError } from '@/components/layout/ReadError';
import { Link, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { Package, Plus, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { registryApi } from '@/api/client';
import { toast } from '@/lib/toast';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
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
import { SearchField } from '@/components/ui/search-field';
import { Loader2 } from 'lucide-react';
import { StatusPill } from '@/components/ui/status-pill';

export default function ProviderList() {
  const params = useParams<{ orgName: string }>();
  const orgName = params.orgName;
  const navigate = useNavigate();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') ?? '');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const { data: providers = [], isLoading: loading, isError: loadFailed, refetch: refetchProviders } = useQuery({
    queryKey: ['providers', orgName],
    queryFn: async () => {
      const providersList = await registryApi.providers.list(orgName!);
      return providersList || [];
    },
    enabled: !!orgName,
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim() || !orgName) {
      toast.error('Provider name is required');
      return;
    }

    setCreating(true);
    try {
      await registryApi.providers.create(orgName, { name: name.trim() });

      toast.success('Provider created successfully');
      setCreateDialogOpen(false);
      setName('');
      void refetchProviders();
    } catch (err: unknown) {
      console.error('Failed to create provider:', err);
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to create provider';
      toast.error(errorMessage);
    } finally {
      setCreating(false);
    }
  };

  const filteredProviders = providers.filter(provider =>
    searchQuery === '' ||
    provider.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    provider.namespace.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (!orgName) {
    return (
      <div className="p-8">
        <p className="text-muted-foreground">Please select an organization to view providers.</p>
      </div>
    );
  }

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const addProviderAction = (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Add New Provider
    </GradientButton>
  );
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : providers.length === 0 && searchQuery === ''
        ? 'empty'
        : 'ready';

  return (
    <Page className="space-y-8 p-8">
      {/* Breadcrumb Header */}
      <div className="border-b border-border/40 pb-3 mb-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>{orgName}</span>
          <span>/</span>
          <Link to={`/app/${orgName}/registry`} className="touch-target hover:text-foreground">
            Registry
          </Link>
          <span>/</span>
          <span className="text-foreground font-medium">Providers</span>
        </div>
      </div>

      <PageHeader
        icon={Package}
        title="Provider Registry"
        subtitle="Manage custom Terraform providers"
        action={addProviderAction}
        listState={listState}
      />

      {/* Search Bar */}
      <SearchField
        placeholder="Search providers..."
        aria-label="Search providers"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
      />

      {/* Providers Table */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="text-muted-foreground">Loading providers...</div>
        </div>
      ) : loadFailed && providers.length === 0 ? (
        <ReadError message="Could not load providers" retry={() => { void refetchProviders(); }} />
      ) : filteredProviders.length === 0 ? (
        searchQuery ? (
          <PageEmptyState
            icon={Package}
            title="No Providers Found"
            description="No providers match your search."
            filtered
            onClearFilters={() => setSearchQuery('')}
          />
        ) : (
          <PageEmptyState
            icon={Package}
            title="No Providers Found"
            description="Get started by creating your first provider."
            action={addProviderAction}
          />
        )
      ) : (
        <div className="rounded-lg border border-gray-300/80 dark:border-white/10 bg-white dark:bg-white/5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Namespace</TableHead>
                <TableHead>Registry</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProviders.map((provider) => (
                <TableRow key={provider.id}>
                  <TableCell className="font-medium">{provider.name}</TableCell>
                  <TableCell className="text-muted-foreground">{provider.namespace}</TableCell>
                  <TableCell>
                    {provider.registry_name === 'public' ? (
                      <Badge variant="secondary">Public</Badge>
                    ) : (
                      <StatusPill tone="run">Private</StatusPill>
                    )}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { void Promise.resolve(navigate(`/app/${orgName}/registry/providers/${provider.registry_name}/${provider.namespace}/${provider.name}`)); }}
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Publish Version
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Create Provider Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Provider</DialogTitle>
            <DialogDescription>
              Create a new custom provider in this organization's private registry. It is
              namespaced by the organization.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { void handleCreate(e); }} className="space-y-4">
            <div>
              <Label htmlFor="provider-name">Provider Name *</Label>
              <Input
                id="provider-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., custom-cloud"
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <GradientButton ramp="app" className="w-auto px-4 py-2" type="submit" disabled={creating || !name.trim()}>
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create Provider
              </GradientButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

