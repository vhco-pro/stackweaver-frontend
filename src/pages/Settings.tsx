// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Box, User, Bell, Shield, Key, Globe, ArrowRight, GitBranch, Layers, Monitor, KeyRound, KeySquare, Webhook, Users, Cpu, Server, ChartColumn, FileKey, FileText, Tag, Cloud, ClipboardList, Zap, Building2, Database, ShieldCheck, FolderKey, Settings as SettingsIcon, type LucideIcon } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Surface } from '@/components/ui/surface';
import { isNotFound } from '@/components/platform/notFound';
import { usePermissions } from '@/hooks/usePermissions';
import { useCredentialTypes } from '@/hooks/useCredentialTypes';
import { useCanManageGitCredentials } from '@/hooks/useGitCredentials';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';
import { cn } from '@/lib/utils';
import { usageSummaryQuery } from '@/lib/usageQueries';
import { storageQuery } from '@/lib/storageQueries';
import { useAuth } from '@/contexts/AuthContext';
import { agentPoolsApi, organizationMembershipsApi } from '@/api/client';

interface SettingsSection {
  /** A stable identifier for the cards whose access is checked: never the display title. */
  key?: 'users-teams' | 'agent-pools' | 'launchers' | 'change-requests' | 'run-tasks' | 'git-credentials' | 'credential-types' | 'usage' | 'storage';
  title: string;
  description: string;
  icon: LucideIcon;
  gradient: string;
  path: string;
}

// Global/user-scoped settings (shown on /settings)
const userSettingsSections: SettingsSection[] = [
  {
    title: 'Profile',
    description: 'Manage your personal information and preferences',
    icon: User,
    gradient: 'from-violet-500 to-indigo-500',
    path: '/settings/profile',
  },
  {
    title: 'Notifications',
    description: 'Configure email and in-app notification preferences',
    icon: Bell,
    gradient: 'from-indigo-500 to-blue-500',
    path: '/settings/notifications',
  },
  {
    title: 'Security',
    description: 'Manage authentication and security settings',
    icon: Shield,
    gradient: 'from-blue-500 to-cyan-500',
    path: '/settings/security',
  },
  {
    title: 'Active Sessions',
    description: 'View and manage your active sessions and devices',
    icon: Monitor,
    gradient: 'from-cyan-500 to-blue-500',
    path: '/settings/sessions',
  },
  {
    title: 'API Tokens',
    description: 'Create personal access tokens for the CLI and terraform login',
    icon: Key,
    gradient: 'from-purple-500 to-fuchsia-500',
    path: '/settings/tokens',
  },
  {
    title: 'Preferences',
    description: 'Customize your workspace and display preferences',
    icon: Globe,
    gradient: 'from-indigo-500 to-violet-500',
    path: '/settings/preferences',
  },
];

// Install-wide settings, shown on /settings beneath the user settings to a platform
// administrator only. The routes answer 404 to anyone else, so hiding the cards is a courtesy,
// not the gate.
const platformSettingsSections: SettingsSection[] = [
  {
    title: 'Platform Administrators',
    description: 'Grant and remove platform administrators for this installation',
    icon: ShieldCheck,
    gradient: 'from-pink-500 to-rose-500',
    path: '/settings/platform/administrators',
  },
  {
    title: 'OpenTofu Versions',
    description: 'Manage the OpenTofu versions available to every workspace',
    icon: Tag,
    gradient: 'from-purple-500 to-violet-500',
    path: '/settings/platform/terraform-versions',
  },
  {
    title: 'Organizations',
    description: 'Every organization on this installation',
    icon: Building2,
    gradient: 'from-rose-500 to-pink-500',
    path: '/settings/platform/organizations',
  },
];

