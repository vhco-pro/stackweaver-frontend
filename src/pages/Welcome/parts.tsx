// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The pieces the presentations share, built from the product's own components: the page around the
// flow, the invitations, the OpenTofu and Ansible choice, Git, people, and the way out.

import { useState, type ReactNode } from 'react';
import { Link, useHref } from 'react-router-dom';
import { AlertCircle, ArrowRight, Check, Loader2, LogOut, Mail, Plus, RefreshCw, Settings } from 'lucide-react';
import { vcsConnectionsApi } from '@/api/client';
import type { WelcomeTool } from '@/api/welcome';
import { CopyButton } from '@/components/animate-ui/components/buttons/copy';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { Page } from '@/components/layout/Page';
import { InviteEmailField } from '@/components/settings/InviteUserDialog';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { AzureDevOpsConnectDialog } from '@/components/vcs/AzureDevOpsConnectDialog';
import { GitConnectionDialog } from '@/components/vcs/GitConnectionDialog';
import { useAuth } from '@/contexts/AuthContext';
import { useInviteUser } from '@/hooks/useInviteUser';
import { apiErrorDetail } from '@/lib/apiError';
import { defaultLogo } from '@/lib/brandAssets';
import { modernLight } from '@/lib/controlStyles';
import { RAMPS } from '@/lib/ramps';
import { formatDate, readDateFormat } from '@/lib/timeFormat';
import { hasStatus } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { getVcsProviderIcon, getVcsProviderLabel } from '@/lib/vcs';
import { TOOLS } from './model';
import type { Welcome } from './useWelcome';

/** Where GitHub and Microsoft send a person back to: this page, which goes on at its Git step. */
const RETURN_PATH = '/dashboard';

/** The whole window: a welcome has no sidebar, because there is no organization to navigate yet. */
export function WelcomeFrame({ email, children, className }: { email: string; children: ReactNode; className?: string }) {
  const { logout } = useAuth();
  return (
    <Page className="space-y-0">
      <div data-app-canvas data-welcome className="flex min-h-dvh flex-col bg-gradient-to-br from-background via-background/95 to-background/90">
        <header className="relative z-10 flex items-center justify-between gap-4 px-4 py-3 sm:px-8 sm:py-5">
          <span className="flex shrink-0 items-center gap-2.5 font-semibold">
            <img src={defaultLogo} alt="" className="size-8" />
            <span className="max-sm:sr-only">Stackweaver</span>
          </span>
          <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
            <span className="truncate" title={email}>{email}</span>
            <Button asChild variant="ghost" size="sm" className="shrink-0 text-muted-foreground">
              <Link to="/settings">
                <Settings className="size-4 sm:mr-2" aria-hidden />
                <span className="max-sm:sr-only">Settings</span>
              </Link>
            </Button>
            <Button variant="ghost" size="sm" onClick={logout} className="shrink-0 text-muted-foreground">
              <LogOut className="size-4 sm:mr-2" aria-hidden />
              <span className="max-sm:sr-only">Sign out</span>
            </Button>
          </span>
        </header>
        <main className={cn('flex flex-1 flex-col', className)}>{children}</main>
      </div>
    </Page>
  );
}

/** A step's heading. It takes the focus when the step has no field of its own, so a screen reader hears the new question. */
export function StepTitle({ children, sub, size = 'default', focus = false, className }: {
  children: ReactNode; sub?: ReactNode; size?: 'default' | 'large'; focus?: boolean; className?: string;
}) {
  return (
    <div className={className}>
      <h1
        ref={(element) => { if (focus && element && !element.dataset.focused) { element.dataset.focused = 'true'; element.focus({ preventScroll: true }); } }}
        tabIndex={-1}
        className={cn(
          'bg-gradient-to-r bg-clip-text pb-1 font-bold text-balance text-transparent outline-hidden [overflow-wrap:anywhere]',
          size === 'large' ? 'text-3xl sm:text-5xl sm:leading-[1.1]' : 'text-3xl sm:text-4xl',
          modernLight.title,
          RAMPS.app.title,
        )}
      >
        {children}
      </h1>
      {sub && <p className={cn('mt-3 text-pretty text-muted-foreground', size === 'large' && 'sm:text-lg')}>{sub}</p>}
    </div>
  );
}

