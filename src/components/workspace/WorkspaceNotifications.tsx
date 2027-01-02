import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notificationsApi, type NotificationConfig, type NotificationScope } from '@/api/client';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Bell, Plus, Trash2, Loader2, Mail, Send, Webhook } from 'lucide-react';
import { toast } from '@/lib/toast';
import { dangerGhostIcon } from '@/lib/surfaces';
import { ReadError } from '@/components/layout/ReadError';

// Triggers are scope-specific, matching the provider: workspace and project configs fire on the run
// lifecycle, while a team config's ONLY valid trigger is change_request:created. Offering run triggers
// on a team config would let someone build one that can never fire.
const RUN_TRIGGERS = [
  { id: 'run:created', label: 'Created' },
  { id: 'run:planning', label: 'Planning' },
  { id: 'run:needs_attention', label: 'Needs attention' },
  { id: 'run:applying', label: 'Applying' },
  { id: 'run:completed', label: 'Completed' },
  { id: 'run:errored', label: 'Errored' },
];

const TEAM_TRIGGERS = [{ id: 'change_request:created', label: 'Change request created' }];

function triggersForScope(scope: NotificationScope) {
  return scope === 'teams' ? TEAM_TRIGGERS : RUN_TRIGGERS;
}

function defaultTriggersForScope(scope: NotificationScope): string[] {
  return scope === 'teams' ? ['change_request:created'] : ['run:completed', 'run:errored'];
}

const DESTINATIONS = [
  { value: 'generic', label: 'Webhook (generic, HMAC-signed)' },
  { value: 'slack', label: 'Slack' },
  { value: 'microsoft-teams', label: 'Microsoft Teams' },
];

const EMAIL_DESTINATION = { value: 'email', label: 'Email' };

function splitRecipients(value: string) {
  return value.split('\n').map(address => address.trim()).filter(Boolean);
}

/**
 * WorkspaceNotifications manages notification configurations for a workspace, project or team:
 * webhook and email destinations for workspace and project run events; team configs fire on change_request:created. React Query for data; the token is
 * write-only (sent on create, never displayed). canManage is false for a caller who can read the list only.
 */
