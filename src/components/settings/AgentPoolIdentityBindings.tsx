// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { IDENTITY_BINDING_SUBSCRIPTION, identityBindingsApi, type IdentityBinding, type IdentityBindingInput, type IdentityBindingList } from '@/api/runPlacement';
import { PageDialogContent } from '@/components/layout/Page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { attributeRefusal } from '@/lib/attributeRefusal';
import { cn } from '@/lib/utils';
import { dangerOutline } from '@/lib/surfaces';
import { annotationProblem, formatAnnotations, parseAnnotations } from '@/lib/runPlacement';
import { FieldHint, FieldError } from '@/components/ui/field';

const MECHANISMS: { value: string; label: string; hint: string }[] = [
  { value: 'aws-irsa', label: 'AWS IRSA', hint: 'eks.amazonaws.com/role-arn on the service account' },
  { value: 'aws-pod-identity', label: 'EKS Pod Identity', hint: 'An EKS pod identity association names the service account' },
  { value: 'gcp-workload-identity', label: 'GKE Workload Identity', hint: 'iam.gke.io/gcp-service-account on the service account' },
  { value: 'azure-workload-identity', label: 'Azure Workload Identity', hint: 'azure.workload.identity/client-id on the service account' },
];

/** The mechanism whose bindings take a subscription. */
const AZURE = 'azure-workload-identity';

function mechanismLabel(value: string): string {
  return MECHANISMS.find(m => m.value === value)?.label ?? value;
}

/** How the pool's launcher provides the service account. */
type AccountMode = 'create' | 'per-job' | 'reference';

const ACCOUNT_MODES: { value: AccountMode; label: string; hint: string }[] = [
  { value: 'create', label: 'Create it', hint: 'The launcher creates the service account with these annotations.' },
  { value: 'per-job', label: 'Create one per job', hint: 'The launcher clones the account for every job and removes it after.' },
  { value: 'reference', label: 'Reference an existing one', hint: 'The account is declared elsewhere; the launcher never writes it.' },
];

interface Form {
  name: string;
  mechanism: string;
  serviceAccount: string;
  annotations: string;
  mode: AccountMode;
  subscription: string;
}

/** A binding's name: letters, digits, '.', '_' and '-', starting with a letter or digit (the API's rule). */
const BINDING_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

const EMPTY: Form = { name: '', mechanism: 'aws-irsa', serviceAccount: '', annotations: '', mode: 'create', subscription: '' };

function formFrom(b: IdentityBinding): Form {
  return {
    name: b.name,
    mechanism: b.mechanism,
    serviceAccount: b.service_account,
    annotations: formatAnnotations(b.annotations),
    mode: b.reference ? 'reference' : b.per_job_sa ? 'per-job' : 'create',
    subscription: b.azure_subscription_id,
  };
}

/** The form as the API takes it; the subscription only when the API knows the attribute, and empty for a
 * mechanism that has none. */
function inputFrom(f: Form, takesSubscription: boolean): IdentityBindingInput {
  return {
    name: f.name.trim(),
    mechanism: f.mechanism,
    service_account: f.serviceAccount.trim(),
    annotations: parseAnnotations(f.annotations),
    per_job_sa: f.mode === 'per-job',
    reference: f.mode === 'reference',
    ...(takesSubscription && { azure_subscription_id: f.mechanism === AZURE ? f.subscription.trim() : '' }),
  };
}

type BindingDialog = { mode: 'create' } | { mode: 'edit' | 'subscription'; binding: IdentityBinding };

const DIALOG_TITLES: Record<BindingDialog['mode'], string> = {
  create: 'New identity binding',
  edit: 'Edit identity binding',
  subscription: 'Edit subscription',
};

/**
 * AgentPoolIdentityBindings manages the cloud identities a pool offers its jobs (#933, D8, D15):
 * each binding names a Kubernetes service account and its annotations, created per job or
 * referenced as it stands. A binding a GitOps controller declares is shown read-only, except for the
 * subscription of an Azure binding, which Stackweaver holds (#1600). Rendered inside the expanded
 * Agent Pools row, beside the pool's agent tokens.
 */
