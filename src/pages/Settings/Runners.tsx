// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Server, Trash2, Loader2, Settings2, Copy, Check, Terminal, Tag, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { ReadError } from '@/components/layout/ReadError';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  deleteTreatingNotFoundAsDone,
  editedLabels,
  headerState,
  normalizeLabel,
  runBulk,
  toggleAll,
  toggleOne,
  visibleSelection,
  withLabel,
  withoutLabel,
  type BulkResult,
} from './runnerSelection';
import {
  runnersApi,
  agentPoolsApi,
  type Runner,
} from '@/api/client';
import { toast } from '@/lib/toast';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { config } from '@/config';
import { containerLauncherCommand, inProcessLauncherCommand, launcherServer } from '@/lib/runnerCommand';
import { engineLabel } from '@/lib/launcherEngines';
import { dangerGhostIcon, dangerOutline } from '@/lib/surfaces';
import { Surface } from '@/components/ui/surface';
import { FieldHint } from '@/components/ui/field';
import { countNoun } from '@/pages/Ansible/run-viewer/status';

/** The commands the Add a launcher dialog offers: the container driver, or in-process per engine. */
type LauncherCommandKind = 'container' | 'tofu' | 'ansible';

const COMMAND_LABELS: Record<LauncherCommandKind, string> = {
  container: 'container launcher command',
  tofu: 'OpenTofu in-process launcher command',
  ansible: 'Ansible in-process launcher command',
};

// A list with a launcher that is online, or with none yet, is read again sooner.
function refreshInterval(runners: Runner[] = []) {
  const active = runners.some((r) => r.status === 'online' || r.status === 'busy');
  return active || runners.length === 0 ? 10_000 : 30_000;
}

