// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { vcsCanBrowse } from '@/lib/vcs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { ansiblePlaybooksApi, type AnsiblePlaybook, type BulkImportMeta } from '@/api/ansible';
import { getAnsiblePlaybookFromJsonApi } from '@/utils/ansible-jsonapi';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field, FieldHint } from '@/components/ui/field';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2, FolderGit2, CheckCircle2, XCircle, SkipForward } from 'lucide-react';
import { toast } from '@/lib/toast';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { VcsRepoBranchPicker } from '@/components/vcs/VcsRepoBranchPicker';
import { registeredPlaybookLabel } from './playbook-selection';
import { useVcsRepoBrowser } from './useVcsRepoBrowser';
import { StatusPill } from '@/components/ui/status-pill';

interface PlaybookImportWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationName: string;
  defaultProject: { data?: string | null; isSuccess: boolean; isError: boolean; refetch: () => Promise<unknown> };
  /** The organization's registered playbooks, which name the playbook a registered file points at. */
  playbooks: AnsiblePlaybook[];
  /** Called after a successful import so the parent can refresh its playbook list. */
  onImported: () => void;
}

/**
 * Bulk-import wizard: walk the platform's standard VCS connection → repository
 * → branch flow, then check off the discovered playbook files to register them
 * all in one call. Already-registered files are shown disabled. The summary
 * lists the playbooks that exist afterwards and each file that failed.
 */