// Organization-scoped settings (shown on /app/:orgName/settings)
const orgSettingsSections: SettingsSection[] = [
  {
    title: 'Organization',
    description: 'General settings and org-wide policies (TFE-compatible)',
    icon: Building2,
    gradient: 'from-indigo-500 to-purple-500',
    path: '/app/:orgName/settings/organization',
  },
  {
    key: 'storage',
    title: 'Storage',
    description: 'View organization storage, quota and limits',
    icon: Database,
    gradient: 'from-indigo-500 to-purple-500',
    path: '/app/:orgName/settings/storage',
  },
  {
    key: 'usage',
    title: 'Usage',
    description: 'View monthly execution usage for this organization',
    icon: ChartColumn,
    gradient: 'from-indigo-500 to-purple-500',
    path: '/app/:orgName/settings/usage',
  },
  {
    key: 'users-teams',
    title: 'Users & Teams',
    description: 'Manage organization members and teams',
    icon: Users,
    gradient: 'from-green-500 to-emerald-500',
    path: '/app/:orgName/settings/users', // Will be replaced with actual orgName
  },
  {
    title: 'VCS Connections',
    description: 'Manage version control provider connections',
    icon: GitBranch,
    gradient: 'from-blue-500 to-indigo-500',
    path: '/app/:orgName/settings/vcs-connections', // Will be replaced with actual orgName
  },
  {
    key: 'git-credentials',
    title: 'Git Credentials',
    description: 'Tokens, SSH keys and GitHub App access for OpenTofu modules in private Git repositories',
    icon: FolderKey,
    gradient: 'from-blue-500 to-purple-500',
    path: '/app/:orgName/settings/git-credentials',
  },
  {
    title: 'OIDC Configurations',
    description: 'Manage keyless authentication to cloud providers via OIDC workload identity',
    icon: Cloud,
    gradient: 'from-sky-500 to-blue-500',
    path: '/app/:orgName/settings/oidc', // Will be replaced with actual orgName
  },
  {
    title: 'Webhooks',
    description: 'Configure webhook endpoints for automatic syncing',
    icon: Webhook,
    gradient: 'from-purple-500 to-indigo-500',
    path: '/app/:orgName/settings/webhooks', // Will be replaced with actual orgName
  },
  {
    title: 'Variables',
    description: 'Manage organization-wide, project-scoped, and workspace-scoped variables',
    icon: Layers,
    gradient: 'from-purple-500 to-pink-500',
    path: '/app/:orgName/settings/variable-sets', // Will be replaced with actual orgName
  },
  {
    title: 'Credentials',
    description: 'Manage Ansible credentials for SSH, vault, and cloud providers',
    icon: KeyRound,
    gradient: 'from-amber-500 to-orange-500',
    path: '/app/:orgName/settings/credentials', // Will be replaced with actual orgName
  },
  {
    key: 'credential-types',
    title: 'Credential Types',
    description: 'Define your own kinds of Ansible credential, in the format of AWX',
    icon: FileKey,
    gradient: 'from-orange-500 to-amber-500',
    path: '/app/:orgName/settings/credential-types',
  },
  {
    title: 'API Keys',
    description: 'Create and manage API keys for programmatic access',
    icon: Key,
    gradient: 'from-blue-500 to-indigo-500',
    path: '/app/:orgName/settings/api-keys', // Will be replaced with actual orgName
  },
  {
    title: 'Organization Token',
    description: 'A single org-admin API token for managing the organization (tfe_organization_token)',
    icon: KeySquare,
    gradient: 'from-cyan-500 to-blue-500',
    path: '/app/:orgName/settings/authentication-token', // Will be replaced with actual orgName
  },
  {
    key: 'agent-pools',
    title: 'Agent Pools',
    description: 'Manage the agent pools your own launchers register with (TFE-compatible)',
    icon: Cpu,
    gradient: 'from-teal-500 to-cyan-500',
    path: '/app/:orgName/settings/agent-pools',
  },
  {
    title: 'Run Images',
    description: 'Images your OpenTofu runs and Ansible jobs run in, with their registry credentials',
    icon: Box,
    gradient: 'from-indigo-500 to-sky-500',
    path: '/app/:orgName/settings/run-images',
  },
  {
    key: 'launchers',
    title: 'Launchers',
    description: 'View and manage the launchers that start OpenTofu runs and Ansible jobs for your agent pools',
    icon: Server,
    gradient: 'from-purple-500 to-pink-500',
    path: '/app/:orgName/settings/runners',
  },
  {
    key: 'change-requests',
    title: 'Change Requests',
    description: 'Triage open action items filed against workspaces in this organization',
    icon: ClipboardList,
    gradient: 'from-rose-500 to-orange-500',
    path: '/app/:orgName/settings/change-requests',
  },
  {
    key: 'run-tasks',
    title: 'Run Tasks',
    description: 'External services that validate runs at stage boundaries',
    icon: Zap,
    gradient: 'from-amber-500 to-orange-500',
    path: '/app/:orgName/settings/run-tasks',
  },
  {
    title: 'Ansible Configuration',
    description: 'Manage ansible.cfg settings for organization and projects',
    icon: FileText,
    gradient: 'from-orange-500 to-amber-500',
    path: '/app/:orgName/settings/ansible-config',
  },
];

