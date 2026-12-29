// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { fetchAllPages } from '@/lib/pagination';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ansibleWorkflowsApi,
  isWorkflowRunQueued,
  type AnsibleWorkflow,
} from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { SearchField } from '@/components/ui/search-field';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Workflow,
  Plus,
  MoreVertical,
  Trash2,
  Edit,
  History,
  Loader2,
  GitBranch,
  Play,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { EditWorkflowDialog, LaunchWorkflowDialog, WorkflowSettingsFields, type WorkflowSettings } from '@/components/ansible/WorkflowDialogs';
import { WorkflowRunsDialog } from '@/components/ansible/WorkflowRunsDialog';
import { parseExtraVars } from '@/components/ansible/launch-prompts';
import type { JsonApiResource } from '@/utils/jsonapi';

// Parse workflow from JSON:API response
function getWorkflowFromJsonApi(resource: JsonApiResource): AnsibleWorkflow {
  const attrs = (resource.attributes || {}) as Record<string, unknown>;
  const rels = resource.relationships || {};
  // Existing workflow rows can contain JSON null, which the API returns as text.
  const extraVars = attrs['extra-vars'] === 'null' ? undefined : attrs['extra-vars'];
  
  const getRelationshipId = (rel: { data?: { id: string } | Array<{ id: string }> } | undefined): string | undefined => {
    if (!rel?.data) return undefined;
    return Array.isArray(rel.data) ? rel.data[0]?.id : rel.data.id;
  };
  
  return {
    id: resource.id,
    organization_id: getRelationshipId(rels.organization) || '',
    project_id: getRelationshipId(rels.project),
    inventory_id: getRelationshipId(rels.inventory),
    name: (typeof attrs.name === 'string' ? attrs.name : '') || '',
    description: (typeof attrs.description === 'string' ? attrs.description : '') || '',
    allow_simultaneous: (typeof attrs['allow-simultaneous'] === 'boolean' ? attrs['allow-simultaneous'] : false) || false,
    ask_variables_on_launch: (typeof attrs['ask-variables-on-launch'] === 'boolean' ? attrs['ask-variables-on-launch'] : false) || false,
    ask_inventory_on_launch: (typeof attrs['ask-inventory-on-launch'] === 'boolean' ? attrs['ask-inventory-on-launch'] : false) || false,
    ask_limit_on_launch: (typeof attrs['ask-limit-on-launch'] === 'boolean' ? attrs['ask-limit-on-launch'] : false) || false,
    extra_vars: typeof extraVars === 'string' ? parseExtraVars(extraVars)
      : extraVars && typeof extraVars === 'object' ? extraVars as Record<string, unknown> : undefined,
    extra_vars_text: typeof extraVars === 'string' ? extraVars : undefined,
    limit: (typeof attrs.limit === 'string' ? attrs.limit : '') || '',
    survey_enabled: (typeof attrs['survey-enabled'] === 'boolean' ? attrs['survey-enabled'] : false) || false,
    survey_spec: (typeof attrs['survey-spec'] === 'object' ? attrs['survey-spec'] as Record<string, unknown> : undefined),
    created_at: (typeof attrs['created-at'] === 'string' ? attrs['created-at'] : '') || '',
    updated_at: (typeof attrs['updated-at'] === 'string' ? attrs['updated-at'] : '') || '',
  };
}

// Simple relative time formatter
function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) return 'just now';
  if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? 's' : ''} ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  if (diffDays < 30) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
  return date.toLocaleDateString();
}

const NEW_WORKFLOW: WorkflowSettings = {
  name: '',
  description: '',
  allow_simultaneous: false,
  ask_variables_on_launch: false,
};

