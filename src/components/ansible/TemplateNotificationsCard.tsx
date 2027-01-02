// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { templateNotificationsKey, useTemplateNotifications, type NotificationAttachment } from './templateQueries';
import { ansibleNotificationsApi, type NotificationTriggers } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field, FieldHint } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { PageDialogContent } from '@/components/layout/Page';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { ReadError } from '@/components/layout/ReadError';
import { dangerGhostIcon } from '@/lib/surfaces';
import { Bell, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';

interface NotificationChannel {
  id: string;
  name: string;
  type: string;
}

interface TemplateNotificationsCardProps {
  templateId: string;
  orgName: string;
  canManage: boolean;
  /** The attach dialog's state; the page's section bar opens it with its Attach action. */
  attachOpen?: boolean;
  onAttachOpenChange?: (open: boolean) => void;
}

type Trigger = 'started' | 'success' | 'failure';
const TRIGGERS: Trigger[] = ['started', 'success', 'failure'];

function splitMailboxes(value: string) {
  const mailboxes: string[] = [];
  let start = 0;
  let quoted = false;
  for (const match of value.matchAll(/\\.|"|,/g)) {
    const [token] = match;
    if (token === '"') quoted = !quoted;
    if (token === ',' && !quoted) {
      mailboxes.push(value.slice(start, match.index));
      start = match.index + 1;
    }
  }
  mailboxes.push(value.slice(start));
  return mailboxes.map((mailbox) => mailbox.trim()).filter(Boolean);
}

/**
 * Notification attachments for a job template (AWX-style), as the job template lab lists them:
 * each attached channel with the events that fire it and a detach action. Attaching opens a dialog
 * to pick an organization channel (webhook, email or Teams) and its events; a channel can be
 * created there and test-sent.
 */
export function TemplateNotificationsCard({ templateId, orgName, canManage, attachOpen, onAttachOpenChange }: TemplateNotificationsCardProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = attachOpen ?? ownOpen;
  const setOpen = onAttachOpenChange ?? setOwnOpen;
  const queryClient = useQueryClient();
  const [selectedChannel, setSelectedChannel] = useState('');
  const [triggers, setTriggers] = useState<Required<NotificationTriggers>>({ started: false, success: true, failure: true });
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const emptyChannel = { name: '', type: 'webhook' as 'webhook' | 'email' | 'teams', url: '', secret: '', username: '', from: '', to: '', port: '', useTls: true };
  const [newChannel, setNewChannel] = useState(emptyChannel);
  const typeFieldId = useId();
  const tlsFieldId = useId();
  const channelFieldId = useId();

  const channelsKey = ['notificationChannels', orgName];
  const { data: channels = [] } = useQuery({
    queryKey: channelsKey,
    queryFn: async () => {
      const res = await ansibleNotificationsApi.list(orgName);
      return (res.data || []).map((r): NotificationChannel => ({
        id: r.id,
        name: (r.attributes?.name as string) || '',
        type: (r.attributes?.['notification-type'] as string) || '',
      }));
    },
    enabled: !!orgName,
  });

  const attachmentsKey = templateNotificationsKey(templateId);
  const { data: attachments = [], isLoading, isError, isFetching, refetch } = useTemplateNotifications(templateId);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: attachmentsKey });
    void queryClient.invalidateQueries({ queryKey: channelsKey });
  };

  const handleAttach = async () => {
    if (!selectedChannel) return;
    setBusy(true);
    try {
      await ansibleNotificationsApi.attach(orgName, {
        notification_template_id: selectedChannel,
        job_template_id: templateId,
        triggers,
      });
      setSelectedChannel('');
      refresh();
      setOpen(false);
      toast.success('Notification attached');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to attach notification');
    } finally {
      setBusy(false);
    }
  };

  const handleDetach = async (attachmentId: string) => {
    setBusy(true);
    try {
      await ansibleNotificationsApi.detach(orgName, attachmentId);
      refresh();
      toast.success('Notification detached');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to detach notification');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChannel = async () => {
    if (!newChannel.name || !newChannel.url) {
      toast.error(newChannel.type === 'email' ? 'Name and SMTP host are required' : 'Name and URL are required');
      return;
    }
    if (newChannel.type === 'email' && (!newChannel.from || !newChannel.to)) {
      toast.error('From and To addresses are required for email channels');
      return;
    }
    // The API uses a password only together with a username.
    if (newChannel.type !== 'teams' && newChannel.secret && !newChannel.username) {
      toast.error('A password needs a username');
      return;
    }
    setBusy(true);
    try {
      const config: Record<string, unknown> = newChannel.type === 'email'
        ? {
            host: newChannel.url,
            port: newChannel.port ? Number(newChannel.port) : undefined,
            username: newChannel.username || undefined,
            from: newChannel.from,
            to: splitMailboxes(newChannel.to),
            use_tls: newChannel.useTls,
          }
        : { url: newChannel.url, username: (newChannel.type === 'webhook' && newChannel.username) || undefined };
      const res = await ansibleNotificationsApi.create(orgName, {
        name: newChannel.name,
        notification_type: newChannel.type,
        config,
        secret: (newChannel.type !== 'teams' && newChannel.secret) || undefined,
      });
      toast.success('Notification channel created');
      setShowCreate(false);
      setNewChannel(emptyChannel);
      refresh();
      setSelectedChannel(res.data.id);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create channel');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (channelId: string) => {
    setBusy(true);
    try {
      await ansibleNotificationsApi.test(channelId);
      toast.success('Test notification sent');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Test send failed');
    } finally {
      setBusy(false);
    }
  };

  const triggerList = (a: NotificationAttachment) => {
    const out: string[] = [];
    if (a.onStarted) out.push('start');
    if (a.onSuccess) out.push('success');
    if (a.onFailure) out.push('failure');
    return out.join(', ');
  };
  const channelType = (name: string) => {
    const type = channels.find((c) => c.name === name)?.type;
    return type === 'teams' ? 'Microsoft Teams' : type === 'email' ? 'Email' : type === 'webhook' ? 'Webhook' : '';
  };
  const selectedTriggers = TRIGGERS.filter((t) => triggers[t]);

  return (
    <>
      {isError && (
        <ReadError message="Could not load attached notifications" retry={() => { void refetch(); }} fetching={isFetching} />
      )}
      {isLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : attachments.length === 0 ? (
        !isError && <PageEmptyState
          icon={Bell}
          title="No notifications"
          description="Attach a webhook, email or Microsoft Teams channel to hear when this template's jobs start or finish."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <ul data-testid="notifications-section">
            {attachments.map((a) => (
              <li key={a.id} className="flex min-h-[52px] items-center gap-2.5 border-t border-slate-200 px-[18px] py-2 first:border-t-0 dark:border-white/8 max-sm:px-4">
                <div className="min-w-0 flex-1">
                  <div className={cn("font-semibold [overflow-wrap:anywhere]", textScale.control)}>{a.templateName}</div>
                  <div className={cn("text-muted-foreground", textScale.meta)}>
                    {[channelType(a.templateName), triggerList(a) && `on ${triggerList(a)}`].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className={dangerGhostIcon}
                    aria-label={`Detach ${a.templateName}`}
                    disabled={busy}
                    onClick={() => { void handleDetach(a.id); }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {canManage && (
        <Dialog open={open} onOpenChange={setOpen}>
          <PageDialogContent>
            <DialogHeader>
              <DialogTitle>Attach a notification</DialogTitle>
              <DialogDescription>Send a webhook, email or Microsoft Teams message when this template's jobs start or finish.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Field label="Channel" htmlFor={channelFieldId}>
                <Select value={selectedChannel} onValueChange={setSelectedChannel}>
                  <SelectTrigger id={channelFieldId}>
                    <SelectValue placeholder="Choose a channel" />
                  </SelectTrigger>
                  <SelectContent emptyMessage="No channels yet - create one below">
                    {channels.map((ch) => (
                      <SelectItem key={ch.id} value={ch.id}>{ch.name} ({ch.type})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Notify on">
                <ToggleChips
                  multiple
                  aria-label="Notify on"
                  options={TRIGGERS.map((t) => ({ value: t, label: t === 'started' ? 'Start' : t === 'success' ? 'Success' : 'Failure' }))}
                  value={selectedTriggers}
                  onValueChange={(v) => { setTriggers({ started: v.includes('started'), success: v.includes('success'), failure: v.includes('failure') }); }}
                />
              </Field>
              {!showCreate ? (
                <Button variant="outline" size="sm" onClick={() => { setShowCreate(true); }}>
                  <Plus className="h-4 w-4 mr-2" />
                  New channel
                </Button>
              ) : (
              <div className="rounded-md border p-3 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Field size="sm" label="Name">
                    <Input value={newChannel.name} onChange={(e) => { setNewChannel({ ...newChannel, name: e.target.value }); }} />
                  </Field>
                  <Field size="sm" label="Type" htmlFor={typeFieldId}>
                    <Select value={newChannel.type} onValueChange={(v) => { setNewChannel({ ...newChannel, type: v as 'webhook' | 'email' | 'teams' }); }}>
                      <SelectTrigger id={typeFieldId}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="webhook">Webhook</SelectItem>
                        <SelectItem value="teams">Microsoft Teams</SelectItem>
                        <SelectItem value="email">Email (SMTP)</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field size="sm" label={newChannel.type === 'email' ? 'SMTP host' : 'URL'}>
                    <Input value={newChannel.url} onChange={(e) => { setNewChannel({ ...newChannel, url: e.target.value }); }} placeholder={newChannel.type === 'email' ? 'smtp.example.com' : 'https://...'} />
                  </Field>
                  {newChannel.type !== 'teams' && (
                    <>
                      <Field size="sm" label={newChannel.type === 'email' ? 'SMTP username (optional)' : 'Username (optional)'}>
                        <Input value={newChannel.username} onChange={(e) => { setNewChannel({ ...newChannel, username: e.target.value }); }} />
                      </Field>
                      <Field size="sm" label={newChannel.type === 'email' ? 'SMTP password (optional)' : 'Password (optional)'}>
                        <Input type="password" value={newChannel.secret} onChange={(e) => { setNewChannel({ ...newChannel, secret: e.target.value }); }} />
                      </Field>
                    </>
                  )}
                  {newChannel.type === 'email' && (
                    <>
                      <Field size="sm" label="From">
                        <Input value={newChannel.from} onChange={(e) => { setNewChannel({ ...newChannel, from: e.target.value }); }} placeholder="stackweaver@example.com" />
                      </Field>
                      <Field size="sm" label="To (comma-separated)">
                        <Input value={newChannel.to} onChange={(e) => { setNewChannel({ ...newChannel, to: e.target.value }); }} placeholder="ops@example.com" />
                      </Field>
                      <Field size="sm" label="Port (default 587)">
                        <Input type="number" value={newChannel.port} onChange={(e) => { setNewChannel({ ...newChannel, port: e.target.value }); }} placeholder="587" />
                      </Field>
                      <div className="col-span-2 space-y-1">
                        <div className="flex items-center gap-2">
                          <Switch id={tlsFieldId} aria-describedby={`${tlsFieldId}-hint`} checked={newChannel.useTls} onCheckedChange={(useTls) => { setNewChannel({ ...newChannel, useTls }); }} />
                          <Label htmlFor={tlsFieldId} variant="choice">Require STARTTLS</Label>
                        </div>
                        <FieldHint id={`${tlsFieldId}-hint`} size="sm">
                          Required with an SMTP username on a remote relay. When off, SMTP uses an unencrypted connection.
                        </FieldHint>
                      </div>
                    </>
                  )}
                </div>
                <div className="flex gap-2">
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" size="sm" disabled={busy} onClick={() => { void handleCreateChannel(); }}>Create</GradientButton>
                  <Button size="sm" variant="outline" onClick={() => { setShowCreate(false); }}>Cancel</Button>
                </div>
              </div>
              )}
            </div>
            <DialogFooter>
              {selectedChannel && (
                <Button variant="outline" disabled={busy} onClick={() => { void handleTest(selectedChannel); }}>
                  <Send className="h-4 w-4 mr-2" />
                  Test
                </Button>
              )}
              <GradientButton ramp="app" className="w-auto px-4" disabled={busy || !selectedChannel} onClick={() => { void handleAttach(); }}>
                <Plus className="h-4 w-4 mr-2" />
                Attach
              </GradientButton>
            </DialogFooter>
          </PageDialogContent>
        </Dialog>
      )}
    </>
  );
}
