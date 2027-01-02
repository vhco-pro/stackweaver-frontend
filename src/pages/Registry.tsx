// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReadError } from '@/components/layout/ReadError';
import { Link, Navigate, useParams, useNavigate } from 'react-router-dom';
import { Package, Plus, Clock, Download, GitBranch, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { registryApi, organizationsApi } from '@/api/client';
import { CreateModuleDialog } from '@/components/registry/CreateModuleDialog';
import { Badge } from '@/components/ui/badge';
import { Loader2 } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { formatDate, localDay, readDateFormat } from '@/lib/timeFormat';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { SearchField } from '@/components/ui/search-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function Registry() {
  const { orgName } = useParams<{ orgName: string }>();
  const navigate = useNavigate();
  const selectedOrg = orgName || '';
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [publishTypeFilter, setPublishTypeFilter] = useState<string>('all');
  const [tagsFilter, setTagsFilter] = useState(false);

  // Load organizations
  const { data: organizations = [], isLoading: loadingOrgs } = useQuery({
    queryKey: ['registry-organizations', orgName],
    queryFn: async () => {
      const res = await organizationsApi.list();
      return res.data || [];
    },
  });

  // Load modules for selected org
  const { data: modules = [], isLoading: loading, isError: loadFailed, refetch: refetchModules } = useQuery({
    queryKey: ['modules', selectedOrg],
    queryFn: async () => {
      const modulesList = await registryApi.modules.list(selectedOrg);
      return modulesList || [];
    },
    enabled: !!selectedOrg,
  });

  const filteredModules = modules.filter(module => {
    // Search filter
    const matchesSearch = searchQuery === '' ||
      module.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      module.provider.toLowerCase().includes(searchQuery.toLowerCase()) ||
      module.description?.toLowerCase().includes(searchQuery.toLowerCase());
    
    // Publish type filter
    const matchesPublishType = publishTypeFilter === 'all' ||
      (publishTypeFilter === 'tags' && module.auto_publish_tags) ||
      (publishTypeFilter === 'manual' && !module.auto_publish_tags);
    
    // Tags filter (if enabled, only show modules with auto_publish_tags)
    const matchesTags = !tagsFilter || module.auto_publish_tags;
    
    return matchesSearch && matchesPublishType && matchesTags;
  });

  // The field names both lists, so the search goes along to the other one.
  const openProviders = () => {
    const query = searchQuery.trim();
    void navigate(`/app/${selectedOrg}/registry/providers${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  };

  const filtersActive = searchQuery !== '' || publishTypeFilter !== 'all' || tagsFilter;
  const clearFilters = () => {
    setSearchQuery('');
    setPublishTypeFilter('all');
    setTagsFilter(false);
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const addModuleAction = (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Add New Module
    </GradientButton>
  );
  // The module list cannot be known before the organizations are: until they load there may be
  // no organization selected, which leaves the module query idle rather than loading.
  const listState = loadingOrgs || loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : modules.length === 0 && !filtersActive
        ? 'empty'
        : 'ready';
  const header = (
    <PageHeader
      icon={Package}
      title="Registry"
      subtitle="Private modules and providers for your organization"
      action={addModuleAction}
      listState={listState}
    />
  );

  if (loadingOrgs) {
    return (
      <Page className="min-h-screen bg-background p-6">
        {header}
        <div className="p-8 flex items-center justify-center min-h-[400px]">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading organizations...
          </div>
        </div>
      </Page>
    );
  }

  if (organizations.length === 0) {
    return (
      <div className="p-8">
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">No organizations found. Please create an organization first.</p>
          <Button variant="outline" onClick={() => { void navigate('/organizations'); }}>
            Go to Organizations
          </Button>
        </div>
      </div>
    );
  }

  if (!selectedOrg) {
    return <Navigate to={`/app/${organizations[0].name}/registry`} replace />;
  }

  return (
    <Page className="min-h-screen bg-background p-6">
      {header}

      {/* Search and Tabs */}
      <div className="flex items-center gap-4">
        <SearchField
          placeholder="Filter providers and modules"
          aria-label="Filter providers and modules"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 max-w-md"
        />
        <div className="hidden sm:flex items-center gap-2 border-b border-border">
          <button className="px-4 py-2 text-sm font-medium border-b-2 border-primary text-primary">
            Modules
          </button>
          <button 
            onClick={openProviders}
            className="px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Providers
          </button>
        </div>
        {/* Responsive fallback: compact select shown when tabs don't fit */}
        <Select
          value="modules"
          onValueChange={(value) => {
            if (value === 'providers') {
              openProviders();
            }
          }}
        >
          <SelectTrigger className="w-auto sm:hidden" aria-label="Registry section">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="modules">Modules</SelectItem>
            <SelectItem value="providers">Providers</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Left Sidebar - Filters */}
        <div className="w-full space-y-6 lg:w-64 lg:shrink-0">
          <div>
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              Filters
              <ChevronDown className="h-4 w-4" />
            </h3>
            <div className="space-y-4">
              <div>
                <h4 id="registry-publish-type" className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-2">
                  Publishing Type
                  <ChevronDown className="h-3 w-3" />
                </h4>
                <RadioGroup
                  name="publishType"
                  value={publishTypeFilter}
                  onValueChange={setPublishTypeFilter}
                  aria-labelledby="registry-publish-type"
                  className="space-y-2"
                >
                  <RadioOption value="all" label="All" />
                  <RadioOption value="tags" label="Git Tag based" />
                  <RadioOption value="manual" label="Manual upload" />
                </RadioGroup>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="registry-tags-filter"
                    checked={tagsFilter}
                    onCheckedChange={(checked) => setTagsFilter(checked === true)}
                  />
                  <Label variant="choice" htmlFor="registry-tags-filter">Tags</Label>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Main Content - Module List */}
        <div className="min-w-0 flex-1">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="text-muted-foreground">Loading modules...</div>
            </div>
          ) : loadFailed && modules.length === 0 ? (
            <ReadError message="Could not load modules" retry={() => { void refetchModules(); }} />
          ) : filteredModules.length === 0 ? (
            filtersActive ? (
              <PageEmptyState
                icon={Package}
                title="No Modules Found"
                description="No modules match your search."
                filtered
                onClearFilters={clearFilters}
              />
            ) : (
              <PageEmptyState
                icon={Package}
                title="No Modules Found"
                description="Get started by publishing your first module."
                action={addModuleAction}
              />
            )
          ) : (
            <div className="space-y-4">
              {filteredModules.map((module) => (
                <Link
                  key={module.id}
                  to={`/app/${selectedOrg}/registry/modules/${module.name}/${module.provider}`}
                  className="group block border rounded-lg p-6 hover:shadow-md transition-shadow bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-3 mb-2">
                        <h3 className="min-w-0 break-words text-lg font-semibold">{module.name}</h3>
                        <Badge variant="outline" className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20">
                          <Package className="h-3 w-3 mr-1" />
                          Private
                        </Badge>
                        <Badge variant="outline" className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20">
                          {module.provider}
                        </Badge>
                        {module.latest_version && (
                          <Badge variant="outline" className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20">
                            <Clock className="h-3 w-3 mr-1" />
                            {module.latest_version}
                          </Badge>
                        )}
                        {module.auto_publish_tags && (
                          <>
                            <Badge variant="outline" className="bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20">
                              <GitBranch className="h-3 w-3 mr-1" />
                              Git Tag based module
                            </Badge>
                          </>
                        )}
                      </div>
                      {module.description && (
                        <p className="break-words text-sm text-muted-foreground mb-3">
                          {module.description}
                        </p>
                      )}
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        {module.latest_version && module.published_at && (
                          <div className="flex items-center gap-1" title="Latest version published">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            <span className="sr-only">Latest version published</span>
                            <span>{formatDate(localDay(module.published_at), readDateFormat())}</span>
                          </div>
                        )}
                        {module.latest_version && module.downloads != null && (
                          <div className="flex items-center gap-1" title="Downloads of the latest version">
                            <Download className="h-3 w-3" aria-hidden="true" />
                            <span className="sr-only">Downloads of the latest version</span>
                            <span>{module.downloads}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <CreateModuleDialog
        open={createDialogOpen}
        onOpenChange={(open) => {
          setCreateDialogOpen(open);
          if (!open) {
            void refetchModules();
          }
        }}
        orgName={selectedOrg}
      />
    </Page>
  );
}
