// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { ReadError } from '@/components/layout/ReadError';
import { WorkspacePicker } from '@/components/workspaces/WorkspacePicker';
import { useWorkspaceChoices } from '@/components/workspaces/useWorkspaceChoices';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Layers, Package, Plus, Trash2, Settings, Users, ChevronDown, FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SensitiveValueInput } from '@/components/variables/SensitiveValueInput';
import { Label } from '@/components/ui/label';
import { FieldHint } from '@/components/ui/field';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import {
  variableSetsApi,
  projectsApi,
  type VariableSet,
} from '@/api/client';
import { changedFields } from '@/lib/changedFields';
import { toast } from '@/lib/toast';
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PickerBox } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { variableSetAttachmentSummary } from '@/lib/variableSets';
import { dangerGhostIcon } from '@/lib/surfaces';
import { AnsibleValueHint } from '@/components/variables/AnsibleValueHint';
import { ImportEnvDialog, type ImportedVariable, type ImportAction } from '@/components/variables/ImportEnvDialog';

type Assignments = Record<'projects' | 'workspaces', string[]>;

type Settings = { name: string; description: string; scope: 'organization' | 'workspace'; priority: boolean };

const sameAssignments = (left: string[], right: string[]) =>
  left.length === right.length && left.every(id => right.includes(id));

const organizationOwner = 'organization';
const emptyForm = {
  name: '',
  description: '',
  projectOwner: undefined as string | undefined,
  wholeOwner: true,
  priority: false,
  selectedProjects: [] as string[],
  selectedWorkspaces: [] as string[],
};

/** Everything here, an open dialog and a save under way included, belongs to one organization. */
export default function VariableSets() {
  const { orgName } = useParams<{ orgName: string }>();
  return <OrganizationVariableSets key={orgName} orgName={orgName} />;
}

