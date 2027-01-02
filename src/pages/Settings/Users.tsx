// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Plus, Trash2, Edit, Users as UsersIcon, Bell } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader, type PageListState } from '@/components/layout/PageHeader';
import { ReadError } from '@/components/layout/ReadError';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { InviteUserDialog } from '@/components/settings/InviteUserDialog';
import { Badge } from '@/components/ui/badge';
import { organizationMembershipsApi, teamsApi, type Organization, type OrganizationMembership, type Team, type TeamUser } from '@/api/client';
import { apiErrorDetail } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/contexts/AuthContext';
import { Loader2 } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Field, FieldHint } from '@/components/ui/field';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';
import { countNoun } from '@/pages/Ansible/run-viewer/status';

// The Teams tab owns this list. The page reads the same cache entry to know whether that tab
// has anything to list, which decides where the "Create Team" action shows.
const teamsQueryOptions = (orgName: string) => ({
  queryKey: ['teams', orgName],
  queryFn: async () => {
    const response = await teamsApi.list(orgName);
    return response.data || [];
  },
});

export default function UsersSettings() {
  const { orgName } = useParams<{ orgName: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canManageTeams, permissions, isOrganizationOwner } = usePermissions(orgName);
  // Until the permissions are known the control stays, and the API decides.
  const mayRemoveOwners = !permissions || isOrganizationOwner;
  const { session } = useAuth();
  const [chosenTab, setActiveTab] = useState('users');
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showCreateTeamDialog, setShowCreateTeamDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [selectedMembership, setSelectedMembership] = useState<OrganizationMembership | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data: membershipData, isLoading: loading, isFetching: fetchingMemberships, refetch: refetchMemberships } = useQuery({
    queryKey: ['memberships', orgName],
    queryFn: async () => {
      try {
        const response = await organizationMembershipsApi.list(orgName!);
        return { memberships: response.data || [], hasManageAccess: true as boolean | null, error: null as string | null };
      } catch (err) {
        const errorWithStatus = err as Error & { status?: number };
        if (errorWithStatus?.status === 403) {
          return { memberships: [] as OrganizationMembership[], hasManageAccess: false as boolean | null, error: null as string | null };
        }
        const errorMessage = err instanceof Error ? err.message : 'Failed to load organization members';
        toast.error(errorMessage);
        return { memberships: [] as OrganizationMembership[], hasManageAccess: null as boolean | null, error: errorMessage };
      }
    },
    enabled: !!orgName,
    retry: false,
  });

  const memberships = membershipData?.memberships ?? [];
  const hasManageAccess = membershipData?.hasManageAccess ?? null;
  const error = membershipData?.error ?? null;
  const activeTab = hasManageAccess === false ? 'teams' : chosenTab;

  // Only read while the Teams tab is open, which is when the tab itself fetches the list.
  const { data: teams = [], isLoading: teamsLoading, isError: teamsFailed } = useQuery({
    ...teamsQueryOptions(orgName ?? ''),
    enabled: !!orgName && activeTab === 'teams',
  });

  const handleDelete = async () => {
    if (!selectedMembership) return;

    try {
      setDeleting(true);
      await organizationMembershipsApi.delete(selectedMembership.id);
      toast.success(selectedMembership.status === 'invited' ? 'Invitation withdrawn' : 'User removed successfully');
      setShowDeleteDialog(false);
      setSelectedMembership(null);
      // The session names the signed-in person by email alone: its id is the browser session's. Their
      // organization leaves the list here, so that it stays away when the list cannot be read again.
      const ownEmail = session?.user.email.toLowerCase();
      if (ownEmail && selectedMembership.user?.email.toLowerCase() === ownEmail) {
        queryClient.setQueryData<Organization[]>(['organizations'], (known) => known?.filter((org) => org.name !== orgName));
      }
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
      const organizations = queryClient.getQueryData<Organization[]>(['organizations']);
      if (organizations && !organizations.some((org) => org.name === orgName)) {
        await navigate('/organizations', { replace: true });
        return;
      }
      await refetchMemberships();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to remove user';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const openDeleteDialog = (membership: OrganizationMembership) => {
    setSelectedMembership(membership);
    setShowDeleteDialog(true);
  };

  const withdrawingInvitation = selectedMembership?.status === 'invited';

  if (!orgName) {
    return (
      <div className="space-y-8">
        <div className="text-center py-12">
          <p className="text-muted-foreground">Organization name is required</p>
        </div>
      </div>
    );
  }

  const backTo = { to: `/app/${orgName}/settings`, label: 'Back to Settings' };

  // One action that follows the open tab. It is defined once and handed to the header and to the
  // open tab's empty-state card: the header does not render it while that tab has nothing to
  // list, so the action never appears twice.
  const showPrimaryAction = activeTab === 'users'
    ? hasManageAccess === true
    : canManageTeams || isOrganizationOwner || (hasManageAccess === true && !permissions);
  const primaryAction = showPrimaryAction ? (
    <GradientButton
      ramp="app"
      onClick={() => {
        if (activeTab === 'users') {
          setShowAddDialog(true);
        } else {
          setShowCreateTeamDialog(true);
        }
      }}
      className="w-auto px-4 py-2"
    >
      <Plus className="h-4 w-4 mr-2" />
      {activeTab === 'users' ? 'Invite User' : 'Create Team'}
    </GradientButton>
  ) : undefined;
  const usersListState: PageListState = loading ? 'loading' : error ? 'error' : memberships.length === 0 ? 'empty' : 'ready';
  const teamsListState: PageListState = teamsLoading ? 'loading' : teamsFailed ? 'error' : teams.length === 0 ? 'empty' : 'ready';
  const listState = activeTab === 'users' ? usersListState : teamsListState;

  // Show loading state
  if (loading && hasManageAccess === null) {
    return (
      <Page ramp="app" className="space-y-8">
        <PageHeader
          icon={UsersIcon}
          title="Users & Teams"
          subtitle="Manage organization members and teams"
          backTo={backTo}
          action={primaryAction}
          listState="loading"
        />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </Page>
    );
  }

  return (
    <Page ramp="app" className="space-y-8">
      <PageHeader
        icon={UsersIcon}
        title="Users & Teams"
        subtitle={hasManageAccess === false ? 'Browse organization teams and their members' : 'Manage organization members and teams'}
        backTo={backTo}
        action={primaryAction}
        listState={listState}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList>
          {hasManageAccess !== false && <TabsTrigger value="users">Users</TabsTrigger>}
          <TabsTrigger value="teams">Teams</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-6">
          {/* Error Message */}
          {error && (
            <ReadError message={error} retry={() => { void refetchMemberships(); }} fetching={fetchingMemberships} />
          )}

          {/* Loading State */}
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : error ? null : memberships.length === 0 ? (
            <PageEmptyState
              icon={UsersIcon}
              title="No users found"
              description="Add users to get started"
              action={primaryAction}
            />
          ) : (
            /* Members Table */
            <div className="border rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Teams</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {memberships.map((membership) => (
                    <TableRow key={membership.id}>
                      <TableCell className="font-medium">
                        {membership.user?.email || 'N/A'}
                      </TableCell>
                      <TableCell>
                        {membership.user?.name || '-'}
                      </TableCell>
                      <TableCell>
                        {membership.status === 'invited' ? (
                          <Badge variant="outline" className="border-yellow-500 text-yellow-600 dark:text-yellow-400">
                            Pending Invitation
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-green-500 text-green-600 dark:text-green-400">
                            Active
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {membership.teams && membership.teams.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {membership.teams.map(team => (
                              <Badge key={team.id} variant="outline" className="text-xs">
                                {team.name}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground italic">No teams</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={membership.status === 'invited'
                              ? `Withdraw invitation for ${membership.user?.email || 'user'}`
                              : `Remove ${membership.user?.email || 'user'}`}
                            title={membership.status === 'invited' ? 'Withdraw invitation' : undefined}
                            disabled={!mayRemoveOwners && membership.teams?.some((team) => team.name === 'owners')}
                            onClick={() => openDeleteDialog(membership)}
                            className={dangerGhostIcon}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Delete User Dialog */}
          <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>{withdrawingInvitation ? 'Withdraw invitation' : 'Remove User'}</DialogTitle>
            <DialogDescription>
              {withdrawingInvitation
                ? `Withdraw the invitation for ${selectedMembership?.user?.email || 'this address'}?`
                : `Remove ${selectedMembership?.user?.email || 'this user'} from the organization? This action cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDelete(); }}
              disabled={deleting}
            >
              {deleting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {withdrawingInvitation ? 'Withdrawing...' : 'Removing...'}
                </>
              ) : (
                withdrawingInvitation ? 'Withdraw invitation' : 'Remove User'
              )}
            </Button>
          </DialogFooter>
        </PageDialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="teams">
          <TeamsTab
            orgName={orgName}
            showCreateDialog={showCreateTeamDialog}
            setShowCreateDialog={setShowCreateTeamDialog}
            createAction={primaryAction}
          />
        </TabsContent>
      </Tabs>

      {/* Outside the tabs, so an address that was typed and not sent survives a change of tab. */}
      <InviteUserDialog organization={orgName} open={showAddDialog} onOpenChange={setShowAddDialog} onInvited={refetchMemberships} />
    </Page>
  );
}

// The Ansible resources a team may be given access to one by one.
const ANSIBLE_RESOURCES = [
  { resource: 'playbooks', manageLabel: 'Manage playbooks', manageHint: 'Create, update, delete, and sync playbooks', readLabel: 'Read playbooks' },
  { resource: 'inventories', manageLabel: 'Manage inventories', manageHint: 'Create, update, delete, and sync inventories', readLabel: 'Read inventories' },
  { resource: 'credentials', manageLabel: 'Manage credentials', manageHint: 'Create, update, and delete credentials', readLabel: 'Read credentials' },
  { resource: 'job-templates', manageLabel: 'Manage job templates', manageHint: 'Create, update, and delete job templates', readLabel: 'Read job templates' },
  { resource: 'jobs', manageLabel: 'Execute jobs', manageHint: 'Launch, cancel, and relaunch job runs', readLabel: 'Read jobs' },
  { resource: 'schedules', manageLabel: 'Manage schedules', manageHint: 'Create, update, enable, and disable schedules', readLabel: 'Read schedules' },
];

// The group a permission is chosen in, or the permission itself when it is a choice of its own.
function accessGroup(name: string): string {
  if (name.includes('ansible')) return 'ansible';
  if (name === 'manage-projects' || name === 'read-projects') return 'projects';
  if (name === 'manage-workspaces' || name === 'read-workspaces') return 'workspaces';
  if (name === 'manage-organization-access' || name === 'manage-teams' || name === 'manage-membership') return 'teams';
  return name;
}

type AccessLevel = 'none' | 'read' | 'manage';
const accessLevels: AccessLevel[] = ['none', 'read', 'manage'];

// What a permission of the Create Team form includes, the widest first.
const includedAccess = [
  { name: 'manage-projects', label: 'Manage Projects', includes: ['manage-workspaces', 'read-projects', 'read-workspaces'] },
  { name: 'manage-workspaces', label: 'Manage Workspaces', includes: ['read-workspaces'] },
  { name: 'read-projects', label: 'Read Projects', includes: ['read-workspaces'] },
];

// The teams every organization is created with. The API refuses to rename or delete them.
const isSystemTeam = (name: string | undefined) => name === 'owners' || name === 'viewers';

// Whether the API reports that the caller may not do this to the team.
const mayNot = (team: Team | null, permission: string) => team?.permissions?.[permission] === false;

const accessHint = "Changing a team's organization access needs the Manage organization access permission.";

// Whether the API has the SSO provider ID: it returns the key on every team, null when unset, and
// an API from before the attribute returns no such key. An organization always has its owners
// team, so an empty list says nothing and counts as an API without it.
const apiHasSSOProvider = (teams: Team[]) => teams.some((team) => 'sso-provider-id' in team);

// The owners team takes no SSO mapping; its members are managed by hand.
const takesSSOMapping = (name: string | undefined) => name !== 'owners';

const canUpdateTeamMembership = (team: Team | null) => team?.permissions?.['can-update-membership'] === true;

// Teams Tab Component (extracted from Teams.tsx)
function TeamsTab({ orgName, showCreateDialog, setShowCreateDialog, createAction }: {
  orgName: string;
  showCreateDialog: boolean;
  setShowCreateDialog: (open: boolean) => void;
  /** The page's primary action, shown in the empty-state card while there are no teams. */
  createAction?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const { data: teams = [], isLoading: loading, isError: loadFailed, refetch: refetchTeams } = useQuery(teamsQueryOptions(orgName));
  // The access lists of projects and workspaces name the teams and hold what they inherit.
  const refreshTeams = () => {
    void refetchTeams();
    void queryClient.invalidateQueries({ queryKey: ['team-access'] });
  };

  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showMembersDialog, setShowMembersDialog] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const canManageMembers = canUpdateTeamMembership(selectedTeam);
  
  // Form state
  const [newTeamName, setNewTeamName] = useState('');
  // A new team is secret unless its creator says otherwise, and creating a secret team takes the
  // secret teams permission beside one that manages teams (owners hold both). The dialog starts on
  // what the user may create, and keeps a choice once the user makes one.
  // Until the permissions are known the dialog offers no visibility to submit: a guess of
  // Organization would show a team to more people than its creator may have meant.
  const { permissions, isOrganizationOwner, loading: permissionsLoading, error: permissionsError, refresh: retryPermissions } = usePermissions(orgName);
  const permissionsKnown = permissions !== null;
  const mayGrantAccess = !permissions || isOrganizationOwner || permissions['org:manage-organization-access'];
  const mayCreateSecretTeams = Boolean(
    permissions?.['org:access-secret-teams'] &&
    (permissions['org:manage-teams'] || permissions['org:manage-membership'] || permissions['org:manage-organization-access']),
  );
  // Making a team secret takes the same permission, or membership of that team. A secret one may stay so.
  const secretTakesMembership = permissionsKnown && !mayCreateSecretTeams && selectedTeam?.visibility === 'organization';
  const membershipList = useQuery({
    queryKey: ['allMemberships', orgName],
    queryFn: async () => {
      const response = await organizationMembershipsApi.list(orgName);
      return response.data || [];
    },
    enabled: (showMembersDialog && canManageMembers) || (showEditDialog && secretTakesMembership),
    staleTime: 0, // someone may have joined the organization since the page was opened
  });
  const ownEmail = useAuth().session?.user.email.toLowerCase();
  const mayMakeSecret = mayCreateSecretTeams || selectedTeam?.visibility === 'secret' || (secretTakesMembership && !!ownEmail &&
    !!membershipList.data?.some((m) => m.user?.email.toLowerCase() === ownEmail && m.teams?.some((t) => t.id === selectedTeam?.id)));
  const [chosenTeamVisibility, setChosenTeamVisibility] = useState<'organization' | 'secret' | null>(null);
  const newTeamVisibility = mayCreateSecretTeams ? (chosenTeamVisibility ?? 'secret') : 'organization';
  const [newTeamSSOID, setNewTeamSSOID] = useState<string>('');
  const [newTeamSSOProvider, setNewTeamSSOProvider] = useState<string>('');
  const [createError, setCreateError] = useState('');
  const hasSSOProvider = apiHasSSOProvider(teams);
  const [newTeamOrgAccess, setNewTeamOrgAccess] = useState<Record<string, boolean>>({
    'manage-policies': false,
    'manage-policy-overrides': false,
    'manage-workspaces': false,
    'manage-vcs-settings': false,
    'manage-providers': false,
    'manage-modules': false,
    'manage-run-tasks': false,
    'manage-projects': false,
    'read-workspaces': false,
    'read-projects': false,
    'manage-membership': false,
    'manage-teams': false,
    'manage-organization-access': false,
    'access-secret-teams': false,
    'manage-agent-pools': false,
  });

  const [openedOrgAccess, setOpenedOrgAccess] = useState<Record<string, boolean> | null>(null);
  const [editingTeamName, setEditingTeamName] = useState('');
  const [editingTeamVisibility, setEditingTeamVisibility] = useState<'organization' | 'secret'>('secret');
  const [editingTeamSSOID, setEditingTeamSSOID] = useState<string>('');
  const [editingTeamSSOProvider, setEditingTeamSSOProvider] = useState<string>('');
  const [editError, setEditError] = useState('');
  // Set after a create whose answer came from an API without the provider attribute: the team
  // exists, and saving sends the provider alone.
  const [providerOnly, setProviderOnly] = useState(false);
  
  // Organization access structured like TFE
  const [editingProjectPermission, setEditingProjectPermission] = useState<AccessLevel>('none');
  const [editingWorkspacePermission, setEditingWorkspacePermission] = useState<AccessLevel>('none');
  // Apply the minimum when the project choice changes. An existing unpaired grant can be left alone.
  const projectPermissionChanged = openedOrgAccess !== null && (
    openedOrgAccess['manage-projects'] !== (editingProjectPermission === 'manage') ||
    openedOrgAccess['read-projects'] !== (editingProjectPermission === 'read')
  );
  const effectiveEditingWorkspacePermission = projectPermissionChanged &&
    accessLevels.indexOf(editingWorkspacePermission) < accessLevels.indexOf(editingProjectPermission)
    ? editingProjectPermission
    : editingWorkspacePermission;
  const [editingTeamPermission, setEditingTeamPermission] = useState<'none' | 'manage-membership' | 'manage-teams' | 'manage-organization-access'>('none');
  const [editingAccessSecretTeams, setEditingAccessSecretTeams] = useState(false);
  const [editingManagePolicies, setEditingManagePolicies] = useState(false);
  const [editingManagePolicyOverrides, setEditingManagePolicyOverrides] = useState(false);
  const [editingManageRunTasks, setEditingManageRunTasks] = useState(false);
  const [editingManageVCSSettings, setEditingManageVCSSettings] = useState(false);
  const [editingManageAgentPools, setEditingManageAgentPools] = useState(false);
  const [editingManagePrivateRegistry, setEditingManagePrivateRegistry] = useState(false);
  const [editingManageModules, setEditingManageModules] = useState(false);
  const [editingManageProviders, setEditingManageProviders] = useState(false);

  // Ansible permissions: parent radio (none/read/manage) + fine-grained checkboxes
  const [editingAnsiblePermission, setEditingAnsiblePermission] = useState<'none' | 'read' | 'manage' | 'custom'>('none');
  // The per-resource permissions of Custom, by their API names.
  const [editingAnsibleAccess, setEditingAnsibleAccess] = useState<Record<string, boolean>>({});

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [updatingMembers, setUpdatingMembers] = useState(false);
  

  const membersKey = ['teamMembers', orgName, selectedTeam?.id];
  const membersQuery = useQuery({
    queryKey: membersKey,
    queryFn: () => teamsApi.listMembers(selectedTeam!.id),
    enabled: showMembersDialog && !!selectedTeam,
    staleTime: 0,
  });

  const handleCreate = async () => {
    if (!orgName || !newTeamName.trim()) {
      toast.error('Team name is required');
      return;
    }

    try {
      setSaving(true);
      
      const manageWorkspaces = newTeamOrgAccess['manage-workspaces'] || newTeamOrgAccess['manage-projects'];
      const orgAccess = {
        ...newTeamOrgAccess,
        'manage-workspaces': manageWorkspaces,
        'read-workspaces': newTeamOrgAccess['read-workspaces'] || (newTeamOrgAccess['read-projects'] && !manageWorkspaces),
      };

      setCreateError('');
      const provider = hasSSOProvider ? newTeamSSOProvider.trim() : '';
      const created = await teamsApi.create(orgName, {
        name: newTeamName.trim(),
        visibility: newTeamVisibility,
        'sso-team-id': newTeamSSOID.trim() || null,
        ...(provider && { 'sso-provider-id': provider }),
        'organization-access': Object.values(orgAccess).some(Boolean) ? orgAccess : undefined,
      });
      // A list from this API and a create answered by the one before it can meet during an
      // upgrade: that API created the team and ignored the provider. The team exists, so the form
      // moves on to editing it and saving sends the provider alone, never a second create.
      const providerIgnored = provider !== '' && !('sso-provider-id' in created);
      if (providerIgnored) {
        openEditDialog(created);
        setEditingTeamSSOProvider(provider);
        setProviderOnly(true);
        setEditError('The team was created, but its SSO provider ID was not saved. Save again to set it.');
      } else {
        toast.success('Team created successfully');
      }
      setShowCreateDialog(false);
      setNewTeamName('');
      setChosenTeamVisibility(null);
      setNewTeamSSOID('');
      setNewTeamSSOProvider('');
      setNewTeamOrgAccess({
        'manage-policies': false,
        'manage-policy-overrides': false,
        'manage-workspaces': false,
        'manage-vcs-settings': false,
        'manage-providers': false,
        'manage-modules': false,
        'manage-run-tasks': false,
        'manage-projects': false,
        'read-workspaces': false,
        'read-projects': false,
        'manage-membership': false,
        'manage-teams': false,
        'manage-organization-access': false,
        'access-secret-teams': false,
        'manage-agent-pools': false,
      });
      void refetchTeams();
    } catch (err) {
      const errorMessage = apiErrorDetail(err, 'Could not create team');
      setCreateError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const newTeamAccessChoice = (name: string, label: string) => {
    const id = `org-access-${name}`;
    const source = includedAccess.find(choice => newTeamOrgAccess[choice.name] && choice.includes.includes(name));
    return (
      <div className="space-y-1">
        <div className="flex items-center space-x-2">
          <Checkbox
            id={id}
            checked={newTeamOrgAccess[name] || source !== undefined}
            disabled={source !== undefined}
            aria-describedby={source && `${id}-source`}
            onCheckedChange={(checked) => setNewTeamOrgAccess(current => ({ ...current, [name]: checked === true }))}
          />
          <Label variant="choice" htmlFor={id}>{label}</Label>
        </div>
        {source && <p id={`${id}-source`} className="pl-6 text-xs text-muted-foreground">Included with {source.label}</p>}
      </div>
    );
  };

  const chooseWorkspacePermission = (level: AccessLevel) => {
    setEditingWorkspacePermission(level);
    if (accessLevels.indexOf(editingProjectPermission) > accessLevels.indexOf(level)) {
      setEditingProjectPermission(level);
    }
  };

  const editedOrgAccess = (): Record<string, boolean> => {
    // Convert TFE-style structure back to API format
    // Send ALL fields (both true and false) so backend can properly clear unchecked permissions
    const orgAccess: Record<string, boolean> = {};
    
    // Project permissions (mutually exclusive)
    orgAccess['manage-projects'] = editingProjectPermission === 'manage';
    orgAccess['read-projects'] = editingProjectPermission === 'read';
    
    // Workspace permissions (mutually exclusive)
    orgAccess['manage-workspaces'] = effectiveEditingWorkspacePermission === 'manage';
    orgAccess['read-workspaces'] = effectiveEditingWorkspacePermission === 'read';
    
    // Team permissions (mutually exclusive)
    orgAccess['manage-organization-access'] = editingTeamPermission === 'manage-organization-access';
    orgAccess['manage-teams'] = editingTeamPermission === 'manage-teams';
    orgAccess['manage-membership'] = editingTeamPermission === 'manage-membership';
    
    // Settings permissions (checkboxes)
    orgAccess['access-secret-teams'] = editingAccessSecretTeams;
    orgAccess['manage-policies'] = editingManagePolicies;
    orgAccess['manage-policy-overrides'] = editingManagePolicyOverrides;
    orgAccess['manage-run-tasks'] = editingManageRunTasks;
    orgAccess['manage-vcs-settings'] = editingManageVCSSettings;
    orgAccess['manage-agent-pools'] = editingManageAgentPools;
    
    // Private registry permissions (checkboxes)
    orgAccess['manage-modules'] = editingManageModules;
    orgAccess['manage-providers'] = editingManageProviders;

    // Ansible permissions
    orgAccess['manage-ansible'] = editingAnsiblePermission === 'manage';
    orgAccess['read-ansible'] = editingAnsiblePermission === 'read';
    // Every per-resource permission is sent, so one that is not chosen is taken away. Managing a
    // resource includes reading it, and the API stores one of the two.
    for (const { resource } of ANSIBLE_RESOURCES) {
      const custom = editingAnsiblePermission === 'custom';
      const manage = custom && (editingAnsibleAccess[`manage-ansible-${resource}`] ?? false);
      orgAccess[`manage-ansible-${resource}`] = manage;
      orgAccess[`read-ansible-${resource}`] = custom && !manage && (editingAnsibleAccess[`read-ansible-${resource}`] ?? false);
    }
    return orgAccess;
  };

  // The access the dialog opened with, taken on its first render.
  if (showEditDialog && openedOrgAccess === null) setOpenedOrgAccess(editedOrgAccess());

  // The permissions this edit changes, or undefined when it changes none. The dialog shows one choice
  // per group where a team may hold several, so a group the edit leaves alone is not sent and keeps
  // what is stored. A group it changes is sent whole, so nothing of the old choice stays behind.
  const changedOrgAccess = (): Record<string, boolean> | undefined => {
    const edited = Object.entries(editedOrgAccess());
    const changed = new Set(edited.filter(([name, on]) => openedOrgAccess?.[name] !== on).map(([name]) => accessGroup(name)));
    return changed.size > 0 ? Object.fromEntries(edited.filter(([name]) => changed.has(accessGroup(name)))) : undefined;
  };

  const handleEdit = async () => {
    if (!selectedTeam) return;

    try {
      setSaving(true);

      setEditError('');
      const provider = editingTeamSSOProvider.trim();
      // Without the provider attribute the form sends what it always has. With it, the owners team
      // gets neither SSO attribute, a cleared group ID goes as "", and the
      // provider goes only when it changed, "" to clear it.
      const sso: { 'sso-team-id'?: string | null; 'sso-provider-id'?: string } = {};
      if (!hasSSOProvider) {
        sso['sso-team-id'] = editingTeamSSOID.trim() || null;
      } else if (takesSSOMapping(selectedTeam.name)) {
        // A field counts as changed by what was typed, compared with what was loaded as it was
        // loaded: sync matches the stored string exactly, so an untouched field is never rewritten.
        if (editingTeamSSOID !== (selectedTeam['sso-team-id'] ?? '')) {
          sso['sso-team-id'] = editingTeamSSOID.trim();
        }
        if (providerOnly || editingTeamSSOProvider !== (selectedTeam['sso-provider-id'] ?? '')) {
          sso['sso-provider-id'] = provider;
        }
      }
      const updated = await teamsApi.update(selectedTeam.id, providerOnly ? { 'sso-provider-id': provider } : {
        name: editingTeamName,
        visibility: editingTeamVisibility,
        ...sso,
        'organization-access': changedOrgAccess(),
      });
      // An answer without the key came from an API that ignored the provider: keep the form open
      // with what was typed, so saving again repeats the update.
      if ((providerOnly || 'sso-provider-id' in sso) && !('sso-provider-id' in updated)) {
        setEditError('The SSO provider ID was not saved. Save again to retry.');
        refreshTeams();
        return;
      }
      toast.success('Team updated successfully');
      setShowEditDialog(false);
      setSelectedTeam(null);
      setProviderOnly(false);
      refreshTeams();
    } catch (err) {
      const errorMessage = apiErrorDetail(err, 'Could not update team');
      setEditError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedTeam) return;

    try {
      setDeleting(true);
      await teamsApi.delete(selectedTeam.id);
      toast.success('Team deleted successfully');
      setShowDeleteDialog(false);
      setSelectedTeam(null);
      refreshTeams();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete team';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const handleUpdateMembers = async (membershipIdsToAdd: string[], membershipIdsToRemove: string[], emailsToRemove: string[]) => {
    if (!selectedTeam || !membersQuery.isSuccess || membersQuery.isFetching) return false;

    let wroteMembers = false;
    try {
      setUpdatingMembers(true);

      // Add members
      if (membershipIdsToAdd.length > 0) {
        await teamsApi.addOrganizationMemberships(selectedTeam.id, membershipIdsToAdd);
        wroteMembers = true;
      }

      // Before the members: the API counts these people as owners too, so the other order could
      // leave the owners team with nobody from the organization.
      if (emailsToRemove.length > 0) {
        await teamsApi.removeUsers(selectedTeam.id, emailsToRemove);
        wroteMembers = true;
      }

      // Remove members
      if (membershipIdsToRemove.length > 0) {
        await teamsApi.removeOrganizationMemberships(selectedTeam.id, membershipIdsToRemove);
        wroteMembers = true;
      }

      toast.success('Team members updated successfully');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Error updating team members';
      toast.error(errorMessage);
    } finally {
      await queryClient.invalidateQueries({ queryKey: membersKey, exact: true });
      void refetchTeams();
      void queryClient.invalidateQueries({ queryKey: ['memberships', orgName] });
      void queryClient.invalidateQueries({ queryKey: ['allMemberships', orgName] });
      setUpdatingMembers(false);
    }
    return wroteMembers;
  };

  const openEditDialog = (team: Team) => {
    if (!orgName) return;
    setOpenedOrgAccess(null);
    setSelectedTeam(team);
    setEditingTeamName(team.name);
    setEditingTeamVisibility(team.visibility);
    setEditingTeamSSOID(team['sso-team-id'] || '');
    setEditingTeamSSOProvider(team['sso-provider-id'] || '');
    setEditError('');
    setProviderOnly(false);
    
    // Initialize organization access permissions from team data - convert to TFE-style structure
    const orgAccess = team['organization-access'] || {};
    
    // Project permissions: check if manage-projects or read-projects
    if (orgAccess['manage-projects']) {
      setEditingProjectPermission('manage');
    } else if (orgAccess['read-projects']) {
      setEditingProjectPermission('read');
    } else {
      setEditingProjectPermission('none');
    }
    
    // Workspace permissions: check if manage-workspaces or read-workspaces
    if (orgAccess['manage-workspaces']) {
      setEditingWorkspacePermission('manage');
    } else if (orgAccess['read-workspaces']) {
      setEditingWorkspacePermission('read');
    } else {
      setEditingWorkspacePermission('none');
    }
    
    // Team permissions: check in order of precedence
    if (orgAccess['manage-organization-access']) {
      setEditingTeamPermission('manage-organization-access');
    } else if (orgAccess['manage-teams']) {
      setEditingTeamPermission('manage-teams');
    } else if (orgAccess['manage-membership']) {
      setEditingTeamPermission('manage-membership');
    } else {
      setEditingTeamPermission('none');
    }
    
    // Settings permissions
    setEditingAccessSecretTeams(orgAccess['access-secret-teams'] || false);
    setEditingManagePolicies(orgAccess['manage-policies'] || false);
    setEditingManagePolicyOverrides(orgAccess['manage-policy-overrides'] || false);
    setEditingManageRunTasks(orgAccess['manage-run-tasks'] || false);
    setEditingManageVCSSettings(orgAccess['manage-vcs-settings'] || false);
    setEditingManageAgentPools(orgAccess['manage-agent-pools'] || false);
    
    // Private registry permissions
    setEditingManagePrivateRegistry(orgAccess['manage-providers'] || orgAccess['manage-modules'] || false);
    setEditingManageModules(orgAccess['manage-modules'] || false);
    setEditingManageProviders(orgAccess['manage-providers'] || false);

    // Ansible permissions
    const hasAnyManageAnsibleSub = orgAccess['manage-ansible-playbooks'] || orgAccess['manage-ansible-inventories'] ||
      orgAccess['manage-ansible-credentials'] || orgAccess['manage-ansible-job-templates'] ||
      orgAccess['manage-ansible-jobs'] || orgAccess['manage-ansible-schedules'];
    const hasAnyReadAnsibleSub = orgAccess['read-ansible-playbooks'] || orgAccess['read-ansible-inventories'] ||
      orgAccess['read-ansible-credentials'] || orgAccess['read-ansible-job-templates'] ||
      orgAccess['read-ansible-jobs'] || orgAccess['read-ansible-schedules'];

    if (orgAccess['manage-ansible']) {
      setEditingAnsiblePermission('manage');
    } else if (orgAccess['read-ansible'] && !hasAnyManageAnsibleSub) {
      setEditingAnsiblePermission('read');
    } else if (hasAnyManageAnsibleSub || hasAnyReadAnsibleSub) {
      setEditingAnsiblePermission('custom');
    } else {
      setEditingAnsiblePermission('none');
    }
    setEditingAnsibleAccess(Object.fromEntries(ANSIBLE_RESOURCES.flatMap(({ resource }) =>
      [`manage-ansible-${resource}`, `read-ansible-${resource}`].map((name) => [name, orgAccess[name] ?? false]),
    )));

    setShowEditDialog(true);
  };

  const openDeleteDialog = (team: Team) => {
    setSelectedTeam(team);
    setShowDeleteDialog(true);
  };

  const openMembersDialog = (team: Team) => {
    setSelectedTeam(team);
    setShowMembersDialog(true);
  };


  return (
    <div className="space-y-6">
      {/* Loading State */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : teams.length === 0 ? (
        <PageEmptyState
          icon={UsersIcon}
          title="No teams found"
          description={createAction ? 'Create a team to get started' : undefined}
          action={loadFailed ? undefined : createAction}
        />
      ) : (
        /* Teams Table */
        <div className="border rounded-lg">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead>Members</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {teams.map((team) => (
                <TableRow key={team.id}>
                  <TableCell className="font-medium">{team.name}</TableCell>
                  <TableCell>
                    <Badge variant={team.visibility === 'organization' ? 'default' : 'secondary'}>
                      {team.visibility === 'organization' ? 'Organization' : 'Secret'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <UsersIcon className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm">{team['users-count'] ?? 0} {countNoun(team['users-count'] ?? 0, 'member')}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Link to={`/app/${orgName}/settings/teams/${team.id}`}>
                        <Button variant="ghost" size="icon" title="Team notifications" aria-label={`Notifications for ${team.name}`}>
                          <Bell className="h-4 w-4" />
                        </Button>
                      </Link>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => { openMembersDialog(team); }}
                        title={canUpdateTeamMembership(team) ? 'Manage Members' : 'View Members'}
                        aria-label={`${canUpdateTeamMembership(team) ? 'Manage' : 'View'} members of ${team.name}`}
                      >
                        <UsersIcon className="h-4 w-4" />
                      </Button>
                      {team.permissions?.['can-update-visibility'] && <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => { void openEditDialog(team); }}
                        title="Edit Team"
                        aria-label={`Edit team ${team.name}`}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>}
                      {(team.permissions?.['can-destroy'] || (isSystemTeam(team.name) && team.permissions?.['can-update-visibility'])) && <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openDeleteDialog(team)}
                        className={dangerGhostIcon}
                        title="Delete Team"
                        aria-label={`Delete team ${team.name}`}
                        disabled={isSystemTeam(team.name)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Create Team Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <PageDialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Team</DialogTitle>
            <DialogDescription>
              Create a new team in the organization
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-6 py-4">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="team-name">Team Name</Label>
                <Input
                  id="team-name"
                  placeholder="engineering-team"
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="team-visibility">Visibility</Label>
                <Select
                  value={permissionsKnown ? newTeamVisibility : ''}
                  disabled={!permissionsKnown}
                  onValueChange={(value) => setChosenTeamVisibility(value as 'organization' | 'secret')}
                >
                  <SelectTrigger id="team-visibility" aria-describedby={mayCreateSecretTeams ? undefined : 'team-visibility-hint'}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="organization">Organization</SelectItem>
                    <SelectItem value="secret" disabled={!mayCreateSecretTeams}>Secret</SelectItem>
                  </SelectContent>
                </Select>
                {permissionsKnown && !mayCreateSecretTeams && (
                  <FieldHint id="team-visibility-hint">
                    Every member of the organization sees this team. Secret teams take the Access secret teams permission, which an organization owner can give your team.
                  </FieldHint>
                )}
                {!permissionsKnown && permissionsLoading && (
                  <FieldHint id="team-visibility-hint">Checking which visibility you may choose.</FieldHint>
                )}
                {!permissionsKnown && !permissionsLoading && permissionsError && (
                  <div className="flex items-center gap-2">
                    <FieldHint id="team-visibility-hint">Your permissions could not be read, so no visibility can be chosen yet.</FieldHint>
                    <Button type="button" variant="outline" size="sm" onClick={retryPermissions}>Try again</Button>
                  </div>
                )}
              </div>
              <Field label="SSO Team ID (Optional)" hint="SSO team ID for OIDC/SAML integration">
                <Input
                  id="team-sso-id"
                  placeholder="sso-team-id"
                  value={newTeamSSOID}
                  onChange={(e) => setNewTeamSSOID(e.target.value)}
                />
              </Field>
              {hasSSOProvider && (
                <Field label="SSO Provider ID (Optional)" hint="The Zitadel identity provider whose sign-ins manage this team's members. Without it, the SSO Team ID has an effect only where the operator lets teams follow a sole provider.">
                  <Input
                    id="team-sso-provider-id"
                    placeholder="sso-provider-id"
                    value={newTeamSSOProvider}
                    onChange={(e) => setNewTeamSSOProvider(e.target.value)}
                  />
                </Field>
              )}
              {createError && <p role="alert" className="text-sm text-destructive">{createError}</p>}
            </div>

            <fieldset disabled={!mayGrantAccess} className="min-w-0 space-y-4 border-t pt-4">
              <div>
                <p className="text-base font-semibold leading-none">Organization Access Permissions</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Grant organization-level permissions to this team
                </p>
                {!mayGrantAccess && <FieldHint>{accessHint}</FieldHint>}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-policies"
                    checked={newTeamOrgAccess['manage-policies']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-policies': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-policies">
                    Manage Policies
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-policy-overrides"
                    checked={newTeamOrgAccess['manage-policy-overrides']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-policy-overrides': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-policy-overrides">
                    Manage Policy Overrides
                  </Label>
                </div>
                {newTeamAccessChoice('manage-workspaces', 'Manage Workspaces')}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-vcs-settings"
                    checked={newTeamOrgAccess['manage-vcs-settings']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-vcs-settings': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-vcs-settings">
                    Manage VCS Settings
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-providers"
                    checked={newTeamOrgAccess['manage-providers']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-providers': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-providers">
                    Manage Providers
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-modules"
                    checked={newTeamOrgAccess['manage-modules']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-modules': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-modules">
                    Manage Modules
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-run-tasks"
                    checked={newTeamOrgAccess['manage-run-tasks']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-run-tasks': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-run-tasks">
                    Manage Run Tasks
                  </Label>
                </div>
                {newTeamAccessChoice('manage-projects', 'Manage Projects')}
                {newTeamAccessChoice('read-workspaces', 'Read Workspaces')}
                {newTeamAccessChoice('read-projects', 'Read Projects')}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-membership"
                    checked={newTeamOrgAccess['manage-membership']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-membership': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-membership">
                    Manage Membership
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-teams"
                    checked={newTeamOrgAccess['manage-teams']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-teams': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-teams">
                    Manage Teams
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-organization-access"
                    checked={newTeamOrgAccess['manage-organization-access']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-organization-access': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-organization-access">
                    Manage Organization Access
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-access-secret-teams"
                    checked={newTeamOrgAccess['access-secret-teams']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'access-secret-teams': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-access-secret-teams">
                    Access Secret Teams
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="org-access-manage-agent-pools"
                    checked={newTeamOrgAccess['manage-agent-pools']}
                    onCheckedChange={(checked) => setNewTeamOrgAccess({ ...newTeamOrgAccess, 'manage-agent-pools': checked === true })}
                  />
                  <Label variant="choice" htmlFor="org-access-manage-agent-pools">
                    Manage Agent Pools
                  </Label>
                </div>
              </div>
            </fieldset>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateDialog(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleCreate(); }}
              disabled={saving || !newTeamName.trim() || !permissionsKnown}
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Creating...
                </>
              ) : (
                'Create Team'
              )}
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Edit Team Dialog */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <PageDialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Team - {selectedTeam?.name}</DialogTitle>
            <DialogDescription>
              Manage team settings, organization access, and resource permissions
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-6 py-4">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-team-name">Team Name</Label>
                <Input
                  id="edit-team-name"
                  value={editingTeamName}
                  disabled={isSystemTeam(selectedTeam?.name)}
                  onChange={(e) => setEditingTeamName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-team-visibility">Visibility</Label>
                <Select
                  value={editingTeamVisibility}
                  onValueChange={(value) => setEditingTeamVisibility(value as 'organization' | 'secret')}
                >
                  <SelectTrigger id="edit-team-visibility" aria-describedby={mayMakeSecret ? undefined : 'edit-team-visibility-hint'}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="secret" disabled={!mayMakeSecret}>Secret</SelectItem>
                    <SelectItem value="organization">Organization</SelectItem>
                  </SelectContent>
                </Select>
                {!mayMakeSecret && (
                  <FieldHint id="edit-team-visibility-hint">
                    Making this team secret takes the Access secret teams permission or membership of the team.
                  </FieldHint>
                )}
              </div>
              {(!hasSSOProvider || takesSSOMapping(selectedTeam?.name)) && (
                <Field label="SSO Team ID (Optional)" hint="SSO team ID for OIDC/SAML integration">
                  <Input
                    id="edit-team-sso-id"
                    placeholder="sso-team-id"
                    value={editingTeamSSOID}
                    onChange={(e) => setEditingTeamSSOID(e.target.value)}
                  />
                </Field>
              )}
              {hasSSOProvider && takesSSOMapping(selectedTeam?.name) && (
                <Field label="SSO Provider ID (Optional)" hint="The Zitadel identity provider whose sign-ins manage this team's members. Without it, the SSO Team ID has an effect only where the operator lets teams follow a sole provider.">
                  <Input
                    id="edit-team-sso-provider-id"
                    placeholder="sso-provider-id"
                    value={editingTeamSSOProvider}
                    onChange={(e) => setEditingTeamSSOProvider(e.target.value)}
                  />
                </Field>
              )}
              {editError && <p role="alert" className="text-sm text-destructive">{editError}</p>}
            </div>

            {/* Organization Access - TFE-style structure */}
            <fieldset disabled={mayNot(selectedTeam, 'can-update-organization-access')} className="min-w-0 space-y-6 border-t pt-6">
              <div>
                <h3 className="text-lg font-semibold mb-1">Organization Access</h3>
                <p className="text-sm text-muted-foreground">
                  Grant organization-level permissions to this team. Org-level permissions apply to all resources unless overridden at the project level.
                </p>
                {mayNot(selectedTeam, 'can-update-organization-access') && (
                  <FieldHint>{selectedTeam?.name === 'owners' ? 'The owners team always has every permission.' : accessHint}</FieldHint>
                )}
              </div>

              {/* Project Permissions - Radio Buttons */}
              <div className="space-y-3">
                <p id="project-perm-heading" className="text-base font-medium leading-none">Project permissions</p>
                <RadioGroup
                  aria-labelledby="project-perm-heading"
                  value={editingProjectPermission}
                  onValueChange={(value) => { setEditingProjectPermission(value as AccessLevel); }}
                >
                  <RadioOption
                    id="project-perm-none"
                    value="none"
                    label="None"
                    description="Does not grant members any explicit access to projects. Permissions may still be granted on individual projects."
                  />
                  <RadioOption
                    id="project-perm-read"
                    value="read"
                    label="View all projects"
                    description="Allow this team to view all projects in this organization. Requires viewing all workspaces."
                  />
                  <RadioOption
                    id="project-perm-manage"
                    value="manage"
                    label="Manage all projects"
                    description="Grants members the ability to view, edit, delete, and assign team access to all projects in this organization, as well as the ability to create new workspaces in any project. Requires managing all workspaces."
                  />
                </RadioGroup>
              </div>

              {/* Workspace Permissions - Radio Buttons */}
              <div className="space-y-3">
                <p id="workspace-perm-heading" className="text-base font-medium leading-none">Workspace permissions</p>
                <RadioGroup
                  aria-labelledby="workspace-perm-heading"
                  value={effectiveEditingWorkspacePermission}
                  onValueChange={(value) => { chooseWorkspacePermission(value as AccessLevel); }}
                >
                  <RadioOption
                    id="workspace-perm-none"
                    value="none"
                    label="None"
                    description="Does not grant members any explicit access to workspaces. Permissions may still be granted on individual workspaces."
                  />
                  <RadioOption
                    id="workspace-perm-read"
                    value="read"
                    label="View all workspaces"
                    description="Allow this team to view all workspaces in this organization."
                  />
                  <RadioOption
                    id="workspace-perm-manage"
                    value="manage"
                    label="Manage all workspaces"
                    description="Grants members the ability to view, edit, delete, and assign team access to all workspaces in this organization, as well as the ability to create new workspaces in the default project."
                  />
                </RadioGroup>
              </div>

              {/* Team Permissions - Radio Buttons */}
              <div className="space-y-3">
                <p id="team-perm-heading" className="text-base font-medium leading-none">Team permissions</p>
                <RadioGroup
                  aria-labelledby="team-perm-heading"
                  value={editingTeamPermission}
                  onValueChange={(value) => { setEditingTeamPermission(value as typeof editingTeamPermission); }}
                >
                  <RadioOption
                    id="team-perm-none"
                    value="none"
                    label="None"
                    description="Does not grant members any explicit access to teams."
                  />
                  <RadioOption
                    id="team-perm-membership"
                    value="manage-membership"
                    label="Manage membership"
                    description="Allow members to add and remove users from the organization, and to manage the membership of teams. This permission allows members to assign themselves to other teams."
                  />
                  <RadioOption
                    id="team-perm-teams"
                    value="manage-teams"
                    label="Manage teams"
                    description="Grant members the ability to manage membership, as well as to create and delete teams and team tokens. This permission allows members to manage all teams, including those that they are not a part of."
                  />
                  <RadioOption
                    id="team-perm-org-access"
                    value="manage-organization-access"
                    label="Manage organization access"
                    description="Grant members the ability to manage team memberships, permissions, and organization access. This permission level is similar to that of an organization owner, giving this individual the power to grant access to an organization's resources and settings to themselves or others."
                  />
                </RadioGroup>
                {editingTeamPermission === 'manage-organization-access' && (
                  <div className="mt-2 p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-md">
                    <p className="text-sm text-yellow-600 dark:text-yellow-400">
                      ⚠️ This permission should only be granted to trusted users.
                    </p>
                  </div>
                )}
              </div>

              {/* Include Secret Teams Checkbox */}
              <div className="flex items-start space-x-2">
                <Checkbox
                  id="edit-access-secret-teams"
                  checked={editingAccessSecretTeams}
                  onCheckedChange={(checked) => setEditingAccessSecretTeams(checked === true)}
                  className="mt-1"
                />
                <div className="flex-1">
                  <Label variant="choice" htmlFor="edit-access-secret-teams">
                    Include secret teams
                  </Label>
                  <FieldHint>
                    Allow members to access secret teams. Members will be able to view all secret teams and potentially manage them depending on their level of team permissions.
                  </FieldHint>
                </div>
              </div>

              {/* Settings Permissions - Checkboxes */}
              <div className="space-y-3">
                <p className="text-base font-medium leading-none">Settings permissions</p>
                <div className="space-y-3">
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="edit-manage-policies"
                      checked={editingManagePolicies}
                      onCheckedChange={(checked) => setEditingManagePolicies(checked === true)}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <Label variant="choice" htmlFor="edit-manage-policies">
                        Manage policies
                      </Label>
                      <FieldHint>
                        Allow members to create, edit, read, list and delete the organization&apos;s policies
                      </FieldHint>
                    </div>
                  </div>
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="edit-manage-policy-overrides"
                      checked={editingManagePolicyOverrides}
                      onCheckedChange={(checked) => setEditingManagePolicyOverrides(checked === true)}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <Label variant="choice" htmlFor="edit-manage-policy-overrides">
                        Manage policy overrides
                      </Label>
                      <FieldHint>
                        Allow members to override soft-mandatory policy checks
                      </FieldHint>
                    </div>
                  </div>
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="edit-manage-run-tasks"
                      checked={editingManageRunTasks}
                      onCheckedChange={(checked) => setEditingManageRunTasks(checked === true)}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <Label variant="choice" htmlFor="edit-manage-run-tasks">
                        Manage run tasks
                      </Label>
                      <FieldHint>
                        Allow members to create, update, and delete run tasks on an organization
                      </FieldHint>
                    </div>
                  </div>
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="edit-manage-vcs-settings"
                      checked={editingManageVCSSettings}
                      onCheckedChange={(checked) => setEditingManageVCSSettings(checked === true)}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <Label variant="choice" htmlFor="edit-manage-vcs-settings">
                        Manage version control settings
                      </Label>
                      <FieldHint>
                        Allow members to manage the organization&apos;s VCS Providers and SSH keys
                      </FieldHint>
                    </div>
                  </div>
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="edit-manage-agent-pools"
                      checked={editingManageAgentPools}
                      onCheckedChange={(checked) => setEditingManageAgentPools(checked === true)}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <Label variant="choice" htmlFor="edit-manage-agent-pools">
                        Manage agent pools
                      </Label>
                      <FieldHint>
                        Allow members to create, update, and delete the organization&apos;s agent pools
                      </FieldHint>
                    </div>
                  </div>
                </div>
              </div>

              {/* Private Registry Permissions - Parent + Nested */}
              <div className="space-y-3">
                <p className="text-base font-medium leading-none">Private registry permissions</p>
                <div className="space-y-3 pl-6">
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="edit-manage-private-registry"
                      checked={editingManagePrivateRegistry}
                      onCheckedChange={(checked) => {
                        setEditingManagePrivateRegistry(checked === true);
                        if (!checked) {
                          setEditingManageModules(false);
                          setEditingManageProviders(false);
                        }
                      }}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <Label variant="choice" htmlFor="edit-manage-private-registry">
                        Manage private registry
                      </Label>
                    </div>
                  </div>
                  {editingManagePrivateRegistry && (
                    <div className="space-y-3 pl-6">
                      <div className="flex items-start space-x-2">
                        <Checkbox
                          id="edit-manage-modules"
                          checked={editingManageModules}
                          onCheckedChange={(checked) => setEditingManageModules(checked === true)}
                          className="mt-1"
                        />
                        <div className="flex-1">
                          <Label variant="choice" htmlFor="edit-manage-modules">
                            Manage modules
                          </Label>
                          <FieldHint>
                            Allow members to publish and delete modules in the organization&apos;s private registry
                          </FieldHint>
                        </div>
                      </div>
                      <div className="flex items-start space-x-2">
                        <Checkbox
                          id="edit-manage-providers"
                          checked={editingManageProviders}
                          onCheckedChange={(checked) => setEditingManageProviders(checked === true)}
                          className="mt-1"
                        />
                        <div className="flex-1">
                          <Label variant="choice" htmlFor="edit-manage-providers">
                            Manage providers
                          </Label>
                          <FieldHint>
                            Allow members to publish and delete providers in the organization&apos;s private registry
                          </FieldHint>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Ansible Permissions - Parent Radio + Fine-Grained Checkboxes */}
              <div className="space-y-3">
                <p id="ansible-perm-heading" className="text-base font-medium leading-none">Ansible permissions</p>
                <div className="space-y-2 pl-6">
                  <RadioGroup
                    aria-labelledby="ansible-perm-heading"
                    value={editingAnsiblePermission}
                    onValueChange={(value) => { setEditingAnsiblePermission(value as typeof editingAnsiblePermission); }}
                  >
                    <RadioOption id="edit-ansible-none" value="none" label="None" />
                    <RadioOption id="edit-ansible-read" value="read" label="Read all Ansible resources" />
                    <RadioOption id="edit-ansible-manage" value="manage" label="Manage all Ansible resources" />
                    <RadioOption id="edit-ansible-custom" value="custom" label="Custom" />
                  </RadioGroup>
                  {editingAnsiblePermission === 'custom' && (
                    <div className="space-y-3 pl-6 pt-1">
                      {ANSIBLE_RESOURCES.map(({ resource, manageLabel, manageHint, readLabel }) => {
                        const manage = `manage-ansible-${resource}`;
                        const read = `read-ansible-${resource}`;
                        const manages = editingAnsibleAccess[manage] ?? false;
                        const set = (name: string, checked: boolean) => {
                          setEditingAnsibleAccess((access) => ({ ...access, [name]: checked }));
                        };
                        return (
                          <div key={resource} className="space-y-2">
                            <div className="flex items-start space-x-2">
                              <Checkbox id={`edit-${manage}`}
                                checked={manages}
                                onCheckedChange={(checked) => { set(manage, checked === true); }}
                                className="mt-1" />
                              <div className="flex-1">
                                <Label variant="choice" htmlFor={`edit-${manage}`}>{manageLabel}</Label>
                                <FieldHint>{manageHint}</FieldHint>
                              </div>
                            </div>
                            <div className="flex items-center space-x-2">
                              <Checkbox id={`edit-${read}`}
                                checked={manages || (editingAnsibleAccess[read] ?? false)}
                                disabled={manages}
                                onCheckedChange={(checked) => { set(read, checked === true); }} />
                              <Label variant="choice" htmlFor={`edit-${read}`}>{readLabel}</Label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </fieldset>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEditDialog(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleEdit(); }}
              disabled={saving}
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                'Update team organization access'
              )}
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Delete Team Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete Team</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the team &quot;{selectedTeam?.name}&quot;?
              This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDelete(); }}
              disabled={deleting}
            >
              {deleting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Deleting...
                </>
              ) : (
                'Delete Team'
              )}
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Manage Members Dialog */}
      <Dialog open={showMembersDialog} onOpenChange={setShowMembersDialog}>
        <PageDialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{canManageMembers ? 'Manage Team Members' : 'Team Members'}</DialogTitle>
            <DialogDescription>
              {canManageMembers ? `Add or remove members from ${selectedTeam?.name}` : `Members of ${selectedTeam?.name}`}
            </DialogDescription>
          </DialogHeader>
          <TeamMembersManager
            key={selectedTeam?.id}
            team={selectedTeam}
            editable={canManageMembers}
            membershipList={membershipList}
            teamMembers={membersQuery.data?.data}
            withoutMembership={membersQuery.data?.withoutMembership}
            loadingMembers={membersQuery.isPending}
            fetchingMembers={membersQuery.isFetching}
            membersFailed={membersQuery.isError}
            updatingMembers={updatingMembers}
            onUpdateMembers={handleUpdateMembers}
            onRetry={() => { void membersQuery.refetch(); }}
          />
        </PageDialogContent>
      </Dialog>

    </div>
  );
}

function TeamMemberRow({ label, email, detail, current, selected, disabled, onSelect }: {
  label: string;
  email?: string;
  detail: string;
  current: boolean;
  selected: boolean;
  disabled: boolean;
  /** Left out for a reader who may not change the team, who gets the row without a checkbox. */
  onSelect?: (selected: boolean) => void;
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between p-3 rounded-lg border',
        selected ? 'bg-primary/10 border-primary' : 'bg-background'
      )}
    >
      <div className="flex items-center gap-3">
        {onSelect && <Checkbox classicLook="native-16"
          checked={selected}
          disabled={disabled}
          onCheckedChange={(checked) => { onSelect(checked === true); }}
          aria-label={`Select ${label}`}
        />}
        <div>
          <div className="font-medium">{email || 'N/A'}</div>
          <div className="text-sm text-muted-foreground">{detail}</div>
        </div>
      </div>
      {current && <Badge variant="secondary">Current Member</Badge>}
    </div>
  );
}

// Team Members Manager Component
interface TeamMembersManagerProps {
  team: Team | null;
  editable: boolean;
  membershipList: UseQueryResult<OrganizationMembership[]>;
  teamMembers?: OrganizationMembership[];
  withoutMembership?: TeamUser[];
  loadingMembers: boolean;
  fetchingMembers: boolean;
  membersFailed: boolean;
  updatingMembers: boolean;
  onUpdateMembers: (toAdd: string[], toRemove: string[], emailsToRemove: string[]) => Promise<boolean>;
  onRetry: () => void;
}

function TeamMembersManager({
  team,
  editable,
  membershipList,
  teamMembers,
  withoutMembership = [],
  loadingMembers,
  fetchingMembers,
  membersFailed,
  updatingMembers,
  onUpdateMembers,
  onRetry,
}: TeamMembersManagerProps) {
  const { data: allMemberships = [], isPending: membershipsPending, isError: membershipsFailed, isFetching, refetch } = membershipList;
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const currentMemberIds = new Set(teamMembers?.map((member) => member.id));
  const outsiders = new Set(withoutMembership.map((member) => member.id));
  const choose = (id: string, selected: boolean) => { setChoices(previous => ({ ...previous, [id]: selected })); };
  const listedMembers = editable ? allMemberships : teamMembers ?? [];

  const handleSave = async () => {
    if (!editable || !team || !teamMembers || membersFailed || fetchingMembers || !membershipList.isSuccess) return;

    const edits = Object.entries(choices);
    const toAdd = edits.filter(([id, selected]) => selected && !currentMemberIds.has(id) && !outsiders.has(id)).map(([id]) => id);
    const toRemove = edits.filter(([id, selected]) => !selected && currentMemberIds.has(id)).map(([id]) => id);

    const emailsToRemove = withoutMembership.filter(({ id }) => choices[id] === false).map(({ email }) => email);

    if (toAdd.length === 0 && toRemove.length === 0 && emailsToRemove.length === 0) {
      return; // No changes
    }

    if (await onUpdateMembers(toAdd, toRemove, emailsToRemove)) setChoices({});
  };

  if (!team) return null;

  // The dialog shows one error at a time, so its retry repeats every read that failed.
  const retryReads = () => {
    if (membersFailed) onRetry();
    if (editable && membershipsFailed) void refetch();
  };

  return (
    <div className="space-y-4">
      {membersFailed ? (
        <ReadError message="Could not load the team members" fetching={fetchingMembers || isFetching} retry={retryReads} />
      ) : editable && membershipsFailed ? (
        <ReadError message="Could not load organization members." retry={retryReads} fetching={fetchingMembers || isFetching} />
      ) : loadingMembers || (editable && membershipsPending) ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !editable && listedMembers.length === 0 && withoutMembership.length === 0 ? (
        <p className="text-sm text-muted-foreground">No team members</p>
      ) : (
        <div className="space-y-4 max-h-[400px] overflow-y-auto">
          {listedMembers.map((membership) => {
            const isCurrentMember = currentMemberIds.has(membership.id);
            // An account and an invitation can share an address, so the invitation says what it is.
            const invited = membership.status === 'invited';
            const label = membership.user?.email || membership.id;
            return (
              <TeamMemberRow
                key={membership.id}
                label={invited ? `the pending invitation of ${label}` : label}
                email={membership.user?.email}
                detail={`${membership.user?.name || '-'}${invited ? ' • pending invitation' : ''}`}
                current={editable && isCurrentMember}
                selected={editable && (choices[membership.id] ?? isCurrentMember)}
                disabled={updatingMembers}
                onSelect={editable ? (selected) => { choose(membership.id, selected); } : undefined}
              />
            );
          })}
          {/* They can leave the team here. Once gone they are not listed: joining takes an organization membership. */}
          {withoutMembership.map((member) => (
            <TeamMemberRow
              key={member.id}
              label={member.email || member.id}
              email={member.email}
              detail={`${member.name || '-'} • no organization membership`}
              current={editable}
              selected={editable && (choices[member.id] ?? true)}
              // The API removes them by address, so without one there is nothing to send.
              disabled={updatingMembers || !member.email}
              onSelect={editable ? (selected) => { choose(member.id, selected); } : undefined}
            />
          ))}
        </div>
      )}
      {!editable ? (
        <p className="text-sm text-muted-foreground">
          {team.name === 'owners' ? 'Only owners can change the members of this team.' : 'You cannot change the members of this team.'}
        </p>
      ) : (
        <DialogFooter>
          <GradientButton
            ramp="app"
            className="w-auto px-4 py-2"
            onClick={() => { void handleSave(); }}
            disabled={updatingMembers || fetchingMembers || membersFailed || !teamMembers || !membershipList.isSuccess}
          >
            {updatingMembers ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              'Save Changes'
            )}
          </GradientButton>
        </DialogFooter>
      )}
    </div>
  );
}

