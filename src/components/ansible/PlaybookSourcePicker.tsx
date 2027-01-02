// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { vcsCanBrowse } from '@/lib/vcs';
import { type AnsiblePlaybook } from '@/api/ansible';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { VcsRepoBranchPicker } from '@/components/vcs/VcsRepoBranchPicker';
import { registeredPlaybookLabel, type PlaybookSelection } from './playbook-selection';
import { useVcsRepoBrowser } from './useVcsRepoBrowser';

interface PlaybookSourcePickerProps {
  organizationName: string;
  projectId?: string | null;
  /** Registered playbooks for the registered-mode dropdown. */
  playbooks: AnsiblePlaybook[];
  /**
   * For a form whose project is fixed: a repository file counts as registered only when its playbook
   * is one of `playbooks`. The file list names a playbook of any project of the organization, and
   * another project's cannot be used, so such a file is registered in the form's project instead.
   */
  offeredOnly?: boolean;
  value: PlaybookSelection;
  onChange: (selection: PlaybookSelection) => void;
  /** Set together with a disabled fieldset around the picker, while the form saves. */
  disabled?: boolean;
}

/**
 * Dual-mode playbook field for job template forms: pick a registered playbook
 * from the dropdown, or walk the platform's standard VCS connection →
 * repository → branch flow and pick a playbook file directly (it is registered
 * automatically when the form is saved).
 *
 * Browse-mode state initializes from `value` on mount and is not re-synced;
 * parents should remount the picker per dialog open (key it on the dialog-open
 * flag) so a stale browse tree never survives a cancel.
 */
