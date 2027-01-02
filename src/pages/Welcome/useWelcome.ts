// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The welcome page without any layout: who may do what, how far the person is, and every request. The
// three presentations share it, so they differ only in how they ask.

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { organizationInvitationsApi, organizationMembershipsApi, organizationsApi, vcsConnectionsApi } from '@/api/client';
import { welcomeApi, type WelcomeState, type WelcomeTool } from '@/api/welcome';
import { useOrganizationName } from '@/components/organizations/useOrganizationName';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useOrganizationInvitations } from '@/hooks/useOrganizationInvitations';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';
import { hasStatus } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { WELCOME_QUERY_KEY } from '@/hooks/useWelcomeState';
import { firstActions, type PictureState } from './model';

/** What a person answered before the organization exists. It stays in this browser tab. */
interface Draft {
  typed: string;
  tools: WelcomeTool[];
  step: 'name' | 'tools';
  /** They chose to create an organization, although an invitation waits or the page offers both. */
  creating: boolean;
}

const EMPTY: Draft = { typed: '', tools: ['opentofu', 'ansible'], step: 'name', creating: false };
const draftKey = (userId: string) => `welcome-draft:${userId}`;

function readDraft(userId: string): Draft {
  try {
    const saved = sessionStorage.getItem(draftKey(userId));
    return saved ? { ...EMPTY, ...JSON.parse(saved) as Partial<Draft> } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function useWelcome(state: WelcomeState) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { refreshOrganizations } = useOrganization();
  const { canCreateOrganizations, loading: accountLoading } = usePlatformAdmin();
  const invitationQuery = useOrganizationInvitations();
  const userId = session?.user.id ?? '';
  const [draft, setDraft] = useState(() => readDraft(userId));
  const [asking, setAsking] = useState(false);
  const name = useOrganizationName(draft.typed);

  const updateDraft = (patch: Partial<Draft>) => {
    setDraft((current) => {
      const next = { ...current, ...patch };
      sessionStorage.setItem(draftKey(userId), JSON.stringify(next));
      return next;
    });
  };
  const setState = (patch: Partial<WelcomeState>) => {
    queryClient.setQueryData<WelcomeState>(WELCOME_QUERY_KEY, (current) => ({ ...(current ?? state), ...patch }));
  };

  const invitations = invitationQuery.data ?? [];
  const loading = accountLoading || invitationQuery.isLoading;
  const { organization } = state;
  const screen = organization
    ? 'flow' as const
    : invitations.length > 0 && !draft.creating
      ? 'invited' as const
      : !canCreateOrganizations || asking ? 'ask' as const : 'flow' as const;

  const accept = useMutation({
    mutationFn: ({ id }: { id: string }) => organizationInvitationsApi.accept(id),
    onSuccess: async () => {
      await Promise.all([
        refreshOrganizations(),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['organization-invitations'] }),
      ]);
      // Last, because it takes this page away.
      await queryClient.invalidateQueries({ queryKey: WELCOME_QUERY_KEY, exact: true });
    },
    onError: async (error, { id }) => {
      if (!hasStatus(error, 404)) return;
      toast.error('This invitation is no longer available.');
      // The answer is enough to take it away, also when the list cannot be read again.
      queryClient.setQueriesData<typeof invitations>({ queryKey: ['organization-invitations'] },
        (current) => current?.filter((invitation) => invitation.id !== id));
      await invitationQuery.refetch();
    },
  });
  // The first look at a presentation. The API answers the same one to a second tab.
  const start = useQuery({
    queryKey: [...WELCOME_QUERY_KEY, 'start'],
    queryFn: async () => {
      const started = await welcomeApi.start().catch(async (error: unknown) => {
        // The person has an organization since this page read their state. What the API says now decides.
        const current = hasStatus(error, 409) ? await welcomeApi.get() : undefined;
        if (current === undefined || (current?.active && !current.variant)) throw error;
        return current;
      });
      queryClient.setQueryData(WELCOME_QUERY_KEY, started);
      return started;
    },
    // Not on the way into another organization: its invitation is gone before this page is.
    enabled: !loading && screen === 'flow' && !state.variant && !accept.isPending && !accept.isSuccess,
    retry: false,
  });

  const decline = useMutation({
    mutationFn: (id: string) => organizationInvitationsApi.decline(id),
    onSettled: () => { void invitationQuery.refetch(); },
  });

  const create = useMutation({
    mutationFn: async (tools: WelcomeTool[]) => {
      await welcomeApi.saveTools(tools);
      return await organizationsApi.create({ name: name.name }).catch((error: unknown) => {
        // A name somebody took in the meantime sends the person back to it, with the reason beside the field.
        if (name.refuse(error)) updateDraft({ step: 'name' });
        throw error;
      });
    },
    onSuccess: async (created, tools) => {
      sessionStorage.removeItem(draftKey(userId));
      setState({ active: true, organization: created.name, step: 'git', tools });
      await refreshOrganizations();
    },
  });
  // The API's own reason for a refusal; the name's stands beside the field.
  const refusal = [403, 409, 422].some((status) => hasStatus(create.error, status)) ? create.error?.message : undefined;

  const saveStep = (step: 'git' | 'people') => {
    if (!organization) return;
    setState({ step });
    // The step is only where a later visit goes on. When the page is no longer the current one, ask again.
    welcomeApi.saveStep(organization, step).catch(() => { void queryClient.invalidateQueries({ queryKey: WELCOME_QUERY_KEY, exact: true }); });
  };
  // The way back to the dashboard shows it at once, not this page until the next read has answered. It is
  // written when this page goes: while the next one still loads, the dashboard would show in its place.
  const ended = useRef<WelcomeState>(undefined);
  useMountEffect(() => () => { if (ended.current) queryClient.setQueryData(WELCOME_QUERY_KEY, ended.current); });
  const finish = useMutation<WelcomeState | undefined, Error, string>({
    mutationFn: async () => {
      // A person who is ready to work is never held here: a failure shows the page once more, later.
      return organization ? await welcomeApi.saveStep(organization, 'done').catch(() => undefined) : undefined;
    },
    onSuccess: async (finished, path) => {
      ended.current = finished;
      await navigate(path);
      if (!finished) await queryClient.invalidateQueries({ queryKey: WELCOME_QUERY_KEY, exact: true });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const git = useGitConnections(organization);
  const members = useQuery({
    queryKey: ['welcome-members', organization],
    queryFn: () => organizationMembershipsApi.list(organization ?? ''),
    enabled: !!organization,
  });
  const invited: string[] = (members.data?.data ?? [])
    .filter(({ status }) => status === 'invited')
    .map(({ user }) => String(user?.email ?? ''))
    .filter(Boolean);

  // An organization created outside this page has no answer here, so both ways on stay open.
  const saved = state.tools.length > 0 ? state.tools : EMPTY.tools;
  const tools = organization ? saved : draft.tools;
  const firstName = session?.user.given_name || session?.user.name?.split(' ')[0] || '';
  const email = session?.user.email ?? '';
  const picture: PictureState = {
    name: organization ?? name.name,
    tools,
    created: !!organization,
    git: git.connections.map((connection) => connection.account_name),
    people: invited,
    you: firstName || email,
  };

  return {
    loading,
    screen,
    variant: state.variant,
    startFailed: start.isError,
    retryStart: () => { void start.refetch(); },
    hello: firstName ? `, ${firstName}` : '',
    email,
    canCreate: canCreateOrganizations,

    invitations,
    invitationsFailed: invitationQuery.isError,
    checkingInvitations: invitationQuery.isFetching,
    retryInvitations: () => { void invitationQuery.refetch(); },
    accept,
    decline,

    /** Opens and closes the screen that says whom to ask for an invitation. */
    ask: () => { setAsking(true); updateDraft({ creating: false }); },
    stopAsking: () => { setAsking(false); },
    creating: draft.creating,
    startCreating: () => { updateDraft({ creating: true, step: 'name' }); },
    stopCreating: () => { updateDraft({ creating: false }); },

    organization,
    /** The question that is open. The last two exist only once the organization does. */
    step: organization ? (state.step === 'people' ? 'people' as const : 'git' as const) : draft.step,
    name: { ...name, setTyped: (typed: string) => { create.reset(); name.setTyped(typed); updateDraft({ typed }); } },
    tools,
    setTools: (next: WelcomeTool[]) => { updateDraft({ tools: next }); },
    goTo: (step: 'name' | 'tools') => { updateDraft({ step }); },
    create: (next: WelcomeTool[] = tools) => { updateDraft({ tools: next }); create.mutate(next); },
    creatingNow: create.isPending,
    createError: create.isError && name.state.kind !== 'problem' ? refusal ?? 'The organization was not created. Nothing is lost, try again.' : undefined,

    git,
    invited,
    refreshInvited: async () => { await members.refetch(); },
    saveStep,
    actions: firstActions(tools, git.connections.length > 0, organization ?? ''),
    finish: (path: string) => { finish.mutate(path); },
    finishing: finish.isPending ? finish.variables : undefined,
    picture,
  };
}

export type Welcome = ReturnType<typeof useWelcome>;

/** The organization's Git connections, and whether the API takes a plain Git server. */
function useGitConnections(organization: string | null) {
  const query = useQuery({
    queryKey: ['welcome-git', organization],
    queryFn: () => vcsConnectionsApi.listWithSupport(organization ?? ''),
    enabled: !!organization,
  });
  return {
    connections: query.data?.connections ?? [],
    supportsGit: query.data?.supportedProviders.includes('git') ?? false,
    loading: query.isLoading,
    failed: query.isError,
    refetch: () => { void query.refetch(); },
  };
}