export function PlaybookImportWizard({ open, onOpenChange, organizationName, defaultProject, playbooks, onImported }: PlaybookImportWizardProps) {
  const [scopePath, setScopePath] = useState('');
  const [manualPaths, setManualPaths] = useState('');
  const [sourceMode, setSourceMode] = useState('cached');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ playbooks: AnsiblePlaybook[]; meta: BulkImportMeta } | null>(null);

  const projectId = defaultProject.data;
  const browser = useVcsRepoBrowser(organizationName, open && defaultProject.isSuccess, undefined, projectId ?? 'none');

  // Selecting a different connection/repo/branch invalidates the checklist.
  const selectionKey = `${browser.connectionId}|${browser.repository}|${browser.branch}`;
  const [selectedForKey, setSelectedForKey] = useState(selectionKey);
  if (selectedForKey !== selectionKey) {
    setSelectedForKey(selectionKey);
    setSelected(new Set());
    setManualPaths('');
    setResult(null);
  }

  // The full file list is already fetched; the directory filter is a cheap
  // client-side prefix match (no API call per keystroke).
  const scope = scopePath.trim().replace(/^\/+|\/+$/g, '');
  const files = browser.files.filter(
    (f) => !scope || f.path === scope || f.path.startsWith(scope + '/')
  );

  const importable = files.filter((f) => !f.registered);
  const allSelected = importable.length > 0 && importable.every((f) => selected.has(f.path));

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(importable.map((f) => f.path)));
  };

  const toggleOne = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const canBrowseFiles = !browser.filesError && vcsCanBrowse(browser.connection, 'file-browsing');
  const chosenPaths = canBrowseFiles ? importable.filter((file) => selected.has(file.path)).map((file) => file.path) : Array.from(new Set(manualPaths.split('\n').map(path => path.trim()).filter(Boolean)));

  const handleImport = async () => {
    if (chosenPaths.length === 0) return;
    setImporting(true);
    try {
      const res = await ansiblePlaybooksApi.bulkImport(organizationName, {
        vcs_connection_id: browser.connectionId,
        repository: browser.repository,
        ...(browser.repositoryId && { repository_id: browser.repositoryId }),
        branch: browser.branch,
        source_mode: sourceMode,
        playbooks: chosenPaths.sort().map((path) => ({ path })),
      });
      // data holds the playbooks that exist afterwards (created and already
      // registered alike); meta carries the tallies and the failed files.
      const { meta } = res;
      setResult({ playbooks: (res.data || []).map(getAnsiblePlaybookFromJsonApi), meta });
      if (meta.created > 0) {
        onImported();
      }
      if (meta.failed > 0) {
        toast.error(`${meta.failed} playbook${meta.failed > 1 ? 's' : ''} failed to import`);
      } else {
        toast.success(`Imported ${meta.created} playbook${meta.created === 1 ? '' : 's'}`);
      }
    } catch (err: unknown) {
      console.error('Bulk import failed:', err);
      toast.error(err instanceof Error ? err.message : 'Bulk import failed');
    } finally {
      setImporting(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setScopePath('');
      setManualPaths('');
      setSourceMode('cached');
      setSelected(new Set());
      setResult(null);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {/* flex column with a pinned header/footer: only the middle section (and
          within it the file list) scrolls, so the title and the Cancel/Import
          buttons never scroll out of view on long file lists. */}
      <DialogContent className="max-w-[min(42rem,calc(100vw-2rem))] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderGit2 className="h-5 w-5" />
            Import playbooks from repository
          </DialogTitle>
          <DialogDescription>
            Discover the playbook files in a connected repository and register many at once.
            New playbooks sync immediately and use the selected source mode.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-2">
            <div className="flex gap-2">
              <StatusPill tone="ok" icon={CheckCircle2}>{result.meta.created} created</StatusPill>
              <StatusPill tone="idle" icon={SkipForward}>{result.meta.skipped} skipped</StatusPill>
              {result.meta.failed > 0 && (
                <StatusPill tone="fail" icon={XCircle}>{result.meta.failed} failed</StatusPill>
              )}
            </div>
            <div className="space-y-1">
              {result.playbooks.map((pb) => (
                <div key={pb.id} className="flex items-center justify-between gap-3 text-sm border rounded-md px-3 py-2">
                  <span className="font-mono truncate">{pb.playbook_path}</span>
                  <Badge variant="secondary" className="min-w-0 max-w-[50%]" title={`registered as “${pb.name}”`}>
                    <span className="truncate">registered as “{pb.name}”</span>
                  </Badge>
                </div>
              ))}
              {result.meta['failed-rows'].map((row) => (
                <div key={row.path} className="flex items-center justify-between gap-3 text-sm border rounded-md px-3 py-2">
                  <span className="font-mono truncate">{row.path}</span>
                  <span className="text-destructive text-xs truncate max-w-[16rem]" title={row.error}>{row.error}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-2">
            {defaultProject.isError ? (
              <VcsConnectionLoadError message="Could not load the default project." retry={() => { void defaultProject.refetch(); }} />
            ) : defaultProject.isSuccess ? (
              <VcsRepoBranchPicker organizationName={organizationName} browser={browser} />
            ) : (
              <p role="status">Loading the default project...</p>
            )}

            {defaultProject.isSuccess && browser.branch && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  {canBrowseFiles && <Field label="Directory Filter" hint="Optionally narrow the list to one directory." hintSize="sm">
                    <Input
                      placeholder="e.g. playbooks"
                      value={scopePath}
                      onChange={(e) => { setScopePath(e.target.value); }}
                    />
                  </Field>}
                  <div className="space-y-2">
                    <Label htmlFor="playbookimportwizard-source-mode">Source Mode</Label>
                    <Select value={sourceMode} onValueChange={setSourceMode}>
                      <SelectTrigger id="playbookimportwizard-source-mode"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cached">Cached snapshot (default)</SelectItem>
                        <SelectItem value="fresh">Fresh from VCS at runtime</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {browser.filesError && <p role="alert" className="text-sm text-destructive">{browser.filesError.message}</p>}
                {!canBrowseFiles ? (
                  <Field label="Playbook files" hint="Enter one repository-relative file path per line.">
                    <Textarea value={manualPaths} onChange={event => setManualPaths(event.target.value)} placeholder="playbooks/site.yml" />
                  </Field>
                ) : <div className="flex min-h-0 flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <Label id="playbook-import-files-label">Playbook Files</Label>
                    {importable.length > 0 && (
                      <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={toggleAll}>
                        {allSelected ? 'Deselect all' : `Select all (${importable.length})`}
                      </button>
                    )}
                  </div>
                  {browser.loadingFiles ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading playbook files...
                    </div>
                  ) : (
                    // Keep short lists at their row height when the flex column is squeezed.
                    // Longer lists retain their scrollable minimum height.
                    <div role="group" aria-labelledby="playbook-import-files-label" className={cn('border rounded-md overflow-y-auto divide-y', files.length > 3 ? 'min-h-32' : 'shrink-0')}>
                      {files.length === 0 ? (
                        <p className="p-3 text-sm text-muted-foreground">
                          No playbook files found. YAML files inside conventional non-playbook
                          directories (roles, group_vars, inventories, …) are hidden.
                        </p>
                      ) : (
                        files.map((f) => (
                          <label
                            key={f.path}
                            className={`flex items-center gap-3 px-3 py-2 text-sm ${f.registered ? 'opacity-60' : 'cursor-pointer hover:bg-muted/50'}`}
                          >
                            <Checkbox
                              checked={f.registered || selected.has(f.path)}
                              disabled={f.registered}
                              onCheckedChange={() => { toggleOne(f.path); }}
                            />
                            <span className="font-mono truncate flex-1">{f.path}</span>
                            {f.registered && (
                              <Badge variant="outline" className="min-w-0 max-w-[50%]" title={registeredPlaybookLabel(playbooks, f.playbook_id)}>
                                <span className="truncate">{registeredPlaybookLabel(playbooks, f.playbook_id)}</span>
                              </Badge>
                            )}
                          </label>
                        ))
                      )}
                    </div>
                  )}
                  <FieldHint size="sm">
                    {files.length > 0
                      ? `Select the playbook files to register (${importable.length} of ${files.length} not yet registered)`
                      : ''}
                  </FieldHint>
                </div>}
              </>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { handleOpenChange(false); }}>Done</GradientButton>
          ) : (
            <>
              <Button variant="outline" onClick={() => { handleOpenChange(false); }}>Cancel</Button>
              <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleImport(); }} disabled={importing || !defaultProject.isSuccess || !browser.branch || chosenPaths.length === 0}>
                {importing && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Import {chosenPaths.length > 0 ? `${chosenPaths.length} playbook${chosenPaths.length === 1 ? '' : 's'}` : 'playbooks'}
              </GradientButton>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