export default function Runners() {
  const { orgName } = useParams<{ orgName: string }>();
  const [addOpen, setAddOpen] = useState(false);
  const [editRunner, setEditRunner] = useState<Runner | null>(null);
  const [deleteRunner, setDeleteRunner] = useState<Runner | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedPool, setSelectedPool] = useState<string>('');
  const [copiedCmd, setCopiedCmd] = useState<LauncherCommandKind | null>(null);

  const { data: runnersData, isLoading: loading, isError: loadFailed, isFetching, refetch: refetchList } = useQuery({
    queryKey: ['runners', orgName],
    queryFn: async () => (await runnersApi.list(orgName!)).data || [],
    enabled: !!orgName,
    refetchInterval: (query) => refreshInterval(query.state.data),
  });
  const runners = useMemo(() => runnersData ?? [], [runnersData]);

  // The counts and the pools have their own reads, so the list waits for neither.
  const { data: stats } = useQuery({
    queryKey: ['runners', orgName, 'stats'],
    queryFn: () => runnersApi.getStats(orgName!),
    enabled: !!orgName,
    refetchInterval: refreshInterval(runnersData),
  });
  const { data: pools, isError: poolsFailed } = useQuery({
    queryKey: ['runners', orgName, 'pools'],
    queryFn: async () => (await agentPoolsApi.list(orgName!)).data || [],
    enabled: !!orgName,
  });
  const queryClient = useQueryClient();
  const refetchRunners = () => queryClient.invalidateQueries({ queryKey: ['runners', orgName] });

  // Bulk selection. The list polls, so the selection is intersected with the runners currently
  // shown: a runner deleted elsewhere drops out of the selection instead of being acted on.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkAction, setBulkAction] = useState<'delete' | 'add-label' | 'remove-label' | null>(null);
  const [bulkLabel, setBulkLabel] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const runnerIds = useMemo(() => runners.map((r) => r.id), [runners]);
  const selectedRunners = useMemo(() => {
    const ids = new Set(visibleSelection(selected, runnerIds));
    return runners.filter((r) => ids.has(r.id));
  }, [selected, runnerIds, runners]);
  const selectAllState = headerState(selected, runnerIds);
  const selectedLabels = useMemo(
    () => [...new Set(selectedRunners.flatMap((r) => r.labels))].sort(),
    [selectedRunners],
  );

  const openBulk = (action: 'delete' | 'add-label' | 'remove-label') => {
    setBulkLabel('');
    setBulkAction(action);
  };

  // reportBulk toasts the outcome. After a partial failure only the failed launchers stay selected,
  // so a retry targets exactly what did not go through.
  const reportBulk = (result: BulkResult, verb: string) => {
    const n = result.succeeded.length;
    if (n > 0) toast.success(`${verb} ${n} launcher${n === 1 ? '' : 's'}`);
    if (result.failed.length > 0) {
      toast.error(`${result.failed.length} launcher${result.failed.length === 1 ? '' : 's'} failed: ${result.failed[0].error}`);
      setSelected(new Set(result.failed.map((f) => f.id)));
    }
  };

  const handleBulkDelete = async () => {
    setBulkBusy(true);
    try {
      const result = await runBulk(selectedRunners.map((r) => r.id), (id) =>
        deleteTreatingNotFoundAsDone(() => runnersApi.delete(id)),
      );
      reportBulk(result, 'Deleted');
      if (result.failed.length === 0) setSelected(new Set());
      setBulkAction(null);
      void refetchRunners();
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkLabel = async () => {
    const label = normalizeLabel(bulkLabel);
    if (!label) return;
    const adding = bulkAction === 'add-label';
    setBulkBusy(true);
    try {
      const unchanged = new Set<string>();
      const result = await runBulk(selectedRunners.map((r) => r.id), async (id) => {
        // A save replaces the whole set, so it starts from the labels the launcher has now. Only a
        // launcher whose set changes is patched.
        const current = (await runnersApi.get(id)).labels ?? [];
        if (current.includes(label) === adding) {
          unchanged.add(id);
          return;
        }
        await runnersApi.update(id, { labels: adding ? withLabel(current, label) : withoutLabel(current, label) });
      });
      if (unchanged.size === selectedRunners.length) {
        toast.success(adding ? `Every selected launcher already has "${label}"` : `No selected launcher has "${label}"`);
      }
      result.succeeded = result.succeeded.filter((id) => !unchanged.has(id));
      reportBulk(result, adding ? `Added "${label}" to` : `Removed "${label}" from`);
      setBulkAction(null);
      void refetchRunners();
    } finally {
      setBulkBusy(false);
    }
  };

  const [editForm, setEditForm] = useState<{
    description: string;
    labels: string[];
  }>({ description: '', labels: [] });
  const [newLabel, setNewLabel] = useState('');

  const openEdit = (runner: Runner) => {
    setEditRunner(runner);
    setEditForm({
      description: runner.description,
      labels: runner.labels || [],
    });
    setNewLabel('');
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRunner) return;
    const changes: Parameters<typeof runnersApi.update>[1] = {};
    if (editForm.description !== editRunner.description) changes.description = editForm.description;
    const originalLabels = editRunner.labels ?? [];
    if (editForm.labels.length !== originalLabels.length || editForm.labels.some((label, index) => label !== originalLabels[index])) {
      changes.labels = editForm.labels;
    }
    if (Object.keys(changes).length === 0) {
      setEditRunner(null);
      return;
    }
    setSaving(true);
    try {
      if (changes.labels) changes.labels = editedLabels((await runnersApi.get(editRunner.id)).labels ?? [], originalLabels, changes.labels);
      await runnersApi.update(editRunner.id, changes);
      toast.success('Launcher updated');
      setEditRunner(null);
      void refetchRunners();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update launcher');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteRunner) return;
    setDeleting(true);
    try {
      await deleteTreatingNotFoundAsDone(() => runnersApi.delete(deleteRunner.id));
      toast.success('Launcher deleted');
      setDeleteRunner(null);
      void refetchRunners();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete launcher');
    } finally {
      setDeleting(false);
    }
  };

  const addLabel = () => {
    if (!newLabel.trim()) return;
    const label = newLabel.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!editForm.labels.includes(label)) {
      setEditForm((prev) => ({ ...prev, labels: [...prev.labels, label] }));
    }
    setNewLabel('');
  };

  const removeLabel = (label: string) => {
    setEditForm((prev) => ({ ...prev, labels: prev.labels.filter((l) => l !== label) }));
  };

  // Launchers register with the API's own address, which is not the app's origin when the API is
  // served on a host of its own (tunnel mode).
  const server = launcherServer(config.apiUrl, window.location.origin);
  const commandFor = (kind: LauncherCommandKind) =>
    kind === 'container'
      ? containerLauncherCommand({ poolId: selectedPool, server })
      : inProcessLauncherCommand({ engine: kind, poolId: selectedPool, server });

  const copyCommand = async (kind: LauncherCommandKind) => {
    setCopiedCmd(null);
    try {
      await navigator.clipboard.writeText(commandFor(kind));
      setCopiedCmd(kind);
      const label = COMMAND_LABELS[kind];
      toast.success(`${label.charAt(0).toUpperCase()}${label.slice(1)} copied`);
      setTimeout(() => setCopiedCmd(null), 2000);
    } catch {
      toast.error('Copying launcher command failed');
    }
  };

  const commandBlock = (kind: LauncherCommandKind, title: string) => (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm font-medium">{title}</span>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          aria-label={`Copy ${COMMAND_LABELS[kind]}`}
          onClick={() => { void copyCommand(kind); }}
          disabled={!selectedPool}
        >
          {copiedCmd === kind ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
      <pre data-testid={`launcher-command-${kind}`} className="bg-muted p-3 rounded-lg text-xs overflow-x-auto">{commandFor(kind)}</pre>
    </div>
  );

  const formatTimeAgo = (dateStr: string | null) => {
    if (!dateStr) return 'Never';
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return date.toLocaleDateString();
  };

  const getStatusColor = (status: Runner['status']) => {
    switch (status) {
      case 'online':
        return 'bg-green-500';
      case 'busy':
        return 'bg-yellow-500';
      case 'offline':
        return 'bg-gray-400';
      case 'error':
        return 'bg-red-500';
      default:
        return 'bg-gray-400';
    }
  };

  const getStatusBadgeClass = (status: Runner['status']) => {
    switch (status) {
      case 'online':
        return 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20';
      case 'busy':
        return 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20';
      case 'offline':
        return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
      case 'error':
        return 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20';
      default:
        return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
    }
  };

  const getRunnerTypeBadgeClass = (type: Runner['runner_type']) => {
    switch (type) {
      case 'tofu':
        return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
      case 'ansible':
        return 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20';
      case 'combined':
        return 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20';
      default:
        return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
    }
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const addRunnerAction = (
    <GradientButton ramp="app" onClick={() => setAddOpen(true)} className="w-auto px-4 py-2">
      <Terminal className="h-4 w-4 mr-2" />
      Add a launcher
    </GradientButton>
  );
  const listState = loading ? 'loading' : loadFailed ? 'error' : runners.length === 0 ? 'empty' : 'ready';

  return (
    <Page ramp="runners" className="space-y-8">
      <PageHeader
        icon={Server}
        title="Launchers"
        subtitle="Manage the launchers that start your agent pools' OpenTofu runs and Ansible jobs"
        backTo={{ to: orgName ? `/app/${orgName}/settings` : '/settings', label: 'Back to Settings' }}
        stats={
          stats && (
            <>
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground">{stats.total}</span> total
              </span>
              <span className="text-muted-foreground">
                <span className="font-medium text-green-600 dark:text-green-400">{stats.online}</span> online
              </span>
              <span className="text-muted-foreground">
                <span className="font-medium text-gray-500">{stats.offline}</span> offline
              </span>
            </>
          )
        }
        action={addRunnerAction}
        listState={listState}
      />

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-4">
          {runners.length === 0 && loadFailed ? (
            <ReadError message="The launchers could not be loaded." retry={() => { void refetchList(); }} fetching={isFetching} />
          ) : runners.length === 0 ? (
            <PageEmptyState
              icon={Server}
              title="No launchers registered yet"
              description="Start a launcher on your own infrastructure to run an agent pool's jobs."
              action={addRunnerAction}
            />
          ) : (
            <>
            {/* Bulk selection bar */}
            <Surface
              variant="glass"
              className="px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3"
              role="toolbar"
              aria-label="Bulk launcher actions"
            >
              <label className="flex items-center gap-3 min-h-[44px] cursor-pointer text-sm">
                <Checkbox
                  checked={selectAllState === 'all' ? true : selectAllState === 'some' ? 'indeterminate' : false}
                  onCheckedChange={() => { setSelected((prev) => toggleAll(prev, runnerIds)); }}
                  aria-label="Select all launchers"
                />
                <span className="text-muted-foreground">
                  {selectedRunners.length > 0
                    ? <><span className="font-medium text-foreground">{selectedRunners.length}</span> of {runners.length} selected</>
                    : 'Select all'}
                </span>
              </label>
              {selectedRunners.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <Button variant="outline" size="sm" onClick={() => { openBulk('add-label'); }}>
                    <Tag className="h-4 w-4 mr-1" />
                    Add label
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => { openBulk('remove-label'); }} disabled={selectedLabels.length === 0}>
                    <X className="h-4 w-4 mr-1" />
                    Remove label
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(dangerOutline)}
                    onClick={() => { openBulk('delete'); }}
                  >
                    <Trash2 className="h-4 w-4 mr-1" />
                    Delete
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setSelected(new Set()); }}>
                    Clear
                  </Button>
                </div>
              )}
            </Surface>
            {runners.map((runner) => (
              <Surface key={runner.id} variant="glass" interactive="transition" highlight={selected.has(runner.id) ? 'purple' : undefined} className="p-6">
                <div className="flex items-start justify-between gap-4 max-sm:flex-wrap">
                  <Checkbox
                    className="mt-1.5"
                    checked={selected.has(runner.id)}
                    onCheckedChange={() => { setSelected((prev) => toggleOne(prev, runner.id)); }}
                    aria-label={`Select launcher ${runner.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <div className={cn('w-3 h-3 rounded-full', getStatusColor(runner.status))} />
                      <Link 
                        to={`/app/${orgName}/settings/runners/${runner.id}`}
                        className="text-lg font-semibold hover:text-primary hover:underline transition-colors max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
                      >
                        {runner.name}
                      </Link>
                    </div>
                    <div className="flex flex-wrap gap-2 mb-2">
                      <Badge variant="outline" className={getStatusBadgeClass(runner.status)}>
                        {runner.status}
                      </Badge>
                      <Badge variant="outline" className={getRunnerTypeBadgeClass(runner.runner_type)}>
                        {engineLabel(runner.runner_type)}
                      </Badge>
                      {runner.agent_pool_name && (
                        <Badge variant="outline" className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20">
                          {runner.agent_pool_name}
                        </Badge>
                      )}
                      {runner.labels.map((label) => (
                        <Badge key={label} variant="outline" className="bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20">
                          {label}
                        </Badge>
                      ))}
                    </div>
                    <div className="text-sm text-muted-foreground space-y-1">
                      <p>
                        {runner.hostname && <span className="wrap-anywhere">{runner.hostname}</span>}
                        {runner.ip_address && <span className="ml-2">({runner.ip_address})</span>}
                      </p>
                      <p>
                        {runner.os_type && runner.os_version && (
                          <span>{runner.os_type} {runner.os_version}</span>
                        )}
                        {runner.tofu_version && (
                          <span className="ml-3">OpenTofu {runner.tofu_version}</span>
                        )}
                        {runner.ansible_version && (
                          <span className="ml-3">Ansible {runner.ansible_version}</span>
                        )}
                      </p>
                      <p>
                        Last heartbeat: {formatTimeAgo(runner.last_heartbeat_at)}
                        {runner.status !== 'offline' && (
                          <span className="ml-3">
                            {runner.current_jobs}/{runner.max_concurrent_jobs} {countNoun(runner.max_concurrent_jobs, 'job')}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2 max-sm:w-full max-sm:justify-end">
                    <Button variant="outline" size="sm" onClick={() => openEdit(runner)}>
                      <Settings2 className="h-4 w-4 mr-1" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(dangerGhostIcon, 'h-9 w-9')}
                      onClick={() => setDeleteRunner(runner)}
                      aria-label={`Delete launcher ${runner.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </Surface>
            ))}
            </>
          )}
        </div>
      )}

      {/* Add a launcher dialog: taller than a laptop screen with its three commands, so it scrolls. */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <PageDialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add a launcher</DialogTitle>
            <DialogDescription>
              A launcher registers with an agent pool and starts that pool&apos;s jobs. Start one on your own infrastructure.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="launcher-pool">1. Choose the agent pool</Label>
              <Select value={selectedPool} onValueChange={setSelectedPool}>
                <SelectTrigger id="launcher-pool" aria-label="Agent pool">
                  <SelectValue placeholder="Select a pool..." />
                </SelectTrigger>
                <SelectContent>
                  {pools?.map((pool) => (
                    <SelectItem key={pool.id} value={pool.id}>
                      {pool.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {poolsFailed && !pools && <FieldHint>The agent pools could not be loaded.</FieldHint>}
              {pools?.length === 0 && (
                <FieldHint>
                  No pools found. <Link to={`/app/${orgName}/settings/agent-pools`} className="text-primary hover:underline">Create an agent pool</Link> first.
                </FieldHint>
              )}
            </div>

            <div role="group" aria-labelledby="runner-step-credential-label" className="space-y-2">
              <Label id="runner-step-credential-label">2. Create a registration credential</Label>
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">Recommended:</span> create an{' '}
                <Link
                  to={selectedPool ? `/app/${orgName}/settings/agent-pools?pool=${selectedPool}#agent-tokens` : `/app/${orgName}/settings/agent-pools`}
                  className="text-primary hover:underline"
                >
                  agent token
                </Link>
                {' '}in the pool&apos;s Agent tokens section. It registers launchers into that pool only.
              </p>
              <p className="text-sm text-muted-foreground">
                Or create an organization key with the <strong>Launcher registration</strong> scope in{' '}
                <Link to={`/app/${orgName}/settings/api-keys`} className="text-primary hover:underline">API Keys</Link>.
                {' '}The credential replaces <code className="bg-muted px-1 rounded-sm">&lt;registration-token&gt;</code> below.
              </p>
            </div>

            <div role="group" aria-labelledby="runner-step-launcher-label" className="space-y-4">
              <Label id="runner-step-launcher-label">3. Start the launcher</Label>
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  The launcher image serves both engines. It places each OpenTofu run and Ansible job in a fresh, hardened
                  container from that engine&apos;s job image, through the Docker or Podman socket. Jobs reach the API at the
                  server address, so use one a container can resolve, and put the credential for private job images in
                  registry-auth.json.
                </p>
                {commandBlock('container', 'Container driver, both engines')}
              </div>
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  An engine&apos;s job image runs as an in-process launcher for that engine only. Each job runs as a child
                  process of the launcher&apos;s container and shares its filesystem and network.
                </p>
                {commandBlock('tofu', 'In-process, OpenTofu')}
                {commandBlock('ansible', 'In-process, Ansible')}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={!!editRunner} onOpenChange={(open) => { if (!open) setEditRunner(null); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Edit launcher</DialogTitle>
            <DialogDescription>Update description and labels for &quot;{editRunner?.name}&quot;</DialogDescription>
          </DialogHeader>
          {editRunner && (
            <form onSubmit={(e) => { void handleUpdate(e); }} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-description">Description</Label>
                <Input
                  id="edit-description"
                  value={editForm.description}
                  onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Optional description"
                  disabled={saving}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="runners-labels">Labels</Label>
                <div className="flex gap-2">
                  <Input id="runners-labels"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Add label..."
                    disabled={saving}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addLabel();
                      }
                    }}
                  />
                  <Button type="button" variant="outline" onClick={addLabel} disabled={saving || !newLabel.trim()}>
                    Add
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1 mt-2">
                  {editForm.labels.map((label) => (
                    <button
                      type="button"
                      key={label}
                      aria-label={`Remove label ${label}`}
                      className={cn(badgeVariants({ variant: 'outline' }), 'max-sm:min-h-11 max-sm:min-w-11 justify-center cursor-pointer bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20 hover:bg-red-500/20 hover:border-red-500/30 hover:text-red-600 dark:hover:text-red-400 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring')}
                      onClick={() => removeLabel(label)}
                    >
                      {label} <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditRunner(null)}>
                  Cancel
                </Button>
                <GradientButton ramp="app" className="w-auto px-4 py-2" type="submit" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  Save
                </GradientButton>
              </DialogFooter>
            </form>
          )}
        </PageDialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteRunner} onOpenChange={(open) => { if (!open) setDeleteRunner(null); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete launcher</DialogTitle>
            <DialogDescription>
              {deleteRunner && (
                <>Delete &quot;{deleteRunner.name}&quot;? The launcher will need to re-register to appear again.</>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteRunner(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Bulk delete confirmation */}
      <Dialog open={bulkAction === 'delete'} onOpenChange={(open) => { if (!open && !bulkBusy) setBulkAction(null); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {selectedRunners.length} launcher{selectedRunners.length === 1 ? '' : 's'}
            </DialogTitle>
            <DialogDescription>
              These launchers are removed and stop receiving jobs. Each one needs to register again to appear here.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 overflow-y-auto space-y-1 text-sm" aria-label="Launchers to delete">
            {selectedRunners.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <div className={cn('w-2 h-2 rounded-full shrink-0', getStatusColor(r.status))} />
                <span className="truncate">{r.name}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkAction(null)} disabled={bulkBusy}>Cancel</Button>
            <Button variant="destructive" onClick={() => { void handleBulkDelete(); }} disabled={bulkBusy || selectedRunners.length === 0}>
              {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Delete {selectedRunners.length} launcher{selectedRunners.length === 1 ? '' : 's'}
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Bulk label add/remove */}
      <Dialog
        open={bulkAction === 'add-label' || bulkAction === 'remove-label'}
        onOpenChange={(open) => { if (!open && !bulkBusy) setBulkAction(null); }}
      >
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>{bulkAction === 'add-label' ? 'Add label' : 'Remove label'}</DialogTitle>
            <DialogDescription>
              {bulkAction === 'add-label' ? 'Add a label to' : 'Remove a label from'} the {selectedRunners.length} selected
              launcher{selectedRunners.length === 1 ? '' : 's'}. Other labels are left as they are.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => { e.preventDefault(); void handleBulkLabel(); }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="bulk-label">Label</Label>
              {bulkAction === 'add-label' ? (
                <Input
                  id="bulk-label"
                  value={bulkLabel}
                  onChange={(e) => setBulkLabel(e.target.value)}
                  placeholder="e.g. gpu"
                  disabled={bulkBusy}
                  autoFocus
                />
              ) : (
                <Select value={bulkLabel} onValueChange={setBulkLabel} disabled={bulkBusy}>
                  <SelectTrigger id="bulk-label">
                    <SelectValue placeholder="Select a label..." />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedLabels.map((l) => (
                      <SelectItem key={l} value={l}>{l}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBulkAction(null)} disabled={bulkBusy}>
                Cancel
              </Button>
              <GradientButton ramp="app" className="w-auto px-4 py-2" type="submit" disabled={bulkBusy || !normalizeLabel(bulkLabel)}>
                {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                {bulkAction === 'add-label' ? 'Add label' : 'Remove label'}
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}