/** One grid of Settings hub cards. */
function SettingsCardGrid({ sections }: { sections: SettingsSection[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-6">
      {sections.map((section: SettingsSection) => {
        const Icon = section.icon;
        return (
          <Surface key={section.title} variant="panel" glow="purple" interactive="lift-border" className="group relative overflow-hidden text-left p-6 focus:outline-hidden focus:ring-2 focus:ring-purple-500/50" asChild>
            <Link
              to={section.path}
            >
              <div className={cn(
                'flex h-12 w-12 items-center justify-center rounded-xl mb-4',
                `bg-gradient-to-br ${section.gradient}`,
                'shadow-lg group-hover:scale-110 transition-transform duration-300'
              )}>
                <Icon className="h-6 w-6 text-white" />
              </div>
              <h3 className="text-lg font-semibold mb-2 group-hover:text-primary transition-colors duration-200">
                {section.title}
              </h3>
              <p className="text-sm text-muted-foreground">
                {section.description}
              </p>
              <div className="mt-4 flex items-center text-xs text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity duration-200">
                <span>Configure</span>
                <ArrowRight className="ml-2 h-3 w-3" />
              </div>
            </Link>
          </Surface>
        );
      })}
    </div>
  );
}

export default function Settings() {
  const { orgName } = useParams<{ orgName?: string }>();
  const { session } = useAuth();

  // Determine if we're in org context or global context
  const isOrgSettings = !!orgName;
  const { data: usage, isError: usageUnavailable } = useQuery(usageSummaryQuery('organization', orgName ?? ''));

  const storage = useQuery(storageQuery(orgName ?? ''));

  // Change requests gate on org:manage-workspaces, matching the backend. Read from the effective
  // permissions hook rather than adding another 403 probe like the queries below: the hook already
  // fetches the whole permission map in one call, and the probes predate it.
  const { canManageWorkspaces, permissions } = usePermissions(orgName);

  // Git credentials show only when the organization payload says the caller may manage them; an
  // API without the feature does not send the permission at all.
  const { allowed: canManageGitCredentials } = useCanManageGitCredentials(orgName ?? '');

  // Null from an API without credential types and for someone who may not read them.
  const { types: credentialTypes } = useCredentialTypes(orgName ?? '');

  // The platform section reads the account resource, the one place that says whether the
  // signed-in person is a platform administrator.
  const { isSiteAdmin } = usePlatformAdmin();
  const showPlatformSettings = !isOrgSettings && isSiteAdmin;

  // Check permissions via React Query
  const { data: hasManageMembershipAccess = null } = useQuery<boolean | null>({
    queryKey: ['perm-membership', orgName, session?.user?.email],
    queryFn: async () => {
      try {
        await organizationMembershipsApi.list(orgName!);
        return true;
      } catch (err: unknown) {
        const s = (err as Error & { status?: number })?.status;
        return s === 403 ? false : null;
      }
    },
    enabled: isOrgSettings && !!orgName && !!session?.user?.email,
    retry: false,
  });

  const { data: hasManageAgentPoolsAccess = null } = useQuery<boolean | null>({
    queryKey: ['perm-agent-pools', orgName, session?.user?.email],
    queryFn: async () => {
      try {
        await agentPoolsApi.list(orgName!);
        return true;
      } catch (err: unknown) {
        const s = (err as Error & { status?: number })?.status;
        return s === 403 ? false : null;
      }
    },
    enabled: isOrgSettings && !!orgName && !!session?.user?.email,
    retry: false,
  });

  // Get the appropriate settings sections, filtering by permissions
  const settingsSections: SettingsSection[] = isOrgSettings
    ? orgSettingsSections
        .filter((section: SettingsSection) => {
          switch (section.key) {
            case 'users-teams': return hasManageMembershipAccess !== false;
            case 'agent-pools':
            case 'launchers': return hasManageAgentPoolsAccess !== false;
            case 'change-requests': return canManageWorkspaces;
            case 'run-tasks': return canManageWorkspaces || permissions?.['org:manage-run-tasks'] === true;
            case 'git-credentials': return canManageGitCredentials;
            case 'credential-types': return !!credentialTypes;
            case 'storage': return !!storage.data && !isNotFound(storage.error);
            case 'usage': return !!usage && !usageUnavailable;
            default: return true;
          }
        })
        .map((section: SettingsSection) => ({
          ...section,
          path: section.path.replace(':orgName', orgName || ''),
        }))
    : userSettingsSections;

  return (
    <Page ramp="app" className="space-y-8">
      <PageHeader
        icon={SettingsIcon}
        title="Settings"
        subtitle={
          isOrgSettings
            ? 'Manage organization settings and configuration'
            : 'Manage your account settings and preferences'
        }
      />

      <SettingsCardGrid sections={settingsSections} />

      {showPlatformSettings && (
        <section aria-labelledby="platform-settings-heading" className="space-y-4">
          <div>
            <h2 id="platform-settings-heading" className="text-xl font-semibold">Platform</h2>
            <p className="text-sm text-muted-foreground">
              Install-wide settings that apply to every organization on this installation.
            </p>
          </div>
          <SettingsCardGrid sections={platformSettingsSections} />
        </section>
      )}
    </Page>
  );
}

