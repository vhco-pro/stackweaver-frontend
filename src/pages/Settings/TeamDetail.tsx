// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { teamsApi } from '@/api/client';
import { WorkspaceNotifications } from '@/components/workspace/WorkspaceNotifications';
import { TeamToken } from '@/components/settings/TeamToken';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { ReadError } from '@/components/layout/ReadError';
import { Badge } from '@/components/ui/badge';
import { usePermissions } from '@/hooks/usePermissions';
import { hasStatus } from '@/lib/apiError';
import { Loader2, Users } from 'lucide-react';

const accessWords: Record<string, string> = { vcs: 'VCS', ansible: 'Ansible' };

// 'manage-vcs-settings' as 'Manage VCS settings'.
function accessLabel(permission: string) {
  const text = permission.split('-').map((word) => accessWords[word] ?? word).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * TeamDetail is the per-team settings page. Teams are otherwise managed from a tab inside the Users
 * page with a modal, which has no room for extra sections; this page follows the existing
 * runners -> runners/:runnerId precedent instead of growing that dialog further.
 *
 * Sections: what the team may do across the organization, which the team access lists link to as the source
 * of an inherited grant; the team's API token (tfe_team_token), an automation credential that acts as the team, and
 * team notifications (tfe_team_notification_configuration), which fire when a change request is filed
 * against any workspace the team can reach.
 */
export default function TeamDetail() {
  const { orgName, teamId } = useParams<{ orgName: string; teamId: string }>();
  return <TeamPage key={`${orgName}/${teamId}`} orgName={orgName} teamId={teamId} />;
}

function TeamPage({ orgName, teamId }: { orgName?: string; teamId?: string }) {
  const { data: team, isLoading, error, isFetching, refetch } = useQuery({
    queryKey: ['team', teamId],
    queryFn: () => teamsApi.get(teamId ?? ''),
    enabled: !!teamId,
    staleTime: 0, // the Users & Teams page edits the same team
  });
  const { permissions, canManageTeams, isOrganizationOwner } = usePermissions(orgName);
  // The API lets whoever manages teams change any team's notifications, those of owners too, although
  // only an owner changes that team itself.
  const canManageNotifications = permissions
    ? isOrganizationOwner || canManageTeams
    : team?.permissions?.['can-update-visibility'] !== false;

  const access = Object.entries(team?.['organization-access'] ?? {}).filter(([, granted]) => granted).map(([name]) => name);

  return (
    <Page ramp="account" className="space-y-8">
      <PageHeader
        title={team?.name ?? 'Team'}
        subtitle="Organization access, token and notification settings for this team"
        backTo={{ to: orgName ? `/app/${orgName}/settings/users` : '/settings', label: 'Back to Users & Teams' }}
      />

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error && !hasStatus(error, 404) ? (
        <ReadError message="Could not load team." retry={() => { void refetch(); }} fetching={isFetching} />
      ) : error || !team ? (
        <div className="rounded-2xl border border-dashed border-gray-300 dark:border-white/10 p-8 text-center text-muted-foreground">
          <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
          <p>Team not found.</p>
          <p className="text-sm mt-1">It may have been deleted, or you may not have access to it.</p>
        </div>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="organization-access-heading" className="space-y-3">
            <div>
              <h2 id="organization-access-heading" className="text-xl font-semibold">Organization access</h2>
              <p className="text-sm text-muted-foreground">
                {access.length > 0
                  ? 'What this team may do across the organization. Change it with Edit Team on the Users & Teams page.'
                  : 'This team has no permissions across the organization.'}
              </p>
            </div>
            {access.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {access.map((name) => <li key={name}><Badge variant="secondary">{accessLabel(name)}</Badge></li>)}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="text-xl font-semibold">Team token</h2>
              <p className="text-sm text-muted-foreground">
                An automation credential that acts as this team. Shown once when generated.
              </p>
            </div>
            {team.permissions?.['can-update-api-token'] === false
              ? <p className="text-sm text-muted-foreground">Only organization owners can manage the team token.</p>
              : <TeamToken teamId={team.id} />}
          </section>

          <WorkspaceNotifications scope="teams" id={team.id} canManage={canManageNotifications} />
        </div>
      )}
    </Page>
  );
}
