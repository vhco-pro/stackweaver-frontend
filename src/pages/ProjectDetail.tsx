// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { fetchAllPages } from '@/lib/pagination';
import { ReadError } from '@/components/layout/ReadError';
import { hasStatus } from '@/lib/apiError';
import { useCallback, useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { projectsApi, workspacesApi } from '@/api/client';
import { 
  ansibleInventoriesApi, 
  ansiblePlaybooksApi, 
  ansibleJobTemplatesApi, 
  ansibleWorkflowsApi, 
  ansibleCredentialsApi,
} from '@/api/ansible';
import {
  getAnsibleInventoryFromJsonApi,
  getAnsiblePlaybookFromJsonApi,
  getAnsibleJobTemplateFromJsonApi,
  getAnsibleCredentialFromJsonApi,
  getAnsibleWorkflowFromJsonApi,
} from '@/utils/ansible-jsonapi';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Surface } from '@/components/ui/surface';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Skeleton } from '@/components/ui/skeleton';
import { CreateWorkspaceDialog } from '@/components/workspace/CreateWorkspaceDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { EditProjectDialog } from '@/components/project/EditProjectDialog';
import { ProjectTags } from '@/components/project/ProjectTags';
import { WorkspaceNotifications } from '@/components/workspace/WorkspaceNotifications';
import { TeamAccessSection } from '@/components/access/TeamAccessSection';
import { Plus, FolderKanban, Building2, Loader2, Server, FileCode, Layers, Workflow, Key, ChevronRight, ChevronDown, Settings2 } from 'lucide-react';

// A project reader may lack the organization permission for these optional lists.
async function readProjectAnsibleList(name: string, request: Parameters<typeof fetchAllPages>[0]) {
  try {
    const { items } = await fetchAllPages(request);
    return { data: items, hidden: false };
  } catch (error) {
    if (hasStatus(error, 403)) return { data: [], hidden: true };
    return { data: [], hidden: false, failed: name };
  }
}

export default function ProjectDetail() {
  const { orgName, projectName, projectId } = useParams();
  return <ProjectPage key={`${orgName}/${projectId ? 'by-id/' + projectId : projectName}`} orgName={orgName} projectName={projectName} projectId={projectId} />;
}

