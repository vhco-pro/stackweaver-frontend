// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { FileText, Save, Trash2, Loader2, Building2, FolderKanban, Info, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ReadError } from '@/components/layout/ReadError';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { dangerOutline } from '@/lib/surfaces';
import { Label } from '@/components/ui/label';
import { FieldError, FieldHint } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import {
  organizationsApi,
  projectsApi,
} from '@/api/client';
import { ansibleConfigApi, type AnsibleConfig } from '@/api/ansible';
import { hasStatus } from '@/lib/apiError';
import { toast } from '@/lib/toast';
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** What a stored file does, said above both editors (#1648, D5). */
const STORED_FILE_RULE =
  "A repository with its own ansible.cfg uses that file for its plays. This file configures plays of repositories without one. Its Galaxy servers are available to every job's install and are not part of a play's configuration.";

const DEFAULT_ANSIBLE_CFG = `[defaults]
# Ansible configuration
# See: https://docs.ansible.com/ansible/latest/reference_appendices/config.html

# Host key checking (disabled for automation)
host_key_checking = False

# Timeout for connection attempts
timeout = 30

# Gathering facts
gathering = smart

# Retry on unreachable
retries = 3

[ssh_connection]
# SSH pipelining for performance
pipelining = True

# Control persist for connection reuse
ssh_args = -o ControlMaster=auto -o ControlPersist=60s
`;

/** What the API says of a file it refuses to store, or null for a save that failed otherwise. */
const refusalOf = (err: unknown): string | null =>
  err instanceof Error && (err as { status?: number }).status === 422 ? err.message : null;

type ConfigResponse = Awaited<ReturnType<typeof ansibleConfigApi.getByOrganization>>;

async function loadConfig(request: Promise<ConfigResponse>, parse: (response: ConfigResponse) => AnsibleConfig) {
  try {
    const response = await request;
    if (typeof response.data?.attributes?.['config-content'] !== 'string') {
      throw new Error('The configuration response has no content.');
    }
    const config = parse(response);
    return { config, canWrite: !config.masked };
  } catch (error) {
    const missing = error instanceof Error ? error as Error & { status?: number; meta?: { 'can-write'?: unknown } } : null;
    const canWrite = missing?.meta?.['can-write'];
    if (missing?.status === 404 && typeof canWrite === 'boolean') {
      return { config: null, canWrite };
    }
    throw error;
  }
}

function ConfigLoadError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="space-y-2">
      <FieldError>{error.message}</FieldError>
      <Button variant="outline" onClick={retry}>Retry</Button>
    </div>
  );
}

/** The organization's Ansible settings as the two inputs on this page show them. */
interface OrgAnsibleSettings {
  retentionDays: string;
  adhocModules: string;
}