export function PlaybookSourcePicker({ organizationName, projectId, playbooks, offeredOnly, value, onChange, disabled }: PlaybookSourcePickerProps) {
  const [mode, setMode] = useState<'registered' | 'browse'>(value?.kind === 'file' ? 'browse' : 'registered');
  // The last file picked in browse mode, kept for display even when the pick
  // resolved to an already-registered playbook (a registered selection).
  const [pickedPath, setPickedPath] = useState(value?.kind === 'file' ? value.path : '');
  const [fileSelectOpen, setFileSelectOpen] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const fileSearchInputRef = useRef<HTMLInputElement>(null);

  const browser = useVcsRepoBrowser(
    organizationName,
    mode === 'browse',
    value?.kind === 'file'
      ? { connectionId: value.connectionId, repository: value.repository, branch: value.branch }
      : undefined,
    projectId ?? 'none',
  );

  const manualFile = !!browser.filesError || !vcsCanBrowse(browser.connection, 'file-browsing');
  const picker = manualFile ? {
    ...browser,
    selectConnection: (id: string) => { browser.selectConnection(id); onChange(null); },
    selectRepository: (path: string) => { browser.selectRepository(path); onChange(null); },
    selectBranch: (branch: string) => { browser.selectBranch(branch); onChange(null); },
  } : browser;

  // A selected playbook the form does not offer shows the prompt to pick one, not an empty field.
  const registeredValue = value?.kind === 'registered' && (!offeredOnly || playbooks.some((pb) => pb.id === value.playbookId))
    ? value.playbookId
    : '';
  // A registered file names its playbook by id only; the name comes from the
  // registered playbooks this field already lists, when it is among them.
  const registeredLabel = (playbookId?: string) => registeredPlaybookLabel(playbooks, playbookId);
  const registeredId = (file?: { registered: boolean; playbook_id?: string }) =>
    file?.registered && (!offeredOnly || playbooks.some((pb) => pb.id === file.playbook_id)) ? file.playbook_id : undefined;
  const pickedEntry = browser.files.find((f) => f.path === pickedPath);
  const filteredFiles = browser.files.filter((f) =>
    f.path.toLowerCase().includes(fileSearch.toLowerCase())
  );

  const handleFilePick = (path: string) => {
    setPickedPath(path);
    const playbookId = manualFile ? undefined : registeredId(browser.files.find((f) => f.path === path));
    if (playbookId) {
      // Already registered: behave exactly like picking it from the dropdown.
      onChange({ kind: 'registered', playbookId });
    } else {
      onChange({
        kind: 'file',
        connectionId: browser.connectionId,
        repository: browser.repository,
        ...(browser.repositoryId && { repositoryId: browser.repositoryId }),
        branch: browser.branch,
        path,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div role="group" aria-labelledby="playbook-source-label" className="space-y-2">
        <div className="flex items-center justify-between">
          <Label id="playbook-source-label">Playbook *</Label>
          <SegmentedControl
            aria-label="Playbook source"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: 'registered', label: 'Registered' },
              { value: 'browse', label: 'From repository' },
            ]}
          />
        </div>

        {mode === 'registered' && (
          <Select
            value={registeredValue}
            onValueChange={(v) => { setPickedPath(''); onChange({ kind: 'registered', playbookId: v }); }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select a playbook" />
            </SelectTrigger>
            <SelectContent emptyMessage="No playbooks available">
              {playbooks.map((pb) => (
                <SelectItem key={pb.id} value={pb.id}>{pb.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {mode === 'browse' && (
        <>
          <VcsRepoBranchPicker organizationName={organizationName} browser={picker} disabled={disabled} />

          {/* Playbook file - same searchable select as the playbook create dialog */}
          {browser.connectionId && browser.repository && browser.branch && (
            <div className="space-y-2">
              <Label htmlFor="playbooksourcepicker-playbook-file">Playbook File *</Label>
              {browser.filesError && <p role="alert" className="text-sm text-destructive">{browser.filesError.message}</p>}
              {manualFile ? (
                <Input id="playbooksourcepicker-playbook-file" placeholder="playbooks/site.yml" disabled={disabled}
                  value={value?.kind === 'file' && value.connectionId === browser.connectionId &&
                    value.repository === browser.repository && value.branch === browser.branch ? value.path : ''}
                  onChange={event => { if (event.target.value) handleFilePick(event.target.value); else onChange(null); }} />
              ) : browser.loadingFiles ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading playbook files...
                </div>
              ) : (
                <Select
                  value={pickedPath}
                  onValueChange={handleFilePick}
                  open={fileSelectOpen}
                  onOpenChange={(open) => {
                    setFileSelectOpen(open);
                    if (open) {
                      setTimeout(() => { fileSearchInputRef.current?.focus(); }, 100);
                    }
                  }}
                >
                  <SelectTrigger id="playbooksourcepicker-playbook-file">
                    <SelectValue placeholder="Select a playbook file" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[min(300px,var(--radix-select-content-available-height,300px))]">
                    <div className="p-2 border-b sticky top-0 bg-background z-10">
                      <Input
                        ref={fileSearchInputRef}
                        placeholder="Search playbook files..."
                        aria-label="Search playbook files"
                        value={fileSearch}
                        onChange={(e) => {
                          setFileSearch(e.target.value);
                          e.stopPropagation();
                        }}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        size="sm"
                        autoFocus
                      />
                    </div>
                    <div className="max-h-[250px] overflow-y-auto">
                      {filteredFiles.map((f) => (
                        <SelectItem key={f.path} value={f.path}>
                          <span className="flex items-center gap-2">
                            {f.path}
                            {registeredId(f) && (
                              <Badge variant="outline" className="text-xs">
                                {registeredLabel(f.playbook_id)}
                              </Badge>
                            )}
                          </span>
                        </SelectItem>
                      ))}
                      {filteredFiles.length === 0 && (
                        <div className="px-2 py-6 text-center text-sm text-muted-foreground">
                          No playbook files found
                        </div>
                      )}
                    </div>
                  </SelectContent>
                </Select>
              )}
              {value?.kind === 'file' && (
                <div className="text-xs text-muted-foreground">
                  <Badge variant="outline" className="mr-1">new</Badge>
                  “{value.path}” will be registered as a playbook when you save.
                </div>
              )}
              {value?.kind === 'registered' && registeredId(pickedEntry) && (
                <div className="text-xs text-muted-foreground">
                  <Badge variant="outline" className="mr-1">existing</Badge>
                  “{pickedPath}” is {registeredLabel(registeredId(pickedEntry))} - the existing playbook will be used.
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