export function WorkspaceNotifications({ scope = 'workspaces', id, canManage = true }: { scope?: NotificationScope; id: string; canManage?: boolean }) {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [destination, setDestination] = useState('generic');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [recipients, setRecipients] = useState('');
  const [recipientEdit, setRecipientEdit] = useState<{ config: NotificationConfig; value: string } | null>(null);
  const recipientEditButton = useRef<HTMLButtonElement | null>(null);
  const [triggers, setTriggers] = useState<string[]>(() => defaultTriggersForScope(scope));
  const [pendingDelete, setPendingDelete] = useState<NotificationConfig | null>(null);
  const availableTriggers = triggersForScope(scope);
  const destinations = scope === 'teams' ? DESTINATIONS : [...DESTINATIONS, EMAIL_DESTINATION];
  const isEmail = destination === 'email';
  const emailAddresses = splitRecipients(recipients);

  const { data: configs = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['notifications', scope, id],
    queryFn: () => notificationsApi.list(scope, id),
    enabled: !!id,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['notifications', scope, id] });

  const createMutation = useMutation({
    mutationFn: () => notificationsApi.create(scope, id, {
      name, destination_type: destination, enabled: true, triggers,
      ...(isEmail ? { email_addresses: emailAddresses } : { url, token: token || undefined }),
    }),
    onSuccess: () => {
      void invalidate();
      setShowForm(false);
      setName('');
      setUrl('');
      setRecipients('');
      setToken('');
      setDestination('generic');
      setTriggers(defaultTriggersForScope(scope));
      toast.success('Notification created');
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to create notification'); },
  });

  const recipientsMutation = useMutation({
    mutationFn: ({ config, value }: NonNullable<typeof recipientEdit>) =>
      notificationsApi.update(config.id, { email_addresses: splitRecipients(value) }),
    onSuccess: () => {
      setRecipientEdit(null);
      toast.success('Recipients saved');
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Could not save recipients'); },
    onSettled: () => void invalidate(),
  });

  const toggleMutation = useMutation({
    mutationFn: (c: NotificationConfig) => notificationsApi.update(c.id, { enabled: !c.enabled }),
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Could not change notification delivery'); },
    onSettled: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.delete(id),
    onSuccess: () => { void invalidate(); toast.success('Notification deleted'); },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Could not delete notification'); },
  });

  const verifyMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.verify(id),
    onSuccess: () => toast.success('Test notification sent'),
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Test delivery failed'); },
  });

  const toggleTrigger = (id: string) => {
    setTriggers(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]);
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 dark:bg-black/10 backdrop-blur-sm p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 basis-52 items-center gap-2">
          <Bell className="h-5 w-5 shrink-0 text-purple-500" />
          <div>
            <h3 className="text-lg font-semibold">Notifications</h3>
            <p className="text-sm text-muted-foreground">
              {scope === 'teams'
                ? 'Notify this team when a change request is filed against a workspace it can access.'
                : 'Send run events by email or to a webhook, Slack, or Microsoft Teams.'}
            </p>
          </div>
        </div>
        {canManage && (
          <GradientButton ramp="app" emphasis="secondary" type="button" size="sm" onClick={() => { setShowForm(v => !v); }} className="w-auto gap-1.5">
            <Plus className="h-4 w-4" /> Add notification
          </GradientButton>
        )}
      </div>

      {showForm && (
        <div className="rounded-xl border border-white/10 bg-white/5 dark:bg-black/10 p-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="workspacenotifications-name">Name</Label>
              <Input id="workspacenotifications-name" value={name} onChange={e => { setName(e.target.value); }} placeholder="e.g. Slack #infra" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="workspacenotifications-destination">Destination</Label>
              <Select value={destination} onValueChange={setDestination}>
                <SelectTrigger id="workspacenotifications-destination"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {destinations.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {isEmail ? (
            <div className="space-y-2">
              <Label htmlFor="notification-recipients">Recipients</Label>
              <Textarea id="notification-recipients" value={recipients} onChange={e => { setRecipients(e.target.value); }}
                rows={3} placeholder="ops@example.com" aria-describedby="notification-recipient-help" />
              <p id="notification-recipient-help" className="text-sm text-muted-foreground">Enter one address per line, up to 10.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="workspacenotifications-url">URL</Label>
              <Input id="workspacenotifications-url" value={url} onChange={e => { setUrl(e.target.value); }} placeholder="https://hooks.example.com/..." />
            </div>
          )}
          {destination === 'generic' && (
            <div className="space-y-2">
              <Label htmlFor="workspacenotifications-hmac-token-optional">HMAC token (optional)</Label>
              <Input id="workspacenotifications-hmac-token-optional" type="password" value={token} onChange={e => { setToken(e.target.value); }} placeholder="Signs the payload with X-TFE-Notification-Signature" />
            </div>
          )}
          <div className="space-y-2">
            <Label id="notification-triggers-label">Triggers</Label>
            <div role="group" aria-labelledby="notification-triggers-label" className="flex flex-wrap gap-3">
              {availableTriggers.map(t => (
                <label key={t.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox checked={triggers.includes(t.id)} onCheckedChange={() => { toggleTrigger(t.id); }} />
                  {t.label}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => { setShowForm(false); }}>Cancel</Button>
            <GradientButton ramp="app" emphasis="secondary" type="button" size="sm" disabled={!name.trim() || (isEmail ? emailAddresses.length === 0 : !url.trim()) || triggers.length === 0 || createMutation.isPending}
              onClick={() => { createMutation.mutate(); }} className="w-auto gap-1.5">
              {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create
            </GradientButton>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
      ) : isError ? (
        <ReadError message="Could not load notifications" retry={() => { void refetch(); }} fetching={isFetching} />
      ) : configs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notifications yet.{canManage && ' Add one to get alerted on run events.'}</p>
      ) : (
        <div className="space-y-3">
          {configs.map(c => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 dark:bg-black/10 p-4">
              <div className="min-w-0 flex-1 basis-52">
                <div className="flex flex-wrap items-center gap-2">
                  {c.destination_type === 'email'
                    ? <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                    : <Webhook className="h-4 w-4 text-muted-foreground shrink-0" />}
                  <span className="min-w-0 font-medium wrap-anywhere">{c.name}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/20">{c.destination_type}</span>
                  {!c.enabled && <span className="text-xs px-2 py-0.5 rounded-full bg-white/10 text-muted-foreground">disabled</span>}
                </div>
                {c.destination_type === 'email'
                  ? <div className="text-xs text-muted-foreground mt-1 wrap-anywhere">{c.email_addresses.join(', ')}</div>
                  : <div className="text-xs text-muted-foreground mt-1 truncate">{c.url}</div>}
                <div className="text-xs text-muted-foreground mt-1">{c.triggers.join(', ')}</div>
              </div>
              {canManage && (
                <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1">
                  {scope !== 'teams' && c.destination_type === 'email' && (
                    <Button type="button" variant="ghost" size="sm" aria-label={`Edit recipients for ${c.name}`}
                      disabled={recipientsMutation.isPending}
                      onClick={event => {
                        recipientEditButton.current = event.currentTarget;
                        setRecipientEdit({ config: c, value: c.email_addresses.join('\n') });
                      }}>
                      Edit recipients
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => { verifyMutation.mutate(c.id); }} disabled={verifyMutation.isPending} className="gap-1.5" aria-label={`Send test for ${c.name}`}>
                    <Send className="h-4 w-4" /> Test
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { toggleMutation.mutate(c); }} disabled={toggleMutation.isPending}>
                    {c.enabled ? 'Disable' : 'Enable'}
                  </Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => { setPendingDelete(c); }}
                    disabled={deleteMutation.isPending} className={dangerGhostIcon} aria-label={`Delete ${c.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={recipientEdit !== null} onOpenChange={open => { if (!open) setRecipientEdit(null); }}>
        {recipientEdit && (
          <DialogContent onCloseAutoFocus={event => {
            event.preventDefault();
            recipientEditButton.current?.focus();
          }}>
            <DialogHeader>
              <DialogTitle>Edit recipients</DialogTitle>
              <DialogDescription>Enter one address per line, up to 10.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="notification-edit-recipients">Recipients</Label>
              <Textarea id="notification-edit-recipients" value={recipientEdit.value} rows={3}
                onChange={e => { setRecipientEdit({ config: recipientEdit.config, value: e.target.value }); }} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setRecipientEdit(null); }}>Cancel</Button>
              <GradientButton ramp="app" type="button" disabled={recipientsMutation.isPending || splitRecipients(recipientEdit.value).length === 0}
                onClick={() => { recipientsMutation.mutate(recipientEdit); }}>Save</GradientButton>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={open => { if (!open) setPendingDelete(null); }}
        title="Delete notification?"
        description="Delete this notification?"
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => {
          if (pendingDelete) deleteMutation.mutate(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
