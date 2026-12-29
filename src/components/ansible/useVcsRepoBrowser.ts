// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ansiblePlaybooksApi } from '@/api/ansible';
import { vcsConnectionsApi, type VCSConnection } from '@/api/client';
import { vcsCanBrowse } from '@/lib/vcs';
import { getPlaybookFileFromJsonApi } from '@/utils/ansible-jsonapi';

/**
 * Cascading VCS connection → (ADO project) → repository → branch → playbook
 * files browser state, shared by the bulk-import wizard and the playbook
 * source picker. Selecting a level clears everything downstream; selecting a
 * repository defaults the branch to the repo's default branch.
 */
export function useVcsRepoBrowser(
  organizationName: string,
  enabled: boolean,
  initial?: { connectionId?: string; repository?: string; branch?: string },
  projectFilter = 'none',
  options?: { branches?: boolean; files?: boolean },
) {
  const [chosenConnectionId, setChosenConnectionId] = useState(initial?.connectionId || undefined);
  const [vcsProject, setVcsProject] = useState('');
  const [repository, setRepository] = useState(initial?.repository ?? '');
  const [repositoryId, setRepositoryId] = useState<string>();
  const [branch, setBranch] = useState(initial?.branch ?? '');

  const { data: connections = [], isLoading: loadingConnections,
    isSuccess: loadedConnections, isError: connectionsError, refetch: refetchConnections,
  } = useQuery({
    queryKey: ['vcsConnections', organizationName, projectFilter],
    queryFn: async () => {
      const res = await vcsConnectionsApi.list(organizationName, projectFilter);
      // Every connection by id: an App connection and a token connection may share an account (#938).
      return Array.isArray(res) ? res : [];
    },
    enabled: enabled && !!organizationName,
  });
  // The default comes from query data, including a fresh cached result. An
  // explicit choice (even clearing it) takes precedence until this draft ends.
  const connectionId = chosenConnectionId ?? (connections.length === 1 ? connections[0].id : '');
  // Initial repository/branch values already form a draft. Bind them as
  // soon as its first default resolves, just as downstream user choices do.
  if (chosenConnectionId === undefined && connectionId && (vcsProject || repository || branch)) {
    setChosenConnectionId(connectionId);
  }
  const connection: VCSConnection | undefined = connections.find((c) => c.id === connectionId);

  const connectionUnavailable = loadedConnections && !!connectionId && !connection;

  const repositoriesEnabled = enabled && !!connection && vcsCanBrowse(connection, 'repository-listing');
  const { data: repositories = [], isLoading: loadingRepos, isFetching: fetchingRepos, isSuccess: loadedRepos, error: reposError, refetch: refetchRepos } = useQuery({
    queryKey: ['vcsRepoBrowserRepos', connectionId, vcsProject],
    queryFn: () => vcsConnectionsApi.listAllRepositories(connectionId, vcsProject || undefined),
    enabled: repositoriesEnabled,
  });

  const { data: branches = [], isLoading: loadingBranches, error: branchesError } = useQuery({
    queryKey: ['vcsRepoBrowserBranches', connectionId, repository, repositoryId],
    queryFn: async () => {
      const [owner, repo] = repository.split('/');
      const res = await vcsConnectionsApi.listBranches(connectionId, owner, repo, undefined, undefined, repositoryId);
      return res || [];
    },
    enabled: enabled && options?.branches !== false && !!connection && vcsCanBrowse(connection, 'repository-listing') && repository.includes('/'),
  });

  const { data: files = [], isLoading: loadingFiles, error: filesError } = useQuery({
    queryKey: ['vcsRepoBrowserFiles', organizationName, projectFilter, connectionId, repository, repositoryId, branch],
    queryFn: async () => {
      const res = await ansiblePlaybooksApi.listVcsFiles(organizationName, {
        vcs_connection_id: connectionId,
        repository,
        ...(repositoryId && { repository_id: repositoryId }),
        branch,
        project_id: projectFilter === 'none' ? undefined : projectFilter,
      });
      return (res.data || []).map(getPlaybookFileFromJsonApi);
    },
    enabled: enabled && options?.files !== false && !!connection && vcsCanBrowse(connection, 'file-browsing') && repository.includes('/') && !!branch,
  });

  const selectConnection = (id: string) => {
    setChosenConnectionId(id);
    setVcsProject('');
    setRepository('');
    setRepositoryId(undefined);
    setBranch('');
  };

  const selectVcsProject = (project: string) => {
    // Bind downstream drafts before a refetch can change the sole default.
    setChosenConnectionId(connectionId);
    setVcsProject(project);
    setRepository('');
    setRepositoryId(undefined);
    setBranch('');
  };

  const selectRepository = (fullName: string) => {
    setChosenConnectionId(connectionId);
    setRepository(fullName);
    const repo = repositories.find((r) => r.full_name === fullName);
    setRepositoryId(repo?.id || undefined);
    setBranch(repo?.default_branch || '');
  };

  const selectBranch = (name: string) => {
    setChosenConnectionId(connectionId);
    setBranch(name);
  };

  return {
    connectionId, vcsProject, repository, repositoryId, branch,
    connection, connections, repositories, branches, files, connectionUnavailable, projectFilter,
    loadingConnections, connectionsError, refetchConnections,
    repositoriesEnabled, loadingRepos, fetchingRepos, loadedRepos, reposError, refetchRepos, loadingBranches, branchesError, loadingFiles, filesError,
    selectConnection, selectVcsProject, selectRepository, selectBranch,
  };
}