export default function Workflows() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const queryClient = useQueryClient();
  const selectedOrg = orgName || currentOrg?.name || '';
  const { canManageJobTemplates, canExecuteJobs } = usePermissions(selectedOrg);

  const { data: workflows = [], isLoading: loading, isError: loadFailed, refetch: refetchWorkflows } = useQuery({
    queryKey: ['workflows', selectedOrg],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleWorkflowsApi.list(selectedOrg, { page, pageSize }));
      return items.map(getWorkflowFromJsonApi);
    },
    enabled: !!selectedOrg,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [chosenWorkflow, setRunsWorkflow] = useState<{ id: string; name: string } | null>(null);
  // ?workflow=<id>&run=<id> opens that workflow's run history on the run. It is how a schedule links
  // to a run it started, so the browser's back action returns to the schedule.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedWorkflowId = searchParams.get('workflow');
  const linkedRunId = searchParams.get('run') ?? undefined;
  const runsWorkflow = chosenWorkflow ?? (linkedWorkflowId
    ? { id: linkedWorkflowId, name: workflows.find((wf) => wf.id === linkedWorkflowId)?.name ?? 'this workflow' }
    : null);
  const closeRuns = () => {
    setRunsWorkflow(null);
    if (!linkedWorkflowId) return;
    setSearchParams((params) => {
      params.delete('workflow');
      params.delete('run');
      return params;
    }, { replace: true });
  };
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  // The workflow whose edit or launch dialog is open. The last one stays while the dialog closes.
  const [workflowToEdit, setWorkflowToEdit] = useState<AnsibleWorkflow | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [workflowToLaunch, setWorkflowToLaunch] = useState<AnsibleWorkflow | null>(null);
  const [launchDialogOpen, setLaunchDialogOpen] = useState(false);

  const showLaunchedWorkflow = (workflow: AnsibleWorkflow, run: JsonApiResource) => {
    if (isWorkflowRunQueued(run)) {
      toast.info(`Workflow "${workflow.name}" queued`, { description: 'It starts when the run in progress ends.' });
    } else {
      toast.success(`Workflow "${workflow.name}" launched`);
    }
    void queryClient.invalidateQueries({ queryKey: ['workflowRuns', workflow.id] });
    setRunsWorkflow({ id: workflow.id, name: workflow.name });
  };

  // Launches at once, or through the dialog when the workflow prompts for variables.
  const handleLaunchWorkflow = async (workflow: AnsibleWorkflow) => {
    if (workflow.ask_variables_on_launch) {
      setWorkflowToLaunch(workflow);
      setLaunchDialogOpen(true);
      return;
    }
    setLaunchingId(workflow.id);
    try {
      const { data: run } = await ansibleWorkflowsApi.launch(workflow.id);
      showLaunchedWorkflow(workflow, run);
    } catch (err: unknown) {
      console.error('Failed to launch workflow:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to launch workflow');
    } finally {
      setLaunchingId(null);
    }
  };
  const [workflowToDelete, setWorkflowToDelete] = useState<AnsibleWorkflow | null>(null);
  const [deleting, setDeleting] = useState(false);
  
  // Create dialog state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState<WorkflowSettings>(NEW_WORKFLOW);

  // Filter workflows
  const filteredWorkflows = workflows.filter((wf) =>
    wf.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    wf.description?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleCreate = async () => {
    if (!createForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    setCreating(true);
    try {
      const res = await ansibleWorkflowsApi.create(selectedOrg, createForm);
      const newWorkflow = getWorkflowFromJsonApi(res.data);
      void refetchWorkflows();
      setCreateDialogOpen(false);
      setCreateForm(NEW_WORKFLOW);
      toast.success('Workflow template created successfully');
      // Stay on the list (there is no dedicated builder page yet; nodes and
      // edges are managed via the API).
      void newWorkflow;
    } catch (err) {
      console.error('Failed to create workflow:', err);
      toast.error('Failed to create workflow template');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!workflowToDelete) return;

    setDeleting(true);
    try {
      await ansibleWorkflowsApi.delete(workflowToDelete.id);
      void refetchWorkflows();
      toast.success('Workflow template deleted');
    } catch (err: unknown) {
      console.error('Failed to delete workflow:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete workflow template';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
      setDeleteDialogOpen(false);
      setWorkflowToDelete(null);
    }
  };

  if (!selectedOrg) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="pt-6">
            <p className="text-muted-foreground">Please select an organization to view workflow templates.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const createAction = canManageJobTemplates ? (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      New Workflow
    </GradientButton>
  ) : undefined;
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : workflows.length === 0 && searchQuery === ''
        ? 'empty'
        : 'ready';

  return (
    <Page>
      <PageHeader
        icon={Workflow}
        title="Workflow Templates"
        subtitle="Create multi-job pipelines with conditional branching"
        action={createAction}
        listState={listState}
      />

      {/* Search */}
      <Card>
        <CardContent className="pt-4">
          <SearchField
            placeholder="Search workflow templates..."
            aria-label="Search workflow templates"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </CardContent>
      </Card>

      {/* Workflows List */}
      <Card>
        <CardHeader>
          <CardTitle>Workflow Templates</CardTitle>
          <CardDescription>
            {loading 
              ? 'Loading...' 
              : `${filteredWorkflows.length} workflow template${filteredWorkflows.length !== 1 ? 's' : ''}`
            }
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : filteredWorkflows.length === 0 ? (
            <PageEmptyState
              icon={GitBranch}
              title="No workflow templates found"
              description={searchQuery
                ? 'Try adjusting your search query'
                : 'Create your first workflow template to orchestrate multiple jobs'}
              action={loadFailed ? undefined : createAction}
              filtered={searchQuery !== ''}
              onClearFilters={() => { setSearchQuery(''); }}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Options</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredWorkflows.map((workflow) => (
                  <TableRow key={workflow.id}>
                    <TableCell>
                      <Link 
                        to={`/${selectedOrg}/ansible/workflows/${workflow.id}`}
                        className="flex flex-col hover:text-primary max-sm:min-h-11 max-sm:justify-center"
                      >
                        <span className="font-medium">{workflow.name}</span>
                        {workflow.description && (
                          <span className="text-sm text-muted-foreground line-clamp-1">
                            {workflow.description}
                          </span>
                        )}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {workflow.allow_simultaneous && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-xs bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300">
                            Concurrent
                          </span>
                        )}
                        {workflow.ask_variables_on_launch && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-xs bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300">
                            Prompt Vars
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">
                        {formatRelativeTime(workflow.created_at)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Workflow actions">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canExecuteJobs && (
                            <DropdownMenuItem
                              disabled={launchingId === workflow.id}
                              onClick={() => { void handleLaunchWorkflow(workflow); }}
                            >
                              <Play className="h-4 w-4 mr-2" />
                              Launch
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => { setRunsWorkflow({ id: workflow.id, name: workflow.name }); }}>
                            <History className="h-4 w-4 mr-2" />
                            View Runs
                          </DropdownMenuItem>
                          {canManageJobTemplates && (
                            <>
                              <DropdownMenuItem
                                onClick={() => {
                                  setWorkflowToEdit(workflow);
                                  setEditDialogOpen(true);
                                }}
                              >
                                <Edit className="h-4 w-4 mr-2" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => {
                                  setWorkflowToDelete(workflow);
                                  setDeleteDialogOpen(true);
                                }}
                                className="text-destructive"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="sm:max-w-[525px]">
          <DialogHeader>
            <DialogTitle>Create Workflow Template</DialogTitle>
            <DialogDescription>
              Create a new workflow template to orchestrate multiple jobs with conditional logic.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <WorkflowSettingsFields idPrefix="create_workflow" value={createForm} onChange={setCreateForm} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" onClick={() => { void handleCreate(); }} disabled={creating} className="w-auto px-4 py-2">
              {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Create Workflow
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {workflowToEdit && (
        <EditWorkflowDialog
          workflow={workflowToEdit}
          open={editDialogOpen}
          onOpenChange={setEditDialogOpen}
          onDone={() => {
            setEditDialogOpen(false);
            void refetchWorkflows();
            toast.success('Workflow template updated');
          }}
        />
      )}

      {workflowToLaunch && (
        <LaunchWorkflowDialog
          workflow={workflowToLaunch}
          open={launchDialogOpen}
          onOpenChange={setLaunchDialogOpen}
          onDone={(run) => {
            setLaunchDialogOpen(false);
            showLaunchedWorkflow(workflowToLaunch, run);
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Workflow Template</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete "{workflowToDelete?.name}"? This will also delete all nodes and edges in the workflow. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Run history + approvals */}
      {runsWorkflow && (
        <WorkflowRunsDialog
          key={chosenWorkflow ? chosenWorkflow.id : `${runsWorkflow.id}/${linkedRunId ?? ''}`}
          open={!!runsWorkflow}
          onOpenChange={(open) => { if (!open) closeRuns(); }}
          initialRunId={chosenWorkflow ? undefined : linkedRunId}
          workflowId={runsWorkflow.id}
          workflowName={runsWorkflow.name}
          orgName={selectedOrg}
          canExecute={canExecuteJobs}
        />
      )}
    </Page>
  );
}