function ProjectPage({ orgName, projectName, projectId }: { orgName?: string; projectName?: string; projectId?: string }) {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const teamAccessAnchor = useCallback((section: HTMLDivElement | null) => {
    if (hash === '#team-access') section?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    workspaces: true,
    inventories: false,
    playbooks: false,
    jobTemplates: false,
    workflows: false,
    credentials: false,
  });

  const detailKey = projectId ? ['projectDetail', orgName, 'by-id', projectId] : ['projectDetail', orgName, projectName];
  const { isLoading: loading, isError: projectReadError, error: detailError, isFetching, data: projectData, refetch: refetchData } = useQuery({
    queryKey: detailKey,
    queryFn: async () => {
      const [projectRes, inventoriesRes, playbooksRes, jobTemplatesRes, workflowsRes, credentialsRes] = await Promise.all([
        projectId ? projectsApi.getById(projectId) : projectsApi.get(orgName!, projectName!),
        readProjectAnsibleList('inventories', (page, pageSize) => ansibleInventoriesApi.list(orgName!, { page, pageSize })),
        readProjectAnsibleList('playbooks', (page, pageSize) => ansiblePlaybooksApi.listByOrganization(orgName!, { page, pageSize })),
        readProjectAnsibleList('job templates', (page, pageSize) => ansibleJobTemplatesApi.listByOrganization(orgName!, { page, pageSize })),
        readProjectAnsibleList('workflows', (page, pageSize) => ansibleWorkflowsApi.list(orgName!, { page, pageSize })),
        readProjectAnsibleList('credentials', (page, pageSize) => ansibleCredentialsApi.list(orgName!, undefined, { page, pageSize })),
      ]);
      if (projectId && projectRes.organization_id !== orgName) throw Object.assign(new Error('Project not found'), { status: 404 });
      const resources = [inventoriesRes, playbooksRes, jobTemplatesRes, workflowsRes, credentialsRes];
      return {
        project: projectRes,
        failedResources: resources.flatMap(result => result.failed ? [result.failed] : []),
        ansibleResourcesHidden: resources.some(result => result.hidden),
        inventories: (inventoriesRes.data || []).map(getAnsibleInventoryFromJsonApi).filter(i => i.project_id === projectRes.id),
        playbooks: (playbooksRes.data || []).map(getAnsiblePlaybookFromJsonApi).filter(p => p.project_id === projectRes.id),
        jobTemplates: (jobTemplatesRes.data || []).map(getAnsibleJobTemplateFromJsonApi).filter(jt => jt.project_id === projectRes.id),
        workflows: (workflowsRes.data || []).map(getAnsibleWorkflowFromJsonApi).filter(w => w.project_id === projectRes.id),
        credentials: (credentialsRes.data || []).map(getAnsibleCredentialFromJsonApi).filter(c => c.project_id === projectRes.id),
      };
    },
    enabled: !!orgName && !!(projectId || projectName),
  });

  const { permissions, canManageProjects } = usePermissions(orgName);

  const project = projectData?.project ?? null;
  const inventories = projectData?.inventories ?? [];
  const playbooks = projectData?.playbooks ?? [];
  const jobTemplates = projectData?.jobTemplates ?? [];
  const workflows = projectData?.workflows ?? [];
  const credentials = projectData?.credentials ?? [];

  // GitHub returns an installation to the App's Setup URL page, which carries it on to the App's
  // authorization. An installation id that arrives here instead is forwarded there unchanged.
  useMountEffect(() => {
    if (searchParams.get('installation_id')) {
      void navigate(`/vcs/github/installed?${searchParams.toString()}`, { replace: true });
    }
  });

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Loading project...</p>
        </div>
      </div>
    );
  }

  if (!project && detailError && ![401, 403, 404].some(status => hasStatus(detailError, status))) {
    return <ReadError message="Could not load project" retry={() => { void refetchData(); }} fetching={isFetching} />;
  }

  if (!project) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Surface variant="panel" glow="none" className="text-center space-y-4 p-12">
          <h3 className="text-2xl font-semibold mb-2">Project not found</h3>
          <p className="text-muted-foreground mb-6">
            The project you're looking for doesn't exist or you don't have access to it.
          </p>
          <Link to="/projects">
            <Button variant="outline">Back to Projects</Button>
          </Link>
        </Surface>
      </div>
    );
  }

  return (
    <Page className="space-y-8">
      {/* Breadcrumb Navigation */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {orgName && (
          <>
            <span>{orgName}</span>
            <span>/</span>
          </>
        )}
        <Link 
          to={orgName ? `/app/${orgName}/projects` : '/projects'}
          className="touch-target hover:text-foreground transition-colors"
        >
          Projects
        </Link>
        <span>/</span>
        <span className="text-foreground font-medium">{project.name}</span>
      </div>

      <PageHeader
        title={project.name}
        subtitle={
          (project.description || orgName) && (
            <>
              {project.description && (
                <p className="text-muted-foreground text-lg">
                  {project.description}
                </p>
              )}
              {orgName && (
                <div className="flex items-center gap-2 mt-3">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <Link
                    to={`/app/${orgName}/workspaces`}
                    className="touch-target text-sm text-muted-foreground hover:text-primary transition-colors"
                  >
                    {orgName}
                  </Link>
                </div>
              )}
            </>
          )
        }
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditDialogOpen(true)} className="h-10">
              <Settings2 className="mr-2 h-4 w-4" />
              Edit project
            </Button>
            <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
              <Plus className="mr-2 h-4 w-4" />
              Create Workspace
            </GradientButton>
          </div>
        }
      />

      {orgName && (
        <EditProjectDialog
          open={editDialogOpen}
          onOpenChange={setEditDialogOpen}
          orgName={orgName}
          project={project}
          onUpdated={(updated) => {
            if (updated.name !== project.name) {
              queryClient.removeQueries({ queryKey: ['projectDetail', orgName, project.name], exact: true });
              if (!projectId) {
                queryClient.removeQueries({ queryKey: ['projectDetail', orgName, 'by-id', updated.id], exact: true });
                void navigate(`/app/${orgName}/projects/by-id/${encodeURIComponent(updated.id)}`, { replace: true });
                return;
              }
            } else {
              const alternateKey = projectId
                ? ['projectDetail', orgName, updated.name]
                : ['projectDetail', orgName, 'by-id', updated.id];
              const alternate = queryClient.getQueryData<typeof projectData>(alternateKey);
              if (alternate?.project.id === updated.id) {
                // Discard any read that started before the save, then refresh the other URL's draft source.
                void queryClient.cancelQueries({ queryKey: alternateKey, exact: true });
                queryClient.setQueryData(alternateKey, { ...alternate, project: updated });
              }
            }
            // The dialog starts from this project, so it has the saved one before it can reopen.
            queryClient.setQueryData<typeof projectData>(detailKey, data => data && { ...data, project: updated });
            void refetchData();
          }}
        />
      )}

      {orgName && (
        <CreateWorkspaceDialog
          open={createDialogOpen}
          onOpenChange={(open) => {
            setCreateDialogOpen(open);
            if (!open) {
              void queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] });
            }
          }}
          orgName={orgName}
          projectId={project?.id}
        />
      )}

      {/* Tags */}
      {project.id && orgName && <ProjectTags projectId={project.id} orgName={orgName} />}
      {project.id && <WorkspaceNotifications scope="projects" id={project.id} canManage={!permissions || canManageProjects} />}
      {project.id && orgName && (
        <div id="team-access" ref={teamAccessAnchor} className="scroll-mt-4">
          <TeamAccessSection
            key={project.id} scope="projects" id={project.id} org={orgName}
            canManage={project.permissions?.['can-manage-team-access'] === true && !projectReadError}
            refreshTarget={refetchData}
          />
        </div>
      )}

      {!!projectData?.failedResources.length && (
        <ReadError message={`Could not load project ${projectData.failedResources.join(', ')}`}
          retry={() => { void refetchData(); }} fetching={isFetching} />
      )}

      {/* Resource Sections */}
      <div className="space-y-6">
        {orgName && (
          <ProjectWorkspaces
            key={project.id}
            org={orgName}
            projectId={project.id}
            expanded={expandedSections.workspaces}
            onToggle={() => setExpandedSections(prev => ({ ...prev, workspaces: !prev.workspaces }))}
          />
        )}

        {projectData?.ansibleResourcesHidden && (
          <p className="text-sm text-muted-foreground">Some Ansible resources are hidden because of your access.</p>
        )}

        {/* Inventories Section */}
        {inventories.length > 0 && (
          <div>
            <button
              onClick={() => setExpandedSections(prev => ({ ...prev, inventories: !prev.inventories }))}
              aria-expanded={expandedSections.inventories}
              className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
            >
              <h2 className="text-2xl font-semibold">Inventories</h2>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{inventories.length}</span>
                {expandedSections.inventories ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
            </button>
            {expandedSections.inventories && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
                {inventories.map((inventory) => (
                  <Surface key={inventory.id} variant="panel" glow="green" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
                    <Link
                      to={`/app/${orgName}/ansible/inventories/${inventory.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-green-500/20 to-emerald-500/20 group-hover:from-green-500/30 group-hover:to-emerald-500/30 transition-all duration-300 shrink-0">
                          <Server className="h-5 w-5 text-green-600 dark:text-green-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors truncate">
                            {inventory.name}
                          </h3>
                          {inventory.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">
                              {inventory.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </Link>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Playbooks Section */}
        {playbooks.length > 0 && (
          <div>
            <button
              onClick={() => setExpandedSections(prev => ({ ...prev, playbooks: !prev.playbooks }))}
              aria-expanded={expandedSections.playbooks}
              className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
            >
              <h2 className="text-2xl font-semibold">Playbooks</h2>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{playbooks.length}</span>
                {expandedSections.playbooks ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
            </button>
            {expandedSections.playbooks && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
                {playbooks.map((playbook) => (
                  <Surface key={playbook.id} variant="panel" glow="purple" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
                    <Link
                      to={`/app/${orgName}/ansible/playbooks/${playbook.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500/20 to-pink-500/20 group-hover:from-purple-500/30 group-hover:to-pink-500/30 transition-all duration-300 shrink-0">
                          <FileCode className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors truncate">
                            {playbook.name}
                          </h3>
                          {playbook.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">
                              {playbook.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </Link>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Job Templates Section */}
        {jobTemplates.length > 0 && (
          <div>
            <button
              onClick={() => setExpandedSections(prev => ({ ...prev, jobTemplates: !prev.jobTemplates }))}
              aria-expanded={expandedSections.jobTemplates}
              className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
            >
              <h2 className="text-2xl font-semibold">Job Templates</h2>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{jobTemplates.length}</span>
                {expandedSections.jobTemplates ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
            </button>
            {expandedSections.jobTemplates && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
                {jobTemplates.map((template) => (
                  <Surface key={template.id} variant="panel" glow="orange" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
                    <Link
                      to={`/app/${orgName}/ansible/job-templates/${template.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500/20 to-amber-500/20 group-hover:from-orange-500/30 group-hover:to-amber-500/30 transition-all duration-300 shrink-0">
                          <Layers className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors truncate">
                            {template.name}
                          </h3>
                          {template.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">
                              {template.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </Link>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Workflows Section */}
        {workflows.length > 0 && (
          <div>
            <button
              onClick={() => setExpandedSections(prev => ({ ...prev, workflows: !prev.workflows }))}
              aria-expanded={expandedSections.workflows}
              className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
            >
              <h2 className="text-2xl font-semibold">Workflows</h2>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{workflows.length}</span>
                {expandedSections.workflows ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
            </button>
            {expandedSections.workflows && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
                {workflows.map((workflow) => (
                  <Surface key={workflow.id} variant="panel" glow="indigo" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
                    <Link
                      to={`/app/${orgName}/ansible/workflows/${workflow.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 group-hover:from-indigo-500/30 group-hover:to-violet-500/30 transition-all duration-300 shrink-0">
                          <Workflow className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors truncate">
                            {workflow.name}
                          </h3>
                          {workflow.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">
                              {workflow.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </Link>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Credentials Section */}
        {credentials.length > 0 && (
          <div>
            <button
              onClick={() => setExpandedSections(prev => ({ ...prev, credentials: !prev.credentials }))}
              aria-expanded={expandedSections.credentials}
              className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
            >
              <h2 className="text-2xl font-semibold">Credentials</h2>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{credentials.length}</span>
                {expandedSections.credentials ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
            </button>
            {expandedSections.credentials && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
                {credentials.map((credential) => (
                  <Surface key={credential.id} variant="panel" glow="yellow" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
                    <Link
                      to={`/app/${orgName}/ansible/credentials/${credential.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-yellow-500/20 to-amber-500/20 group-hover:from-yellow-500/30 group-hover:to-amber-500/30 transition-all duration-300 shrink-0">
                          <Key className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors truncate">
                            {credential.name}
                          </h3>
                          {credential.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">
                              {credential.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </Link>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}


function ProjectWorkspaces({ org, projectId, expanded, onToggle }: {
  org: string;
  projectId: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const [page, setPage] = useState(1);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['workspaces', org, 'project', projectId, page],
    queryFn: async () => {
      const result = await workspacesApi.search(org, { q: '', page, projectId });
      if (result.meta['fleet-search']) {
        return { workspaces: result.data, pagination: result.meta.pagination };
      }
      const legacy = await workspacesApi.list(org);
      return { workspaces: legacy.data.filter(workspace => workspace.project_id === projectId) };
    },
  });
  const workspaces = data?.workspaces ?? [];
  const pagination = data?.pagination;
  const total = pagination?.['total-count'] ?? workspaces.length;
  const prev = pagination?.['prev-page'];
  const next = pagination?.['next-page'];
  if (data && !pagination && !total && !isError) return null;

  return (
    <section>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
      >
        <h2 className="text-2xl font-semibold">Workspaces</h2>
        <span className="flex items-center gap-3 text-sm text-muted-foreground">
          {data && total}
          {expanded ? <ChevronDown className="size-5" /> : <ChevronRight className="size-5" />}
        </span>
      </button>
      {expanded && (isPending ? (
        <Skeleton className="h-24" aria-label="Loading project workspaces" />
      ) : isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p>Could not load project workspaces.</p>
          <Button type="button" variant="outline" onClick={() => { void refetch(); }}>Retry</Button>
        </div>
      ) : !workspaces.length ? (
        <p className="text-sm text-muted-foreground">No workspaces in this project.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
          {workspaces.map((workspace) => (
            <Surface key={workspace.id} variant="panel" glow="blue" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
              <Link
                to={`/app/${org}/workspaces/${workspace.name}`}
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 group-hover:from-blue-500/30 group-hover:to-indigo-500/30 transition-all duration-300 shrink-0">
                    <FolderKanban className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-base mb-1 group-hover:text-primary transition-colors truncate">
                      {workspace.name}
                    </h3>
                    {workspace.description && (
                      <p className="text-sm text-muted-foreground line-clamp-2">
                        {workspace.description}
                      </p>
                    )}
                  </div>
                </div>
              </Link>
            </Surface>
          ))}
        </div>
      ))}
      {expanded && !isError && (prev || next) && (
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" aria-label="Previous workspaces page" disabled={!prev}
            onClick={() => { if (prev) setPage(prev); }}>Previous</Button>
          <Button type="button" variant="outline" aria-label="Next workspaces page" disabled={!next}
            onClick={() => { if (next) setPage(next); }}>Next</Button>
        </div>
      )}
    </section>
  );
}
