// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { agentPoolsApi, projectsApi, organizationsApi, platformSettingsApi, type ProviderLockMode, type Project } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { ReadError } from '@/components/layout/ReadError';
import { ProviderLockSelect, IdentityBindingSelect, RunImageSelect } from '@/components/settings/RunPlacementFields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useTofuVersionCatalogue } from '@/hooks/useTofuVersionCatalogue';
import { attributeRefusal } from '@/lib/attributeRefusal';
import { TIMEOUT_HINT, minutesText, parseTimeoutMinutes } from '@/lib/runTimeout';
import { cn } from '@/lib/utils';
import { FieldHint, FieldError } from '@/components/ui/field';

/** The execution mode select value that means "inherit the organization's defaults". */
const INHERIT_MODE = '__inherit__';

/** The OpenTofu version select value that means "inherit the organization's". */
const INHERIT_VERSION = '__inherit__';

/** The project attribute of the collections its jobs take from the job image. */
const IMAGE_COLLECTIONS = 'ansible-image-collections';

interface EditProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgName: string;
  project: Project;
  onUpdated: (project: Project) => void;
}

/**
 * EditProjectDialog edits a project's own settings (#933, D0, D15): its name and description, the
 * default execution mode and pool its workspaces inherit (tfe_project_settings), and its level of
 * the level rule - the OpenTofu version, run images, identity binding and run timeout its workspaces, job templates
 * and inventory sources inherit when they set none.
 */
export function EditProjectDialog({ open, onOpenChange, orgName, project, onUpdated }: EditProjectDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <PageDialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit project</DialogTitle>
          <DialogDescription>
            Workspaces, job templates and inventory sources in this project inherit these when they set none.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted fresh on each open, so the form starts from the saved project. */}
        {open && <EditProjectForm orgName={orgName} project={project} onOpenChange={onOpenChange} onUpdated={onUpdated} />}
      </PageDialogContent>
    </Dialog>
  );
}

