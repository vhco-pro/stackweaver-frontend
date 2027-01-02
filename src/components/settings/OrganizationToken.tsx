import { ReadError } from '@/components/layout/ReadError';
import { useRefetchOnWindowFocus } from '@/hooks/useRefetchOnWindowFocus';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { organizationsApi, type OrgToken } from '@/api/client';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Surface } from '@/components/ui/surface';
import { cn } from '@/lib/utils';
import { dangerOutline } from '@/lib/surfaces';
import { KeyRound, Copy, Trash2, Calendar, Loader2, CheckCircle2, RefreshCw, AlertTriangle } from 'lucide-react';
import { toast } from '@/lib/toast';
import { expiryStatus } from './agentTokenRotation';

/**
 * OrganizationToken manages an organization's single API token: a powerful automation credential. It
 * shows the token metadata (created / last used / expiry), lets an org owner generate or regenerate it,
 * and reveals the secret value exactly once. Data fetching uses React Query. Mirrors the show-once
 * pattern of the API Keys page.
 *
 * Handles both variants that share the org authentication-token endpoint: the default organization
 * token (tfe_organization_token) and, when tokenType='audit-trails', the distinct read-only audit-trail
 * token singleton (tfe_audit_trail_token). label ('organization' / 'audit trail') drives the copy.
 */
type OrganizationTokenProps = { orgName: string; tokenType?: string; label?: string };

export function OrganizationToken(props: OrganizationTokenProps) {
  return <OrganizationTokenCard key={JSON.stringify([props.orgName, props.tokenType])} {...props} />;
}

function OrganizationTokenCard({ orgName, tokenType, label = 'organization' }: OrganizationTokenProps) {
  const mounted = useRef(false);
  useMountEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  });
  const queryClient = useQueryClient();
  const [revealed, setRevealed] = useState<OrgToken | null>(null);
  // The action waiting on its confirmation dialog.
  const [confirming, setConfirming] = useState<'regenerate' | 'revoke' | null>(null);
  const queryKey = ['orgToken', orgName, tokenType ?? 'default'];

  const { data: token, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: () => organizationsApi.getToken(orgName, tokenType),
    enabled: !!orgName,
    refetchOnWindowFocus: 'always',
  });
  useRefetchOnWindowFocus(refetch, !!orgName);

  const createMutation = useMutation({
    mutationFn: () => organizationsApi.createToken(orgName, tokenType),
    onSuccess: (created) => {
      setRevealed(created);
      queryClient.setQueryData(queryKey, { ...created, token: undefined });
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : `Failed to generate ${label} token`);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => organizationsApi.deleteToken(orgName, tokenType),
    onSuccess: () => {
      setRevealed(null);
      toast.success(`${label.charAt(0).toUpperCase() + label.slice(1)} token revoked`);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : `Failed to revoke ${label} token`);
    },
  });

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Token copied to clipboard');
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  const generate = async () => {
    const latest = await refetch();
    if (!mounted.current) return;
    if (latest.isError) {
      toast.error('Could not check for an existing token. Nothing was generated.');
    } else if (latest.data) {
      setConfirming('regenerate');
    } else if (latest.data === null) {
      createMutation.mutate();
    }
  };

  const revoke = () => {
    setConfirming('revoke');
  };

  const closeConfirm = (open: boolean) => {
    if (!open) setConfirming(null);
  };

  const formatDate = (s?: string) => (s ? new Date(s).toLocaleDateString() : 'Never');
  const expired = expiryStatus(token?.expired_at)?.expired;

  return (
    <div className="space-y-4">
      {/* Newly generated token - shown once */}
      {revealed?.token && (
        <div className={cn(
          'rounded-2xl bg-gradient-to-br from-green-500/20 via-green-500/10 to-transparent',
          'dark:from-green-500/10 dark:via-green-500/5',
          'backdrop-blur-md border border-green-500/30 dark:border-green-500/20 p-6 shadow-lg shadow-green-500/20'
        )}>
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 className="h-5 w-5 text-green-500" />
            <h3 className="text-lg font-semibold text-green-400">{label.charAt(0).toUpperCase() + label.slice(1)} token generated</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            Copy it now - you won't be able to see it again after closing this message.
          </p>
          <div className="flex items-center gap-2 mb-4">
            <code className="flex-1 px-3 py-2 rounded-lg bg-white/5 dark:bg-black/10 border border-white/10 text-sm font-mono break-all">
              {revealed.token}
            </code>
            <Button variant="outline" size="sm" onClick={() => { void copyToClipboard(revealed.token ?? ''); }} className="gap-2">
              <Copy className="h-4 w-4" /> Copy
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={() => { setRevealed(null); }} className="w-full">
            I've copied the token
          </Button>
        </div>
      )}

      {/* Current token state */}
      {isLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
      ) : isError ? (
        <ReadError message={`Could not load the ${label} token`} fetching={isFetching} retry={() => { void refetch(); }} />
      ) : token ? (
        <Surface variant="panel" glow="purple" className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-500">
                <KeyRound className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="font-semibold">{expired ? 'Expired' : 'Active'}</div>
                <div className="flex flex-wrap items-center gap-4 mt-1 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1"><Calendar className="h-3 w-3" /> Created {formatDate(token.created_at)}</span>
                  <span>Last used: {token.last_used_at ? formatDate(token.last_used_at) : 'Never'}</span>
                  {token.expired_at && <span className="text-orange-500">{expired ? 'Expired' : 'Expires'} {formatDate(token.expired_at)}</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => { setConfirming('regenerate'); }} disabled={createMutation.isPending} className="gap-2">
                {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Regenerate
              </Button>
              <Button variant="outline" size="sm" onClick={revoke} disabled={deleteMutation.isPending} className={cn(dangerOutline, 'gap-2')}>
                {deleteMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Revoke
              </Button>
            </div>
          </div>
        </Surface>
      ) : (
        <Surface variant="panel" glow="none" className="p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <AlertTriangle className="h-4 w-4 text-muted-foreground" />
            No {label} token yet.
          </div>
          <GradientButton ramp="app" onClick={() => { void generate(); }} disabled={createMutation.isPending || isFetching || token !== null}
            className="w-auto px-4 py-2 gap-2">
            {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            Generate token
          </GradientButton>
        </Surface>
      )}

      <ConfirmDialog
        open={confirming === 'regenerate'}
        onOpenChange={closeConfirm}
        title={`Regenerate ${label} token?`}
        description={`Regenerate the ${label} token? The current token will stop working immediately.`}
        confirmLabel="Regenerate"
        variant="destructive"
        onConfirm={() => {
          setConfirming(null);
          createMutation.mutate();
        }}
      />
      <ConfirmDialog
        open={confirming === 'revoke'}
        onOpenChange={closeConfirm}
        title={`Revoke ${label} token?`}
        description={`Revoke the ${label} token? Any automation using it will stop working immediately.`}
        confirmLabel="Revoke"
        variant="destructive"
        onConfirm={() => {
          setConfirming(null);
          deleteMutation.mutate();
        }}
      />
    </div>
  );
}
