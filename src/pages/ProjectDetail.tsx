// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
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
import { CreateWorkspaceDialog } from '@/components/workspace/CreateWorkspaceDialog';
import { EditProjectDialog } from '@/components/project/EditProjectDialog';
import { ProjectTags } from '@/components/project/ProjectTags';
import { WorkspaceNotifications } from '@/components/workspace/WorkspaceNotifications';
import { Plus, FolderKanban, Building2, Loader2, Server, FileCode, Layers, Workflow, Key, ChevronRight, ChevronDown, Settings2 } from 'lucide-react';

export default function ProjectDetail() {
  const { orgName, projectName } = useParams<{ orgName: string; projectName: string }>();
  return <ProjectPage key={`${orgName}/${projectName}`} orgName={orgName} projectName={projectName} />;
}

function ProjectPage({ orgName, projectName }: { orgName?: string; projectName?: string }) {
  const [searchParams] = useSearchParams();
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

  const { isLoading: loading, data: projectData, refetch: refetchData } = useQuery({
    queryKey: ['projectDetail', orgName, projectName],
    queryFn: async () => {
      const [projectRes, workspacesRes, inventoriesRes, playbooksRes, jobTemplatesRes, workflowsRes, credentialsRes] = await Promise.all([
        projectsApi.get(orgName!, projectName!),
        workspacesApi.list(orgName!),
        ansibleInventoriesApi.list(orgName!),
        ansiblePlaybooksApi.listByOrganization(orgName!),
        ansibleJobTemplatesApi.listByOrganization(orgName!),
        ansibleWorkflowsApi.list(orgName!),
        ansibleCredentialsApi.list(orgName!),
      ]);
      const projectWorkspaces = (workspacesRes?.data || []).filter(w => w.project_id === projectRes.id);
      return {
        project: projectRes,
        workspaces: projectWorkspaces,
        inventories: (inventoriesRes.data || []).map(getAnsibleInventoryFromJsonApi).filter(i => i.project_id === projectRes.id),
        playbooks: (playbooksRes.data || []).map(getAnsiblePlaybookFromJsonApi).filter(p => p.project_id === projectRes.id),
        jobTemplates: (jobTemplatesRes.data || []).map(getAnsibleJobTemplateFromJsonApi).filter(jt => jt.project_id === projectRes.id),
        workflows: (workflowsRes.data || []).map(getAnsibleWorkflowFromJsonApi).filter(w => w.project_id === projectRes.id),
        credentials: (credentialsRes.data || []).map(getAnsibleCredentialFromJsonApi).filter(c => c.project_id === projectRes.id),
      };
    },
    enabled: !!orgName && !!projectName,
  });

  const project = projectData?.project ?? null;
  const workspaces = projectData?.workspaces ?? [];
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
              void navigate(`/app/${orgName}/projects/${encodeURIComponent(updated.name)}`, { replace: true });
              return;
            }
            // The dialog starts from this project, so it has the saved one before it can reopen.
            queryClient.setQueryData<typeof projectData>(['projectDetail', orgName, projectName], data => data && { ...data, project: updated });
            void refetchData();
          }}
        />
      )}

      {orgName && (
        <CreateWorkspaceDialog
          open={createDialogOpen}
          onOpenChange={(open) => {
            setCreateDialogOpen(open);
            // Refresh workspaces when dialog closes (in case a workspace was created)
            if (!open) {
              void refetchData();
            }
          }}
          orgName={orgName}
          projectId={project?.id}
        />
      )}

      {/* Tags */}
      {project.id && <ProjectTags projectId={project.id} />}
      {project.id && <WorkspaceNotifications scope="projects" id={project.id} />}

      {/* Resource Sections */}
      <div className="space-y-6">
        {/* Workspaces Section */}
        {workspaces.length > 0 && (
          <div>
            <button
              onClick={() => setExpandedSections(prev => ({ ...prev, workspaces: !prev.workspaces }))}
              aria-expanded={expandedSections.workspaces}
              className="w-full max-sm:min-h-11 flex items-center justify-between mb-4 text-left hover:opacity-80 transition-opacity"
            >
              <h2 className="text-2xl font-semibold">Workspaces</h2>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">{workspaces.length}</span>
                {expandedSections.workspaces ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
            </button>
            {expandedSections.workspaces && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-4">
                {workspaces.map((workspace) => (
                  <Surface key={workspace.id} variant="panel" glow="blue" interactive="lift-border" className="group relative overflow-hidden p-6" asChild>
                    <Link
                      to={`/app/${orgName}/workspaces/${workspace.name}`}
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
            )}
          </div>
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