function EditProjectForm({ orgName, project, onOpenChange, onUpdated }: Omit<EditProjectDialogProps, 'open'>) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [mode, setMode] = useState(project.settings_overwritten ? (project.default_execution_mode ?? 'remote') : INHERIT_MODE);
  const [poolId, setPoolId] = useState(project.default_agent_pool_id ?? '');
  const [providerLock, setProviderLock] = useState<ProviderLockMode>(project.provider_lock_mode ?? 'inherit');
  const { data: platform } = useQuery({ queryKey: ['platformSettings'], queryFn: () => platformSettingsApi.get() });
  const defaultMode = platform?.deployment?.provider_lock_mode_default;
  const { data: organization } = useQuery({
    queryKey: ['organization', orgName],
    queryFn: () => organizationsApi.get(orgName),
    enabled: !!defaultMode,
  });
  const orgMode = organization?.provider_lock_mode;
  const effective = orgMode === 'readonly' ? { value: orgMode, level: 'organization' as const }
    : project.provider_lock_mode === 'readonly' ? { value: 'readonly', level: 'project' as const }
    : orgMode === 'update' ? { value: orgMode, level: 'organization' as const }
    : defaultMode && organization ? { value: defaultMode, level: 'deployment' as const } : undefined;
  const storedVersion = project.tofu_version ?? '';
  const [tofuVersion, setTofuVersion] = useState(storedVersion);
  const catalogue = useTofuVersionCatalogue();
  const { versions } = catalogue;
  // A stored version that was disabled or deprecated since stays selectable.
  const versionOptions = storedVersion && !versions.includes(storedVersion) ? [storedVersion, ...versions] : versions;
  const [timeoutMinutes, setTimeoutMinutes] = useState(minutesText(project.run_timeout));
  const [tofuImage, setTofuImage] = useState(project.tofu_run_image_id ?? '');
  const [ansibleImage, setAnsibleImage] = useState(project.ansible_run_image_id ?? '');
  const [bindingId, setBindingId] = useState(project.identity_binding_id ?? '');
  // An API without the setting leaves it out of the project, and the field with it (#1600, D4).
  const [imageCollections, setImageCollections] = useState(project.ansible_image_collections?.join('\n'));

  const timeout = parseTimeoutMinutes(timeoutMinutes);
  const timeoutChanged = timeout.seconds !== parseTimeoutMinutes(minutesText(project.run_timeout)).seconds;

  const { data: pools = [] } = useQuery({
    queryKey: ['agentPools', orgName],
    queryFn: async () => (await agentPoolsApi.list(orgName)).data ?? [],
    enabled: !!orgName,
  });

  const save = useMutation({
    mutationFn: () => {
      return projectsApi.update(project.id, {
        name: name.trim(),
        description: description.trim(),
        ...(mode === INHERIT_MODE
          ? { settings_overwritten: false }
          : { default_execution_mode: mode, default_agent_pool_id: mode === 'agent' ? poolId : '' }),
        // Only a changed timeout is sent: one stored above a maximum that was lowered since would be
        // refused, and with it whatever else is saved.
        ...(defaultMode && providerLock !== (project.provider_lock_mode ?? 'inherit') && { provider_lock_mode: providerLock }),
        ...(timeoutChanged && { run_timeout: timeout.seconds ?? 0 }),
        ...(tofuVersion !== storedVersion && { tofu_version: tofuVersion }),
        tofu_run_image_id: tofuImage,
        ansible_run_image_id: ansibleImage,
        identity_binding_id: bindingId,
        ...(imageCollections !== undefined && {
          ansible_image_collections: imageCollections.split('\n').map(line => line.trim()).filter(line => line !== ''),
        }),
      });
    },
    onSuccess: (updated: Project) => {
      void queryClient.invalidateQueries({ queryKey: ['projects', orgName] });
      void queryClient.invalidateQueries({ queryKey: ['workspace-project', project.id] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] });
      void queryClient.invalidateQueries({ queryKey: ['effectiveSettings'] });
      void queryClient.invalidateQueries({ queryKey: ['ansibleLaunchPools'] });
      toast.success('Project updated');
      onUpdated(updated);
      onOpenChange(false);
    },
    onError: (e: unknown) => {
      if (attributeRefusal(e, 'run-timeout') || attributeRefusal(e, IMAGE_COLLECTIONS)) return; // shown at the field
      toast.error(e instanceof Error ? e.message : 'Failed to update the project');
    },
  });
  const imageCollectionsRefusal = attributeRefusal(save.error, IMAGE_COLLECTIONS);

  const timeoutError = timeout.error ?? attributeRefusal(save.error, 'run-timeout');
  const needsPool = mode === 'agent' && !poolId;
  const canSave = name.trim() !== '' && !needsPool && !timeout.error && !save.isPending;

  return (
    <form onSubmit={e => { e.preventDefault(); if (canSave) save.mutate(); }} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="project-name">Name</Label>
        <Input id="project-name" value={name} onChange={e => { setName(e.target.value); }} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="project-description">Description</Label>
        <Textarea id="project-description" value={description} onChange={e => { setDescription(e.target.value); }} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="project-execution-mode">Default execution mode</Label>
        <Select value={mode} onValueChange={v => { setMode(v); if (v !== 'agent') setPoolId(''); }}>
          <SelectTrigger id="project-execution-mode" aria-label="Default execution mode"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={INHERIT_MODE}>Inherit from the organization</SelectItem>
            <SelectItem value="remote">Remote</SelectItem>
            <SelectItem value="agent">Agent</SelectItem>
            <SelectItem value="local">Local</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {mode === 'agent' && (
        <div className="space-y-2">
          <Label htmlFor="project-agent-pool">Default agent pool</Label>
          <Select value={poolId} onValueChange={setPoolId}>
            <SelectTrigger id="project-agent-pool" aria-label="Default agent pool"><SelectValue placeholder="Select an agent pool..." /></SelectTrigger>
            <SelectContent emptyMessage="No agent pools yet">
              {pools.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {needsPool && <FieldError size="sm">Agent mode needs a pool.</FieldError>}
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="project-tofu-version">OpenTofu version</Label>
        <Select value={tofuVersion || INHERIT_VERSION} onValueChange={v => { setTofuVersion(v === INHERIT_VERSION ? '' : v); }}>
          <SelectTrigger id="project-tofu-version"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={INHERIT_VERSION}>Inherit from the organization</SelectItem>
            {versionOptions.map(version => <SelectItem key={version} value={version}>{version}</SelectItem>)}
          </SelectContent>
        </Select>
        {catalogue.isPending && <FieldHint size="sm">Reading the OpenTofu versions.</FieldHint>}
        {catalogue.failed && <ReadError message="The OpenTofu versions could not be read." retry={catalogue.retry} fetching={catalogue.isFetching} />}
      </div>
      <div className="space-y-2">
        <Label htmlFor="project-run-timeout">Run timeout (minutes)</Label>
        <Input
          id="project-run-timeout"
          aria-invalid={!!timeoutError}
          inputMode="decimal"
          value={timeoutMinutes}
          onChange={e => { setTimeoutMinutes(e.target.value); save.reset(); }}
          placeholder="Inherit from the organization"
        />
        <FieldHint size="sm">{TIMEOUT_HINT}</FieldHint>
        {timeoutError && <FieldError size="sm" data-testid="project-run-timeout-error">{timeoutError}</FieldError>}
      </div>
      {defaultMode && <ProviderLockSelect level="project" value={providerLock} onChange={setProviderLock} effective={effective} />}
      <RunImageSelect
        id="project-tofu-run-image"
        label="OpenTofu run image"
        orgName={orgName}
        kind="tofu"
        value={tofuImage}
        onChange={setTofuImage}
        inheritLabel="Inherit from the organization"
      />
      <RunImageSelect
        id="project-ansible-run-image"
        label="Ansible execution environment"
        orgName={orgName}
        kind="ansible"
        value={ansibleImage}
        onChange={setAnsibleImage}
        inheritLabel="Inherit from the organization"
      />
      {imageCollections !== undefined && (
        <div className="space-y-2">
          <Label htmlFor="project-image-collections">Collections from the job image</Label>
          <Textarea
            id="project-image-collections"
            value={imageCollections}
            onChange={e => {
              setImageCollections(e.target.value);
              if (imageCollectionsRefusal) save.reset();
            }}
            placeholder="azure.azcollection"
            mono
            aria-invalid={!!imageCollectionsRefusal}
            aria-describedby={cn('project-image-collections-help', imageCollectionsRefusal && 'project-image-collections-error')}
          />
          {imageCollectionsRefusal && <FieldError size="sm" id="project-image-collections-error">{imageCollectionsRefusal}</FieldError>}
          <div id="project-image-collections-help" className="space-y-1">
            <FieldHint size="sm">
              One name per line. Jobs use the job image's copy of these collections and skip the repository's requirement for them.
            </FieldHint>
            <FieldHint size="sm">
              A job fails before the play when its image does not contain a named collection, or when the repository has its own copy in a collections directory.
            </FieldHint>
          </div>
        </div>
      )}
      <IdentityBindingSelect
        id="project-identity-binding"
        orgName={orgName}
        value={bindingId}
        onChange={setBindingId}
        inheritLabel="Inherit from the organization"
      />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => { onOpenChange(false); }}>Cancel</Button>
        <GradientButton ramp="app" type="submit" className="w-auto px-4 py-2" disabled={!canSave}>
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          Save
        </GradientButton>
      </DialogFooter>
    </form>
  );
}
