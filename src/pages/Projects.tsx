// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { organizationsApi, projectsApi, type Project } from '@/api/client';
import { DeletionNotice } from '@/components/settings/DeletionNotice';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Surface } from '@/components/ui/surface';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { ReadError } from '@/components/layout/ReadError';
import { FolderKanban, Loader2, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/lib/toast';

export default function Projects() {
  const params = useParams<{ orgName: string }>();
  const orgName = params.orgName;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const { data: organization, isError: organizationError, refetch: refetchOrganization } = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: () => organizationsApi.get(orgName!),
    enabled: !!orgName,
  });
  const defaultProjectId = organization?.default_project_id;
  const deletionRetention = organization?.deletion_retention_days;
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [formData, setFormData] = useState({ name: '', description: '' });

  const { data: projects = [], isLoading: loading, error: queryError, refetch: refetchProjects } = useQuery({
    queryKey: ['projects', orgName],
    queryFn: async () => {
      const response = await projectsApi.list(orgName!);
      return response?.data || [];
    },
    enabled: !!orgName,
  });

  const error = queryError ? 'Failed to load projects. Please try again.' : null;

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!orgName) return;
    
    if (!formData.name.trim()) {
      toast.error('Project name is required');
      return;
    }

    setCreating(true);
    try {
      const newProject = await projectsApi.create(orgName, {
        name: formData.name.trim(),
        description: formData.description.trim() || undefined,
      });
      queryClient.removeQueries({ queryKey: ['projectDetail', orgName, newProject.name], exact: true });
      toast.success('Project created successfully');
      setCreateDialogOpen(false);
      setFormData({ name: '', description: '' });
      void refetchProjects();
      void queryClient.invalidateQueries({ queryKey: ['orgSettings', orgName] });
      void navigate(`/app/${orgName}/projects/by-id/${encodeURIComponent(newProject.id)}`);
    } catch (err: unknown) {
      let errorMessage = 'Failed to create project';
      if (err && typeof err === 'object') {
        const error = err as { message?: string; error?: string };
        errorMessage = error.message || error.error || errorMessage;
      }
      toast.error(errorMessage);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteClick = (project: Project) => {
    setProjectToDelete(project);
    setDeleteDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!projectToDelete || !orgName) return;

    setDeleting(true);
    try {
      await projectsApi.delete(projectToDelete.id);
      void queryClient.invalidateQueries({ queryKey: ['deleted-resources', orgName] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] });
      toast.success('Project deleted successfully');
      setDeleteDialogOpen(false);
      setProjectToDelete(null);
      void refetchProjects();
    } catch (err: unknown) {
      let errorMessage = 'Failed to delete project';
      if (err && typeof err === 'object') {
        const error = err as { message?: string; error?: string };
        errorMessage = error.message || error.error || errorMessage;
      }
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  if (!orgName) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <p className="text-muted-foreground">Please select an organization to view projects.</p>
      </div>
    );
  }

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const newProjectAction = (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="mr-2 h-4 w-4" />
      New Project
    </GradientButton>
  );
  const listState = loading ? 'loading' : projects.length === 0 ? 'empty' : 'ready';
  const header = (
    <PageHeader
      icon={FolderKanban}
      title="Projects"
      subtitle="Group workspaces together logically for better organization"
      action={newProjectAction}
      listState={listState}
    />
  );

  if (loading) {
    return (
      <Page className="space-y-8">
        {header}
        <div className="flex min-h-[400px] items-center justify-center">
          <div className="text-center space-y-4">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
            <p className="text-muted-foreground">Loading projects...</p>
          </div>
        </div>
      </Page>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center space-y-4">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" onClick={() => { void refetchProjects(); }}>Retry</Button>
        </div>
      </div>
    );
  }

  return (
    <Page className="space-y-8">
      {header}

      {/* Create Project Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <form onSubmit={(e) => { void handleCreateProject(e); }}>
            <DialogHeader>
              <DialogTitle>Create Project</DialogTitle>
              <DialogDescription>
                Create a new project to group workspaces together logically.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="name">Name *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="My Project"
                  required
                  maxLength={200}
                  disabled={creating}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="description">Description</Label>
                <Input
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Optional description"
                  maxLength={500}
                  disabled={creating}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateDialogOpen(false)}
                disabled={creating}
              >
                Cancel
              </Button>
              <GradientButton ramp="app" type="submit" disabled={creating} className="w-auto px-4 py-2">
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create
              </GradientButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Project Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Project</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the project "{projectToDelete?.name}"?{' '}
              Its workspaces will be deleted{deletionRetention !== undefined && ' and restored'} with it.{' '}
              <DeletionNotice days={deletionRetention} />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
                setProjectToDelete(null);
              }}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDelete(); }}
              disabled={deleting}
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {organizationError && !organization && (
        <ReadError message="Could not load organization settings." retry={() => { void refetchOrganization(); }} />
      )}

      {/* Projects Grid */}
      {projects.length === 0 ? (
        <PageEmptyState
          icon={FolderKanban}
          title="No Projects Found"
          description="Get started by creating your first project to group workspaces together."
          action={newProjectAction}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5 gap-6">
          {projects.map((project) => (
            <Surface key={project.id} variant="glass" glow="purple" interactive="lift-border" className="group relative flex flex-col overflow-hidden p-6">
              <Link
                className="flex flex-1 flex-col rounded-xl after:absolute after:inset-0 focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                to={`/app/${orgName}/projects/by-id/${encodeURIComponent(project.id)}`}
              >
                <div className="flex items-start justify-between mb-4 pr-12">
                  <div className="flex items-center space-x-3 flex-1 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500/20 to-pink-500/20 group-hover:from-purple-500/30 group-hover:to-pink-500/30 transition-all duration-300 shrink-0">
                      <FolderKanban className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-lg group-hover:text-primary transition-colors duration-200 truncate">
                        {project.name}
                      </h3>
                    </div>
                  </div>
                </div>

                {project.description && (
                  <p className="text-sm text-muted-foreground line-clamp-2 mb-4">
                    {project.description}
                  </p>
                )}

                {project.id === defaultProjectId && (
                  <p className="mb-4 text-sm text-muted-foreground">
                    The organization's default project cannot be deleted.
                  </p>
                )}

                <div className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
                  <span>View Details</span>
                  <span className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity duration-200">
                    →
                  </span>
                </div>
              </Link>
              {defaultProjectId && project.id !== defaultProjectId && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete project ${project.name}`}
                  className={cn(
                    dangerGhostIcon,
                    "absolute right-6 top-6 z-10 h-8 w-8 p-0 opacity-0 max-sm:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity"
                  )}
                  onClick={() => handleDeleteClick(project)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </Surface>
          ))}
        </div>
      )}
    </Page>
  );
}
