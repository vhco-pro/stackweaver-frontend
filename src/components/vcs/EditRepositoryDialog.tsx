// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useVcsRepoBrowser } from '@/components/ansible/useVcsRepoBrowser';
import { GradientButton } from '@/components/ui/gradient-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { VcsRepoBranchPicker } from '@/components/vcs/VcsRepoBranchPicker';
import { matchesRepositoryName } from '@/lib/vcs';

interface Props {
  organization: string;
  projectFilter?: string;
  connectionId?: string;
  repository?: string;
  currentRepository?: string;
  branch?: string;
  inventoryPath?: string;
  onClose: () => void;
  onSave: (source: {
    vcs_connection_id: string;
    vcs_repository: string;
    vcs_repository_id?: string;
    vcs_branch: string;
    inventory_path: string;
  }) => Promise<void>;
}

export function EditRepositoryDialog({ organization, projectFilter, connectionId, repository, currentRepository, branch, inventoryPath, onClose, onSave }: Props) {
  const inventory = inventoryPath !== undefined;
  const browser = useVcsRepoBrowser(organization, true, { connectionId }, projectFilter, { files: false, branches: inventory });
  const [path, setPath] = useState(inventoryPath ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectRepository = (name: string) => {
    browser.selectRepository(name);
    const provider = browser.connection?.provider;
    const sameRepository = matchesRepositoryName(provider, name, repository) || matchesRepositoryName(provider, name, currentRepository);
    if (browser.connectionId === connectionId && branch !== undefined && sameRepository) {
      browser.selectBranch(branch);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Choose repository</DialogTitle>
          <DialogDescription>Choose the connection and repository this {inventory ? 'inventory' : 'module'} uses.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (saving || !browser.connectionId || !browser.repository || (inventory && !path.trim())) return;
          setSaving(true);
          setError('');
          void onSave({
            vcs_connection_id: browser.connectionId,
            vcs_repository: browser.repository,
            vcs_repository_id: browser.repositoryId,
            vcs_branch: browser.branch,
            inventory_path: path.trim(),
          }).then(onClose).catch((err: unknown) => {
            setError(err instanceof Error ? err.message : 'Could not save the repository.');
            setSaving(false);
          });
        }}>
          <fieldset disabled={saving} className="space-y-4">
            {inventory && (currentRepository || repository) && (
              <div className="text-sm text-muted-foreground">
                <p>Current repository <strong>{currentRepository || repository}</strong></p>
                {branch && <p>Current branch <strong>{branch}</strong></p>}
              </div>
            )}
            <VcsRepoBranchPicker organizationName={organization} browser={{ ...browser, selectRepository }} disabled={saving} showBranch={inventory} />
            {inventory && (
              <div className="space-y-2">
                <Label htmlFor="edit-inventory-file">Inventory file</Label>
                <Input id="edit-inventory-file" value={path} onChange={event => { setPath(event.target.value); }} required />
              </div>
            )}
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <GradientButton ramp="app" type="submit" disabled={saving || !browser.connectionId || !browser.repository || (inventory && !path.trim())}>
              {saving ? 'Saving repository…' : 'Save repository'}
            </GradientButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