export function WelcomeSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="m-auto w-full max-w-md space-y-5 px-4">
      <Skeleton className="h-10 w-3/4" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-10 w-36 rounded-xl" />
    </div>
  );
}

/** One request's failure, beside the control that sends it again. */
export function InlineError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-[color:var(--destructive-text)]">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

// ---- Invitations ----

/** The one thing to do when a single invitation waits, and a quieter button in a list of several. */
function JoinButton({ organization, only, joining, ...props }: {
  organization: string; only: boolean; joining: boolean; autoFocus?: boolean; disabled: boolean; onClick: () => void;
}) {
  return (
    <GradientButton ramp="app" aria-label={`Join ${organization}`} emphasis={only ? 'primary' : 'secondary'} className="w-auto px-6 max-sm:flex-1" {...props}>
      {joining && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />}
      Join
    </GradientButton>
  );
}

/** Waiting invitations, each with one button that joins. */
export function Invitations({ welcome, focus }: { welcome: Welcome; focus?: boolean }) {
  const { accept, decline } = welcome;
  const busy = accept.isPending || decline.isPending;
  return (
    <ul className="space-y-3" aria-label="Your invitations">
      {welcome.invitations.map(({ id, organizationName, createdAt }, index) => (
        <Surface asChild key={id} variant="panel" glow="blue" className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <li>
            <span className="flex min-w-0 flex-1 items-center gap-3.5">
              <Initial name={organizationName} />
              <span className="min-w-0">
                <span className="line-clamp-2 font-semibold [overflow-wrap:anywhere]" title={organizationName}>{organizationName}</span>
                <time dateTime={createdAt} className="block text-sm text-muted-foreground">
                  Invited on {formatDate(createdAt.slice(0, 10), readDateFormat())}
                </time>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 max-sm:flex-row-reverse">
              <Button variant="ghost" disabled={busy} aria-label={`Decline the invitation to ${organizationName}`}
                onClick={() => { decline.mutate(id); }} className="text-muted-foreground">
                Decline
              </Button>
              <JoinButton organization={organizationName} autoFocus={focus && index === 0} disabled={busy} only={welcome.invitations.length === 1}
                joining={accept.isPending && accept.variables.id === id} onClick={() => { accept.mutate({ id }); }} />
            </span>
          </li>
        </Surface>
      ))}
      {((accept.isError && !hasStatus(accept.error, 404)) || decline.isError) && (
        <li><InlineError>That did not work. Your invitation is still there, try again.</InlineError></li>
      )}
    </ul>
  );
}

/** Shown when invitations could not be read, so nobody creates an organization by mistake. */
export function InvitationsFailed({ welcome }: { welcome: Welcome }) {
  if (!welcome.invitationsFailed) return null;
  return (
    <Surface variant="notice" tone="amber" role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
      <span>We could not check whether an invitation is waiting for you.</span>
      <Button variant="outline" size="sm" disabled={welcome.checkingInvitations} onClick={welcome.retryInvitations}>
        <RefreshCw className="size-3.5" aria-hidden /> Check again
      </Button>
    </Surface>
  );
}