function OrganizationVariableSets({ orgName }: { orgName: string | undefined }) {
  const queryClient = useQueryClient();
  const { data: variableSets = [], isLoading: loading, isError: loadFailed, isFetching: fetchingSets, refetch: refetchVariableSets } = useQuery({
    queryKey: ['variable-sets', orgName],
    queryFn: async () => {
      const sets = await variableSetsApi.list(orgName!);
      return Array.isArray(sets) ? sets : [];
    },
    enabled: !!orgName,
  });

  const scopeQuery = useQuery({
    queryKey: ['variable-sets-scope', orgName],
    queryFn: () => projectsApi.listAll(orgName!),
    enabled: !!orgName,
  });
  const projects = scopeQuery.data ?? [];
  const ownerQuery = useQuery({
    queryKey: ['variable-set-project-owners', orgName],
    queryFn: () => projectsApi.listVariableSetOwners(orgName!),
    enabled: !!orgName,
  });
  const projectOwners = ownerQuery.data ?? [];

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [manageDialogOpen, setManageDialogOpen] = useState(false);
  const [selectedVariableSet, setSelectedVariableSet] = useState<VariableSet | null>(null);
  const [savedSettings, setSavedSettings] = useState<Partial<Settings>>({});
  const [originalAssignments, setOriginalAssignments] = useState<Assignments>({ projects: [], workspaces: [] });
  // A set can cover the whole owner and have direct attachments that affect precedence.
  const [originalWholeOwnerAssignments, setOriginalWholeOwnerAssignments] = useState<Assignments | null>(null);
  const [saving, setSaving] = useState(false);
  const [assignmentsNeedReload, setAssignmentsNeedReload] = useState(false);
  const [manageDialogTab, setManageDialogTab] = useState<'general' | 'variables' | 'assignment'>('general');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteVariableDialogOpen, setDeleteVariableDialogOpen] = useState(false);
  const [variableToDelete, setVariableToDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [creating, setCreating] = useState(false);
  const [assignedProjects, setAssignedProjects] = useState<string[]>([]);
  const [assignedWorkspaces, setAssignedWorkspaces] = useState<string[]>([]);

  const [variableSetForm, setVariableSetForm] = useState(emptyForm);
  const { projectOwner, wholeOwner } = variableSetForm;
  const workspaceChoices = useWorkspaceChoices(orgName ?? '', '', true, projectOwner);
  const workspaces = workspaceChoices.data?.pages.flatMap(page => page.data) ?? [];

  const ownerLabel = (projectId?: string) => {
    if (!projectId) return 'Organization';
    const project = projects.find(project => project.id === projectId) ?? projectOwners.find(project => project.id === projectId);
    return `Project: ${project?.name ?? projectId}`;
  };
  const allLabel = projectOwner ? 'Apply to the entire project' : 'Apply to all projects and workspaces';
  const specificLabel = projectOwner ? 'Apply to specific workspaces' : 'Apply to specific projects and workspaces';
  const allDescription = projectOwner
    ? 'All current and future workspaces in the owning project will access this variable set.'
    : 'All current and future workspaces in this organization will access this variable set.';
  const specificDescription = projectOwner
    ? 'Only selected workspaces in the owning project will access this variable set.'
    : 'This variable set applies to the selected projects and workspaces.';
  const scopeSummary = wholeOwner
    ? projectOwner
      ? 'This set also applies to Ansible job templates in the owning project.'
      : 'This set also applies to Ansible job templates throughout the organization.'
    : 'A scoped set without attachments applies nowhere.';
  const [showSelectedProjects, setShowSelectedProjects] = useState(false);
  const [showSelectedWorkspaces, setShowSelectedWorkspaces] = useState(false);

  const [variableForm, setVariableForm] = useState({
    key: '',
    value: '',
    sensitive: false,
    hcl: false,
    encrypted: false,
    category: 'terraform',
    description: '',
  });

  // Bulk .env import, offered next to the single-variable form in both dialogs.
  const [importEnvCreateOpen, setImportEnvCreateOpen] = useState(false);
  const [importEnvManageOpen, setImportEnvManageOpen] = useState(false);

  const [initialVariables, setInitialVariables] = useState<Array<{
    key: string;
    value: string;
    sensitive: boolean;
    encrypted: boolean;
    category: string;
    description: string;
    hcl: boolean;
  }>>([]);

  // Counts the dialogs opened. An answer that belongs to an earlier one is ignored, so a slow answer
  // never swaps the set under a dialog that was opened for another.
  const dialogNumber = useRef(0);
  const selectedId = useRef<string | null>(null);
  // What a save with an unknown outcome wrote. It can still commit after the reread, so later saves
  // state it again, the lists with their originals, which the server refuses once it has.
  const unconfirmed = useRef(new Set<keyof Assignments | keyof Settings>());
  const [selectedDialog, setSelectedDialog] = useState(0);

  const invalidateWorkspaceDetails = () => {
    void queryClient.invalidateQueries({ queryKey: ['workspace-detail', orgName] });
  };

  /** The set that the manage and delete dialogs write to. Every choice of a set goes through here. */
  const selectSet = (set: VariableSet | null) => {
    dialogNumber.current++;
    selectedId.current = set?.id ?? null;
    unconfirmed.current.clear();
    setSelectedDialog(dialogNumber.current);
    setSelectedVariableSet(set);
  };

  /**
   * Shows the set as it is now. A write can end after its dialog closed and another set was chosen,
   * so the set is compared before the read, and the dialog after it.
   */
  const refreshSet = async (setId: string) => {
    if (selectedId.current !== setId) return;
    const dialog = dialogNumber.current;
    const fresh = await variableSetsApi.get(orgName!, setId);
    if (dialog === dialogNumber.current) {
      setSelectedVariableSet(fresh);
      void queryClient.resetQueries({ queryKey: ['variable-set-import', orgName, setId, dialog], exact: true });
      return fresh;
    }
  };

  const resetAssignments = (assignments: Assignments, wholeOwner: boolean) => {
    setOriginalAssignments(assignments);
    setOriginalWholeOwnerAssignments(wholeOwner ? assignments : null);
    setAssignedProjects(assignments.projects);
    setAssignedWorkspaces(assignments.workspaces);
    setShowSelectedProjects(false);
    setShowSelectedWorkspaces(false);
  };

  const reloadManageAssignments = async (setId: string) => {
    try {
      const fresh = await refreshSet(setId);
      if (!fresh) return;
      const isWholeOwner = fresh.project_id
        ? Boolean(fresh.projects?.some(project => project.id === fresh.project_id))
        : fresh.scope === 'organization';
      const assignments: Assignments = {
        projects: fresh.projects?.map(project => project.id) ?? [],
        workspaces: fresh.workspaces?.map(workspace => workspace.id) ?? [],
      };
      if (isWholeOwner !== (originalWholeOwnerAssignments !== null) ||
        !sameAssignments(assignments.projects, originalAssignments.projects) ||
        !sameAssignments(assignments.workspaces, originalAssignments.workspaces)) {
        resetAssignments(assignments, isWholeOwner);
        setVariableSetForm(form => ({ ...form, wholeOwner: isWholeOwner }));
        toast.info('Assignments reloaded. Review them before saving.');
      }
      setAssignmentsNeedReload(false);
    } catch {
      setAssignmentsNeedReload(true);
      toast.error('Could not reload assignments. Reload them before saving.');
    }
  };

  const closeManage = () => {
    selectSet(null);
    setManageDialogOpen(false);
    setAssignmentsNeedReload(false);
    setVariableSetForm(emptyForm);
    setVariableForm({ key: '', value: '', sensitive: false, hcl: false, encrypted: false, category: 'terraform', description: '' });
    setShowSelectedProjects(false);
    setShowSelectedWorkspaces(false);
    setAssignedProjects([]);
    setAssignedWorkspaces([]);
    setManageDialogTab('general');
  };

  const refreshAfterWrite = () => {
    void refetchVariableSets();
    invalidateWorkspaceDetails();
  };
  const handleCreateVariableSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName) return;

    if (!variableSetForm.name.trim()) {
      toast.error('Variable set name is required');
      return;
    }

    setCreating(true);
    try {
      const projectIds = projectOwner
        ? (wholeOwner ? [projectOwner] : [])
        : (wholeOwner ? [] : variableSetForm.selectedProjects);
      await variableSetsApi.create(orgName, {
        name: variableSetForm.name.trim(),
        description: variableSetForm.description.trim() || undefined,
        scope: wholeOwner && !projectOwner ? 'organization' : 'workspace',
        priority: variableSetForm.priority,
        parentType: projectOwner ? 'projects' : 'organizations',
        parentId: projectOwner ?? orgName,
        projectIds,
        workspaceIds: wholeOwner ? [] : variableSetForm.selectedWorkspaces,
        variables: initialVariables.map(variable => ({
          key: variable.key.trim(),
          value: variable.value,
          hcl: variable.category === 'terraform' && variable.hcl,
          sensitive: variable.sensitive,
          category: variable.category,
          description: variable.description.trim() || undefined,
        })),
      });

      toast.success('Variable set created successfully');
      
      // Always reload to get the full set with variables
      refreshAfterWrite();
      
      setCreateDialogOpen(false);
      setVariableSetForm(emptyForm);
      setInitialVariables([]);
      setShowSelectedProjects(false);
      setShowSelectedWorkspaces(false);
      setVariableForm({ key: '', value: '', sensitive: false, hcl: false, encrypted: false, category: 'terraform', description: '' });
    } catch (err: unknown) {
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to create variable set';
      toast.error(errorMessage);
    } finally {
      setCreating(false);
    }
  };

  const handleAddInitialVariable = () => {
    // An empty value is allowed (#674); only the key is required.
    if (!variableForm.key.trim()) {
      toast.error('Key is required');
      return;
    }

    // Check for duplicate keys in initial variables
    if (initialVariables.some(v => v.key.trim().toLowerCase() === variableForm.key.trim().toLowerCase())) {
      toast.error(`A variable with the key '${variableForm.key.trim()}' has already been added. Variable keys must be unique within a variable set.`);
      return;
    }

    setInitialVariables([...initialVariables, { ...variableForm }]);
    setVariableForm({ key: '', value: '', sensitive: false, hcl: false, encrypted: false, category: 'terraform', description: '' });
  };

  const handleRemoveInitialVariable = (index: number) => {
    setInitialVariables(initialVariables.filter((_, i) => i !== index));
  };

  const handleSaveVariableSet = async () => {
    if (!orgName || !selectedVariableSet) return;

    if (!assignmentsNeedReload && !variableSetForm.name.trim()) {
      toast.error('Variable set name is required');
      return;
    }

    setSaving(true);
    const sent: Array<keyof Assignments | keyof Settings> = [];
    try {
      if (assignmentsNeedReload) {
        await reloadManageAssignments(selectedVariableSet.id);
        return;
      }
      const wanted: Assignments = wholeOwner
        ? originalWholeOwnerAssignments ?? { projects: projectOwner ? [projectOwner] : [], workspaces: [] }
        : { projects: projectOwner ? [] : assignedProjects, workspaces: assignedWorkspaces };
      // Omitted lists preserve the stored attachments, including edits made while this dialog was open.
      const changed = (list: keyof Assignments) =>
        unconfirmed.current.has(list) || !sameAssignments(wanted[list], originalAssignments[list]);

      const lists = (['projects', 'workspaces'] as const).filter(changed);
      const settings: Settings = {
        name: variableSetForm.name.trim(),
        description: variableSetForm.description.trim(),
        scope: wholeOwner && !projectOwner ? 'organization' : 'workspace',
        priority: variableSetForm.priority,
      };
      // Only what was changed here is written, so an edit made elsewhere to another setting stays.
      const baseline: Partial<Settings> = { ...savedSettings };
      for (const key of Object.keys(settings) as (keyof Settings)[]) {
        if (unconfirmed.current.has(key)) delete baseline[key];
      }
      const changes = changedFields<Partial<Settings>>(baseline, settings);
      const update = {
        ...changes,
        // An assignment is made for the scope the dialog shows, so it states that scope.
        ...(lists.length > 0 && { scope: settings.scope }),
        ...(changed('projects') && { projectIds: wanted.projects, expectedProjectIds: originalAssignments.projects }),
        ...(changed('workspaces') && { workspaceIds: wanted.workspaces, expectedWorkspaceIds: originalAssignments.workspaces }),
        // A project's set can become project-wide under a workspace edit, so that edit states what it saw.
        ...(projectOwner && changed('workspaces') && { expectedProjectIds: originalAssignments.projects }),
      };
      sent.push(...lists, ...(Object.keys(changes) as (keyof Settings)[]));
      if (Object.keys(update).length > 0) {
        await variableSetsApi.update(orgName, selectedVariableSet.id, update);
      }
      toast.success('Variable set updated successfully');
      closeManage();
    } catch (err: unknown) {
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to update variable set';
      toast.error(errorMessage);
      const status = (err as { status?: number } | null)?.status;
      const unknown = status === undefined || status === 408 || status >= 500;
      if (unknown) sent.forEach(key => unconfirmed.current.add(key));
      if (unknown || status === 409) {
        await reloadManageAssignments(selectedVariableSet.id);
      }
    } finally {
      // A lost response can leave the result of the write unknown.
      void refetchVariableSets();
      invalidateWorkspaceDetails();
      setSaving(false);
    }
  };

  const handleDeleteVariableSet = async () => {
    if (!orgName || !selectedVariableSet) return;

    setDeleting(true);
    try {
      await variableSetsApi.delete(orgName, selectedVariableSet.id);
      toast.success('Variable set deleted successfully');
      selectSet(null);
      refreshAfterWrite();
      setDeleteDialogOpen(false);
    } catch (err: unknown) {
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to delete variable set';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenManage = async (variableSet: VariableSet) => {
    if (!orgName) return;
    const dialog = ++dialogNumber.current;
    try {
      const fullSet = await variableSetsApi.get(orgName, variableSet.id);
      if (dialog !== dialogNumber.current) return;
      selectSet(fullSet);
      const assignments: Assignments = {
        projects: fullSet.projects?.map(p => p.id) ?? [],
        workspaces: fullSet.workspaces?.map(w => w.id) ?? [],
      };
      const projectOwner = fullSet.project_id;
      const wholeOwner = projectOwner ? assignments.projects.includes(projectOwner) : fullSet.scope === 'organization';
      setVariableSetForm({
        name: fullSet.name,
        description: fullSet.description || '',
        projectOwner,
        wholeOwner,
        priority: fullSet.priority || false,
        selectedProjects: assignments.projects,
        selectedWorkspaces: assignments.workspaces,
      });

      setSavedSettings({
        name: fullSet.name.trim(),
        description: fullSet.description?.trim() ?? '',
        scope: fullSet.scope === 'organization' ? 'organization' : 'workspace',
        priority: fullSet.priority ?? false,
      });
      resetAssignments(assignments, wholeOwner);

      setVariableForm({ key: '', value: '', sensitive: false, hcl: false, encrypted: false, category: 'terraform', description: '' });
      setManageDialogTab('general');
      setManageDialogOpen(true);
    } catch (err) {
      if (dialog !== dialogNumber.current) return;
      console.error('Failed to load variable set details:', err);
      toast.error('Failed to load variable set details');
    }
  };

  const handleAddVariable = async () => {
    if (!orgName || !selectedVariableSet) return;

    // An empty value is allowed (#674); only the key is required.
    if (!variableForm.key.trim()) {
      toast.error('Key is required');
      return;
    }

    // Check for duplicate keys in existing variables
    if (selectedVariableSet.variables?.some(v => v.key.trim().toLowerCase() === variableForm.key.trim().toLowerCase())) {
      toast.error(`A variable with the key '${variableForm.key.trim()}' already exists in this variable set. Variable keys must be unique within a variable set.`);
      return;
    }

    const dialog = dialogNumber.current;
    try {
      await variableSetsApi.createVariable(orgName, selectedVariableSet.id, {
        key: variableForm.key.trim(),
        value: variableForm.value,
        hcl: variableForm.category === 'terraform' && variableForm.hcl,
        sensitive: variableForm.sensitive,
        encrypted: variableForm.encrypted,
        category: variableForm.category,
        description: variableForm.description.trim() || undefined,
      });
      refreshAfterWrite();
      toast.success('Variable added successfully');
      if (dialog === dialogNumber.current) setVariableForm({ key: '', value: '', sensitive: false, hcl: false, encrypted: false, category: 'terraform', description: '' });
      // Reload variable set to get updated variables
      await refreshSet(selectedVariableSet.id);
    } catch (err: unknown) {
      // The API client already extracts the error detail from the backend response
      // Backend returns: { errors: [{ detail: "A variable with the key 'X' already exists..." }] }
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to add variable';
      toast.error(errorMessage);
    }
  };

  // The set does not exist yet while it is being created, so an imported
  // variable is staged next to the manually added ones and written on save.
  const handleStageImportedVariable = (variable: ImportedVariable) => {
    setInitialVariables((prev) => [
      ...prev,
      {
        key: variable.key,
        value: variable.value,
        sensitive: variable.sensitive,
        hcl: false,
        encrypted: false,
        category: variable.category,
        description: '',
      },
    ]);
    return Promise.resolve();
  };

  // Writes one imported variable to the set being managed. The dialog turns a
  // rejection into a failed row so the rest of the import still lands.
  const handleImportVariable = async (variable: ImportedVariable, action: ImportAction) => {
    if (!orgName || !selectedVariableSet) throw new Error('Variable set not loaded');

    if (action === 'overwrite') {
      const existing = selectedVariableSet.variables?.find((v) => v.key === variable.key);
      if (existing) {
        // Category is left alone on purpose: flipping an existing Terraform
        // variable to an environment variable would silently change how the
        // run consumes it, which is not what "replace the value" implies.
        await variableSetsApi.updateVariable(orgName, selectedVariableSet.id, existing.id, {
          value: variable.value,
          sensitive: variable.sensitive,
        });
        return;
      }
    }

    await variableSetsApi.createVariable(orgName, selectedVariableSet.id, {
      key: variable.key,
      value: variable.value,
      category: variable.category,
      sensitive: variable.sensitive,
    });
  };

  const importedVariablesQuery = useQuery({
    queryKey: ['variable-set-import', orgName, selectedVariableSet?.id, selectedDialog],
    queryFn: () => variableSetsApi.get(orgName!, selectedVariableSet!.id),
    enabled: false,
  });

  const handleImportedVariables = async () => {
    if (!orgName || !selectedVariableSet || selectedId.current !== selectedVariableSet.id) return;
    const dialog = dialogNumber.current;
    const result = await importedVariablesQuery.refetch();
    if (result.isSuccess && dialog === dialogNumber.current) setSelectedVariableSet(result.data);
  };

  const handleDeleteVariable = async (variableId: string) => {
    if (!orgName || !selectedVariableSet) return;

    setDeleting(true);
    try {
      await variableSetsApi.deleteVariable(orgName, selectedVariableSet.id, variableId);
      refreshAfterWrite();
      toast.success('Variable deleted successfully');
      // Reload variable set
      await refreshSet(selectedVariableSet.id);
      setDeleteVariableDialogOpen(false);
      setVariableToDelete(null);
    } catch (err: unknown) {
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to delete variable';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };



  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const newVariableSetAction = (
    <GradientButton
      ramp="app"
      onClick={() => {
        setVariableSetForm(emptyForm);
        setShowSelectedProjects(false);
        setShowSelectedWorkspaces(false);
        selectSet(null);
        setCreateDialogOpen(true);
      }}
      className="w-auto px-4 py-2"
    >
      <Plus className="h-4 w-4 mr-2" />
      New Variable Set
    </GradientButton>
  );
  const listState = loading ? 'loading' : loadFailed ? 'error' : variableSets.length === 0 ? 'empty' : 'ready';

  return (
    <Page ramp="variableSets" className="space-y-8">
      <PageHeader
        icon={Layers}
        title="Variable Sets"
        subtitle="Manage variable sets that can be applied to multiple workspaces"
        backTo={{ to: orgName ? `/app/${orgName}/settings` : '/settings', label: 'Back to Settings' }}
        action={newVariableSetAction}
        listState={listState}
      />

      {loadFailed && (
        <ReadError message="Could not load variable sets" retry={() => { void refetchVariableSets(); }} fetching={fetchingSets} />
      )}
      {/* Variable Sets List */}
      {loading ? (
        <div className="flex min-h-[400px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : !loadFailed && variableSets.length === 0 ? (
        <PageEmptyState
          icon={Package}
          title="No variable sets found"
          description="Create your first variable set to share variables across workspaces"
          action={newVariableSetAction}
        />
      ) : (
        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>Variables</TableHead>
                <TableHead>Applied To</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {variableSets.map((variableSet) => (
                <TableRow key={variableSet.id}>
                  <TableCell className="font-medium">{variableSet.name}</TableCell>
                  <TableCell>{ownerLabel(variableSet.project_id)}</TableCell>
                  <TableCell>
                    {variableSet.scope === 'organization' ? (
                      <Badge variant="outline" className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20">
                        Global
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="bg-purple-500/10 text-purple-600 dark:text-purple-300 border-purple-500/20">
                        Scoped
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {variableSet.variables ? variableSet.variables.length : 0} var{variableSet.variables?.length !== 1 ? 's' : ''}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {!variableSet.project_id && variableSet.scope === 'organization'
                      ? 'All'
                      : variableSetAttachmentSummary(variableSet) || 'No visible attachments'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {variableSet.description || '-'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Manage variable set ${variableSet.name}`}
                        onClick={() => { void handleOpenManage(variableSet); }}
                        title="Manage variable set"
                      >
                        <Settings className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete variable set ${variableSet.name}`}
                        className={dangerGhostIcon}
                        onClick={() => {
                          selectSet(variableSet);
                          setDeleteDialogOpen(true);
                        }}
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

      {/* Create Variable Set Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={(open) => {
        if (creating) return;
        setCreateDialogOpen(open);
        if (!open) {
          setVariableSetForm(emptyForm);
          setInitialVariables([]);
          setVariableForm({ key: '', value: '', sensitive: false, hcl: false, encrypted: false, category: 'terraform', description: '' });
          setShowSelectedProjects(false);
          setShowSelectedWorkspaces(false);
        }
      }}>
        <PageDialogContent hideCloseButton={creating} className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={(e) => { void handleCreateVariableSet(e); }}>
            <DialogHeader>
              <DialogTitle>Create Variable Set</DialogTitle>
              <DialogDescription>
                Create a new variable set to share variables across workspaces.
              </DialogDescription>
            </DialogHeader>
            {(scopeQuery.isError || workspaceChoices.isError) && (
              <ReadError message="Could not load assignment projects and workspaces" retry={() => { void scopeQuery.refetch(); void workspaceChoices.refetch(); }} fetching={scopeQuery.isFetching || workspaceChoices.isFetching} />
            )}
            {ownerQuery.isError && (
              <ReadError message="Could not load project owners" retry={() => { void ownerQuery.refetch(); }} fetching={ownerQuery.isFetching} />
            )}
            <div className="space-y-6 py-4">
              <div className="space-y-4">
                <div>
                  <Label htmlFor="vs-name">Name *</Label>
                  <Input
                    id="vs-name"
                    value={variableSetForm.name}
                    onChange={(e) => setVariableSetForm({ ...variableSetForm, name: e.target.value })}
                    placeholder="Production Variables"
                    required
                    disabled={creating}
                  />
                </div>
                <div>
                  <Label htmlFor="vs-description">Description</Label>
                  <Textarea
                    id="vs-description"
                    value={variableSetForm.description}
                    onChange={(e) => setVariableSetForm({ ...variableSetForm, description: e.target.value })}
                    placeholder="Optional description"
                    disabled={creating}
                    rows={3}
                  />
                </div>
                <div>
                  <Label htmlFor="variable-set-owner">Owner</Label>
                  <Select
                    value={projectOwner ?? organizationOwner}
                    onValueChange={(owner) => {
                      setVariableSetForm(form => ({
                        ...form,
                        projectOwner: owner === organizationOwner ? undefined : owner,
                        wholeOwner: true,
                        selectedProjects: [],
                        selectedWorkspaces: [],
                      }));
                      setShowSelectedProjects(false);
                      setShowSelectedWorkspaces(false);
                    }}
                    disabled={creating}
                  >
                    <SelectTrigger id="variable-set-owner">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={organizationOwner}>Organization</SelectItem>
                      {projectOwners.map(project => (
                        <SelectItem key={project.id} value={project.id}>Project: {project.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label id="scope-label">Variable set scope</Label>
                  <RadioGroup
                    aria-labelledby="scope-label"
                    value={wholeOwner ? 'all' : 'specific'}
                    onValueChange={(value) => setVariableSetForm({ ...variableSetForm, wholeOwner: value === 'all' })}
                    disabled={creating}
                    className="mt-2"
                  >
                    <RadioOption
                      id="scope-all"
                      value="all"
                      label={allLabel}
                      description={allDescription}
                    />
                    <RadioOption
                      id="scope-specific"
                      value="specific"
                      label={specificLabel}
                      description={specificDescription}
                    />
                  </RadioGroup>
                  <div className={cn(
                    "p-3 rounded-lg border mt-3",
                    wholeOwner
                      ? "bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800"
                      : "bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800"
                  )}>
                    <div className={cn(
                      "flex items-center gap-2 text-sm",
                      wholeOwner
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-purple-600 dark:text-purple-400"
                    )}>
                      <Users className="h-4 w-4" />
                      <span className={cn(
                        "font-medium",
                        wholeOwner
                          ? "text-blue-900 dark:text-blue-100"
                          : "text-purple-900 dark:text-purple-100"
                      )}>
                        {wholeOwner
                          ? (projectOwner ? 'Project-wide Variable Set' : 'Organization-wide Variable Set')
                          : 'Scoped Variable Set'}
                      </span>
                    </div>
                    <p className={cn(
                      "text-xs mt-1",
                      wholeOwner
                        ? "text-blue-700 dark:text-blue-300"
                        : "text-purple-700 dark:text-purple-300"
                    )}>
                      {scopeSummary}
                    </p>
                  </div>
                </div>
                {!wholeOwner && (
                  <div className="space-y-4 mt-4">
                    {!projectOwner && (
                      <div>
                        <Label id="variable-set-create-projects-label" htmlFor="variable-set-create-projects">Apply to projects</Label>
                        <FieldHint className="mt-1 mb-2">
                          All current and future workspaces in the selected projects will access this variable set.
                        </FieldHint>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <PickerBox id="variable-set-create-projects" aria-labelledby="variable-set-create-projects-label variable-set-create-projects-value">
                              <ChevronDown className="mr-2 h-4 w-4 shrink-0" />
                              {variableSetForm.selectedProjects.length > 0 ? (
                                <span id="variable-set-create-projects-value" className="flex flex-wrap gap-1.5 flex-1">
                                  {variableSetForm.selectedProjects.map((projectId) => {
                                    const project = projects.find(p => p.id === projectId);
                                    return project ? (
                                      <Badge key={projectId} variant="secondary" className="text-xs">
                                        {project.name}
                                      </Badge>
                                    ) : null;
                                  })}
                                </span>
                              ) : (
                                <span id="variable-set-create-projects-value" className="flex-1">Select projects</span>
                              )}
                            </PickerBox>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent aria-labelledby="variable-set-create-projects-label" emptyMessage="No projects available" className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(300px,var(--radix-dropdown-menu-content-available-height))]">
                            {(showSelectedProjects && variableSetForm.selectedProjects.length > 0
                              ? projects.filter(p => variableSetForm.selectedProjects.includes(p.id))
                              : projects
                            ).map((project) => (
                              <DropdownMenuCheckboxItem
                                key={project.id}
                                checked={variableSetForm.selectedProjects.includes(project.id)}
                                onSelect={(e) => {
                                  e.preventDefault();
                                }}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setVariableSetForm({
                                      ...variableSetForm,
                                      selectedProjects: [...variableSetForm.selectedProjects, project.id],
                                    });
                                  } else {
                                    const selectedProjects = variableSetForm.selectedProjects.filter(id => id !== project.id);
                                    setVariableSetForm({
                                      ...variableSetForm,
                                      selectedProjects,
                                    });
                                    if (selectedProjects.length === 0) setShowSelectedProjects(false);
                                  }
                                }}
                              >
                                {project.name}
                              </DropdownMenuCheckboxItem>
                            ))}
                            {variableSetForm.selectedProjects.length > 0 && (
                              <>
                                <DropdownMenuSeparator />
                                <div className="px-2 py-1 text-xs text-muted-foreground">{variableSetForm.selectedProjects.length} selected</div>
                                <DropdownMenuCheckboxItem
                                  checked={showSelectedProjects}
                                  onSelect={(event) => event.preventDefault()}
                                  onCheckedChange={setShowSelectedProjects}
                                >
                                  Show selected
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuItem
                                  className="max-sm:min-h-11"
                                  onSelect={() => {
                                    setVariableSetForm({ ...variableSetForm, selectedProjects: [] });
                                    setShowSelectedProjects(false);
                                  }}
                                >
                                  Clear selected
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        {projects.length > 0 && (
                          <p className="text-xs text-muted-foreground mt-1">{projects.length} total</p>
                        )}
                      </div>
                    )}
                    <div>
                      <Label id="variable-set-create-workspaces-label" htmlFor="variable-set-create-workspaces">Apply to workspaces</Label>
                      <FieldHint className="mt-1 mb-2">
                        Choose workspaces to attach directly.
                      </FieldHint>
                      <WorkspacePicker
                        org={orgName ?? ''}
                        projectId={projectOwner}
                        id="variable-set-create-workspaces"
                        disabled={creating}
                        selectedIds={variableSetForm.selectedWorkspaces}
                        onClear={() => setVariableSetForm(form => ({ ...form, selectedWorkspaces: [] }))}
                        onToggle={id => setVariableSetForm(form => ({
                          ...form,
                          selectedWorkspaces: form.selectedWorkspaces.includes(id)
                            ? form.selectedWorkspaces.filter(selected => selected !== id)
                            : [...form.selectedWorkspaces, id],
                        }))}
                        legacy={
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild disabled={creating}>
                              <PickerBox id="variable-set-create-workspaces" aria-labelledby="variable-set-create-workspaces-label variable-set-create-workspaces-value">
                                <ChevronDown className="mr-2 h-4 w-4 shrink-0" />
                                {variableSetForm.selectedWorkspaces.length > 0 ? (
                                  <span id="variable-set-create-workspaces-value" className="flex flex-wrap gap-1.5 flex-1">
                                    {variableSetForm.selectedWorkspaces.map((workspaceId) => {
                                      const workspace = workspaces.find(w => w.id === workspaceId);
                                      return workspace ? (
                                        <Badge key={workspaceId} variant="secondary" className="text-xs">
                                          {workspace.name}
                                        </Badge>
                                      ) : null;
                                    })}
                                  </span>
                                ) : (
                                  <span id="variable-set-create-workspaces-value" className="flex-1">Select workspaces</span>
                                )}
                              </PickerBox>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent aria-labelledby="variable-set-create-workspaces-label" emptyMessage="No workspaces available" className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(300px,var(--radix-dropdown-menu-content-available-height))]">
                              {(showSelectedWorkspaces && variableSetForm.selectedWorkspaces.length > 0
                                ? workspaces.filter(w => variableSetForm.selectedWorkspaces.includes(w.id))
                                : workspaces
                              ).map((workspace) => (
                                <DropdownMenuCheckboxItem
                                  key={workspace.id}
                                  checked={variableSetForm.selectedWorkspaces.includes(workspace.id)}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                  }}
                                  onCheckedChange={(checked) => {
                                    if (checked) {
                                      setVariableSetForm({
                                        ...variableSetForm,
                                        selectedWorkspaces: [...variableSetForm.selectedWorkspaces, workspace.id],
                                      });
                                    } else {
                                      const selectedWorkspaces = variableSetForm.selectedWorkspaces.filter(id => id !== workspace.id);
                                      setVariableSetForm({ ...variableSetForm, selectedWorkspaces });
                                      if (selectedWorkspaces.length === 0) setShowSelectedWorkspaces(false);
                                    }
                                  }}
                                >
                                  {workspace.name}
                                </DropdownMenuCheckboxItem>
                              ))}
                              {variableSetForm.selectedWorkspaces.length > 0 && (
                                <>
                                  <DropdownMenuSeparator />
                                  <div className="px-2 py-1 text-xs text-muted-foreground">{variableSetForm.selectedWorkspaces.length} selected</div>
                                  <DropdownMenuCheckboxItem
                                    checked={showSelectedWorkspaces}
                                    onSelect={(event) => event.preventDefault()}
                                    onCheckedChange={setShowSelectedWorkspaces}
                                  >
                                    Show selected
                                  </DropdownMenuCheckboxItem>
                                  <DropdownMenuItem
                                    className="max-sm:min-h-11"
                                    onSelect={() => {
                                      setVariableSetForm({ ...variableSetForm, selectedWorkspaces: [] });
                                      setShowSelectedWorkspaces(false);
                                      setShowSelectedWorkspaces(false);
                                    }}
                                  >
                                    Clear selected
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        }
                      />
                    </div>
                    {!workspaceChoices.data?.pages[0]?.meta['fleet-search'] && workspaces.length > 0 && (
                      <p className="text-xs text-muted-foreground mt-1">{workspaces.length} total</p>
                    )}
                  </div>
                )}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label htmlFor="vs-priority">Prioritize the variables in this set</Label>
                      <FieldHint className="mt-1">
                        Override any other variable values, even if the other variable set has a more specific scope.
                      </FieldHint>
                    </div>
                    <Switch
                      id="vs-priority"
                      checked={variableSetForm.priority}
                      onCheckedChange={(checked) => setVariableSetForm({ ...variableSetForm, priority: checked })}
                      disabled={creating}
                    />
                  </div>
                </div>
              </div>

              {/* Variables Section */}
              <div className="border-t pt-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold">Variables</h4>
                    <p className="text-sm text-muted-foreground">
                      {initialVariables.length} variable{initialVariables.length !== 1 ? 's' : ''} added
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => { setImportEnvCreateOpen(true); }}
                    disabled={creating}
                  >
                    <FileUp className="mr-2 h-4 w-4" />
                    Import .env
                  </Button>
                </div>

                {initialVariables.length > 0 && (
                  <div className="border rounded-lg overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Key</TableHead>
                          <TableHead>Value</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {initialVariables.map((variable, index) => (
                          <TableRow key={index}>
                            <TableCell className="font-medium">
                              {variable.key}
                              {variable.sensitive && (
                                <Badge variant="outline" className="ml-2 text-xs">Sensitive</Badge>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {variable.sensitive ? '••••••••' : variable.value}
                            </TableCell>
                            <TableCell>{variable.category}{variable.hcl && ' (HCL)'}</TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="icon"
                                type="button"
                                aria-label={`Remove variable ${variable.key}`}
                                className={dangerGhostIcon}
                                onClick={() => handleRemoveInitialVariable(index)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* Add Variable Form */}
                <div className="border rounded-lg p-4 space-y-4">
                  <h4 className="font-semibold">Add Variable</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="create-var-key">Key *</Label>
                      <Input
                        id="create-var-key"
                        value={variableForm.key}
                        onChange={(e) => setVariableForm({ ...variableForm, key: e.target.value })}
                        placeholder="variable_name"
                        disabled={creating}
                      />
                    </div>
                    <div>
                      <Label htmlFor="create-var-category">Category</Label>
                      <Select
                        value={variableForm.category}
                        onValueChange={(value) => setVariableForm({ ...variableForm, category: value })}
                        disabled={creating}
                      >
                        <SelectTrigger id="create-var-category">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="terraform">OpenTofu</SelectItem>
                          <SelectItem value="env">Environment</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="create-var-value">Value *</Label>
                    {variableForm.sensitive ? (
                      <SensitiveValueInput id="create-var-value" aria-describedby="create-var-value-hint" placeholder="variable_value"
                        value={variableForm.value} disabled={creating} onValueChange={(value) => { setVariableForm((form) => ({ ...form, value })); }} />
                    ) : (
                      <Textarea id="create-var-value" aria-describedby="create-var-value-hint" placeholder="variable_value" rows={2} spellCheck={false}
                        value={variableForm.value} disabled={creating} onChange={(event) => { const value = event.target.value; setVariableForm((form) => ({ ...form, value })); }} />
                    )}
                    <AnsibleValueHint id="create-var-value-hint" category={variableForm.category} />
                    {variableForm.category === 'terraform' && (
                      <div className="flex items-center gap-2">
                        <Checkbox id="create-var-hcl" checked={variableForm.hcl} disabled={creating}
                          onCheckedChange={(checked) => { setVariableForm((draft) => ({ ...draft, hcl: checked === true })); }} />
                        <Label variant="choice" htmlFor="create-var-hcl">HCL</Label>
                      </div>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="create-var-description">Description</Label>
                    <Textarea
                      id="create-var-description"
                      value={variableForm.description}
                      onChange={(e) => setVariableForm({ ...variableForm, description: e.target.value })}
                      placeholder="Optional description"
                      rows={2}
                      disabled={creating}
                    />
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="create-var-sensitive"
                      checked={variableForm.sensitive}
                      onCheckedChange={(checked) => setVariableForm({ ...variableForm, sensitive: checked === true })}
                      disabled={creating}
                    />
                    <Label variant="choice" htmlFor="create-var-sensitive">
                      Sensitive - Variable value will be hidden in the UI
                    </Label>
                  </div>
                  <GradientButton ramp="app" emphasis="secondary" 
                    type="button" 
                    onClick={() => { void handleAddInitialVariable(); }} 
                    className="w-auto w-full"
                    disabled={!variableForm.key.trim() || creating}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Add Variable
                  </GradientButton>
                </div>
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
                Create Variable Set
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      {/* Unified Manage Variable Set Dialog */}
      <Dialog open={manageDialogOpen} onOpenChange={(open) => { if (!open && !saving) closeManage(); }}>
        <PageDialogContent hideCloseButton={saving} className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Manage Variable Set: {selectedVariableSet?.name}</DialogTitle>
            <DialogDescription>
              Edit details, manage variables, and configure assignments.
            </DialogDescription>
          </DialogHeader>
          {(scopeQuery.isError || workspaceChoices.isError) && (
            <ReadError message="Could not load assignment projects and workspaces" retry={() => { void scopeQuery.refetch(); void workspaceChoices.refetch(); }} fetching={scopeQuery.isFetching || workspaceChoices.isFetching} />
          )}
          
          <Tabs value={manageDialogTab} onValueChange={(v) => setManageDialogTab(v as 'general' | 'variables' | 'assignment')} className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="variables">Variables</TabsTrigger>
              <TabsTrigger value="assignment">Assignment</TabsTrigger>
            </TabsList>

            <TabsContent value="general" className="space-y-4 py-4">
              <div>
                <p className="text-sm font-medium">Owner</p>
                <p className="text-sm text-muted-foreground">{ownerLabel(projectOwner)}</p>
                <FieldHint>Ownership cannot be changed after creation.</FieldHint>
              </div>
              <div>
                <Label htmlFor="manage-vs-name">Name *</Label>
                <Input
                  id="manage-vs-name"
                  value={variableSetForm.name}
                  onChange={(e) => setVariableSetForm({ ...variableSetForm, name: e.target.value })}
                  placeholder="Production Variables"
                  required
                  disabled={saving}
                />
              </div>
              <div>
                <Label htmlFor="manage-vs-description">Description</Label>
                <Textarea
                  id="manage-vs-description"
                  value={variableSetForm.description}
                  onChange={(e) => setVariableSetForm({ ...variableSetForm, description: e.target.value })}
                  placeholder="Optional description"
                  disabled={saving}
                  rows={3}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <Label htmlFor="manage-vs-priority">Prioritize the variables in this set</Label>
                    <FieldHint className="mt-1">
                      Override any other variable values, even if the other variable set has a more specific scope.
                    </FieldHint>
                  </div>
                  <Switch
                    id="manage-vs-priority"
                    checked={variableSetForm.priority}
                    onCheckedChange={(checked) => setVariableSetForm({ ...variableSetForm, priority: checked })}
                    disabled={saving}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="variables" className="space-y-4 py-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold">Variables</h3>
                  <p className="text-sm text-muted-foreground">
                    {importedVariablesQuery.isError || importedVariablesQuery.isFetching
                      ? 'Showing variables from before the refresh'
                      : `${selectedVariableSet?.variables?.length ?? 0} variable${selectedVariableSet?.variables?.length === 1 ? '' : 's'} in this set`}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => { setImportEnvManageOpen(true); }}
                  disabled={saving}
                >
                  <FileUp className="mr-2 h-4 w-4" />
                  Import .env
                </Button>
              </div>

              {importedVariablesQuery.isError && (
                <ReadError message="Could not refresh variables after import" retry={() => { void handleImportedVariables(); }} fetching={importedVariablesQuery.isFetching} />
              )}
              {selectedVariableSet?.variables && selectedVariableSet.variables.length > 0 ? (
                <div className="border rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Key</TableHead>
                        <TableHead>Value</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedVariableSet.variables.map((variable) => (
                        <TableRow key={variable.id}>
                          <TableCell className="font-medium">
                            {variable.key}
                            {variable.sensitive && (
                              <Badge variant="outline" className="ml-2 text-xs">Sensitive</Badge>
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-sm">
                            {variable.sensitive ? '••••••••' : variable.value}
                          </TableCell>
                          <TableCell>{variable.category}{variable.hcl && ' (HCL)'}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete variable ${variable.key}`}
                              className={dangerGhostIcon}
                              disabled={saving}
                              onClick={() => {
                                setVariableToDelete(variable.id);
                                setDeleteVariableDialogOpen(true);
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : !importedVariablesQuery.isError && !importedVariablesQuery.isFetching && (
                <div className="text-center py-8 text-muted-foreground border rounded-lg">
                  <p>No variables in this set.</p>
                  <p className="text-sm mt-2">Add variables to share them across workspaces.</p>
                </div>
              )}

              <div className="border rounded-lg p-4 space-y-4">
                <h4 className="font-semibold">Add New Variable</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="manage-var-key">Key *</Label>
                    <Input
                      id="manage-var-key"
                      value={variableForm.key}
                      onChange={(e) => setVariableForm({ ...variableForm, key: e.target.value })}
                      placeholder="variable_name"
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <Label htmlFor="manage-var-category">Category</Label>
                    <Select
                      value={variableForm.category}
                      onValueChange={(value) => setVariableForm({ ...variableForm, category: value })}
                      disabled={saving}
                    >
                      <SelectTrigger id="manage-var-category">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="terraform">OpenTofu</SelectItem>
                        <SelectItem value="env">Environment</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label htmlFor="manage-var-value">Value *</Label>
                  {variableForm.sensitive ? (
                    <SensitiveValueInput id="manage-var-value" aria-describedby="manage-var-value-hint" placeholder="variable_value"
                      value={variableForm.value} disabled={saving} onValueChange={(value) => { setVariableForm((form) => ({ ...form, value })); }} />
                  ) : (
                    <Textarea id="manage-var-value" aria-describedby="manage-var-value-hint" placeholder="variable_value" rows={2} spellCheck={false}
                      value={variableForm.value} disabled={saving} onChange={(event) => { const value = event.target.value; setVariableForm((form) => ({ ...form, value })); }} />
                  )}
                  <AnsibleValueHint id="manage-var-value-hint" category={variableForm.category} />
                    {variableForm.category === 'terraform' && (
                      <div className="flex items-center gap-2">
                        <Checkbox id="manage-var-hcl" checked={variableForm.hcl} disabled={saving}
                          onCheckedChange={(checked) => { setVariableForm((draft) => ({ ...draft, hcl: checked === true })); }} />
                        <Label variant="choice" htmlFor="manage-var-hcl">HCL</Label>
                      </div>
                    )}
                </div>
                <div>
                  <Label htmlFor="manage-var-description">Description</Label>
                  <Textarea
                    id="manage-var-description"
                    value={variableForm.description}
                    onChange={(e) => setVariableForm({ ...variableForm, description: e.target.value })}
                    placeholder="Optional description"
                    rows={2}
                    disabled={saving}
                  />
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="manage-var-sensitive"
                    checked={variableForm.sensitive}
                    onCheckedChange={(checked) => setVariableForm({ ...variableForm, sensitive: checked as boolean })}
                    disabled={saving}
                  />
                  <Label variant="choice" htmlFor="manage-var-sensitive">
                    Sensitive - Variable value will be hidden in the UI
                  </Label>
                </div>
                <GradientButton ramp="app" emphasis="secondary" 
                  type="button" 
                  onClick={() => { void handleAddVariable(); }} 
                  className="w-auto w-full"
                  disabled={!variableForm.key.trim() || saving}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Variable
                </GradientButton>
              </div>
            </TabsContent>

            <TabsContent value="assignment" className="space-y-4 py-4">
              <div>
                <Label id="manage-scope-label">Variable set scope</Label>
                <RadioGroup
                  aria-labelledby="manage-scope-label"
                  value={wholeOwner ? 'all' : 'specific'}
                  onValueChange={(value) => {
                    if (value === 'all') {
                      setVariableSetForm({ ...variableSetForm, wholeOwner: true });
                      setAssignedProjects([]);
                      setAssignedWorkspaces([]);
                      setShowSelectedProjects(false);
                      setShowSelectedWorkspaces(false);
                    } else {
                      setVariableSetForm({ ...variableSetForm, wholeOwner: false });
                    }
                  }}
                  disabled={saving}
                  className="mt-2"
                >
                  <RadioOption
                    id="manage-scope-all"
                    value="all"
                    label={allLabel}
                    description={allDescription}
                  />
                  <RadioOption
                    id="manage-scope-specific"
                    value="specific"
                    label={specificLabel}
                    description={specificDescription}
                  />
                </RadioGroup>
                <div className={cn(
                  "p-3 rounded-lg border mt-3",
                  wholeOwner
                    ? "bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800"
                    : "bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800"
                )}>
                  <div className={cn(
                    "flex items-center gap-2 text-sm",
                    wholeOwner
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-purple-600 dark:text-purple-400"
                  )}>
                    <Users className="h-4 w-4" />
                    <span className={cn(
                      "font-medium",
                      wholeOwner
                        ? "text-blue-900 dark:text-blue-100"
                        : "text-purple-900 dark:text-purple-100"
                    )}>
                      {wholeOwner
                        ? (projectOwner ? 'Project-wide Variable Set' : 'Organization-wide Variable Set')
                        : 'Scoped Variable Set'}
                    </span>
                  </div>
                  <p className={cn(
                    "text-xs mt-1",
                    wholeOwner
                      ? "text-blue-700 dark:text-blue-300"
                      : "text-purple-700 dark:text-purple-300"
                  )}>
                    {scopeSummary}
                  </p>
                </div>
              </div>
              {!wholeOwner && (
                <div className="space-y-4 mt-4">
                  {!projectOwner && (
                    <div>
                      <Label id="variable-set-edit-projects-label" htmlFor="variable-set-edit-projects">Apply to projects</Label>
                      <FieldHint className="mt-1 mb-2">
                        All current and future workspaces in the selected projects will access this variable set.
                      </FieldHint>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild disabled={saving}>
                          <PickerBox id="variable-set-edit-projects" aria-labelledby="variable-set-edit-projects-label variable-set-edit-projects-value">
                            <ChevronDown className="mr-2 h-4 w-4 shrink-0" />
                            {assignedProjects.length > 0 ? (
                              <span id="variable-set-edit-projects-value" className="flex flex-wrap gap-1.5 flex-1">
                                {assignedProjects.map((projectId) => {
                                  const project = projects.find(p => p.id === projectId);
                                  return project ? (
                                    <Badge key={projectId} variant="secondary" className="text-xs">
                                      {project.name}
                                    </Badge>
                                  ) : null;
                                })}
                              </span>
                            ) : (
                              <span id="variable-set-edit-projects-value" className="flex-1">Select projects</span>
                            )}
                          </PickerBox>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent aria-labelledby="variable-set-edit-projects-label" emptyMessage="No projects available" className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(300px,var(--radix-dropdown-menu-content-available-height))]">
                          {(showSelectedProjects && assignedProjects.length > 0
                            ? projects.filter(p => assignedProjects.includes(p.id))
                            : projects
                          ).map((project) => (
                            <DropdownMenuCheckboxItem
                              key={project.id}
                              checked={assignedProjects.includes(project.id)}
                              onSelect={(e) => {
                                e.preventDefault();
                              }}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setAssignedProjects([...assignedProjects, project.id]);
                                } else {
                                  const selectedProjects = assignedProjects.filter(id => id !== project.id);
                                  setAssignedProjects(selectedProjects);
                                  if (selectedProjects.length === 0) setShowSelectedProjects(false);
                                }
                              }}
                            >
                              {project.name}
                            </DropdownMenuCheckboxItem>
                          ))}
                          {assignedProjects.length > 0 && (
                            <>
                              <DropdownMenuSeparator />
                              <div className="px-2 py-1 text-xs text-muted-foreground">{assignedProjects.length} selected</div>
                              <DropdownMenuCheckboxItem
                                checked={showSelectedProjects}
                                onSelect={(event) => event.preventDefault()}
                                onCheckedChange={setShowSelectedProjects}
                              >
                                Show selected
                              </DropdownMenuCheckboxItem>
                              <DropdownMenuItem
                                className="max-sm:min-h-11"
                                onSelect={() => {
                                  setAssignedProjects([]);
                                  setShowSelectedProjects(false);
                                }}
                              >
                                Clear selected
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      {projects.length > 0 && (
                        <p className="text-xs text-muted-foreground mt-1">{projects.length} total</p>
                      )}
                    </div>
                  )}
                  <div>
                    <Label id="variable-set-edit-workspaces-label" htmlFor="variable-set-edit-workspaces">Apply to workspaces</Label>
                    <FieldHint className="mt-1 mb-2">
                      Choose workspaces to attach directly.
                    </FieldHint>
                    <WorkspacePicker
                      org={orgName ?? ''}
                      projectId={projectOwner}
                      id="variable-set-edit-workspaces"
                      selectedIds={assignedWorkspaces}
                      onClear={() => setAssignedWorkspaces([])}
                      onToggle={id => setAssignedWorkspaces(current =>
                        current.includes(id) ? current.filter(selected => selected !== id) : [...current, id])}
                      disabled={saving}
                      legacy={
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild disabled={saving}>
                            <PickerBox id="variable-set-edit-workspaces" aria-labelledby="variable-set-edit-workspaces-label variable-set-edit-workspaces-value">
                              <ChevronDown className="mr-2 h-4 w-4 shrink-0" />
                              {assignedWorkspaces.length > 0 ? (
                                <span id="variable-set-edit-workspaces-value" className="flex flex-wrap gap-1.5 flex-1">
                                  {assignedWorkspaces.map((workspaceId) => {
                                    const workspace = workspaces.find(w => w.id === workspaceId);
                                    return workspace ? (
                                      <Badge key={workspaceId} variant="secondary" className="text-xs">
                                        {workspace.name}
                                      </Badge>
                                    ) : null;
                                  })}
                                </span>
                              ) : (
                                <span id="variable-set-edit-workspaces-value" className="flex-1">Select workspaces</span>
                              )}
                            </PickerBox>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent aria-labelledby="variable-set-edit-workspaces-label" emptyMessage="No workspaces available" className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(300px,var(--radix-dropdown-menu-content-available-height))]">
                            {(showSelectedWorkspaces && assignedWorkspaces.length > 0
                              ? workspaces.filter(w => assignedWorkspaces.includes(w.id))
                              : workspaces
                            ).map((workspace) => (
                              <DropdownMenuCheckboxItem
                                key={workspace.id}
                                checked={assignedWorkspaces.includes(workspace.id)}
                                onSelect={(e) => {
                                  e.preventDefault();
                                }}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setAssignedWorkspaces([...assignedWorkspaces, workspace.id]);
                                  } else {
                                    const selectedWorkspaces = assignedWorkspaces.filter(id => id !== workspace.id);
                                    setAssignedWorkspaces(selectedWorkspaces);
                                    if (selectedWorkspaces.length === 0) setShowSelectedWorkspaces(false);
                                  }
                                }}
                              >
                                {workspace.name}
                              </DropdownMenuCheckboxItem>
                            ))}
                            {assignedWorkspaces.length > 0 && (
                              <>
                                <DropdownMenuSeparator />
                                <div className="px-2 py-1 text-xs text-muted-foreground">{assignedWorkspaces.length} selected</div>
                                <DropdownMenuCheckboxItem
                                  checked={showSelectedWorkspaces}
                                  onSelect={(event) => event.preventDefault()}
                                  onCheckedChange={setShowSelectedWorkspaces}
                                >
                                  Show selected
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuItem
                                  className="max-sm:min-h-11"
                                  onSelect={() => {
                                    setAssignedWorkspaces([]);
                                    setShowSelectedWorkspaces(false);
                                  }}
                                >
                                  Clear selected
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      }
                    />
                  </div>
                  {!workspaceChoices.data?.pages[0]?.meta['fleet-search'] && workspaces.length > 0 && (
                    <p className="text-xs text-muted-foreground mt-1">{workspaces.length} total</p>
                  )}
                </div>
              )}
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button variant="outline" onClick={closeManage} disabled={saving}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              onClick={() => { void handleSaveVariableSet(); }}
              disabled={saving}
              className="w-auto px-4 py-2"
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {assignmentsNeedReload ? 'Reload assignments' : 'Save Changes'}
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Delete Variable Set Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={(open) => { if (!deleting) setDeleteDialogOpen(open); }}>
        <PageDialogContent hideCloseButton={deleting}>
          <DialogHeader>
            <DialogTitle>Delete Variable Set</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete variable set <strong>"{selectedVariableSet?.name}"</strong>? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDeleteVariableSet(); }} disabled={deleting}>
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete Variable Set
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Delete Variable Confirmation Dialog */}
      <Dialog open={deleteVariableDialogOpen} onOpenChange={(open) => { if (!deleting) setDeleteVariableDialogOpen(open); }}>
        <PageDialogContent hideCloseButton={deleting}>
          <DialogHeader>
            <DialogTitle>Delete Variable</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this variable? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setDeleteVariableDialogOpen(false);
              setVariableToDelete(null);
            }} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => {
              if (variableToDelete) {
                void handleDeleteVariable(variableToDelete);
              }
            }} disabled={deleting}>
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete Variable
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Bulk .env import for the set being created - rows are staged, not written yet */}
      <ImportEnvDialog
        open={importEnvCreateOpen}
        onOpenChange={setImportEnvCreateOpen}
        existingKeys={initialVariables.map((v) => v.key)}
        targetLabel="variable set"
        allowOverwrite={false}
        onImportVariable={handleStageImportedVariable}
      />

      {/* Bulk .env import for an existing set */}
      <ImportEnvDialog
        open={importEnvManageOpen}
        onOpenChange={setImportEnvManageOpen}
        existingKeys={selectedVariableSet?.variables?.map((v) => v.key) ?? []}
        targetLabel="variable set"
        onImportVariable={handleImportVariable}
        onImported={() => {
          refreshAfterWrite();
          void handleImportedVariables();
        }}
      />
    </Page>
  );
}

