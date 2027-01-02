// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ansibleAdHocApi, ansibleLaunchPoolsApi, type AnsibleCredential } from '@/api/ansible';
import { namedLaunchPoolChoices, projectDefaultPoolLabel, readLaunchPools } from '@/utils/ansible-jsonapi';
import { agentPoolsApi } from '@/api/client';
import { launchOptionLengthError } from '@/components/ansible/launch-prompts';
import { credentialsForProject, defaultProjectId } from '@/components/ansible/playbook-selection';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field, FieldHint } from '@/components/ui/field';
import { ForksInputField } from '@/components/ansible/ForksInputField';
import { parseForks } from '@/lib/ansibleForks';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Loader2, Terminal } from 'lucide-react';
import { toast } from '@/lib/toast';

const MODES_OFF = { check_mode: false, diff_mode: false };

interface RunCommandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inventoryId: string;
  orgName: string;
  /** The inventory's project; without one the command runs in the organization's default project. */
  projectId?: string;
  /** The organization's; the dialog offers those the command's project may use. */
  credentials: AnsibleCredential[];
  /** Prefill for the limit field (e.g. a selected host). */
  initialLimit?: string;
}

/**
 * AWX-style "Run Command": run one module from the org allowlist against the
 * inventory through the normal job pipeline. Navigates to the job detail page
 * on launch.
 */
