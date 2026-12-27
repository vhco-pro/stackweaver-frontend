// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { vcsConnectionsApi, type VCSConnection } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { gitCloneAddress } from '@/lib/vcs';

interface Props {
  connection: VCSConnection;
  repository: string;
  onRepositoryChange: (repository: string) => void;
  branch?: string;
  onBranchChange?: (branch: string) => void;
  disabled?: boolean;
}

/** Repository and branch inputs for connections that cannot enumerate repositories. */
export function ManualVcsRepository({ connection, repository, onRepositoryChange, branch, onBranchChange, disabled }: Props) {
  const branchList = useId();
  const canListBranches = connection.provider === 'git' && connection.capabilities?.includes('branch-listing');
  const branches = useQuery({
    queryKey: ['generic-git-branches', connection.id, repository],
    queryFn: () => vcsConnectionsApi.listGitBranches(connection.id, repository),
    enabled: false,
    retry: false,
  });
  const address = gitCloneAddress(connection.url, repository);
  const addressHint = address && <code className="break-all">{address}</code>;
  return (
    <div className="space-y-4">
      <Field label="Repository" required hint={addressHint}>
        <Input disabled={disabled} required value={repository} placeholder="team/repository.git"
          onChange={event => onRepositoryChange(event.target.value)} />
      </Field>
      {repository && onBranchChange && (
        <div className="space-y-2">
          <Field label="Branch" required>
            <Input required disabled={disabled} value={branch ?? ''} list={branchList} placeholder="main"
              onChange={event => onBranchChange(event.target.value)} />
          </Field>
          {canListBranches && (
            <>
              <datalist id={branchList}>
                {branches.data?.map(item => <option key={item.name} value={item.name} />)}
              </datalist>
              <Button type="button" size="sm" variant="outline" disabled={disabled || branches.isFetching}
                onClick={() => { void branches.refetch(); }}>
                {branches.isFetching ? 'Loading branches' : branches.isError ? 'Retry branch listing' : 'List branches'}
              </Button>
              {branches.isError && <FieldHint role="status">Could not list branches. You can enter the branch name.</FieldHint>}
              {branches.data?.length === 0 && <FieldHint role="status">The repository returned no branches.</FieldHint>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