/** For a person who may not create an organization and has no invitation yet: whom to ask, and what to send them. */
export function AskForInvitation({ welcome }: { welcome: Welcome }) {
  const message = `Hi, could you invite me to our organization in Stackweaver? I sign in with ${welcome.email}.`;
  return (
    <div className="space-y-4">
      <Surface variant="panel" glow="blue" className="space-y-3 p-5">
        <p className="text-sm text-muted-foreground">They need the address you sign in with:</p>
        <p className="flex items-center gap-2 font-medium">
          <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">{welcome.email}</span>
          <CopyButton content={welcome.email} variant="ghost" size="sm" aria-label="Copy your address" className="touch-target" />
        </p>
      </Surface>
      <div className="flex flex-wrap items-center gap-3">
        <GradientButton ramp="app" className="w-auto px-5 max-sm:w-full" onClick={() => {
          navigator.clipboard.writeText(message).then(
            () => { toast.success('Message copied', { description: 'Send it to a colleague or your administrator.' }); },
            () => { toast.error('Could not copy the message. Copy your address instead.'); },
          );
        }}>
          Copy a message to send
        </GradientButton>
        <Button variant="outline" className="max-sm:w-full" disabled={welcome.checkingInvitations} onClick={welcome.retryInvitations}>
          {welcome.checkingInvitations ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
          Check for an invitation
        </Button>
      </div>
    </div>
  );
}

/** An organization's first letter on the app's gradient. */
export function Initial({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 text-lg font-bold text-white', className)}>
      {[...name.trim()][0]?.toUpperCase() ?? '?'}
    </span>
  );
}

// ---- OpenTofu, Ansible or both ----

export function ToolIcon({ tool }: { tool: WelcomeTool }) {
  const brand = TOOLS.find(({ value }) => value === tool)?.brand;
  return brand ? <BrandIcon brand={brand} /> : null;
}

/** Two cards that can both be on. The last one stays on, so the answer is never empty. */
export function ToolCards({ tools, onChange, disabled, quiet }: {
  tools: WelcomeTool[]; onChange: (tools: WelcomeTool[]) => void; disabled?: boolean;
  /** The question already stands above the cards. */
  quiet?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className={cn('mb-2 text-sm font-semibold', quiet && 'sr-only')}>What do you start with?</legend>
      <div className="grid grid-cols-2 gap-3">
        {TOOLS.map(({ value, label, text }) => {
          const on = tools.includes(value);
          return (
            <Surface asChild key={value} variant="tile" interactive="colors">
              <button type="button" aria-pressed={on}
                onClick={() => { if (!on) onChange([...tools, value]); else if (tools.length > 1) onChange(tools.filter((tool) => tool !== value)); }}
                className={cn(
                  'relative flex flex-col items-start gap-2 p-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 sm:p-4',
                  on && 'border-indigo-500 light:border-indigo-500 dark:border-indigo-400',
                )}>
                <span className="text-2xl"><ToolIcon tool={value} /></span>
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-sm text-muted-foreground">{text}</span>
                </span>
                <span aria-hidden className={cn(
                  'absolute right-3 top-3 grid size-5 place-items-center rounded-full border transition-[background-color,border-color] duration-150',
                  on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-white/20',
                )}>
                  {on && <Check className="size-3.5" />}
                </span>
              </button>
            </Surface>
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground">Pick one or both. The other stays available.</p>
    </fieldset>
  );
}

// ---- Git ----

/** The providers as one short list. GitHub and Azure DevOps leave for their own page and come back; plain Git uses the product's dialog. */
export function GitProviders({ welcome }: { welcome: Welcome }) {
  const { git } = welcome;
  const organization = welcome.organization ?? '';
  const [dialog, setDialog] = useState<'git' | 'azure'>();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const returnHref = useHref(RETURN_PATH);

  const connectGitHub = async () => {
    setLeaving(true);
    setFailure(undefined);
    try {
      window.location.assign(await vcsConnectionsApi.initiateInstallationWithRedirect(organization, window.location.origin + returnHref, RETURN_PATH));
    } catch (error: unknown) {
      setLeaving(false);
      setFailure(apiErrorDetail(error, 'The connection could not be started. Try again.'));
    }
  };

  if (git.loading) return <div role="status" aria-label="Loading" className="space-y-2.5"><Skeleton className="h-14 rounded-xl" /><Skeleton className="h-14 rounded-xl" /></div>;
  if (git.failed) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <InlineError>Your Git connections could not be loaded.</InlineError>
        <Button variant="outline" size="sm" onClick={git.refetch}>Try again</Button>
      </div>
    );
  }

  const providers = [
    { provider: 'github' as const, connect: () => { void connectGitHub(); } },
    { provider: 'azure_devops' as const, connect: () => { setDialog('azure'); } },
    ...(git.supportsGit ? [{ provider: 'git' as const, connect: () => { setDialog('git'); } }] : []),
  ];
  return (
    <div className="space-y-2.5">
      <ul className="space-y-2.5">
        {providers.map(({ provider, connect }) => {
          const connected = git.connections.filter((connection) => connection.provider === provider);
          const label = provider === 'git' ? 'Another Git server' : getVcsProviderLabel(provider);
          return (
            <Surface asChild key={provider} variant="tile" className="flex min-h-14 items-center gap-3 px-3.5 py-2">
              <li>
                <span aria-hidden className="grid size-8 shrink-0 place-items-center">{getVcsProviderIcon(provider, 'size-5')}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{label}</span>
                  {connected.length > 0 && (
                    <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400">
                      <Check className="size-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 [overflow-wrap:anywhere]">Connected: {connected.map((connection) => connection.account_name).join(', ')}</span>
                    </span>
                  )}
                </span>
                <Button variant={connected.length ? 'ghost' : 'outline'} size="sm" disabled={leaving} onClick={connect}
                  aria-label={connected.length ? `Add another ${label} connection` : `Connect ${label}`}>
                  {leaving && provider === 'github' && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                  {connected.length ? 'Add another' : 'Connect'}
                </Button>
              </li>
            </Surface>
          );
        })}
      </ul>
      <InlineError>{failure}</InlineError>

      {dialog === 'git' && (
        <GitConnectionDialog organization={organization} action="connect" onClose={() => { setDialog(undefined); }} onChange={git.refetch} />
      )}
      <AzureDevOpsConnectDialog organization={organization} returnPath={RETURN_PATH}
        open={dialog === 'azure'} onOpenChange={(open) => { if (!open) setDialog(undefined); }} />
    </div>
  );
}

// ---- People ----

/** The product's invitation form, one address at a time, with who is invited below it. */
export function InvitePeople({ welcome, autoFocus }: { welcome: Welcome; autoFocus?: boolean }) {
  const { email, setEmail, saving, invite, outcome } = useInviteUser(welcome.organization ?? '', welcome.refreshInvited, { inline: true });
  return (
    <div className="space-y-3">
      <form onSubmit={(event) => { event.preventDefault(); void invite(); }}>
        <InviteEmailField value={email} onChange={setEmail} autoFocus={autoFocus} action={
          <Button type="submit" variant="outline" disabled={!email.trim() || saving}>
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            Invite
          </Button>
        } />
      </form>
      {outcome && !outcome.ok && <InlineError>{outcome.message}</InlineError>}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">{outcome?.ok && outcome.message}</p>
      {welcome.invited.length > 0 && (
        <ul aria-label="Invited" className="flex flex-wrap gap-2">
          {welcome.invited.map((address) => (
            <li key={address} className="flex max-w-full items-center gap-1.5 rounded-full border border-gray-300/80 px-3 py-1 text-sm dark:border-white/10">
              <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
              <span className="truncate">{address}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- The way out ----

/** Into the organization, at the first useful action; with both tools chosen, the second beside it. */
export function FirstActions({ welcome }: { welcome: Welcome }) {
  const [first, second] = welcome.actions;
  const busy = welcome.finishing !== undefined;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <GradientButton ramp="app" disabled={busy} onClick={() => { welcome.finish(first.path); }} className="w-auto px-6 max-sm:w-full">
        {first.label} <ArrowRight className="ml-2 size-4" aria-hidden />
      </GradientButton>
      {second && (
        <Button variant="outline" className="max-sm:w-full" disabled={busy} onClick={() => { welcome.finish(second.path); }}>{second.label}</Button>
      )}
    </div>
  );
}

/** For an invited person who started to create an organization instead. */
export function BackToInvitations({ welcome }: { welcome: Welcome }) {
  const { length } = welcome.invitations;
  if (length === 0) return null;
  return <Button type="button" variant="ghost" onClick={welcome.stopCreating}>Back to your invitation{length > 1 && 's'}</Button>;
}

/** For a person who would rather join a team than create an organization. */
export function JoinInstead({ welcome }: { welcome: Welcome }) {
  return (
    <p className="text-sm text-muted-foreground">
      Does your team already use this Stackweaver?{' '}
      <TextButton onClick={welcome.ask}>Join your team</TextButton>
    </p>
  );
}

/** A button that reads as a link inside a sentence. */
export function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="link" className="h-auto p-0 text-violet-700 underline max-sm:h-auto dark:text-violet-400" onClick={onClick}>{children}</Button>
  );
}
