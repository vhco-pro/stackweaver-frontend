// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { useHref } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Plus } from 'lucide-react';
import { getVcsProviderIcon, getVcsManageUrl, vcsCanBrowse } from '@/lib/vcs';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { VCSProviderSelector } from '@/components/vcs/VCSProviderSelector';
import { VCSProjectSelect } from '@/components/vcs/VCSProjectSelect';
import { ManualVcsRepository } from '@/components/vcs/ManualVcsRepository';
import type { useVcsRepoBrowser } from '@/components/ansible/useVcsRepoBrowser';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';

interface VcsRepoBranchPickerProps {
  organizationName: string;
  /** Cascading browser state from useVcsRepoBrowser - the parent owns the hook. */
  browser: ReturnType<typeof useVcsRepoBrowser>;
  /** Locks the connection cards, which a disabled fieldset around the picker does not reach. */
  disabled?: boolean;
  showBranch?: boolean;
}

/**
 * The platform's standard VCS connection → (ADO project) → repository → branch
 * selection flow, as established by the playbook/workspace create dialogs:
 * connection cards with provider icons, progressive disclosure, and a
 * searchable repository dropdown.
 */
export function VcsRepoBranchPicker({ organizationName, browser, disabled = false, showBranch = true }: VcsRepoBranchPickerProps) {
  const [repositorySelectOpen, setRepositorySelectOpen] = useState(false);
  const vcsConnectionsHref = useHref(`/app/${organizationName}/settings/vcs-connections`);
  const [repositorySearch, setRepositorySearch] = useState('');
  const repositorySearchInputRef = useRef<HTMLInputElement>(null);

  const manualRepository = browser.connection && !vcsCanBrowse(browser.connection, 'repository-listing') ? browser.connection : undefined;
  const filteredRepositories = browser.repositories.filter((repo) =>
    repo.full_name.toLowerCase().includes(repositorySearch.toLowerCase())
  );

  return (
    <>
      {/* VCS Connection */}
      <div role="group" aria-labelledby="vcsrepobranchpicker-vcs-connection" className="space-y-2">
        <Label id="vcsrepobranchpicker-vcs-connection">VCS Connection *</Label>
        {browser.connectionUnavailable && <p className="text-sm text-muted-foreground">VCS connection not available</p>}
        {browser.loadingConnections ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading VCS connections...
          </div>
        ) : browser.connectionsError ? (
          <VcsConnectionLoadError retry={() => { void browser.refetchConnections(); }} />
        ) : browser.connections.length === 0 ? (
          <VCSProviderSelector
            orgName={organizationName}
            projectFilter={browser.projectFilter}
            selectedConnectionId={undefined}
            onConnectionSelect={(id) => { browser.selectConnection(id || ''); }}
            showConfigureOption={false}
          />
        ) : (
          <div className="space-y-2">
            {browser.connections.map((conn) => (
              <VcsConnectionOption
                key={conn.id}
                connection={conn}
                disabled={disabled}
                selected={browser.connectionId === conn.id}
                onToggle={() => {
                  browser.selectConnection(browser.connectionId === conn.id ? '' : conn.id);
                }}
              />
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { window.open(vcsConnectionsHref, '_blank'); }}
              className="w-full text-xs"
            >
              <Plus className="h-3 w-3 mr-2" />
              Connect to a different VCS
            </Button>
          </div>
        )}
      </div>

      {/* Project Selector (Azure DevOps only) */}
      {!!browser.connection && (
        <VCSProjectSelect
          connectionId={browser.connectionId}
          provider={browser.connection?.provider}
          value={browser.vcsProject}
          onChange={browser.selectVcsProject}
        />
      )}

      {/* Repository Selector */}
      {manualRepository && (
        <ManualVcsRepository connection={manualRepository} repository={browser.repository}
          branch={showBranch ? browser.branch : undefined} onRepositoryChange={browser.selectRepository} onBranchChange={showBranch ? browser.selectBranch : undefined} disabled={disabled} />
      )}
      {browser.repositoriesEnabled && (browser.loadingRepos || browser.reposError || browser.loadedRepos) && (
        <div className="space-y-2">
          <Label htmlFor="vcsrepobranchpicker-repository">Repository *</Label>
          {browser.loadingRepos ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading repositories...
            </div>
          ) : browser.reposError ? (
            <VcsConnectionLoadError message={browser.reposError.message} isFetching={browser.fetchingRepos} retry={() => { void browser.refetchRepos(); }} />
          ) : browser.repositories.length === 0 ? (
            <div className="text-sm text-muted-foreground space-y-2">
              <p>No repositories found for this connection.</p>
              {(() => {
                const conn = browser.connection;
                const manageUrl = getVcsManageUrl(conn?.provider ?? '', conn?.installation_id ?? '', conn?.account_name ?? '', conn?.account_type ?? '');
                return manageUrl ? (
                  <a href={manageUrl} target="_blank" rel="noreferrer" className="underline">
                    Configure installation repository access on GitHub
                  </a>
                ) : null;
              })()}
            </div>
          ) : (
            <Select
              value={browser.repository}
              onValueChange={browser.selectRepository}
              open={repositorySelectOpen}
              onOpenChange={(open) => {
                setRepositorySelectOpen(open);
                if (open) {
                  setTimeout(() => { repositorySearchInputRef.current?.focus(); }, 100);
                }
              }}
            >
              <SelectTrigger id="vcsrepobranchpicker-repository">
                <SelectValue placeholder="Select a repository" />
              </SelectTrigger>
              <SelectContent className="max-h-[min(300px,var(--radix-select-content-available-height,300px))]">
                <div className="p-2 border-b sticky top-0 bg-background z-10">
                  <Input
                    ref={repositorySearchInputRef}
                    placeholder="Search repositories..."
                    aria-label="Search repositories"
                    value={repositorySearch}
                    onChange={(e) => {
                      setRepositorySearch(e.target.value);
                      e.stopPropagation();
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    size="sm"
                    autoFocus
                  />
                </div>
                <div className="max-h-[250px] overflow-y-auto">
                  {filteredRepositories.map((repo) => (
                    <SelectItem key={repo.id} value={repo.full_name}>
                      <div className="flex items-center gap-2">
                        {getVcsProviderIcon(browser.connection?.provider ?? '', 'h-4 w-4')}
                        <span>{repo.full_name}</span>
                        {repo.private && (
                          <Badge variant="outline" className="ml-2 text-xs">
                            Private
                          </Badge>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                  {filteredRepositories.length === 0 && (
                    <div className="px-2 py-6 text-center text-sm text-muted-foreground">
                      No repositories found
                    </div>
                  )}
                </div>
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Branch Selector */}
      {showBranch && !!browser.connection && browser.repository && !manualRepository && (
        <div className="space-y-2">
          <Label htmlFor="vcsrepobranchpicker-branch">Branch *</Label>
          {browser.loadingBranches ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading branches...
            </div>
          ) : browser.branchesError ? (
            <p role="alert" className="text-sm text-destructive">{browser.branchesError.message}</p>
          ) : (
            <Select value={browser.branch} onValueChange={browser.selectBranch}>
              <SelectTrigger id="vcsrepobranchpicker-branch">
                <SelectValue placeholder="Select a branch" />
              </SelectTrigger>
              <SelectContent>
                {browser.branches.map((branch) => (
                  <SelectItem key={branch.name} value={branch.name}>
                    {branch.name} {branch.protected ? '(Protected)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
    </>
  );
}