export function RunCommandDialog({ open, onOpenChange, inventoryId, orgName, projectId, credentials, initialLimit }: RunCommandDialogProps) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    module: 'ping',
    module_args: '',
    limit: initialLimit || '',
    credential_id: '',
    agent_pool_id: '',
    verbosity: 0,
    forks: '',
    become_enabled: false,
    ...MODES_OFF,
  });

  // The dialog stays mounted. Restore the target and turn off check and diff mode for the next command.
  const setOpen = (next: boolean) => {
    if (!next) setForm((current) => ({ ...current, limit: initialLimit || '', ...MODES_OFF }));
    onOpenChange(next);
  };

  const { data: allowlist } = useQuery({
    queryKey: ['adhocModules', orgName],
    queryFn: async () => {
      const res = await ansibleAdHocApi.listModules(orgName);
      return res.data.attributes;
    },
    enabled: !!orgName && open,
  });
  const modules = allowlist?.modules ?? [];
  // An API without check and diff mode for Run Command does not report them; no switch is shown (#1400).
  const modeSwitches = [
    {
      key: 'check_mode' as const,
      id: 'adhoc-check-mode',
      supported: allowlist?.['supports-check-mode'] === true,
      label: 'Check mode (dry run)',
      hint: "Runs the module in Ansible's check mode: it reports what it would change. command and shell are skipped unless they have creates or removes. A module that does not support check mode may be skipped, and one that ignores it can change the hosts.",
    },
    {
      key: 'diff_mode' as const,
      id: 'adhoc-diff-mode',
      supported: allowlist?.['supports-diff-mode'] === true,
      label: 'Show differences',
      hint: 'Shows the changes to files and templates the module makes, or would make in check mode. They show file contents to everyone who can read the job.',
    },
  ].filter((mode) => mode.supported);

  // The API settles the default project at launch, so it is looked up again each time the dialog
  // opens. Until it is known, only the organization-wide credentials are offered.
  const { data: defaultProject, isFetching: lookingUp, isError: lookupFailed, refetch: lookUpAgain } = useQuery({
    queryKey: ['runCommandDefaultProject', orgName],
    queryFn: () => defaultProjectId(orgName),
    enabled: !!orgName && open && !projectId,
    staleTime: 0,
  });
  const commandProject = projectId ?? (lookingUp || lookupFailed ? null : defaultProject ?? null);
  const machineCredentials = credentialsForProject(credentials, commandProject)
    .filter((c) => c.type === 'ssh' || c.type === 'machine-ssh');
  const credentialId = machineCredentials.some((c) => c.id === form.credential_id) ? form.credential_id : '';

  // The pools a Run Command on this inventory may use (#1376), readable without pool management.
  // Null is an API without the read, which keeps the earlier choices: Hosted capacity and the
  // organization's agent pools.
  const {
    data: launchPools, error: launchPoolsError, isError: launchPoolsFailed,
    isFetching: launchPoolsFetching, refetch: refetchLaunchPools,
  } = useQuery({
    queryKey: ['ansibleLaunchPools', 'inventory', inventoryId],
    queryFn: () => readLaunchPools(() => ansibleLaunchPoolsApi.forInventory(inventoryId)),
    enabled: !!inventoryId && open,
  });
  const launchPoolsRead = launchPools !== undefined;

  const { data: agentPools = [] } = useQuery({
    queryKey: ['agentPools', orgName],
    queryFn: async () => {
      const res = await agentPoolsApi.list(orgName);
      return res.data || [];
    },
    enabled: !!orgName && open && launchPools === null,
  });

  const limitError = launchOptionLengthError('Limit', form.limit);

  const handleRun = async () => {
    if (!launchPoolsRead || limitError) return;
    if (!form.module) {
      toast.error('Pick a module');
      return;
    }
    const parsedForks = parseForks(form.forks);
    if (parsedForks.error) {
      toast.error(parsedForks.error);
      return;
    }
    setBusy(true);
    try {
      const res = await ansibleAdHocApi.runCommand(inventoryId, {
        module: form.module,
        module_args: form.module_args,
        limit: form.limit,
        project_id: projectId,
        credential_id: credentialId || undefined,
        agent_pool_id: form.agent_pool_id || undefined,
        verbosity: form.verbosity,
        forks: parsedForks.forks,
        become_enabled: form.become_enabled,
        ...Object.fromEntries(modeSwitches.filter((mode) => form[mode.key]).map((mode) => [mode.key, true])),
      });
      toast.success('Ad hoc command launched');
      setOpen(false);
      void navigate(`/app/${orgName}/ansible/jobs/${res.data.id}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to launch command');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Terminal className="h-5 w-5" />
            Run Command
          </DialogTitle>
          <DialogDescription>
            Run a single Ansible module against this inventory. Results show up as a normal job.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="adhoc-module">Module *</Label>
              <Select value={form.module} onValueChange={(v) => { setForm({ ...form, module: v }); }}>
                <SelectTrigger id="adhoc-module">
                  <SelectValue placeholder="Pick a module" />
                </SelectTrigger>
                <SelectContent>
                  {modules.map((m) => (
                    <SelectItem key={m} value={m}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field label="Limit" error={limitError}>
              <Input
                id="adhoc-limit"
                placeholder="all"
                value={form.limit}
                onChange={(e) => { setForm({ ...form, limit: e.target.value }); }}
              />
            </Field>
          </div>
          <Field label="Arguments" hint="Free-form for command/shell; key=value pairs for other modules." hintSize="sm">
            <Input
              id="adhoc-args"
              placeholder={form.module === 'shell' || form.module === 'command' ? 'uptime' : 'key=value key2=value2'}
              value={form.module_args}
              onChange={(e) => { setForm({ ...form, module_args: e.target.value }); }}
            />
          </Field>
          <div className="space-y-2">
            <Label htmlFor="adhoc-credential">Machine credential</Label>
            <Select value={credentialId || 'none'} onValueChange={(v) => { setForm({ ...form, credential_id: v === 'none' ? '' : v }); }}>
              <SelectTrigger id="adhoc-credential">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {machineCredentials.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {lookupFailed && !lookingUp && (
              <div role="alert" className="flex items-center justify-between gap-4 text-sm text-destructive">
                <span>The default project&apos;s credentials could not be loaded.</span>
                <Button variant="outline" size="sm" onClick={() => { void lookUpAgain(); }}>
                  Try again
                </Button>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="adhoc-pool">Runs on</Label>
            {!launchPoolsRead ? (
              launchPoolsFailed && !launchPoolsFetching ? (
                <div role="alert" className="flex items-center justify-between gap-4 text-sm text-destructive">
                  <span>{launchPoolsError?.message || 'The launch pools could not be loaded.'}</span>
                  <Button variant="outline" size="sm" onClick={() => { void refetchLaunchPools(); }}>Try again</Button>
                </div>
              ) : (
                <p role="status" className="text-sm text-muted-foreground">Loading launch pools</p>
              )
            ) : launchPools ? (
              <Select value={form.agent_pool_id || 'default'} onValueChange={(v) => { setForm({ ...form, agent_pool_id: v === 'default' ? '' : v }); }}>
                <SelectTrigger id="adhoc-pool">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{projectDefaultPoolLabel(launchPools)}</SelectItem>
                  {namedLaunchPoolChoices(launchPools).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Select value={form.agent_pool_id || 'hosted'} onValueChange={(v) => { setForm({ ...form, agent_pool_id: v === 'hosted' ? '' : v }); }}>
                <SelectTrigger id="adhoc-pool">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hosted">Hosted capacity</SelectItem>
                  {agentPools.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name} (agent pool)</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="adhoc-verbosity">Verbosity</Label>
              <Select value={String(form.verbosity)} onValueChange={(v) => { setForm({ ...form, verbosity: Number(v) }); }}>
                <SelectTrigger id="adhoc-verbosity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[0, 1, 2, 3, 4, 5].map((v) => (
                    <SelectItem key={v} value={String(v)}>{v === 0 ? '0 (normal)' : `${v} (-${'v'.repeat(Math.min(v, 4))})`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ForksInputField
              id="adhoc-forks"
              value={form.forks}
              onChange={(value) => { setForm({ ...form, forks: value }); }}
            />
          </div>
          <div className="flex items-center justify-between rounded-md border px-3 py-2">
            <Label variant="choice" htmlFor="adhoc-become">Privilege escalation (become)</Label>
            <Switch
              id="adhoc-become"
              checked={form.become_enabled}
              onCheckedChange={(v) => { setForm({ ...form, become_enabled: v }); }}
            />
          </div>
          {modeSwitches.map((mode) => (
            <div key={mode.key} className="flex items-center justify-between gap-4 rounded-md border px-3 py-2">
              <div className="space-y-1">
                <Label variant="choice" htmlFor={mode.id}>{mode.label}</Label>
                <FieldHint size="sm" id={`${mode.id}-hint`}>{mode.hint}</FieldHint>
              </div>
              <Switch
                id={mode.id}
                aria-describedby={`${mode.id}-hint`}
                checked={form[mode.key]}
                onCheckedChange={(v) => { setForm({ ...form, [mode.key]: v }); }}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => { setOpen(false); }}>Cancel</Button>
          <GradientButton ramp="app" className="w-auto" disabled={busy || lookingUp || !form.module || !launchPoolsRead || !!limitError} onClick={() => { void handleRun(); }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Terminal className="h-4 w-4 mr-2" />}
            Run
          </GradientButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