export default function AnsibleConfiguration() {
  const { orgName } = useParams<{ orgName: string }>();
  const queryClient = useQueryClient();
  const [savingRetention, setSavingRetention] = useState(false);
  const [savingAdhoc, setSavingAdhoc] = useState(false);

  // The query returns the stored values and the inputs read them from its data. A query function
  // that wrote them into component state and returned nothing left the cache empty, so a second
  // mount inside the stale window fetched nothing and showed both inputs blank (#896).
  const orgSettingsQueryKey = ['ansibleOrgRetention', orgName];
  const orgSettingsQuery = useQuery({
    queryKey: orgSettingsQueryKey,
    queryFn: async (): Promise<OrgAnsibleSettings> => {
      const org = await organizationsApi.get(orgName!);
      return {
        retentionDays: org.ansible_job_retention_days == null ? '90' : String(org.ansible_job_retention_days),
        adhocModules: org.ansible_adhoc_modules || '',
      };
    },
    enabled: !!orgName,
  });

  const orgSettings = orgSettingsQuery.data;
  const orgSettingsLoadFailed = orgSettingsQuery.isLoadingError
    || hasStatus(orgSettingsQuery.error, 401)
    || hasStatus(orgSettingsQuery.error, 403);
  const retryOrgSettings = () => { void orgSettingsQuery.refetch(); };

  // Each input shows the user's unsaved edit while there is one, and the stored value otherwise.
  // A save writes the stored value into the cache and drops the edit, each field on its own, so
  // saving one never touches an unsaved edit of the other.
  const [retentionDraft, setRetentionDraft] = useState<string | null>(null);
  const retentionDays = retentionDraft ?? orgSettings?.retentionDays ?? '';
  const retentionDirty = retentionDraft !== null;
  // The API ignores a negative number, so a save of one would change nothing.
  const retentionValid = /^\d+$/.test(retentionDays);
  const retentionRefused = retentionDirty && !retentionValid;
  const [adhocDraft, setAdhocDraft] = useState<string | null>(null);
  const adhocModules = adhocDraft ?? orgSettings?.adhocModules ?? '';
  const adhocDirty = adhocDraft !== null;

  const handleSaveAdhocModules = async () => {
    if (!orgName || !orgSettings) return;
    setSavingAdhoc(true);
    try {
      await organizationsApi.update(orgName, {
        data: {
          type: 'organizations',
          attributes: { 'ansible-adhoc-modules': adhocModules },
        },
      });
      queryClient.setQueryData<OrgAnsibleSettings>(orgSettingsQueryKey, (old) =>
        old ? { ...old, adhocModules } : old);
      setAdhocDraft(null);
      toast.success('Ad hoc module allowlist updated');
    } catch (err: unknown) {
      console.error('Failed to update ad hoc modules:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update ad hoc modules');
    } finally {
      setSavingAdhoc(false);
    }
  };

  const handleSaveRetention = async () => {
    if (!orgName || !orgSettings || !retentionValid) return;
    setSavingRetention(true);
    try {
      await organizationsApi.update(orgName, {
        data: {
          type: 'organizations',
          attributes: { 'ansible-job-retention-days': Number(retentionDays) },
        },
      });
      const stored = String(Number(retentionDays));
      queryClient.setQueryData<OrgAnsibleSettings>(orgSettingsQueryKey, (old) =>
        old ? { ...old, retentionDays: stored } : old);
      setRetentionDraft(null);
      toast.success('Job retention updated');
    } catch (err: unknown) {
      console.error('Failed to update retention:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update job retention');
    } finally {
      setSavingRetention(false);
    }
  };
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteScope, setDeleteScope] = useState<'org' | 'project' | null>(null);

  // Organization config - form editing state
  const [orgContent, setOrgContent] = useState('');
  const [orgDirty, setOrgDirty] = useState(false);
  // Previous server-data key, stored in state (not a ref) so the "reset editable
  // state when server data changes" sync can run during render the React-blessed
  // way - see https://react.dev/reference/react/useState#storing-information-from-previous-renders
  const [lastSyncedOrgDataKey, setLastSyncedOrgDataKey] = useState<string | undefined>(undefined);

  // Project configs - form editing state
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [projectContent, setProjectContent] = useState('');
  const [projectDirty, setProjectDirty] = useState(false);
  // Why the API refused the last save, shown at the editor until it is edited.
  const [orgRefusal, setOrgRefusal] = useState<string | null>(null);
  const [projectRefusal, setProjectRefusal] = useState<string | null>(null);
  const [lastSyncedProjectDataKey, setLastSyncedProjectDataKey] = useState<string | undefined>(undefined);

  // JSON:API resource (#608): content under attributes['config-content'],
  // scope parents under relationships rather than flat *-id attributes.
  const parseOrgConfig = (response: Awaited<ReturnType<typeof ansibleConfigApi.getByOrganization>>): AnsibleConfig => ({
    id: response.data.id,
    organization_id: response.data.relationships?.organization?.data.id,
    content: response.data.attributes['config-content'],
    masked: response.data.attributes.masked === true,
    created_at: response.data.attributes['created-at'],
    updated_at: response.data.attributes['updated-at'],
  });

  const parseProjectConfig = (response: Awaited<ReturnType<typeof ansibleConfigApi.getByProject>>): AnsibleConfig => ({
    id: response.data.id,
    project_id: response.data.relationships?.project?.data.id,
    content: response.data.attributes['config-content'],
    masked: response.data.attributes.masked === true,
    created_at: response.data.attributes['created-at'],
    updated_at: response.data.attributes['updated-at'],
  });

  const { data: orgRead, error: orgLoadError, isLoading: loading, refetch: refetchOrgConfig } = useQuery({
    queryKey: ['ansibleOrgConfig', orgName],
    queryFn: () => loadConfig(ansibleConfigApi.getByOrganization(orgName!), parseOrgConfig),
    enabled: !!orgName,
  });
  const orgConfig = orgRead?.config ?? null;
  const canWriteOrg = !orgLoadError && orgRead?.canWrite === true;

  // Sync orgContent from server data when it changes (adjusting state during render)
  const orgDataKey = orgConfig ? `${orgConfig.id}:${orgConfig.updated_at}:${orgConfig.masked}` : 'none';
  if (orgDataKey !== lastSyncedOrgDataKey) {
    setLastSyncedOrgDataKey(orgDataKey);
    setOrgContent(orgConfig?.content ?? '');
    setOrgDirty(false);
    setOrgRefusal(null);
  }

  const { data: projects = [] } = useQuery({
    queryKey: ['ansibleConfigProjects', orgName],
    queryFn: async () => {
      const response = await projectsApi.list(orgName!);
      return response.data || [];
    },
    enabled: !!orgName,
  });

  const { data: projectRead, error: projectLoadError, isLoading: projectLoading, refetch: refetchProjectConfig } = useQuery({
    queryKey: ['ansibleProjectConfig', selectedProjectId],
    queryFn: () => loadConfig(ansibleConfigApi.getByProject(selectedProjectId), parseProjectConfig),
    enabled: !!selectedProjectId,
  });
  const projectConfig = projectRead?.config ?? null;
  const canWriteProject = !projectLoadError && projectRead?.canWrite === true;

  // Sync projectContent from server data when it changes (adjusting state during render)
  const projectDataKey = projectConfig ? `${projectConfig.id}:${projectConfig.updated_at}:${projectConfig.masked}` : `none:${selectedProjectId}`;
  if (projectDataKey !== lastSyncedProjectDataKey) {
    setLastSyncedProjectDataKey(projectDataKey);
    setProjectContent(projectConfig?.content ?? '');
    setProjectDirty(false);
    setProjectRefusal(null);
  }

  const handleSaveOrg = async () => {
    if (!orgName || !canWriteOrg) return;
    setSaving(true);
    try {
      await ansibleConfigApi.upsertByOrganization(orgName, orgContent);
      await refetchOrgConfig();
      setOrgDirty(false);
      toast.success('Organization Ansible configuration saved');
    } catch (err) {
      const refusal = refusalOf(err);
      setOrgRefusal(refusal);
      if (refusal) return;
      console.error('Failed to save org ansible config:', err);
      toast.error('Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const organizationTemplate = canWriteOrg ? orgContent : '';

  const handleSaveProject = async () => {
    if (!selectedProjectId || !canWriteProject) return;
    setSaving(true);
    try {
      await ansibleConfigApi.upsertByProject(selectedProjectId, projectContent);
      await refetchProjectConfig();
      toast.success('Project Ansible configuration saved');
    } catch (err) {
      const refusal = refusalOf(err);
      setProjectRefusal(refusal);
      if (refusal) return;
      console.error('Failed to save project ansible config:', err);
      toast.error('Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteScope) return;
    setDeleting(true);
    try {
      if (deleteScope === 'org' && orgName && canWriteOrg) {
        await ansibleConfigApi.deleteByOrganization(orgName);
        await refetchOrgConfig();
        toast.success('Organization Ansible configuration deleted');
      } else if (deleteScope === 'project' && selectedProjectId && canWriteProject) {
        await ansibleConfigApi.deleteByProject(selectedProjectId);
        await refetchProjectConfig();
        toast.success('Project Ansible configuration deleted');
      }
    } catch (err) {
      console.error('Failed to delete ansible config:', err);
      toast.error('Failed to delete configuration');
    } finally {
      setDeleting(false);
      setDeleteDialogOpen(false);
      setDeleteScope(null);
    }
  };

  const openDeleteDialog = (scope: 'org' | 'project') => {
    setDeleteScope(scope);
    setDeleteDialogOpen(true);
  };

  const header = (
    <PageHeader
      icon={FileText}
      title="Ansible Configuration"
      subtitle="Manage ansible.cfg settings for your organization and projects"
      backTo={{ to: `/app/${orgName}/settings`, label: 'Back to Settings' }}
    />
  );

  if (loading) {
    return (
      <Page ramp="app">
        {header}
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </Page>
    );
  }

  return (
    <Page ramp="app">
      {header}

      {/* Priority Info */}
      <div className="flex items-start gap-3 p-4 rounded-lg bg-blue-500/10 border border-blue-500/20 text-sm">
        <Info className="h-4 w-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
        <p className="text-muted-foreground">
          <strong className="text-foreground">Configuration Priority:</strong> Project-level configuration takes precedence over organization-level.
          When a job runs, StackWeaver uses the most specific configuration available (project → organization).
        </p>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="organization" className="space-y-4">
        <TabsList>
          <TabsTrigger value="organization" className="flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            Organization
          </TabsTrigger>
          <TabsTrigger value="project" className="flex items-center gap-2">
            <FolderKanban className="h-4 w-4" />
            Project
          </TabsTrigger>
        </TabsList>

        {/* Organization Tab */}
        <TabsContent value="organization">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5" />
                Organization Configuration
              </CardTitle>
              <CardDescription>
                Default ansible.cfg for this organization. A project&apos;s own file replaces it.{' '}
                {STORED_FILE_RULE}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {orgLoadError ? (
                <ConfigLoadError error={orgLoadError} retry={() => { void refetchOrgConfig(); }} />
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="org-ansible-cfg">ansible.cfg content</Label>
                      {canWriteOrg && !orgConfig && !orgContent && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setOrgContent(DEFAULT_ANSIBLE_CFG);
                            setOrgDirty(true);
                          }}
                        >
                          Use Default Template
                        </Button>
                      )}
                    </div>
                    <Textarea
                      id="org-ansible-cfg"
                      readOnly={!canWriteOrg}
                      value={orgContent}
                      onChange={(e) => {
                        setOrgContent(e.target.value);
                        setOrgDirty(true);
                        setOrgRefusal(null);
                      }}
                      placeholder="# Enter ansible.cfg content here..."
                      mono
                      className="min-h-[400px]"
                      aria-invalid={!!orgRefusal}
                      aria-describedby={orgRefusal ? 'org-ansible-cfg-error' : undefined}
                    />
                    {orgConfig?.masked && <FieldHint>Read-only. Some values are hidden.</FieldHint>}
                    {orgRefusal && <FieldError id="org-ansible-cfg-error">{orgRefusal}</FieldError>}
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="text-sm text-muted-foreground">
                      {orgConfig ? (
                        <>Last updated: {new Date(orgConfig.updated_at).toLocaleString()}</>
                      ) : (
                        'No configuration saved yet'
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {orgConfig && canWriteOrg && (
                        <Button
                          variant="outline"
                          onClick={() => openDeleteDialog('org')}
                          className={dangerOutline}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete
                        </Button>
                      )}
                      <GradientButton
                        ramp="app" emphasis="secondary"
                        className="w-auto"
                        onClick={() => { void handleSaveOrg(); }}
                        disabled={!canWriteOrg || saving || !orgDirty || !orgContent.trim()}
                      >
                        {saving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        Save
                      </GradientButton>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {orgSettingsQuery.isRefetchError && !orgSettingsLoadFailed && (
            <ReadError message="Could not refresh Ansible settings" retry={retryOrgSettings} fetching={orgSettingsQuery.isFetching} />
          )}

          {/* Job retention */}
          <Card className="mt-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Trash2 className="h-5 w-5" />
                Job Retention
              </CardTitle>
              <CardDescription>
                Finished Ansible jobs and their output are deleted after this many days.
                Job templates can override it; the most recent job of every template is always kept.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {orgSettingsLoadFailed ? (
                <ReadError message="Could not load the job retention" retry={retryOrgSettings} fetching={orgSettingsQuery.isFetching} />
              ) : orgSettings && (
                <>
                  <div className="flex items-end gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="retention-days">Retention (days)</Label>
                      <Input
                        id="retention-days"
                        type="number"
                        min="0"
                        className="w-40"
                        aria-describedby="retention-days-hint"
                        aria-invalid={retentionRefused}
                        value={retentionDays}
                        onChange={(e) => { setRetentionDraft(e.target.value); }}
                      />
                    </div>
                    <GradientButton
                      ramp="app" emphasis="secondary"
                      className="w-auto"
                      onClick={() => { void handleSaveRetention(); }}
                      disabled={savingRetention || !retentionDirty || !retentionValid}
                    >
                      {savingRetention ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4 mr-2" />
                      )}
                      Save
                    </GradientButton>
                  </div>
                  <FieldHint size="sm" id="retention-days-hint" role={retentionRefused ? 'alert' : undefined}>
                    {retentionRefused ? 'Enter a whole number of days, or 0 to keep jobs forever.' : '0 = keep jobs forever.'}
                  </FieldHint>
                </>
              )}
            </CardContent>
          </Card>

          {/* Ad hoc command module allowlist */}
          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Terminal className="h-5 w-5" />
                Ad Hoc Command Modules
              </CardTitle>
              <CardDescription>
                Modules members may run as ad hoc commands against inventories (comma-separated).
                Leave empty to use the built-in default list. A module that writes files also lets its
                users read files, through Show differences in Run Command.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {orgSettingsLoadFailed ? (
                <ReadError message="Could not load the ad hoc module allowlist" retry={retryOrgSettings} fetching={orgSettingsQuery.isFetching} />
              ) : orgSettings && (
                <>
                  <div className="flex items-end gap-3">
                    <div className="space-y-2 flex-1">
                      <Label htmlFor="adhoc-modules">Allowed modules</Label>
                      <Input
                        id="adhoc-modules"
                        placeholder="command,shell,ping,setup,..."
                        value={adhocModules}
                        onChange={(e) => { setAdhocDraft(e.target.value); }}
                        mono
                      />
                    </div>
                    <GradientButton
                      ramp="app" emphasis="secondary"
                      className="w-auto"
                      onClick={() => { void handleSaveAdhocModules(); }}
                      disabled={savingAdhoc || !adhocDirty}
                    >
                      {savingAdhoc ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4 mr-2" />
                      )}
                      Save
                    </GradientButton>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Project Tab */}
        <TabsContent value="project">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FolderKanban className="h-5 w-5" />
                Project Configuration
              </CardTitle>
              <CardDescription>
                ansible.cfg of one project, in place of the organization&apos;s. {STORED_FILE_RULE}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="ansible-config-project">Select Project</Label>
                <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
                  <SelectTrigger id="ansible-config-project" className="w-full md:w-[300px]">
                    <SelectValue placeholder="Select a project" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedProjectId ? (
                projectLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : projectLoadError ? (
                  <ConfigLoadError error={projectLoadError} retry={() => { void refetchProjectConfig(); }} />
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="project-ansible-cfg">ansible.cfg content</Label>
                        {canWriteProject && !projectConfig && !projectContent && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setProjectContent(organizationTemplate || DEFAULT_ANSIBLE_CFG);
                              setProjectDirty(true);
                            }}
                          >
                            {organizationTemplate ? 'Copy from Organization' : 'Use Default Template'}
                          </Button>
                        )}
                      </div>
                      <Textarea
                        id="project-ansible-cfg"
                        readOnly={!canWriteProject}
                        value={projectContent}
                        onChange={(e) => {
                          setProjectContent(e.target.value);
                          setProjectDirty(true);
                          setProjectRefusal(null);
                        }}
                        placeholder="# Enter ansible.cfg content here..."
                        mono
                        className="min-h-[400px]"
                        aria-invalid={!!projectRefusal}
                        aria-describedby={projectRefusal ? 'project-ansible-cfg-error' : undefined}
                      />
                      {projectConfig?.masked && <FieldHint>Read-only. Some values are hidden.</FieldHint>}
                      {projectRefusal && <FieldError id="project-ansible-cfg-error">{projectRefusal}</FieldError>}
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="text-sm text-muted-foreground">
                        {projectConfig ? (
                          <>Last updated: {new Date(projectConfig.updated_at).toLocaleString()}</>
                        ) : (
                          'No project configuration saved (will use organization default)'
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {projectConfig && canWriteProject && (
                          <Button
                            variant="outline"
                            onClick={() => openDeleteDialog('project')}
                            className={dangerOutline}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </Button>
                        )}
                        <GradientButton
                          ramp="app" emphasis="secondary"
                          className="w-auto"
                          onClick={() => { void handleSaveProject(); }}
                          disabled={!canWriteProject || saving || !projectDirty || !projectContent.trim()}
                        >
                          {saving ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4 mr-2" />
                          )}
                          Save
                        </GradientButton>
                      </div>
                    </div>
                  </>
                )
              ) : (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <FolderKanban className="h-12 w-12 text-muted-foreground/50 mb-4" />
                  <p className="text-muted-foreground">Select a project to manage its Ansible configuration</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete Ansible Configuration</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this {deleteScope === 'org' ? 'organization' : 'project'}-level
              Ansible configuration? {deleteScope === 'project' && 'Jobs will fall back to the organization default.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDelete(); }}
              disabled={deleting}
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4 mr-2" />
              )}
              Delete
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}