export function AgentPoolIdentityBindings({ poolId }: { poolId: string }) {
  const queryClient = useQueryClient();
  // Open apart from its mode, so the dialog keeps its content while it closes.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialog, setDialog] = useState<BindingDialog>({ mode: 'create' });
  const [form, setForm] = useState<Form>(EMPTY);
  const [removing, setRemoving] = useState<IdentityBinding | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['identityBindings', poolId],
    queryFn: () => identityBindingsApi.list(poolId),
    enabled: !!poolId,
  });
  const bindings = data?.bindings ?? [];
  const takesSubscription = data?.capabilities.includes(IDENTITY_BINDING_SUBSCRIPTION) ?? false;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['identityBindings', poolId] });
    void queryClient.invalidateQueries({ queryKey: ['identityBindingOptions'] });
  };

  const save = useMutation({
    mutationFn: () => {
      switch (dialog.mode) {
        case 'subscription':
          return identityBindingsApi.update(dialog.binding.id, { azure_subscription_id: form.subscription.trim() });
        case 'edit':
          return identityBindingsApi.update(dialog.binding.id, inputFrom(form, takesSubscription));
        default:
          return identityBindingsApi.create(poolId, inputFrom(form, takesSubscription));
      }
    },
    onSuccess: saved => {
      // The dialog reads its binding from the list, so the list has the saved one before it can reopen.
      queryClient.setQueryData<IdentityBindingList>(['identityBindings', poolId], list => list && {
        ...list,
        bindings: list.bindings.some(b => b.id === saved.id)
          ? list.bindings.map(b => (b.id === saved.id ? saved : b))
          : [...list.bindings, saved],
      });
      toast.success(dialog.mode === 'create' ? 'Identity binding created' : 'Identity binding updated');
      setDialogOpen(false);
      invalidate();
    },
    onError: (e: unknown) => {
      if (attributeRefusal(e, IDENTITY_BINDING_SUBSCRIPTION)) return; // shown at the field
      toast.error(e instanceof Error ? e.message : 'Failed to save the identity binding');
    },
  });
  const subscriptionRefusal = attributeRefusal(save.error, IDENTITY_BINDING_SUBSCRIPTION);

  const openDialog = (next: BindingDialog) => {
    setForm(next.mode === 'create' ? EMPTY : formFrom(next.binding));
    setDialog(next);
    save.reset();
    setDialogOpen(true);
  };

  const remove = useMutation({
    mutationFn: (id: string) => identityBindingsApi.delete(id),
    onSuccess: () => {
      toast.success('Identity binding deleted');
      invalidate();
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to delete the identity binding'); },
  });

  const nameProblem = form.name.trim() !== '' && !BINDING_NAME.test(form.name.trim())
    ? "Use letters, digits, '.', '_' or '-', starting with a letter or digit."
    : undefined;
  const annotationsProblem = annotationProblem(form.annotations);
  const onlySubscription = dialog.mode === 'subscription';
  const canSave = !save.isPending && (onlySubscription
    || (form.name.trim() !== '' && !nameProblem && form.serviceAccount.trim() !== '' && !annotationsProblem));
  const hint = MECHANISMS.find(m => m.value === form.mechanism)?.hint;

  return (
    <div className="p-4 space-y-4" data-testid="pool-identity-bindings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Fingerprint className="h-4 w-4 text-muted-foreground" />
          <h4 className="text-sm font-semibold">Identity bindings</h4>
          <span className="text-xs text-muted-foreground">- cloud identities this pool's jobs may run as</span>
        </div>
        <GradientButton
          ramp="app"
          emphasis="secondary"
          size="sm"
          onClick={() => { openDialog({ mode: 'create' }); }}
          className="w-auto px-3 py-1.5 text-sm gap-2"
        >
          <Plus className="h-4 w-4" />
          New binding
        </GradientButton>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
      ) : isError ? (
        <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
          Could not load the identity bindings.
          <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Retry</Button>
        </div>
      ) : bindings.length === 0 ? (
        <p className="text-sm text-muted-foreground">No identity bindings. Jobs on this pool run with the platform identity.</p>
      ) : (
        <ul className="space-y-2" aria-label="Identity bindings">
          {bindings.map(b => (
            <li key={b.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 rounded-lg border border-slate-900/10 dark:border-white/5 bg-slate-900/[0.03] dark:bg-black/10 px-3 py-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium truncate">{b.name}</span>
                  <Badge variant="outline" className="max-w-full min-w-0 truncate text-xs">{mechanismLabel(b.mechanism)}</Badge>
                  {b.declared_externally && (
                    <Badge variant="outline" className="text-xs bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20">
                      Managed by {b.external_manager || 'GitOps'}
                    </Badge>
                  )}
                  {b.object_present === false && (
                    <Badge variant="outline" className="text-xs bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20">
                      Service account missing
                    </Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground font-mono truncate">
                  {b.service_account}{b.reference ? ' (referenced)' : b.per_job_sa ? ' (created per job)' : ''}
                </div>
              </div>
              <div className="flex items-center justify-end gap-1 shrink-0">
                  {/* A binding another manager declares keeps its Kubernetes fields; it can be removed, and an
                      Azure one takes a subscription, which is not one of them. */}
                  {!b.declared_externally && (
                    <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => { openDialog({ mode: 'edit', binding: b }); }}
                      aria-label={`Edit identity binding ${b.name}`}>
                      <Pencil className="h-4 w-4" /> Edit
                    </Button>
                  )}
                  {b.declared_externally && takesSubscription && b.mechanism === AZURE && (
                    <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => { openDialog({ mode: 'subscription', binding: b }); }}
                      aria-label={`Edit subscription of identity binding ${b.name}`}>
                      <Pencil className="h-4 w-4" /> Edit subscription
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className={cn(dangerOutline, 'gap-1.5')} onClick={() => { setRemoving(b); }}
                    disabled={remove.isPending} aria-label={`Delete identity binding ${b.name}`}>
                    <Trash2 className="h-4 w-4" /> Delete
                  </Button>
                </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <PageDialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{DIALOG_TITLES[dialog.mode]}</DialogTitle>
            <DialogDescription>
              {dialog.mode === 'subscription'
                ? `The service account of "${dialog.binding.name}" is managed by ${dialog.binding.external_manager || 'GitOps'}; its subscription is set here.`
                : "A job that selects this binding runs as the Kubernetes service account below, so it gets that account's cloud identity."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={e => { e.preventDefault(); if (canSave) save.mutate(); }} className="space-y-4">
            {!onlySubscription && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="binding-name">Name</Label>
                  <Input id="binding-name" value={form.name} onChange={e => { setForm(f => ({ ...f, name: e.target.value })); }} placeholder="deploy-prod" aria-invalid={!!nameProblem} />
                  {nameProblem && <FieldError size="sm" data-testid="binding-name-error">{nameProblem}</FieldError>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="binding-mechanism">Mechanism</Label>
                  <Select value={form.mechanism} onValueChange={v => { setForm(f => ({ ...f, mechanism: v })); }}>
                    <SelectTrigger id="binding-mechanism" aria-label="Mechanism"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MECHANISMS.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {hint && <FieldHint size="sm">{hint}</FieldHint>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="binding-sa">Service account name</Label>
                  <Input id="binding-sa" value={form.serviceAccount} onChange={e => { setForm(f => ({ ...f, serviceAccount: e.target.value })); }} placeholder="sw-deploy" mono />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="binding-annotations">Annotations</Label>
                  <Textarea
                    id="binding-annotations"
                    value={form.annotations}
                    onChange={e => { setForm(f => ({ ...f, annotations: e.target.value })); }}
                    placeholder="eks.amazonaws.com/role-arn=arn:aws:iam::123456789012:role/deploy"
                    mono
                    aria-invalid={!!annotationsProblem}
                  />
                  <FieldHint size="sm">One key=value per line.</FieldHint>
                  {annotationsProblem && <FieldError size="sm" data-testid="binding-annotations-error">{annotationsProblem}</FieldError>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="binding-mode">Service account</Label>
                  <Select value={form.mode} onValueChange={v => { setForm(f => ({ ...f, mode: ACCOUNT_MODES.find(m => m.value === v)?.value ?? 'create' })); }}>
                    <SelectTrigger id="binding-mode" aria-label="Service account mode"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ACCOUNT_MODES.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <FieldHint size="sm">{ACCOUNT_MODES.find(m => m.value === form.mode)?.hint}</FieldHint>
                </div>
              </>
            )}
            {takesSubscription && form.mechanism === AZURE && (
              <div className="space-y-2">
                <Label htmlFor="binding-subscription">Subscription ID</Label>
                <Input
                  id="binding-subscription"
                  value={form.subscription}
                  onChange={e => {
                    setForm(f => ({ ...f, subscription: e.target.value }));
                    if (subscriptionRefusal) save.reset();
                  }}
                  placeholder="Optional"
                  mono
                  aria-invalid={!!subscriptionRefusal}
                  aria-describedby={cn('binding-subscription-hint', subscriptionRefusal && 'binding-subscription-error')}
                />
                {subscriptionRefusal && <FieldError size="sm" id="binding-subscription-error">{subscriptionRefusal}</FieldError>}
                <FieldHint size="sm" id="binding-subscription-hint">
                  Given to jobs that run with this identity and have no Azure credential of their own. Azure modules need a subscription to use the identity.
                </FieldHint>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setDialogOpen(false); }}>Cancel</Button>
              <GradientButton ramp="app" type="submit" className="w-auto px-4 py-2" disabled={!canSave}>
                {save.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {dialog.mode === 'create' ? 'Create' : 'Save'}
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={open => { if (!open) setRemoving(null); }}
        title="Delete identity binding?"
        description={`Delete "${removing?.name ?? ''}"? Anything that selects it falls back to the identity it inherits.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => { if (removing) remove.mutate(removing.id); setRemoving(null); }}
      />
    </div>
  );
}
