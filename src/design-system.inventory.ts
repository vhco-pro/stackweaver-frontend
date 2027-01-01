// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The design-system inventory, read by design-system.guard.test.ts.
//
// SWEPT_PAGES names every page file that renders through Page and PageHeader. EXEMPT_PAGES
// names the page files that deliberately do not, each with its reason. A file under pages/
// that is in neither fails the guard, so a new page cannot skip the system: add it here, give
// it a row in e2e/tests/design-system.routes.ts, and build it on Page and PageHeader.

export const SWEPT_PAGES: string[] = [
  'pages/Activities.tsx',
  'pages/Ansible/Collections.tsx',
  'pages/Ansible/CredentialTypes.tsx',
  'pages/Ansible/Credentials.tsx',
  'pages/Ansible/Inventories.tsx',
  'pages/Ansible/InventoryDetail.tsx',
  'pages/Ansible/JobDetail.tsx',
  'pages/Ansible/JobTemplateDetail.tsx',
  'pages/Ansible/JobTemplates.tsx',
  'pages/Ansible/Jobs.tsx',
  'pages/Ansible/PlaybookDetail.tsx',
  'pages/Ansible/Playbooks.tsx',
  'pages/Ansible/Schedules.tsx',
  'pages/Ansible/ScheduleDetail.tsx',
  'pages/Ansible/ScheduleEditor.tsx',
  'pages/Ansible/Workflows.tsx',
  'pages/Dashboard/index.tsx',
  'pages/Organizations.tsx',
  'pages/ProjectDetail.tsx', // Includes the Team access section.
  'pages/Projects.tsx',
  'pages/Providers.tsx',
  'pages/Registry.tsx',
  'pages/Registry/ModuleDetail.tsx',
  'pages/Registry/ProviderList.tsx',
  'pages/Registry/ProviderPublish.tsx',
  'pages/RunDetail.tsx',
  'pages/Settings.tsx',
  'pages/Settings/AgentPools.tsx',
  'pages/Settings/RunImages.tsx',
  'pages/Settings/AnsibleConfig.tsx',
  'pages/Settings/ApiKeys.tsx',
  'pages/Settings/ChangeRequests.tsx',
  'pages/Settings/GitCredentials.tsx',
  'pages/Settings/Notifications.tsx',
  'pages/Settings/OIDCConfigurations.tsx',
  'pages/Settings/Storage.tsx',
  'pages/Settings/Organization.tsx',
  'pages/Settings/OrganizationTokenSettings.tsx',
  'pages/Settings/PersonalAccessTokens.tsx',
  'pages/Settings/PlatformAdministrators.tsx',
  'pages/Settings/PlatformOrganizations.tsx',
  'pages/Settings/Preferences.tsx',
  'pages/Settings/Profile.tsx',
  'pages/Settings/RunTasks.tsx',
  'pages/Settings/RunnerDetail.tsx',
  'pages/Settings/Runners.tsx',
  'pages/Settings/Security.tsx',
  'pages/Settings/Sessions.tsx',
  'pages/Settings/TeamDetail.tsx',
  'pages/Settings/TofuVersions.tsx',
  'pages/Settings/Usage.tsx',
  'pages/Settings/Users.tsx',
  'pages/Settings/VCSConnections.tsx',
  'pages/Settings/VariableSets.tsx',
  'pages/Settings/Webhooks.tsx',
  'pages/StateVersionDetail.tsx',
  'pages/Usage/index.tsx',
  'pages/WorkspaceDetail.tsx', // Includes the Team access tab.
  'pages/Workspaces.tsx',
];

/** Page files that are deliberately not on Page and PageHeader, each with its reason. */
export const EXEMPT_PAGES: Array<{ prefix: string; reason: string }> = [
  { prefix: 'pages/NotFound.tsx', reason: 'the answer to an unknown address, outside the application shell; an empty state, no title block' },
  { prefix: 'pages/Login/', reason: 'the login flow; its title block comes from LoginLayout and it uses the brand ramp' },
  { prefix: 'pages/Auth/', reason: 'the sign-in entry and OIDC callback; no application title block' },
  { prefix: 'pages/Auth.tsx', reason: 'the sign-in entry; no application title block' },
  { prefix: 'pages/OAuthAuthorize.tsx', reason: 'the OAuth consent screen; no application title block' },
  { prefix: 'pages/Welcome/', reason: 'shown before the person has an organization, outside the application shell; its headings are the questions it asks' },
  { prefix: 'pages/VCS/', reason: 'VCS provider callback screens; no application title block' },
  { prefix: 'pages/Dev/', reason: 'development-only tools (the form control gallery), never routed in a production build' },
  { prefix: 'pages/Ansible/run-viewer/', reason: 'parts of the job run viewer, rendered inside JobDetail' },
  { prefix: 'pages/Dashboard/AttentionList.tsx', reason: 'a dashboard section, rendered inside Dashboard/index' },
  { prefix: 'pages/Dashboard/GettingStarted.tsx', reason: 'a dashboard section, rendered inside Dashboard/index' },
  { prefix: 'pages/Dashboard/LiveOperations.tsx', reason: 'a dashboard section, rendered inside Dashboard/index' },
  { prefix: 'pages/Dashboard/Organizations.tsx', reason: 'a dashboard section, rendered inside Dashboard/index' },
  { prefix: 'pages/Dashboard/RecentActivityCard.tsx', reason: 'a dashboard section, rendered inside Dashboard/index' },
  { prefix: 'pages/Usage/components/', reason: 'parts of the usage page, rendered inside Usage/index' },
];
