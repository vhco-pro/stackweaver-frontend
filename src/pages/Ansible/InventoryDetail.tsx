// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useMemo, useRef, useState } from 'react';
import { EditRepositoryDialog } from '@/components/vcs/EditRepositoryDialog';
import { RepositoryRename, RepositoryStatusNotice } from '@/components/vcs/RepositoryStatusNotice';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { 
  ansibleInventoriesApi, 
  ansibleHostsApi,
  ansibleGroupsApi,
  ansibleInventorySourcesApi,
  ansibleSchedulesApi,
  ansibleCredentialsApi,
  type AnsibleInventory,
  type AnsibleInventoryHost,
  type AnsibleInventoryGroup,
  type AnsibleInventorySource,
  type AnsibleCredential,
  type InventorySourceType,
  type CreateInventorySourceInput,
} from '@/api/ansible';
import { credentialsForProject } from '@/components/ansible/playbook-selection';
import { 
  ExactNumber,
  parseExactNumbers,
  getAnsibleInventoryFromJsonApi,
  getAnsibleHostFromJsonApi,
  getAnsibleGroupFromJsonApi,
  getAnsibleInventorySourceFromJsonApi,
  getAnsibleCredentialFromJsonApi,
  getAnsibleScheduleFromJsonApi,
} from '@/utils/ansible-jsonapi';
import { nextSyncOf } from '@/lib/schedules/status';
import { getRelationships, type JsonApiResource } from '@/utils/jsonapi';
import { changedFields } from '@/lib/changedFields';
import { ReadError } from '@/components/layout/ReadError';
import { useMountEffect } from '@/hooks/useMountEffect';
import { hasStatus } from '@/lib/apiError';
import { fetchAllPages } from '@/lib/pagination';
import { Pager } from '@/components/ui/pager';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { SectionSelectorBar, SectionSelectorTrigger } from '@/components/layout/SectionSelectorBar';
import { PageHeader } from '@/components/layout/PageHeader';
import { Input, InputAction } from '@/components/ui/input';
import { SyncStatusBadge } from '@/components/ansible/SyncStatusBadge';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Surface } from '@/components/ui/surface';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CodeField } from '@/components/ui/code-field';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import {
  ArrowLeft,
  KeyRound,
  Server,
  Plus,
  MoreVertical,
  Trash2,
  Edit,
  Loader2,
  Cloud,
  FolderTree,
  RefreshCw,
  Check,
  AlertCircle,
  CalendarClock,
  Info,
  FileText,
  ExternalLink,
  X,
  CheckCircle2,
  XCircle,
  Copy,
  ChevronDown,
  Search,
  Terminal,
  Ban,
} from 'lucide-react';
import { vcsConnectionsApi, azureOIDCConfigApi, type VCSConnection, type AzureOIDCConfiguration } from '@/api/client';
import { effectivePermissionsQuery, usePermissions } from '@/hooks/usePermissions';
import { InventorySyncsCard } from '@/components/ansible/InventorySyncsCard';
import { ConstructedCacheTimeoutField } from '@/components/ansible/CacheTimeoutField';
import { parseExtraVars } from '@/components/ansible/launch-prompts';
import { containsNumericExtraVars } from '@/lib/schedules/extra-vars';
import { LevelVariables } from '@/components/ansible/LevelVariables';
import { CREDENTIAL_OR_BINDING, InventoryCredentialField } from '@/components/ansible/InventoryCredentialField';
import { InventoryUpdateOnLaunchFields, type InventoryUpdateOnLaunch } from '@/components/ansible/InventoryUpdateOnLaunchFields';
import { RunCommandDialog } from '@/components/ansible/RunCommandDialog';
import { GCPProjectsField } from '@/components/ansible/GCPProjectsField';
import { SourceAddressAndGroups } from '@/components/ansible/SourceAddressAndGroups';
import { SourceEnabledState } from '@/components/ansible/SourceEnabledState';
import { enabledRuleRefusal, enabledRuleTooLong, focusRefusedRule } from '@/components/ansible/sourceEnabledRule';
import type { FieldRefusal } from '@/components/ansible/credentialConnection';
import {
  changedHostFields,
  changedHostGroups,
  hostGroupFailure,
  hostPortError,
  unsavedHostGroups,
  type HostEditForm,
  type HostGroupChanges,
  type HostGroupWrite,
} from './hostEditChanges';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { currentRepository, linkedRepository, getVcsProviderIcon, getVcsRepoUrl, getVcsFileUrl } from '@/lib/vcs';
import { InventoryFileViewer } from '@/components/code/InventoryFileViewer';
import { toast } from '@/lib/toast';
import { effectiveSettingsApi } from '@/api/runPlacement';
import { IdentityBindingSelect, InheritedBindingHint, InheritedHint, RunImageSelect } from '@/components/settings/RunPlacementFields';
import { useIdentityBindingOptions, useRunImages } from '@/hooks/useRunPlacement';
import { useDefaultExecutionPool } from '@/hooks/useDefaultExecutionPool';
import { bindingLabel, formatSeconds, runImageLabel } from '@/lib/runPlacement';
import { dangerOutline, type NoticeTone } from '@/lib/surfaces';
import { detectDynamicInventoryPlugin, type CloudProvider, type DynamicInventoryPlugin } from '@/utils/dynamic-inventory';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Field, FieldHint } from '@/components/ui/field';
import { cn } from '@/lib/utils';
import { StatusPill } from '@/components/ui/status-pill';
import { countNoun } from '@/pages/Ansible/run-viewer/status';

/** A card's actions, shown while the card is hovered, an action has keyboard focus or its menu is open. */
const REVEALED_ON_HOVER = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 data-[state=open]:opacity-100';

function withGCPProjects(form: CreateInventorySourceInput, projectIDs: string): CreateInventorySourceInput {
  if (form.type !== 'gcp') return form;
  const projects = projectIDs.split('\n').map((line) => line.trim()).filter(Boolean);
  return { ...form, config: { ...form.config, projects } };
}

interface InventoryDetailData {
  inventory: AnsibleInventory;
  vcsConnections: VCSConnection[];
  hosts: AnsibleInventoryHost[];
  groups: (AnsibleInventoryGroup & { hostIds?: string[] })[];
  hostsTotal: number;
  groupsTotal: number;
  sources: AnsibleInventorySource[];
  /** The optional settings the API's sources have, from the list's meta. */
  sourceSupports: string[];
  credentials: AnsibleCredential[];
  credentialsFailed: boolean;
  // The credentials an ad hoc command may use in the project it runs in.
  commandCredentials: AnsibleCredential[];
  hasAzureOIDC: boolean;
  azureOIDCConfig: AzureOIDCConfiguration | null;
}

/** The info banner's notice tone per dynamic-inventory provider, matching the plugin's colour. */
const PLUGIN_NOTICE_TONE: Record<CloudProvider, NoticeTone> = {
  azure: 'blue',
  aws: 'orange',
  gcp: 'red',
  vmware: 'purple',
};

// Azure dynamic-inventory auth methods. Every mode runs plain ansible-inventory; the azure_rm
// collection authenticates natively. Persisted in the source config as `auth_method`.
type AzureAuthMethod = 'managed_identity' | 'credential' | 'oidc' | 'workload_identity';

const AZURE_AUTH_OPTIONS: ReadonlyArray<{
  value: AzureAuthMethod;
  label: string;
  hint: string;
  needsOIDC?: boolean;
}> = [
  { value: 'managed_identity', label: 'Managed Identity', hint: 'In-Azure, keyless via IMDS' },
  { value: 'workload_identity', label: 'Workload Identity (AKS)', hint: 'AKS pod-federated, keyless' },
  { value: 'oidc', label: 'OIDC Federation', hint: 'Keyless from anywhere (needs org OIDC config)', needsOIDC: true },
  { value: 'credential', label: 'Cloud Credential', hint: 'Client ID + secret' },
];

// Whether this browser would change numbers of these variables: a save replaces them all, including the
// numbers left alone.
function roundsNumbersOf(variables: unknown): boolean {
  return !(parseExactNumbers('1.0') instanceof ExactNumber) && containsNumericExtraVars(variables);
}

// The variables in the edit dialog, as the API takes them. Throws the message the field shows.
function parseInventoryVariables(text: string): Record<string, unknown> {
  let variables: Record<string, unknown>;
  try {
    variables = parseExtraVars(text) ?? {};
  } catch {
    throw new Error('Enter a JSON object, such as {"ntp_server": "10.0.0.1"}.');
  }
  if (roundsNumbersOf(variables)) {
    throw new Error('Use a browser that preserves exact numbers to save these variables.');
  }
  return variables;
}

// The edit dialog's fields as an inventory holds them.
function editFormFor(inventory: InventoryDetailData['inventory']) {
  return {
    name: inventory.name,
    description: inventory.description || '',
    variables_text: Object.keys(inventory.variables ?? {}).length ? inventory.variables_text ?? JSON.stringify(inventory.variables, null, 2) : '',
    source_vars: inventory.source_vars || '',
    constructed_limit: inventory.constructed_limit || '',
    constructed_cache_timeout: inventory.constructed_cache_timeout ?? 0,
    input_inventory_ids: (inventory.input_inventories || []).map((input) => input.id),
    identity_binding_id: inventory.identity_binding_id || '',
  };
}

/**
 * Collapsible amber card showing a sync's stderr warnings, rendered at the top
 * of the Syncs tab (warnings are diagnostic - sync failures stay as red
 * banners in the hosts view because they mean the host list is stale).
 */
function SyncWarningCard({ title, log }: { title: string; log: string }) {
  const [open, setOpen] = useState(true);
  return (
    <Surface variant="notice" tone="amber">
      <CardContent className="py-4">
        <div className="flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-amber-500 shrink-0" />
          <button
            type="button"
            className="flex-1 text-left cursor-pointer"
            onClick={() => { setOpen(!open); }}
          >
            <p className="text-sm font-medium text-amber-600 dark:text-amber-400">
              {title}
            </p>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Copy to clipboard"
              className="h-6 w-6 text-amber-500 hover:text-amber-600 hover:bg-amber-500/10"
              onClick={() => {
                void navigator.clipboard.writeText(log).then(() => {
                  toast.success('Copied to clipboard');
                }).catch(() => {
                  toast.error('Failed to copy to clipboard');
                });
              }}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
            <button
              type="button"
              aria-label={open ? 'Collapse sync log' : 'Expand sync log'}
              aria-expanded={open}
              className="h-6 w-6 flex items-center justify-center cursor-pointer"
              onClick={() => { setOpen(!open); }}
            >
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-0' : '-rotate-90'}`} />
            </button>
          </div>
        </div>
        {open && (
          <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-mono bg-muted/50 rounded-sm p-2 max-h-40 overflow-y-auto mt-2 ml-8">
            {log}
          </pre>
        )}
      </CardContent>
    </Surface>
  );
}

async function copySyncText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Copied to clipboard');
  } catch {
    toast.error('Copying sync output failed');
  }
}

export default function InventoryDetail() {
  const { orgName, inventoryId } = useParams<{ orgName: string; inventoryId: string }>();
  return <InventoryPage key={`${orgName}/${inventoryId}`} orgName={orgName} inventoryId={inventoryId} />;
}

function InventoryPage({ orgName, inventoryId }: { orgName?: string; inventoryId?: string }) {
  const { canManageAnsible } = usePermissions(orgName);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('hosts');
  const [activeTabInitialized, setActiveTabInitialized] = useState(false);
  const [setupParamHandled, setSetupParamHandled] = useState(false);

  // Client-side pagination for the Hosts / Groups tabs (full lists are loaded up-front).
  const [hostsPage, setHostsPage] = useState(1);
  const [groupsPage, setGroupsPage] = useState(1);

  // Host/group search (filters both the Hosts and Groups tabs at once)
  const [searchQuery, setSearchQuery] = useState('');
  // Track which host cards have their group badges expanded (keyed by host id)
  const [expandedHostGroups, setExpandedHostGroups] = useState<Set<string>>(new Set());
  // Track which group cards have their host badges expanded (keyed by group id)
  const [expandedGroupHosts, setExpandedGroupHosts] = useState<Set<string>>(new Set());

  // Collapsible banner state
  const [infoBannerOpen, setInfoBannerOpen] = useState(true);
  const [errorBannerOpen, setErrorBannerOpen] = useState(true);

  // Edit inventory state
  const [editRepositoryOpen, setEditRepositoryOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', description: '', variables_text: '', source_vars: '', constructed_limit: '', constructed_cache_timeout: 0, input_inventory_ids: [] as string[], identity_binding_id: '' });
  // The values the dialog opened with: a save sends only what differs from them, so a stale tab
  // does not write back what another one replaced.
  const [openedForm, setOpenedForm] = useState(editForm);
  const [variablesError, setVariablesError] = useState<string>();
  // Update on launch in the edit form; null while the inventory offers no such setting.
  const [updateOnLaunch, setUpdateOnLaunch] = useState<InventoryUpdateOnLaunch | null>(null);
  // The settings as they were when the edit form opened: a save sends only what the user changed.
  const [openedUpdateOnLaunch, setOpenedUpdateOnLaunch] = useState<InventoryUpdateOnLaunch | null>(null);
  // The refresh requirement in the edit form and the value it opened with; null while the inventory
  // offers no such setting.
  const [requireRefresh, setRequireRefresh] = useState<{ stored: boolean; value: boolean } | null>(null);
  // The credential in the edit form of a VCS inventory ('' for none) and as it was when the form
  // opened; null while the API has no such setting.
  const [credentialId, setCredentialId] = useState<string | null>(null);
  const [openedCredentialId, setOpenedCredentialId] = useState<string | null>(null);
  // All org inventories, fetched lazily when editing a constructed inventory's inputs.
  const { data: allInventories = [] } = useQuery({
    queryKey: ['allInventoriesForConstructed', orgName],
    queryFn: async () => {
      const res = await fetchAllPages((page, pageSize) => ansibleInventoriesApi.list(orgName!, { page, pageSize }));
      return res.items.map(getAnsibleInventoryFromJsonApi);
    },
    enabled: !!orgName && editDialogOpen,
  });
  
  // Inline description editing state
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [inlineDescription, setInlineDescription] = useState('');
  const [savingDescription, setSavingDescription] = useState(false);
  
  // Delete inventory state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  // Set to the server's 409 dependency message when a plain delete is blocked;
  // switches the delete dialog into the force-delete escalation.
  const [forceDeleteDetail, setForceDeleteDetail] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  
  // Add host state
  const [addHostDialogOpen, setAddHostDialogOpen] = useState(false);
  const [addingHost, setAddingHost] = useState(false);
  const [addHostPortError, setAddHostPortError] = useState<string>();
  const [hostForm, setHostForm] = useState({
    name: '',
    description: '',
    hostname: '',
    port: '',
  });
  const hostNameError = [...(hostForm.name.trim() || hostForm.hostname.trim())].length > 255
    ? 'Name must be at most 255 characters.' : undefined;
  const hostnameError = [...hostForm.hostname].length > 255
    ? 'Hostname / IP must be at most 255 characters.' : undefined;
  const [hostFormGroups, setHostFormGroups] = useState<string[]>([]);

  // Edit host state
  const [editHostDialogOpen, setEditHostDialogOpen] = useState(false);
  const [editingHost, setEditingHost] = useState(false);
  const [editHostPortError, setEditHostPortError] = useState<string>();
  const [hostToEdit, setHostToEdit] = useState<AnsibleInventoryHost | null>(null);
  const [editHostOpened, setEditHostOpened] = useState<HostEditForm>({ name: '', description: '', hostname: '', port: '', enabled: true });
  const [editHostForm, setEditHostForm] = useState<HostEditForm>({
    name: '',
    description: '',
    hostname: '',
    port: '',
    enabled: true,
  });
  const editHostNameError = editHostForm.name !== editHostOpened.name && [...editHostForm.name].length > 255
    ? 'Name must be at most 255 characters.' : undefined;
  const editHostnameError = editHostForm.hostname !== editHostOpened.hostname && [...editHostForm.hostname].length > 255
    ? 'Hostname / IP must be at most 255 characters.' : undefined;
  // The host's groups as the dialog opened with them, and as the person has toggled them.
  const [editHostGroupsOpened, setEditHostGroupsOpened] = useState<string[]>([]);
  const [editHostGroups, setEditHostGroups] = useState<string[]>([]);
  const [editHostGroupsError, setEditHostGroupsError] = useState<string>();

  // Add group state
  const [addGroupDialogOpen, setAddGroupDialogOpen] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupForm, setGroupForm] = useState({
    name: '',
    description: '',
  });

  const groupNameError = [...groupForm.name].length > 255 ? 'Name must be at most 255 characters.' : undefined;

  // Add source state (for dynamic inventories)
  const [addSourceDialogOpen, setAddSourceDialogOpen] = useState(false);
  const [sourceRefusal, setSourceRefusal] = useState<FieldRefusal>();
  const [runCommandOpen, setRunCommandOpen] = useState(false);
  // Prefills the dialog's limit field when launched from a host card ('' = whole inventory).
  const [runCommandLimit, setRunCommandLimit] = useState('');
  
  // Edit source state
  const [editSourceDialogOpen, setEditSourceDialogOpen] = useState(false);
  const [editSourceRefusal, setEditSourceRefusal] = useState<FieldRefusal>();
  const [editingSource, setEditingSource] = useState(false);
  const [sourceToEdit, setSourceToEdit] = useState<AnsibleInventorySource | null>(null);
  // What the source inherits where it sets nothing (#933, D0, D15).
  const { data: sourceEffective } = useQuery({
    queryKey: ['effectiveSettings', 'inventory-source', sourceToEdit?.id],
    queryFn: () => effectiveSettingsApi.get('inventory-source', sourceToEdit!.id),
    enabled: !!sourceToEdit && editSourceDialogOpen,
  });
  // What a VCS inventory's file syncs inherit where it selects no binding (#1113, D1).
  const { data: inventoryEffective } = useQuery({
    queryKey: ['effectiveSettings', 'inventory', inventoryId],
    queryFn: () => effectiveSettingsApi.get('inventory', inventoryId!),
    enabled: !!inventoryId && editDialogOpen,
  });
  const { data: runImages } = useRunImages(orgName || '');
  const { data: bindingOptions } = useIdentityBindingOptions(orgName || '');
  const [editSourceForm, setEditSourceForm] = useState<CreateInventorySourceInput>({
    name: '',
    description: '',
    type: 'aws',
    credential_id: '',
    config: {},
    update_on_launch: true,
    group_by_region: true,
    enabled: true,
  });
  const [editAzureAuthMethod, setEditAzureAuthMethod] = useState<AzureAuthMethod>('credential');
  const [editSourceProjects, setEditSourceProjects] = useState('');
  // Whether the user picked an authentication method in the edit dialog. A source stored without
  // one gets the method the dialog shows for it only then.
  const [editAzureAuthChosen, setEditAzureAuthChosen] = useState(false);

  // Azure auth method state
  const [azureAuthMethod, setAzureAuthMethod] = useState<AzureAuthMethod>('credential');
  const [sourceProjects, setSourceProjects] = useState('');
  
  // Sync state (for VCS inventories)
  const [syncing, setSyncing] = useState(false);
  const [addingSource, setAddingSource] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  const syncRequest = useRef<{ sourceId?: string; unchangedReads: number } | null>(null);
  const mounted = useRef(false);
  useMountEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      syncRequest.current = null;
    };
  });
  
  // File content state (for VCS inventories)
  const [sourceForm, setSourceForm] = useState<CreateInventorySourceInput>({
    name: '',
    description: '',
    type: 'aws',
    credential_id: '',
    config: {},
    update_on_launch: true,
    group_by_region: true,
    enabled: true,
  });

  const [openedSourceForm, setOpenedSourceForm] = useState(editSourceForm);
  const [openedSourceProjects, setOpenedSourceProjects] = useState('');
  const creatingAzureWithCredential = sourceForm.type === 'azure' && azureAuthMethod === 'credential';
  const editingAzureWithCredential = editSourceForm.type === 'azure' && editAzureAuthMethod === 'credential';

  // Fetch inventory details. Polls while a sync/rebuild is in flight so
  // statuses, host counts, and the last-sync bar update without a manual
  // page refresh (syncs can be triggered here, by schedules, or by launches).
  const queryClient = useQueryClient();
  // The organization's OIDC configurations are readable only with the permission to manage VCS
  // settings, so the page asks for them only when the caller's effective permissions grant it; an
  // inventory editor without it is not sent a request the API answers with 403.
  const listAzureOIDCConfigsIfReadable = async (): Promise<{ data: AzureOIDCConfiguration[] }> => {
    const none = { data: [] as AzureOIDCConfiguration[] };
    const permissions = await queryClient.ensureQueryData(effectivePermissionsQuery(orgName!)).catch(() => null);
    if (!permissions?.['org:manage-vcs-settings']) return none;
    return azureOIDCConfigApi.list(orgName!).catch(() => none);
  };
  const inventoryDetailKey = ['inventoryDetail', inventoryId, orgName];
  const { isLoading: loading, data: queryData, refetch, error: loadError, isFetching: loadFetching } = useQuery({
    queryKey: inventoryDetailKey,
    refetchInterval: (query) => {
      if (syncRequest.current) return 4000;
      // A passing failure keeps following the sync; a refused read does not get better by itself.
      if ([401, 403, 404].some(status => hasStatus(query.state.error, status))) return false;
      const data = query.state.data;
      if (!data) return false;
      const syncing = data.inventory.last_sync_status === 'syncing'
        || data.sources.some((src) => src.status === 'syncing');
      return syncing ? 4000 : false;
    },
    queryFn: () => {
      const pending = syncRequest.current;
      return readInventoryDetail(pending).catch((error: unknown) => {
        if (pending && syncRequest.current === pending) {
          if ([401, 403, 404].some(status => hasStatus(error, status))) finishSyncRequest();
          else noteSyncWithoutProgress(pending);
        }
        throw error;
      });
    },
    enabled: !!inventoryId && !!orgName,
  });

  async function readInventoryDetail(pending: typeof syncRequest.current): Promise<InventoryDetailData> {
    const invRes = await ansibleInventoriesApi.get(inventoryId!);
    const inv = getAnsibleInventoryFromJsonApi(invRes.data);

    let sourceSupports: string[] = [];
    // A sync stores its hosts and its status together, so the status is read first: hosts read
    // after a finished status belong to that sync.
    const sourcesRes = await fetchAllPages(
      (page, pageSize) => ansibleInventorySourcesApi.list(inventoryId!, { page, pageSize }),
      (meta) => { sourceSupports = meta?.supports ?? []; },
    );
    const [hostsAll, groupsAll, vcsConnsResult, azureOIDCResult, credsResult] = await Promise.all([
      fetchAllPages((page, pageSize) => ansibleHostsApi.list(inventoryId!, { page, pageSize })),
      fetchAllPages((page, pageSize) => ansibleGroupsApi.list(inventoryId!, { page, pageSize })),
      vcsConnectionsApi.list(orgName ?? '', inv.project_id || 'none').catch(() => [] as VCSConnection[]),
      listAzureOIDCConfigsIfReadable(),
      fetchAllPages((page, pageSize) => ansibleCredentialsApi.list(orgName!, undefined, { page, pageSize })).catch(() => null),
    ]);

    const hostsData = hostsAll.items.map(getAnsibleHostFromJsonApi);
    const groupsData = groupsAll.items.map((groupResource: JsonApiResource) => {
      const group = getAnsibleGroupFromJsonApi(groupResource);
      const hostRelationships = (groupResource.relationships?.hosts as { data?: Array<{ id: string }> | { id: string } })?.data;
      const hostIds = Array.isArray(hostRelationships)
        ? hostRelationships.map((h: { id: string }) => h.id)
        : hostRelationships ? [hostRelationships.id] : [];
      return { ...group, hostIds };
    });
    const sourcesData = sourcesRes.items.map(getAnsibleInventorySourceFromJsonApi);

    const vcsConns = vcsConnsResult;
    const azureOIDCData = azureOIDCResult.data;
    const hasOIDC = azureOIDCData.length > 0;
    const oidcConfig = hasOIDC ? azureOIDCData[0] : null;

    const orgCreds = (credsResult?.items ?? []).map(getAnsibleCredentialFromJsonApi);
    const allCreds = credentialsForProject(orgCreds, inv.project_id || undefined);
    const filteredCreds = allCreds.filter(c => ['aws', 'azure', 'gcp', 'vmware'].includes(c.type));

    if (pending && syncRequest.current === pending) {
      const source = pending.sourceId ? sourcesData.find(row => row.id === pending.sourceId) : undefined;
      const status = pending.sourceId ? source?.status : inv.last_sync_status;
      if (status === 'syncing') pending.unchangedReads = 0;
      // The accepted request marks the target syncing before the follow-up read. Its terminal
      // status can change without advancing the time of the last applied sync.
      else if (status === 'successful' || status === 'failed' || status === 'canceled') {
        finishSyncRequest();
        const name = pending.sourceId ? 'Source sync' : 'Inventory sync';
        const reason = pending.sourceId ? source?.last_sync_error : inv.last_sync_error;
        if (status === 'successful') {
          const count = (pending.sourceId ? source?.hosts_count : inv.last_sync_hosts_discovered) ?? 0;
          if (count > 0) toast.success(`${name} completed. ${count} host${count === 1 ? '' : 's'} discovered.`);
          else toast.warning(`${name} completed without discovering hosts. Check the configuration and authentication.`);
        } else if (status === 'failed') {
          toast.error(`${name} failed: ${reason || 'Unknown error'}`);
        } else if (status === 'canceled') {
          toast.warning(`${name} canceled: ${reason || 'No reason recorded'}`);
        }
      } else {
        noteSyncWithoutProgress(pending);
      }
    }

    return {
      inventory: inv,
      vcsConnections: vcsConns,
      hosts: hostsData,
      groups: groupsData,
      hostsTotal: hostsAll.total,
      groupsTotal: groupsAll.total,
      sources: sourcesData,
      sourceSupports,
      credentials: filteredCreds,
      credentialsFailed: credsResult === null,
      commandCredentials: orgCreds,
      hasAzureOIDC: hasOIDC,
      azureOIDCConfig: oidcConfig,
    };
  }

  // Derive server data from query result
  const credentialsFailed = queryData?.credentialsFailed ?? false;
  const createUsesCloudCredential = sourceForm.type !== 'azure' || creatingAzureWithCredential;
  const editUsesCloudCredential = editSourceForm.type !== 'azure' || editingAzureWithCredential;
  const editNeedsCredentials = editUsesCloudCredential && (
    (editSourceForm.credential_id || '') !== (sourceToEdit?.credential_id || '') ||
    (editingAzureWithCredential && editAzureAuthChosen)
  );
  const inventory = queryData?.inventory ?? null;
  const inputInventories = new Map(
    allInventories.filter((inv) => inv.type !== 'constructed' && inv.id !== inventory?.id)
      .map(({ id, name }) => [id, name]),
  );
  // An existing input can be removed even when it is absent from the caller's inventory list.
  for (const { id, name } of inventory?.input_inventories ?? []) {
    if (!inputInventories.has(id)) inputInventories.set(id, name);
  }
  const repository = currentRepository(inventory);
  const sourcePool = useDefaultExecutionPool(orgName || '', inventory?.project_id ?? null, editSourceDialogOpen && !!inventory);
  const vcsConnections = queryData?.vcsConnections ?? [];
  // Wrap in useMemo so the array identity is stable across renders - these feed the filter/
  // membership useMemos below, which would otherwise recompute every render.
  const hosts = useMemo(() => queryData?.hosts ?? [], [queryData?.hosts]);
  const groups = useMemo(() => queryData?.groups ?? [], [queryData?.groups]);
  const hostsTotal = queryData?.hostsTotal ?? 0;
  const groupsTotal = queryData?.groupsTotal ?? 0;
  const sources = queryData?.sources ?? [];
  // Whether the API has the enabled variable of a source (#1627).
  const hasEnabledVariable = queryData?.sourceSupports.includes('enabled-variable') ?? false;
  // A VCS inventory can have sources beside its file, made through the API.
  const hasSources = queryData?.inventory.type === 'dynamic' || (queryData?.inventory.type === 'vcs' && sources.length > 0);
  // Each source's next scheduled sync, from the inventory_source schedules that name it (the
  // Schedules spec, AC-11). Undefined until it loads, or when the list cannot be read: the row then
  // says nothing rather than a wrong "Not scheduled".
  const sourceIds = sources.map((src) => src.id);
  const { data: nextSyncs } = useQuery({
    queryKey: ['inventorySourceNextSyncs', orgName, sourceIds],
    queryFn: async () => Object.fromEntries(await Promise.all(sourceIds.map(async (id) => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleSchedulesApi.list(orgName!, { page, pageSize }, { inventorySourceId: id }));
      return [id, nextSyncOf(items.map(getAnsibleScheduleFromJsonApi), id) ?? null] as const;
    }))),
    enabled: !!orgName && hasSources && sourceIds.length > 0,
  });
  const credentials = queryData?.credentials ?? [];
  const commandCredentials = queryData?.commandCredentials ?? [];
  const hasAzureOIDC = queryData?.hasAzureOIDC ?? false;
  const azureOIDCConfig = queryData?.azureOIDCConfig ?? null;

  // Lookup of every loaded host by ID - used to resolve group membership across all pages, not
  // just the hosts that happen to be rendered on the current Hosts-tab page.
  const hostById = useMemo(() => new Map(hosts.map(h => [h.id, h])), [hosts]);

  // Map each host id to the groups it belongs to (derived from group->host relationships) so host
  // cards can surface their group membership.
  const hostGroupsMap = useMemo(() => {
    const map = new Map<string, (AnsibleInventoryGroup & { hostIds?: string[] })[]>();
    for (const group of groups) {
      for (const hostId of group.hostIds ?? []) {
        const existing = map.get(hostId);
        if (existing) {
          existing.push(group);
        } else {
          map.set(hostId, [group]);
        }
      }
    }
    return map;
  }, [groups]);

  // Filter hosts (by name/hostname) and groups (by group name or member host name). Filtering runs
  // over the full loaded sets; the pager below windows the filtered result.
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredHosts = useMemo(() => {
    if (!normalizedQuery) return hosts;
    return hosts.filter((host) =>
      host.name.toLowerCase().includes(normalizedQuery) ||
      (host.hostname ?? '').toLowerCase().includes(normalizedQuery)
    );
  }, [hosts, normalizedQuery]);
  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return groups;
    return groups.filter((group) => {
      if (group.name.toLowerCase().includes(normalizedQuery)) return true;
      return (group.hostIds ?? []).some((hostId) =>
        hostById.get(hostId)?.name.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [groups, hostById, normalizedQuery]);

  // Window the rendered host/group cards over the (possibly filtered) lists. Pages are clamped here
  // so a stale page index (e.g. after a delete or a search) never leaves the user staring at an
  // empty grid.
  const HOSTS_PAGE_SIZE = 24;
  const GROUPS_PAGE_SIZE = 24;
  const hostsTotalPages = Math.max(1, Math.ceil(filteredHosts.length / HOSTS_PAGE_SIZE));
  const currentHostsPage = Math.min(hostsPage, hostsTotalPages);
  const paginatedHosts = filteredHosts.slice((currentHostsPage - 1) * HOSTS_PAGE_SIZE, currentHostsPage * HOSTS_PAGE_SIZE);
  const groupsTotalPages = Math.max(1, Math.ceil(filteredGroups.length / GROUPS_PAGE_SIZE));
  const currentGroupsPage = Math.min(groupsPage, groupsTotalPages);
  const paginatedGroups = filteredGroups.slice((currentGroupsPage - 1) * GROUPS_PAGE_SIZE, currentGroupsPage * GROUPS_PAGE_SIZE);

  // Max badges shown before collapsing the rest behind a "+N" overflow badge
  const MAX_GROUP_BADGES = 4; // groups shown per host card
  const MAX_HOST_BADGES = 12; // hosts shown per group card
  const toggleHostGroupsExpanded = (hostId: string) => {
    setExpandedHostGroups((prev) => {
      const next = new Set(prev);
      if (next.has(hostId)) next.delete(hostId);
      else next.add(hostId);
      return next;
    });
  };
  const toggleGroupHostsExpanded = (groupId: string) => {
    setExpandedGroupHosts((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  // Initialize form state and active tab once the query data first loads. Done as a
  // during-render init guarded by a flag (React's blessed pattern) instead of in an
  // effect.
  if (inventory && !activeTabInitialized) {
    setActiveTabInitialized(true);
    const form = editFormFor(inventory);
    setEditForm(form);
    setOpenedForm(form);
    setInlineDescription(inventory.description || '');
    if (searchParams.get('tab') === 'syncs') {
      setActiveTab('syncs'); // a job links to the sync history that explains it
    } else if (inventory.type === 'dynamic') {
      setActiveTab('sources');
    }
    if (hasAzureOIDC) {
      setAzureAuthMethod('oidc');
    }
  }

  // Auto-open the add source dialog if setup=true (coming from create dynamic
  // inventory). The open is a during-render state set (guarded so it fires once);
  // the URL param is cleared in an effect since that's router navigation, not state.
  const shouldAutoOpenSetup =
    !loading && inventory?.type === 'dynamic' && searchParams.get('setup') === 'true' && !setupParamHandled;
  if (shouldAutoOpenSetup) {
    setSetupParamHandled(true);
    setAddSourceDialogOpen(true);
  }
  useEffect(() => {
    if (setupParamHandled && searchParams.get('setup') === 'true') {
      setSearchParams({});
    }
  }, [setupParamHandled, searchParams, setSearchParams]);

  // Reset confirmation name when the delete dialog opens (during-render reset keyed
  // on the previous open state).
  const [prevDeleteDialogOpen, setPrevDeleteDialogOpen] = useState(deleteDialogOpen);
  if (deleteDialogOpen !== prevDeleteDialogOpen) {
    setPrevDeleteDialogOpen(deleteDialogOpen);
    if (deleteDialogOpen) {
      setConfirmName('');
    }
  }

  const handleUpdate = async () => {
    if (!inventory || !editForm.name.trim()) {
      toast.error('Name is required');
      return;
    }
    let variables: Record<string, unknown> | undefined;
    if (editForm.variables_text !== openedForm.variables_text) {
      try {
        variables = parseInventoryVariables(editForm.variables_text);
      } catch (err: unknown) {
        setVariablesError((err as Error).message);
        return;
      }
    }

    setSaving(true);
    try {
      const attributes = (form: typeof editForm) => ({
        name: form.name,
        description: form.description,
        ...(inventory.type === 'constructed' ? {
          source_vars: form.source_vars,
          constructed_limit: form.constructed_limit,
          constructed_cache_timeout: form.constructed_cache_timeout,
          input_inventory_ids: form.input_inventory_ids,
        } : {}),
        ...(inventory.type === 'vcs' ? { identity_binding_id: form.identity_binding_id } : {}),
      });
      const changes = {
        ...changedFields(attributes(openedForm), attributes(editForm)),
        ...(variables ? { variables, expected_variables: parseInventoryVariables(openedForm.variables_text) } : {}),
        ...(updateOnLaunch && updateOnLaunch.update_on_launch !== openedUpdateOnLaunch?.update_on_launch
          ? { update_on_launch: updateOnLaunch.update_on_launch } : {}),
        ...(updateOnLaunch && updateOnLaunch.update_cache_timeout !== openedUpdateOnLaunch?.update_cache_timeout
          ? { update_cache_timeout: updateOnLaunch.update_cache_timeout } : {}),
        ...(requireRefresh && requireRefresh.value !== requireRefresh.stored ? { require_refresh: requireRefresh.value } : {}),
        ...(credentialId !== openedCredentialId ? { credential_id: credentialId || null } : {}),
      };
      if (Object.keys(changes).length === 0) {
        setEditDialogOpen(false);
        return;
      }
      // Input order is precedence, so a reorder is a change too.
      const inputsChanged = 'input_inventory_ids' in changes;
      const saved = await ansibleInventoriesApi.update(inventory.id, changes);
      void queryClient.invalidateQueries({ queryKey: ['inventories', orgName] });
      // A refetch that fails does not throw and leaves the old page data, which the form would open with.
      const {
        name, description, variables: savedVariables, variables_display, source_vars, constructed_limit, constructed_cache_timeout,
        update_on_launch, update_cache_timeout, require_refresh, identity_binding_id, credential_id, credential_name,
      } = getAnsibleInventoryFromJsonApi(saved.data);
      queryClient.setQueryData<InventoryDetailData>(inventoryDetailKey, (data) => data && {
        ...data,
        inventory: {
          ...data.inventory,
          name,
          description,
          ...(variables ? { variables: savedVariables, variables_text: editForm.variables_text, variables_display } : {}),
          ...(update_on_launch !== undefined ? { update_on_launch, update_cache_timeout, require_refresh } : {}),
          ...(credential_id !== undefined ? { identity_binding_id, credential_id, credential_name } : {}),
          ...(inventory.type === 'constructed' ? { source_vars, constructed_limit, constructed_cache_timeout } : {}),
          ...(inputsChanged ? {
            input_inventories: editForm.input_inventory_ids.map((id) => ({
              id,
              name: inputInventories.get(id) ?? id,
            })),
          } : {}),
        },
      });
      await refetch();
      setEditDialogOpen(false);
      toast.success('Inventory updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update inventory:', err);
      if (err instanceof Error && 'code' in err && err.code === 'edit_conflict') {
        // The draft stays, to copy from; the page reads what the other person saved.
        setVariablesError('Someone changed these variables after you opened this form. Copy your changes, close the form and open it again.');
        void refetch();
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'Failed to update inventory';
      toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  // When the inline editor closes, focus goes back to the description button that opened it.
  const restoreDescriptionFocus = useRef(false);
  const handleSaveInlineDescription = async () => {
    if (!inventory) return;

    setSavingDescription(true);
    try {
      await ansibleInventoriesApi.update(inventory.id, {
        description: inlineDescription.trim(),
      });
      void queryClient.invalidateQueries({ queryKey: ['inventories', orgName] });
      await refetch();
      restoreDescriptionFocus.current = true;
      setIsEditingDescription(false);
      toast.success('Description updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update description:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to update description';
      toast.error(errorMessage);
    } finally {
      setSavingDescription(false);
    }
  };

  const handleCancelInlineDescription = () => {
    setInlineDescription(inventory?.description || '');
    restoreDescriptionFocus.current = true;
    setIsEditingDescription(false);
  };

  const handleDelete = async (force = false) => {
    if (!inventory) return;

    if (confirmName !== inventory.name) {
      toast.error('Inventory name does not match');
      return;
    }

    setDeleting(true);
    try {
      await ansibleInventoriesApi.delete(inventory.id, { force });
      void queryClient.invalidateQueries({ queryKey: ['inventories', orgName] });
      queryClient.removeQueries({ queryKey: inventoryDetailKey });
      toast.success(force ? 'Inventory and all dependent resources deleted' : 'Inventory deleted successfully');
      void Promise.resolve(navigate(`/app/${orgName}/ansible/inventories`));
    } catch (err: unknown) {
      console.error('Failed to delete inventory:', err);
      // A 409 means dependent resources block the delete - escalate the dialog
      // to offer force delete instead of just surfacing a toast.
      if (!force && (err as Error & { status?: number }).status === 409) {
        setForceDeleteDetail(err instanceof Error ? err.message : 'The inventory is referenced by other resources.');
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete inventory';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const invalidateInventoryCounts = async () => {
    const counts = { queryKey: ['inventoryCounts', orgName] };
    await queryClient.cancelQueries(counts);
    await queryClient.invalidateQueries(counts);
  };

  const handleAddHost = async () => {
    // Auto-fill name from hostname if left blank
    const effectiveName = hostForm.name.trim() || hostForm.hostname.trim();
    
    if (!inventoryId || !effectiveName) {
      toast.error('Host name or hostname is required');
      return;
    }

    const portError = hostPortError(hostForm.port);
    if (portError) {
      setAddHostPortError(portError);
      return;
    }

    const trimmedPort = hostForm.port.trim();
    setAddingHost(true);
    setAddHostPortError(undefined);
    let created: AnsibleInventoryHost | null = null;
    const joined: string[] = [];
    try {
      const doc = await ansibleHostsApi.create(inventoryId, {
        name: effectiveName,
        description: hostForm.description || undefined,
        hostname: hostForm.hostname || undefined,
        port: trimmedPort === '' ? undefined : Number(trimmedPort),
      });
      created = getAnsibleHostFromJsonApi(doc.data);
      await invalidateInventoryCounts();
      // Membership is not a host attribute: the new host joins each selected group on its own (#346).
      for (const groupId of hostFormGroups) {
        await ansibleHostsApi.addToGroup(created.id, groupId);
        joined.push(groupId);
      }
      await refetch();
      setAddHostDialogOpen(false);
      setHostForm({ name: '', description: '', hostname: '', port: '' });
      setHostFormGroups([]);
      toast.success('Host added successfully');
    } catch (err: unknown) {
      if (created) {
        // The host exists; only some of its groups may have been joined. Close on what is stored
        // so a retry does not create the host twice, and name the group that failed (#346).
        console.error('Failed to add the new host to its groups:', err);
        const left = { add: hostFormGroups.filter((id) => !joined.includes(id)), remove: [] };
        const failure = hostGroupFailure({ change: 'add', groupId: left.add[0] }, failureReason(err), left, groupName);
        const saved = joined.length > 0 ? `was added to ${joined.map(groupName).join(', ')}` : 'was added without a group';
        await refetch();
        setAddHostDialogOpen(false);
        setHostForm({ name: '', description: '', hostname: '', port: '' });
        setHostFormGroups([]);
        toast.warning(`Host ${created.name} ${saved}. ${failure} Edit the host to check its groups and try again.`);
        return;
      }
      console.error('Failed to add host:', err);
      const pointer = (err as { pointer?: string }).pointer;
      const errorMessage = err instanceof Error ? err.message : 'Failed to add host';
      if (pointer === '/data/attributes/port') {
        setAddHostPortError(errorMessage);
      } else {
        toast.error(errorMessage);
      }
    } finally {
      setAddingHost(false);
    }
  };

  const handleDeleteHost = async (hostId: string) => {
    try {
      await ansibleHostsApi.delete(hostId);
      await invalidateInventoryCounts();
      await refetch();
      toast.success('Host deleted');
    } catch (err: unknown) {
      console.error('Failed to delete host:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to delete host');
    }
  };

  const groupName = (groupId: string) => groups.find((g) => g.id === groupId)?.name ?? groupId;
  const failureReason = (err: unknown) => (err instanceof Error && err.message ? err.message : 'the request failed');

  const hostEditForm = (host: AnsibleInventoryHost): HostEditForm => ({
    name: host.name,
    description: host.description || '',
    hostname: host.hostname || '',
    port: host.port != null ? String(host.port) : '',
    enabled: host.enabled !== false,
  });

  // Each open or dismissal of the host editor starts a new session. A save or its recovery acts on
  // the dialog only while its session is current, so a late answer never reopens or closes a dialog
  // the person dismissed or opened for another host (#1165, D5, R-6 F-01).
  const hostEditSession = useRef(0);

  // groupIds is the host's membership as last read; by default the one the group list shows.
  const openHostEditor = (host: AnsibleInventoryHost, groupIds = (hostGroupsMap.get(host.id) ?? []).map((g) => g.id)) => {
    hostEditSession.current += 1;
    const form = hostEditForm(host);
    setHostToEdit(host);
    setEditHostOpened(form);
    setEditHostForm(form);
    setEditHostPortError(undefined);
    setEditHostGroupsOpened(groupIds);
    setEditHostGroups(groupIds);
    setEditHostGroupsError(undefined);
    setEditHostDialogOpen(true);
  };

  const handleEditHost = (host: AnsibleInventoryHost) => {
    openHostEditor(host);
  };

  const closeHostEditor = () => {
    hostEditSession.current += 1;
    setEditHostDialogOpen(false);
    setHostToEdit(null);
  };

  const handleHostEditorOpenChange = (open: boolean) => {
    if (!open) {
      hostEditSession.current += 1;
    }
    setEditHostDialogOpen(open);
  };

  // After a save whose outcome is unknown, reopen the editor from what is stored, so a retry starts
  // from there and never resends a value the save may already have written (#1165, D5). When a
  // membership request is what failed, the groups field then says which one and why, unless the stored
  // membership shows that it was applied after all (#346).
  const recoverHostEditor = async (hostId: string, session: number, failed?: { write: HostGroupWrite; reason: string; changes: HostGroupChanges }) => {
    try {
      const doc = await ansibleHostsApi.get(hostId);
      if (hostEditSession.current === session) {
        const stored = getAnsibleHostFromJsonApi(doc.data);
        const groupIds = getRelationships(doc.data, 'groups').map((g) => g.id);
        openHostEditor(stored, groupIds);
        if (!failed) {
          toast.warning('The save may have been applied. The form now shows what is stored.');
        } else {
          const left = unsavedHostGroups(failed.changes, groupIds);
          if (left[failed.write.change].includes(failed.write.groupId)) {
            setEditHostGroupsError(hostGroupFailure(failed.write, failed.reason, left, groupName));
          } else if (left.add.length > 0 || left.remove.length > 0) {
            setEditHostGroupsError(`Not changed: ${[...left.add, ...left.remove].map(groupName).join(', ')}.`);
          }
          toast.warning('Not every change was confirmed. The form now shows what is stored.');
        }
      }
    } catch (err: unknown) {
      if (hostEditSession.current !== session) {
        await refetch();
        return;
      }
      closeHostEditor();
      if ((err as { status?: number }).status === 404) {
        toast.error('This host no longer exists');
      } else {
        toast.error('The save may have been applied, and the host could not be read back. Check it before editing again.');
      }
    }
    await refetch();
  };

  const handleUpdateHost = async () => {
    if (!hostToEdit) return;

    // Only the fields and groups the person changed are sent (#1165, D5). Membership is not a host
    // attribute: each group joined or left is its own request (#346). Validate port only when this PATCH
    // would send it, so an untouched legacy out-of-range port does not block unrelated edits.
    const changes = changedHostFields(editHostOpened, editHostForm);
    const groupChanges = changedHostGroups(editHostGroupsOpened, editHostGroups);
    const fieldsChanged = Object.keys(changes).length > 0;
    if ('port' in changes) {
      const portError = hostPortError(editHostForm.port);
      if (portError) {
        setEditHostPortError(portError);
        return;
      }
    }
    if (!fieldsChanged && groupChanges.add.length === 0 && groupChanges.remove.length === 0) {
      closeHostEditor();
      return;
    }
    setEditingHost(true);
    setEditHostPortError(undefined);
    const session = hostEditSession.current;
    const current = () => hostEditSession.current === session;
    // Set once a request has been answered: a later failure then leaves part of the save applied.
    let applied = false;
    // The membership request being made, so a failure can name it.
    let write: HostGroupWrite | undefined;
    setEditHostGroupsError(undefined);
    try {
      if (fieldsChanged) {
        await ansibleHostsApi.update(hostToEdit.id, changes);
        applied = true;
      }
      for (const groupId of groupChanges.add) {
        write = { change: 'add', groupId };
        await ansibleHostsApi.addToGroup(hostToEdit.id, groupId);
        applied = true;
      }
      for (const groupId of groupChanges.remove) {
        write = { change: 'remove', groupId };
        await ansibleHostsApi.removeFromGroup(hostToEdit.id, groupId);
        applied = true;
      }
      await refetch();
      if (current()) {
        closeHostEditor();
      }
      toast.success('Host updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update host:', err);
      const status = (err as { status?: number }).status;
      const pointer = (err as { pointer?: string }).pointer;
      // No response, a timeout or a 5xx answer leaves the outcome unknown: the write may have
      // committed, so the editor reads the host back rather than keep a draft a resend would
      // apply over a later edit (#1165, D5, R-5 F-03). So does a refusal after an earlier request
      // of the same save went through.
      if (status === undefined || status >= 500 || applied) {
        await recoverHostEditor(hostToEdit.id, session, write && { write, reason: failureReason(err), changes: groupChanges });
      } else {
        if (current() && write) {
          setEditHostGroupsError(hostGroupFailure(write, failureReason(err), groupChanges, groupName));
        } else if (current()) {
          const message = err instanceof Error ? err.message : 'Failed to update host';
          if (pointer === '/data/attributes/port') {
            setEditHostPortError(message);
          } else {
            toast.error(message);
          }
        }
        await refetch();
      }
    } finally {
      setEditingHost(false);
    }
  };

  // The host whose enabled switch waits for a confirmation. It stays set while the dialog closes, so
  // that its text does not change under the closing animation.
  const [hostToSwitch, setHostToSwitch] = useState<AnsibleInventoryHost | null>(null);
  const [switchDialogOpen, setSwitchDialogOpen] = useState(false);
  const [switchingHost, setSwitchingHost] = useState(false);
  const [switchError, setSwitchError] = useState<string>();
  const hostSwitchId = (host: AnsibleInventoryHost) => `host-enabled-${host.id}`;
  const decidingSourceOf = (host: AnsibleInventoryHost | null) =>
    host?.enabled_by_source_id ? sources.find((src) => src.id === host.enabled_by_source_id) : undefined;

  const switchDescription = (host: AnsibleInventoryHost | null) => {
    const source = decidingSourceOf(host);
    if (source?.enabled_var) {
      return `Source ${source.name} sets this by ${source.enabled_var}. Your change holds until a sync of the source decides this host again.`;
    }
    return host?.enabled ? 'Jobs leave out a disabled host. It stays in the inventory and its groups.' : 'Jobs on this inventory include the host again.';
  };

  const handleConfirmSwitch = async () => {
    if (!hostToSwitch) return;
    setSwitchingHost(true);
    setSwitchError(undefined);
    try {
      await toggleHostEnabled(hostToSwitch);
      setSwitchDialogOpen(false);
    } catch (err: unknown) {
      console.error('Failed to toggle host enabled state:', err);
      setSwitchError(err instanceof Error ? err.message : 'Failed to update host');
    } finally {
      setSwitchingHost(false);
    }
  };

  const toggleHostEnabled = async (host: AnsibleInventoryHost) => {
    // Toggle the enabled state: if enabled (or undefined which means enabled), disable it; otherwise enable it
    const newEnabledState = host.enabled !== false ? false : true;
    await ansibleHostsApi.update(host.id, {
      enabled: newEnabledState,
    });
    await refetch();
    toast.success(`Host ${newEnabledState ? 'enabled' : 'disabled'}`);
  };

  const handleToggleHostEnabled = async (host: AnsibleInventoryHost) => {
    try {
      await toggleHostEnabled(host);
    } catch (err: unknown) {
      console.error('Failed to toggle host enabled state:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update host');
    }
  };

  const handleAddGroup = async () => {
    if (!inventoryId || !groupForm.name.trim()) {
      toast.error('Group name is required');
      return;
    }

    setAddingGroup(true);
    try {
      await ansibleGroupsApi.create(inventoryId, {
        name: groupForm.name,
        description: groupForm.description || undefined,
      });
      await invalidateInventoryCounts();
      await refetch();
      setAddGroupDialogOpen(false);
      setGroupForm({ name: '', description: '' });
      toast.success('Group added successfully');
    } catch (err: unknown) {
      console.error('Failed to add group:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to add group';
      toast.error(errorMessage);
    } finally {
      setAddingGroup(false);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    try {
      await ansibleGroupsApi.delete(groupId);
      await invalidateInventoryCounts();
      await refetch();
      toast.success('Group deleted');
    } catch (err: unknown) {
      console.error('Failed to delete group:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to delete group');
    }
  };

  // Inventory Source handlers
  // Persist the selected Azure auth method into the source config and attach a credential only for
  // the `credential` mode. clearValue is '' on update (signals the backend to clear) or undefined on
  // create. No-op for non-Azure sources.
  const withAzureAuth = (
    form: CreateInventorySourceInput,
    method: AzureAuthMethod,
    clearValue: '' | undefined,
  ): CreateInventorySourceInput => {
    if (form.type !== 'azure') return form;
    const config: Record<string, unknown> = { ...(form.config || {}) };
    config.auth_method = method;
    if (method !== 'managed_identity') delete config.managed_identity_client_id;
    return {
      ...form,
      config,
      credential_id: method === 'credential' ? (form.credential_id || clearValue) : clearValue,
    };
  };

  const handleAddSource = async () => {
    if (!inventoryId || !sourceForm.name.trim()) {
      toast.error('Source name is required');
      return;
    }
    if (creatingAzureWithCredential && !sourceForm.credential_id) {
      toast.error('Choose an Azure credential');
      return;
    }

    const refusal = enabledRuleTooLong(sourceForm);
    setSourceRefusal(refusal);
    if (refusal) {
      focusRefusedRule(refusal);
      return;
    }

    setAddingSource(true);
    try {
      const input = withGCPProjects(withAzureAuth(sourceForm, azureAuthMethod, undefined), sourceProjects);
      await ansibleInventorySourcesApi.create(inventoryId, input);
      await refetch();
      setAddSourceDialogOpen(false);
      setSourceProjects('');
      setSourceForm({
        name: '',
        description: '',
        type: 'aws',
        credential_id: '',
        config: {},
        update_on_launch: true,
        group_by_region: true,
        enabled: true,
      });
      toast.success('Inventory source added successfully');
    } catch (err: unknown) {
      console.error('Failed to add inventory source:', err);
      const refused = enabledRuleRefusal(err);
      if (refused) {
        setSourceRefusal(refused);
        focusRefusedRule(refused);
      } else toast.error(err instanceof Error ? err.message : 'Failed to add inventory source');
    } finally {
      setAddingSource(false);
    }
  };

  function finishSyncRequest() {
    syncRequest.current = null;
    setSyncing(false);
    setSyncingSourceId(null);
  }

  function noteSyncWithoutProgress(pending: NonNullable<typeof syncRequest.current>) {
    pending.unchangedReads++;
    if (pending.unchangedReads >= 15) {
      finishSyncRequest();
      toast.warning('Sync is taking longer than expected');
    }
  }

  const handleSync = async (sourceId?: string) => {
    if (!inventoryId || !inventory) return;
    if (sourceId) setSyncingSourceId(sourceId);
    else setSyncing(true);

    try {
      if (sourceId) await ansibleInventorySourcesApi.sync(sourceId);
      else await ansibleInventoriesApi.sync(inventoryId);
      if (!mounted.current) return;
      syncRequest.current = {
        sourceId,
        unchangedReads: 0,
      };
      toast.success(sourceId ? 'Sync started' : 'Inventory sync started');
      await refetch();
    } catch (error) {
      if (!mounted.current) return;
      finishSyncRequest();
      toast.error(error instanceof Error ? error.message : 'Could not start sync');
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    try {
      await ansibleInventorySourcesApi.delete(sourceId);
      await refetch();
      toast.success('Inventory source deleted');
    } catch (err: unknown) {
      console.error('Failed to delete inventory source:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to delete inventory source');
    }
  };

  const handleOpenEditSource = (source: AnsibleInventorySource) => {
    setSourceToEdit(source);
    const projects = source.config?.projects;
    const projectText = Array.isArray(projects) ? projects.filter((project) => typeof project === 'string').join('\n') : '';
    setEditSourceProjects(projectText);
    setOpenedSourceProjects(projectText);
    const opened: CreateInventorySourceInput = {
      name: source.name,
      description: source.description || '',
      type: source.type,
      credential_id: source.credential_id || '',
      config: source.config || {},
      update_on_launch: source.update_on_launch,
      update_cache_timeout: source.update_cache_timeout,
      sync_timeout: source.sync_timeout,
      run_image_id: source.run_image_id ?? '',
      identity_binding_id: source.identity_binding_id ?? '',
      overwrite: source.overwrite,
      overwrite_vars: source.overwrite_vars,
      verbosity: source.verbosity,
      group_by_instance_id: source.group_by_instance_id,
      group_by_region: source.group_by_region,
      group_by_availability_zone: source.group_by_availability_zone,
      group_by_tag: source.group_by_tag || '',
      hostname_var: source.hostname_var || 'public_ip',
      instance_filters: source.instance_filters || '',
      enabled_var: source.enabled_var,
      enabled_value: source.enabled_value,
      enabled: source.enabled,
    };
    setOpenedSourceForm(opened);
    setEditSourceForm(opened);
    // Auth method is persisted in the config; fall back to inferring from credential presence for
    // sources created before auth_method existed.
    const storedMethod = (source.config?.auth_method as AzureAuthMethod | undefined);
    setEditAzureAuthChosen(false);
    if (source.type === 'azure') {
      if (storedMethod) {
        setEditAzureAuthMethod(storedMethod);
      } else {
        setEditAzureAuthMethod(source.credential_id ? 'credential' : (hasAzureOIDC ? 'oidc' : 'credential'));
      }
    }
    setEditSourceRefusal(undefined);
    setEditSourceDialogOpen(true);
  };

  const handleUpdateSource = async () => {
    if (!sourceToEdit || !editSourceForm.name.trim()) {
      toast.error('Source name is required');
      return;
    }

    // Sources without a stored method keep their automatic auth unless the user picks a method.
    const keepsNoMethod = editSourceForm.type === 'azure' && !sourceToEdit.config?.auth_method && !editAzureAuthChosen;
    if (editingAzureWithCredential && !keepsNoMethod && !editSourceForm.credential_id) {
      toast.error('Choose an Azure credential');
      return;
    }

    const refusal = enabledRuleTooLong(editSourceForm);
    setEditSourceRefusal(refusal);
    if (refusal) {
      focusRefusedRule(refusal, 'edit-');
      return;
    }

    setEditingSource(true);
    try {
      // Persist auth_method into config and clear the credential for keyless modes ('' = clear).
      const updateData = keepsNoMethod
        ? editSourceForm
        : withAzureAuth(editSourceForm, editAzureAuthMethod, '');
      // Only a changed timeout is sent: one stored above a maximum that was lowered since would be
      // refused, and with it whatever else is saved.
      const { config, ...attributes } = editSourceProjects === openedSourceProjects
        ? updateData
        : withGCPProjects(updateData, editSourceProjects);
      const baseline = openedSourceForm;
      const changes = changedFields<CreateInventorySourceInput>(baseline, attributes);
      if (JSON.stringify(config) !== JSON.stringify(baseline.config)) changes.config = config;
      if (Object.keys(changes).length > 0) await ansibleInventorySourcesApi.update(sourceToEdit.id, changes);
      await refetch();
      setEditSourceDialogOpen(false);
      setSourceToEdit(null);
      toast.success('Inventory source updated');
    } catch (err: unknown) {
      console.error('Failed to update inventory source:', err);
      const refused = enabledRuleRefusal(err);
      if (refused) {
        setEditSourceRefusal(refused);
        focusRefusedRule(refused, 'edit-');
      } else toast.error(err instanceof Error ? err.message : 'Failed to update inventory source');
    } finally {
      setEditingSource(false);
    }
  };

  /** Map source type to cloud provider icon */
  const sourceTypeIconMap: Record<string, { icon: string; bg: string }> = {
    azure: { icon: '/icons/azurerm.svg?v=2', bg: 'bg-blue-500/10' },
    aws: { icon: '/icons/aws.svg', bg: 'bg-orange-500/10' },
    gcp: { icon: '/icons/google.svg', bg: 'bg-red-500/10' },
  };

  const getSourceTypeIcon = (type: InventorySourceType) => {
    const mapping = sourceTypeIconMap[type];
    if (mapping) {
      return <img src={mapping.icon} alt="" className="h-5 w-5" />;
    }
    switch (type) {
      case 'vmware':
        return <Server className="h-5 w-5 text-green-500" />;
      default:
        return <Cloud className="h-5 w-5" />;
    }
  };

  const getSourceIconBg = (type: InventorySourceType) => {
    return sourceTypeIconMap[type]?.bg || 'bg-primary/10';
  };

  // The Sources tab goes away with a VCS inventory's last source.
  const shownTab = activeTab === 'sources' && !hasSources ? 'hosts' : activeTab;
  const { data: fileContent = null, isLoading: fileContentLoading, error: fileContentError, refetch: refetchFile } = useQuery({
    queryKey: ['inventory-file', inventoryId, inventory?.vcs_connection_id, inventory?.vcs_repository_id,
      repository, inventory?.vcs_branch, inventory?.inventory_path, inventory?.last_sync_at],
    enabled: shownTab === 'content' && !!inventory?.vcs_connection_id && !!repository && !!inventory.inventory_path,
    queryFn: async () => {
      const [owner, repo] = repository.split('/');
      if (!owner || !repo) throw new Error('Invalid repository format');
      const file = await vcsConnectionsApi.getFileContent(
        inventory!.vcs_connection_id!, owner, repo, inventory!.inventory_path!, inventory!.vcs_branch, inventory!.vcs_repository_id,
      );
      return file.content;
    },
  });

  // Resolve the VCS connection for this inventory (needed for provider-aware URLs)
  const inventoryVcsConn = vcsConnections.find(c => c.id === inventory?.vcs_connection_id);
  const vcsProvider = inventoryVcsConn?.provider ?? inventory?.vcs_provider ?? '';
  const vcsAccount = inventoryVcsConn?.account_name ?? inventory?.vcs_account_name;
  const fileUrl = inventory?.inventory_path && getVcsFileUrl(
    vcsProvider, linkedRepository(inventory), inventory.vcs_branch || 'main', inventory.inventory_path, vcsAccount,
  );

  // Detect if this VCS inventory is a dynamic inventory plugin
  const dynamicPlugin: DynamicInventoryPlugin | null = inventory?.type === 'vcs'
    ? detectDynamicInventoryPlugin(inventory.inventory_path, fileContent)
    : null;
  // A sync with a credential uses no other identity.
  const showsAzureOIDC = hasAzureOIDC && dynamicPlugin?.provider === 'azure' && !inventory?.credential_id;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!inventory && loadError && (loadError as { status?: number }).status !== 404) {
    return <ReadError message="Could not load the inventory" retry={() => { void refetch(); }} fetching={loadFetching} />;
  }

  if (!inventory) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Inventory not found</h2>
          <Button variant="outline" onClick={() => { void navigate(`/app/${orgName}/ansible/inventories`); }}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Inventories
          </Button>
        </div>
      </div>
    );
  }

  // Stderr warnings from the latest successful sync(s) - surfaced as a small
  // icon next to the sync status in the tab bar, details in the Syncs tab.
  const hasSyncWarnings =
    ((inventory.type === 'vcs' || inventory.type === 'constructed') && inventory.last_sync_status === 'successful' && !!inventory.last_sync_log) ||
    (inventory.type === 'dynamic' && sources.some(s => s.status === 'successful' && !!s.last_sync_log));

  // A VCS inventory's groups come from its file and a constructed inventory's from its build,
  // which replaces them all on every run, so neither offers adding a group by hand, and the API
  // refuses it on both. Deleting one stays open on a constructed inventory.
  const canAddGroups = inventory.type !== 'vcs' && inventory.type !== 'constructed';

  return (
    <Page>
      {loadError && (
        <ReadError message="Could not refresh inventory" retry={() => { void refetch(); }} fetching={loadFetching} />
      )}
      <PageHeader
        backTo={{ to: `/app/${orgName}/ansible/inventories`, label: 'Back to inventories' }}
        title={inventory.name}
        subtitle={
          isEditingDescription ? (
            <div className="flex items-center gap-2 mt-1">
              <Input
                value={inlineDescription}
                onChange={(e) => setInlineDescription(e.target.value)}
                placeholder="Add description"
                className="max-w-md"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void handleSaveInlineDescription();
                  } else if (e.key === 'Escape') {
                    handleCancelInlineDescription();
                  }
                }}
                autoFocus
              />
              <Button
                size="icon"
                variant="ghost"
                aria-label="Save description"
                onClick={() => { void handleSaveInlineDescription(); }}
                disabled={savingDescription}
              >
                {savingDescription ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Cancel editing description"
                onClick={handleCancelInlineDescription}
                disabled={savingDescription}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <button
              type="button"
              ref={(el) => {
                if (el && restoreDescriptionFocus.current) {
                  restoreDescriptionFocus.current = false;
                  el.focus();
                }
              }}
              aria-label={inventory.description ? `Edit description: ${inventory.description}` : 'Add description'}
              className="touch-target block text-left text-muted-foreground cursor-pointer hover:text-foreground transition-colors rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setInlineDescription(inventory.description || '');
                setIsEditingDescription(true);
              }}
            >
              {inventory.description || 'add description'}
            </button>
          )
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => { setRunCommandLimit(''); setRunCommandOpen(true); }}>
              <Terminal className="h-4 w-4 mr-2" />
              Run Command
            </Button>
            {/* Keyed on the limit so a per-host launch remounts with a fresh prefill. */}
            <RunCommandDialog
              key={runCommandLimit}
              open={runCommandOpen}
              onOpenChange={setRunCommandOpen}
              inventoryId={inventoryId!}
              orgName={orgName || ''}
              projectId={inventory.project_id || undefined}
              credentials={commandCredentials}
              initialLimit={runCommandLimit}
            />
            {inventory.type === 'vcs' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => { void handleSync(); }}
                disabled={syncing || !inventory.vcs_connection_id}
              >
                {syncing ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <RefreshCw className="h-4 w-4 mr-2" />
                )}
                Sync from VCS
              </Button>
            )}
            {inventory.type === 'constructed' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => { void handleSync(); }}
                disabled={syncing}
              >
                {syncing ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <RefreshCw className="h-4 w-4 mr-2" />
                )}
                Rebuild
              </Button>
            )}
            {inventory.type === 'vcs' && inventory.vcs_status === 'connected' && (
              <Button variant="outline" onClick={() => { setEditRepositoryOpen(true); }}>Change repository</Button>
            )}
            <Dialog open={editDialogOpen} onOpenChange={(open) => {
                if (open && inventory) {
                  const form = editFormFor(inventory);
                  setEditForm(form);
                  setOpenedForm(form);
                  setVariablesError(undefined);
                  const settings = inventory.type === 'vcs' && inventory.update_on_launch !== undefined
                    ? { update_on_launch: inventory.update_on_launch, update_cache_timeout: inventory.update_cache_timeout ?? 0 }
                    : null;
                  setOpenedUpdateOnLaunch(settings);
                  setUpdateOnLaunch(settings);
                  setRequireRefresh(inventory.require_refresh !== undefined
                    ? { stored: inventory.require_refresh, value: inventory.require_refresh }
                    : null);
                  const credential = inventory.type === 'vcs' && inventory.credential_id !== undefined ? inventory.credential_id ?? '' : null;
                  setOpenedCredentialId(credential);
                  setCredentialId(credential);
                }
                setEditDialogOpen(open);
              }}>
              <DialogTrigger asChild>
                <Button variant="outline">
                  <Edit className="h-4 w-4 mr-2" />
                  Edit
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Edit Inventory</DialogTitle>
                  <DialogDescription>
                    Update the settings of this inventory.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="edit-name">Name</Label>
                    <Input
                      id="edit-name"
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-description">Description</Label>
                    <Textarea
                      id="edit-description"
                      value={editForm.description}
                      onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                    />
                  </div>
                  <Field
                    label="Variables (JSON)"
                    hint={roundsNumbersOf(inventory.variables)
                      ? 'These variables contain numbers that this browser would change. Use a browser that preserves exact numbers to edit them.'
                      : 'Set on every host. The same variable from a sync, a group or a host wins.'}
                    hintSize="sm"
                    error={variablesError}
                  >
                    <CodeField
                      id="edit-variables"
                      mono="sm"
                      className="min-h-32"
                      placeholder={'{"ntp_server": "10.0.0.1"}'}
                      value={editForm.variables_text}
                      disabled={roundsNumbersOf(inventory.variables)}
                      onChange={(e) => {
                        setVariablesError(undefined);
                        setEditForm({ ...editForm, variables_text: e.target.value });
                      }}
                    />
                  </Field>
                  {inventory.type === 'constructed' && (
                    <>
                      <div className="space-y-2">
                        <Label id="inventory-edit-inputs-label">Input inventories (in order)</Label>
                        <div role="group" aria-labelledby="inventory-edit-inputs-label" className="max-h-40 overflow-y-auto rounded-md border divide-y">
                          {Array.from(inputInventories, ([id, name]) => {
                            const idx = editForm.input_inventory_ids.indexOf(id);
                            return (
                              <label key={id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                                <Checkbox classicLook="native"
                                  checked={idx >= 0}
                                  onCheckedChange={(v) => {
                                    setEditForm({
                                      ...editForm,
                                      input_inventory_ids: v === true
                                        ? [...editForm.input_inventory_ids, id]
                                        : editForm.input_inventory_ids.filter((inputId) => inputId !== id),
                                    });
                                  }}
                                />
                                <span className="flex-1 truncate">{name}</span>
                                {idx >= 0 && <Badge variant="secondary">#{idx + 1}</Badge>}
                              </label>
                            );
                          })}
                        </div>
                        <FieldHint size="sm">
                          Anyone who can edit one input can affect the hosts of all of them. Changes apply on the next rebuild.
                        </FieldHint>
                      </div>
                      <Field label="Constructed rules (YAML)" hint="compose / groups / keyed_groups for ansible.builtin.constructed. Takes effect on the next rebuild." hintSize="sm">
                        <CodeField
                          id="edit-source-vars"
                          mono="sm"
                          className="min-h-32"
                          value={editForm.source_vars}
                          onChange={(e) => setEditForm({ ...editForm, source_vars: e.target.value })}
                        />
                      </Field>
                      <div className="space-y-2">
                        <Label htmlFor="edit-constructed-limit">Limit</Label>
                        <Input
                          id="edit-constructed-limit"
                          value={editForm.constructed_limit}
                          onChange={(e) => setEditForm({ ...editForm, constructed_limit: e.target.value })}
                        />
                      </div>
                      <ConstructedCacheTimeoutField
                        id="edit-constructed-cache-timeout"
                        value={editForm.constructed_cache_timeout}
                        onChange={(seconds) => { setEditForm({ ...editForm, constructed_cache_timeout: seconds }); }}
                      />
                    </>
                  )}
                  {updateOnLaunch && <InventoryUpdateOnLaunchFields value={updateOnLaunch} onChange={setUpdateOnLaunch} />}
                  {requireRefresh && (
                    <div className="space-y-1 rounded-xl border border-gray-200 dark:border-white/10 p-4">
                      <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="edit-inventory-require-refresh">Require a successful refresh for jobs</Label>
                        <Switch
                          id="edit-inventory-require-refresh"
                          aria-describedby="edit-inventory-require-refresh-hint"
                          checked={requireRefresh.value}
                          onCheckedChange={(value) => { setRequireRefresh({ ...requireRefresh, value }); }}
                        />
                      </div>
                      <FieldHint id="edit-inventory-require-refresh-hint" size="sm">
                        A job fails instead of running on stored hosts when a refresh before it fails, is canceled or does not finish.
                      </FieldHint>
                    </div>
                  )}
                  {inventory.type === 'vcs' && (
                    /* Placement (#1113, D1): the identity this inventory's file syncs run with. */
                    <div className="space-y-4 rounded-xl border border-gray-200 dark:border-white/10 p-4">
                      <div>
                        <h4 className="text-sm font-semibold">Placement</h4>
                        <p className="text-xs text-muted-foreground">
                          The identity this inventory&apos;s file syncs run with. A binding of an agent pool runs them on that pool, which must reach the repository. Leave it to inherit.
                        </p>
                      </div>
                      {inventoryVcsConn?.provider === 'git' ? (
                        <FieldHint size="sm">
                          A Generic Git connection can&apos;t approve a repository for a credential. Use an identity binding or connect through the GitHub or Azure DevOps integration.
                        </FieldHint>
                      ) : credentialId !== null && (
                        <InventoryCredentialField
                          orgName={orgName || ''}
                          inventory={inventory}
                          value={credentialId}
                          onChange={(id) => {
                            setCredentialId(id);
                            if (id) setEditForm({ ...editForm, identity_binding_id: '' });
                          }}
                          hasBinding={!!editForm.identity_binding_id}
                        />
                      )}
                      <IdentityBindingSelect
                        id="edit-inventory-identity-binding"
                        orgName={orgName || ''}
                        inventoryId={inventory.id}
                        value={editForm.identity_binding_id}
                        onChange={v => setEditForm({ ...editForm, identity_binding_id: v })}
                        disabled={!!credentialId}
                        hint={credentialId ? <FieldHint size="sm">{CREDENTIAL_OR_BINDING}</FieldHint> : !editForm.identity_binding_id && (
                          <InheritedBindingHint
                            orgName={orgName || ''}
                            inventoryId={inventory.id}
                            setting={inventoryEffective?.identity_binding_id}
                            ownLevel="inventory"
                            testId="inventory-identity-binding-inherited"
                          />
                        )}
                      />
                    </div>
                  )}
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
                    Cancel
                  </Button>
                  <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdate(); }} disabled={saving}>
                    {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Save Changes
                  </GradientButton>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Dialog open={deleteDialogOpen} onOpenChange={(open) => { setDeleteDialogOpen(open); if (!open) setForceDeleteDetail(null); }}>
              <DialogTrigger asChild>
                <Button variant="outline" className={dangerOutline}>
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{forceDeleteDetail ? 'Inventory Is Still in Use' : 'Delete Inventory'}</DialogTitle>
                  <DialogDescription>
                    {forceDeleteDetail ?? (
                      <>
                        Are you sure you want to delete this inventory? This will also delete all hosts and groups. This action cannot be undone.
                        <br /><br />
                        To confirm, please type <strong>{inventory.name}</strong> below:
                      </>
                    )}
                  </DialogDescription>
                </DialogHeader>
                {forceDeleteDetail && canManageAnsible && (
                  <div className="rounded-md border border-red-500/20 bg-red-500/5 p-3 text-sm text-muted-foreground">
                    Force delete removes the inventory <span className="font-medium text-foreground">and everything built on it</span>:
                    its job templates (with their jobs, schedules, and notification attachments),
                    jobs run against it, its sources and sync history, and any workflow steps that
                    run those templates. Constructed inventories using it as an input lose that
                    input. This cannot be undone.
                  </div>
                )}
                {!forceDeleteDetail && (
                  <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                      <Label htmlFor="confirm-name">Inventory Name</Label>
                      <Input
                        id="confirm-name"
                        value={confirmName}
                        onChange={(e) => setConfirmName(e.target.value)}
                        placeholder={inventory.name}
                        disabled={deleting}
                        mono
                      />
                    </div>
                  </div>
                )}
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDeleteDialogOpen(false);
                      setConfirmName('');
                      setForceDeleteDetail(null);
                    }}
                    disabled={deleting}
                  >
                    Cancel
                  </Button>
                  {forceDeleteDetail && canManageAnsible && (
                    <Button
                      variant="destructive"
                      onClick={() => { void handleDelete(true); }}
                      disabled={deleting}
                    >
                      {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Force Delete Everything
                    </Button>
                  )}
                  {!forceDeleteDetail && (
                    <Button
                      variant="destructive"
                      onClick={() => { void handleDelete(); }}
                      disabled={deleting || confirmName !== inventory.name}
                    >
                      {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Delete Inventory
                    </Button>
                  )}
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        }
      />
      <RepositoryStatusNotice status={inventory.vcs_status} account={inventory.vcs_account_name}
        organization={orgName ?? ''} onChooseRepository={() => { setEditRepositoryOpen(true); }} />
      {editRepositoryOpen && orgName && (
        <EditRepositoryDialog organization={orgName} projectFilter={inventory.project_id || 'none'} connectionId={inventory.vcs_connection_id}
          repository={inventory.vcs_repository} currentRepository={inventory.vcs_repository_current} branch={inventory.vcs_branch}
          inventoryPath={inventory.inventory_path ?? ''} onClose={() => { setEditRepositoryOpen(false); }}
          onSave={async source => {
            await ansibleInventoriesApi.update(inventory.id, source);
            void queryClient.invalidateQueries({ queryKey: ['inventory-file', inventoryId] });
            await queryClient.invalidateQueries({ queryKey: inventoryDetailKey });
            toast.success('Repository updated');
          }} />
      )}


      {/* Unified bar: view selector (tabs carry the counts) + Type / Last Sync info + the
          contextual Add action - folds the old stat-card grid and the separate tab row into one. */}
      <Tabs value={shownTab} onValueChange={setActiveTab} className="space-y-4">
        <SectionSelectorBar
          phoneGrid
          info={
            <>
              <div className="flex items-center gap-1.5 text-sm">
                <span className="text-muted-foreground">Type</span>
                {dynamicPlugin ? (
                  <Badge variant="outline" className={`${dynamicPlugin.textClass} ${dynamicPlugin.darkTextClass} border-current/30`}>
                    <img src={dynamicPlugin.iconPath} alt="" className="h-3 w-3 mr-1" />
                    {dynamicPlugin.label}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="uppercase">
                    {inventory.type === 'vcs' ? 'VCS' : inventory.type}
                  </Badge>
                )}
              </div>

              {inventory.require_refresh && (
                <div className="flex items-center gap-1.5 text-sm">
                  <span className="text-muted-foreground">Jobs</span>
                  <Badge variant="outline" title="A job fails when a refresh before it does not succeed">Refresh required</Badge>
                </div>
              )}

              {inventory.type === 'constructed' && (inventory.input_inventories?.length ?? 0) > 0 && (
                <div className="flex items-center gap-1.5 text-sm min-w-0">
                  <span className="text-muted-foreground">Inputs</span>
                  <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                    {inventory.input_inventories!.map((input) => (
                      <Badge key={input.id} variant="secondary" className="shrink-0">{input.name}</Badge>
                    ))}
                  </div>
                </div>
              )}

              {(inventory.type === 'vcs' || inventory.type === 'constructed') && inventory.last_sync_at && (
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground min-w-0">
                  {/* `syncing` (local, set on click) shows the spinner immediately -
                      the 2s status poll alone misses syncs that finish faster. */}
                  {syncing || inventory.last_sync_status === 'syncing' ? (
                    <Loader2 className="h-4 w-4 text-blue-500 animate-spin shrink-0" />
                  ) : inventory.last_sync_status === 'successful' ? (
                    hasSyncWarnings ? (
                      <button
                        type="button"
                        title="Sync completed with warnings - view in the Syncs tab"
                        aria-label="Sync completed with warnings - view in the Syncs tab"
                        className="cursor-pointer shrink-0"
                        onClick={() => { setActiveTab('syncs'); }}
                      >
                        <AlertCircle className="h-4 w-4 text-amber-500" />
                      </button>
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
                    )
                  ) : inventory.last_sync_status === 'failed' ? (
                    <XCircle className="h-4 w-4 text-red-500 shrink-0" />
                  ) : inventory.last_sync_status === 'canceled' ? (
                    <span title={`Sync canceled: ${inventory.last_sync_error || 'no reason recorded'}`} className="inline-flex shrink-0">
                      <Ban className="h-4 w-4 text-amber-500" aria-label={`Sync canceled: ${inventory.last_sync_error || 'no reason recorded'}`} />
                    </span>
                  ) : (
                    <RefreshCw className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                  <span className="truncate">
                    {inventory.last_sync_hosts_discovered !== undefined && inventory.last_sync_hosts_discovered !== null
                      ? `${inventory.last_sync_hosts_discovered} host${inventory.last_sync_hosts_discovered === 1 ? '' : 's'} discovered`
                      : inventory.last_sync_status}
                    {' · '}
                    {new Date(inventory.last_sync_at).toLocaleString()}
                  </span>
                </div>
              )}

              {inventory.type === 'dynamic' && hasSyncWarnings && (
                <button
                  type="button"
                  title="Last sync completed with warnings - view in the Syncs tab"
                  aria-label="Last sync completed with warnings - view in the Syncs tab"
                  className="cursor-pointer shrink-0"
                  onClick={() => { setActiveTab('syncs'); }}
                >
                  <AlertCircle className="h-4 w-4 text-amber-500" />
                </button>
              )}
            </>
          }
          actions={
            <>
                {activeTab === 'hosts' && inventory.type === 'static' && (
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" size="sm" onClick={() => setAddHostDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Host
                  </GradientButton>
                )}
                {activeTab === 'groups' && canAddGroups && (
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" size="sm" onClick={() => setAddGroupDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Group
                  </GradientButton>
                )}
                {shownTab === 'sources' && (
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" size="sm" onClick={() => setAddSourceDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Source
                  </GradientButton>
                )}
            </>
          }
        >
          <SectionSelectorTrigger
            value="hosts"
            icon={<Server className="h-4 w-4 text-blue-500" />}
            count={normalizedQuery ? filteredHosts.length : hostsTotal}
            countSuffix={normalizedQuery ? `/${hostsTotal}` : undefined}
          >
            Hosts
          </SectionSelectorTrigger>
          <SectionSelectorTrigger
            value="groups"
            icon={<FolderTree className="h-4 w-4 text-green-500" />}
            count={normalizedQuery ? filteredGroups.length : groupsTotal}
            countSuffix={normalizedQuery ? `/${groupsTotal}` : undefined}
          >
            Groups
          </SectionSelectorTrigger>
          {inventory.type === 'vcs' && (
            <SectionSelectorTrigger value="content" icon={<FileText className="h-4 w-4 text-purple-500" />}>
              Content
            </SectionSelectorTrigger>
          )}
          {hasSources && (
            <SectionSelectorTrigger value="sources" icon={<Cloud className="h-4 w-4 text-cyan-500" />} count={sources.length}>
              Sources
            </SectionSelectorTrigger>
          )}
          {(inventory.type !== 'static' || searchParams.get('tab') === 'syncs') && (
            <SectionSelectorTrigger value="syncs" icon={<RefreshCw className="h-4 w-4 text-amber-500" />}>
              Syncs
            </SectionSelectorTrigger>
          )}
        </SectionSelectorBar>

        {/* Search hosts and groups - filters both tabs at once */}
        {(hosts.length > 0 || groups.length > 0) && (
          <Input
            placeholder="Search hosts and groups..."
            aria-label="Search hosts and groups"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setHostsPage(1);
              setGroupsPage(1);
            }}
            leading={<Search />}
            trailing={searchQuery ? (
              <InputAction
                aria-label="Clear search"
                onClick={() => { setSearchQuery(''); }}
              >
                <X />
              </InputAction>
            ) : null}
          />
        )}

        {/* Hosts Tab */}
        <TabsContent value="hosts" className="space-y-4">
          {/* Dynamic inventory info banner */}
          {inventory.type === 'dynamic' && (
            <Surface variant="notice" tone="blue">
              <CardContent className="flex items-start gap-3 py-4">
                <Info className="h-5 w-5 text-blue-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
                    Dynamic Inventory
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Hosts in this inventory are automatically discovered from cloud sources. 
                    Go to the <button className="text-blue-500 hover:underline font-medium" onClick={() => setActiveTab('sources')}>Sources</button> tab 
                    to configure and sync cloud providers (AWS, Azure, GCP, VMware).
                  </p>
                </div>
              </CardContent>
            </Surface>
          )}

          {/* Sync error banners for dynamic inventories (from sources) */}
          {inventory.type === 'dynamic' && sources.filter(s => s.status === 'failed' && s.last_sync_error).map(source => (
            <Surface variant="notice" tone="red" key={`err-${source.id}`}>
              <CardContent className="flex items-start gap-3 py-4">
                <XCircle className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-red-600 dark:text-red-400">
                      Source &ldquo;{source.name}&rdquo; Sync Failed
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Copy error to clipboard"
                      className="h-6 w-6 text-red-500 hover:text-red-600 hover:bg-red-500/10"
                      onClick={() => {
                        void navigator.clipboard.writeText(source.last_sync_error || '').then(() => {
                          toast.success('Copied to clipboard');
                        }).catch(() => {
                          toast.error('Failed to copy to clipboard');
                        });
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-mono bg-muted/50 rounded-sm p-2 max-h-40 overflow-y-auto">
                    {source.last_sync_error}
                  </pre>
                </div>
              </CardContent>
            </Surface>
          ))}

          {/* VCS inventory info banner */}
          {inventory.type === 'vcs' && (
            <Surface variant="notice" tone={dynamicPlugin ? PLUGIN_NOTICE_TONE[dynamicPlugin.provider] : 'purple'}>
              <CardContent className="py-4">
                <button
                  type="button"
                  className="flex items-center gap-3 w-full text-left cursor-pointer"
                  onClick={() => { setInfoBannerOpen(!infoBannerOpen); }}
                >
                  {dynamicPlugin ? (
                    <img src={dynamicPlugin.iconPath} alt="" className="h-5 w-5 shrink-0" />
                  ) : (
                    <Info className="h-5 w-5 text-purple-500 shrink-0" />
                  )}
                  <p className={`text-sm font-medium flex-1 ${dynamicPlugin ? `${dynamicPlugin.textClass} ${dynamicPlugin.darkTextClass}` : 'text-purple-600 dark:text-purple-400'}`}>
                    {dynamicPlugin ? dynamicPlugin.label : 'VCS Inventory'}
                  </p>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform duration-200 ${infoBannerOpen ? 'rotate-0' : '-rotate-90'}`} />
                </button>
                {infoBannerOpen && (
                  <div className="space-y-3 mt-3 pl-8">
                    <p className="text-sm text-muted-foreground">
                      {dynamicPlugin
                        ? `Hosts are automatically discovered from ${dynamicPlugin.provider === 'azure' ? 'Azure' : dynamicPlugin.provider === 'aws' ? 'AWS' : 'GCP'} and cached locally. Click "Sync from VCS" to refresh.${showsAzureOIDC ? ' Authenticated via OIDC Workload Identity.' : ''}`
                        : 'This inventory is loaded from a Git repository. Hosts and groups are automatically parsed from the inventory file.'
                      }
                    </p>
                    <div className="space-y-2">
                      {inventory.vcs_repository && (() => {
                        const repoUrl = getVcsRepoUrl(vcsProvider, linkedRepository(inventory), vcsAccount);
                        const accentClass = dynamicPlugin ? `${dynamicPlugin.textClass} ${dynamicPlugin.darkTextClass}` : 'text-purple-600 dark:text-purple-400';
                        return (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            {getVcsProviderIcon(vcsProvider, 'h-4 w-4 text-muted-foreground shrink-0')}
                            <span className="text-muted-foreground">Repository:</span>
                            {repoUrl ? (
                              <a href={repoUrl} target="_blank" rel="noopener noreferrer"
                                className={`${accentClass} hover:underline font-medium flex items-center gap-1 max-sm:min-h-11`}>
                                {repository}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="font-medium">{repository}</span>
                            )}
                            <RepositoryRename configured={inventory.vcs_repository} current={repository} />
                          </div>
                        );
                      })()}
                      {inventory.inventory_path && (
                        <div className="flex items-center gap-2 text-sm">
                          {dynamicPlugin ? (
                            <img src={dynamicPlugin.iconPath} alt="" className="h-4 w-4 shrink-0" />
                          ) : (
                            <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                          )}
                          <span className="text-muted-foreground">{dynamicPlugin ? 'Plugin:' : 'File:'}</span>
                          {fileUrl ? <a
                            href={fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`${dynamicPlugin ? `${dynamicPlugin.textClass} ${dynamicPlugin.darkTextClass}` : 'text-purple-600 dark:text-purple-400'} hover:underline font-medium flex items-center gap-1 max-sm:min-h-11`}
                          >
                            {inventory.inventory_path}
                            <ExternalLink className="h-3 w-3" />
                          </a> : <span>{inventory.inventory_path}</span>}
                        </div>
                      )}
                      {inventory.credential_id && (
                        <div className="flex items-center gap-2 text-sm">
                          <KeyRound className="h-4 w-4 text-muted-foreground shrink-0" />
                          <span className="text-muted-foreground">Credential:</span>
                          <span className="font-medium">{inventory.credential_name || 'Unknown credential'}</span>
                        </div>
                      )}
                      {showsAzureOIDC && (
                        <div className="flex items-center gap-2 text-sm">
                          <Badge variant="outline" className="text-green-600 dark:text-green-400 border-green-500/30">
                            <Check className="h-3 w-3 mr-1" />
                            OIDC Workload Identity
                          </Badge>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Surface>
          )}

          {/* Sync error/warning for VCS inventories */}
          {inventory.type === 'vcs' && (inventory.last_sync_status === 'failed' || inventory.last_sync_status === 'canceled') && inventory.last_sync_error && (
            <Surface variant="notice" tone={inventory.last_sync_status === 'canceled' ? 'amber' : 'red'}>
              <CardContent className="py-4">
                <div className="flex items-center gap-3">
                  {inventory.last_sync_status === 'canceled' ? (
                    <Ban className="h-5 w-5 text-amber-500 shrink-0" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-500 shrink-0" />
                  )}
                  <button
                    type="button"
                    className="flex-1 text-left cursor-pointer"
                    onClick={() => { setErrorBannerOpen(!errorBannerOpen); }}
                  >
                    <p className={inventory.last_sync_status === 'canceled' ? 'text-sm font-medium text-amber-600 dark:text-amber-400' : 'text-sm font-medium text-red-600 dark:text-red-400'}>
                      {inventory.last_sync_status === 'canceled' ? 'Sync Canceled' : 'Sync Failed'}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Copy error to clipboard"
                      className="h-6 w-6 text-red-500 hover:text-red-600 hover:bg-red-500/10"
                      onClick={() => {
                        void navigator.clipboard.writeText(inventory.last_sync_error || '').then(() => {
                          toast.success('Copied to clipboard');
                        }).catch(() => {
                          toast.error('Failed to copy to clipboard');
                        });
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <button
                      type="button"
                      aria-label={errorBannerOpen ? 'Collapse sync error' : 'Expand sync error'}
                      aria-expanded={errorBannerOpen}
                      className="h-6 w-6 flex items-center justify-center cursor-pointer"
                      onClick={() => { setErrorBannerOpen(!errorBannerOpen); }}
                    >
                      <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${errorBannerOpen ? 'rotate-0' : '-rotate-90'}`} />
                    </button>
                  </div>
                </div>
                {errorBannerOpen && (
                  <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-mono bg-muted/50 rounded-sm p-2 max-h-40 overflow-y-auto mt-2 ml-8">
                    {inventory.last_sync_error}
                  </pre>
                )}
              </CardContent>
            </Surface>
          )}

          {/* Add Host dialog - opened from the toolbar action in the bar above */}
          {inventory.type === 'static' && (
              <Dialog open={addHostDialogOpen} onOpenChange={(open) => { setAddHostDialogOpen(open); if (!open) setAddHostPortError(undefined); }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Add Host</DialogTitle>
                    <DialogDescription>
                      Add a new host to this inventory.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <Field label="Name" error={hostNameError} hint="Leave blank to use hostname/IP as name" hintSize="sm">
                      <Input
                        id="host-name"
                        placeholder="web-server-01 (auto-filled from hostname if blank)"
                        value={hostForm.name}
                        onChange={(e) => setHostForm({ ...hostForm, name: e.target.value })}
                      />
                    </Field>
                    <Field label="Hostname / IP" required error={hostnameError}>
                      <Input
                        id="host-hostname"
                        placeholder="192.168.1.100"
                        value={hostForm.hostname}
                        onChange={(e) => setHostForm({ ...hostForm, hostname: e.target.value })}
                      />
                    </Field>
                    <Field
                      label="SSH Port"
                      hint="Sets the host port unless a host-level ansible_port variable overrides it. Without an inventory override, leaving it empty uses the credential, ansible.cfg, or Ansible's default (22)."
                      hintSize="sm"
                      error={addHostPortError}
                    >
                      <Input
                        id="host-port"
                        inputMode="numeric"
                        placeholder="None (uses override, credential, or default)"
                        value={hostForm.port}
                        onChange={(e) => {
                          setHostForm({ ...hostForm, port: e.target.value });
                          if (addHostPortError) setAddHostPortError(undefined);
                        }}
                      />
                    </Field>
                    <div className="space-y-2">
                      <Label htmlFor="host-description">Description</Label>
                      <Textarea
                        id="host-description"
                        placeholder="Production web server"
                        value={hostForm.description}
                        onChange={(e) => setHostForm({ ...hostForm, description: e.target.value })}
                      />
                    </div>
                    {groups.length > 0 && (
                      <Field label="Groups" hint="Optional. Jobs target a group by its name." hintSize="sm">
                        <ToggleChips
                          multiple
                          aria-label="Host groups"
                          options={groups.map((g) => ({ value: g.id, label: g.name }))}
                          value={hostFormGroups}
                          onValueChange={setHostFormGroups}
                        />
                      </Field>
                    )}
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setAddHostDialogOpen(false)}>
                      Cancel
                    </Button>
                    <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleAddHost(); }} disabled={addingHost || !!hostNameError || !!hostnameError}>
                      {addingHost && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Add Host
                    </GradientButton>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
          )}

          {hosts.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Server className="h-12 w-12 text-blue-500 mb-4" />
                <h3 className="text-lg font-medium mb-2">No hosts</h3>
                <p className="text-muted-foreground text-sm mb-4 text-center max-w-md">
                  {inventory.type === 'dynamic' 
                    ? 'Configure a cloud source and sync to discover hosts automatically.'
                    : inventory.type === 'vcs'
                    ? 'Hosts will appear here after the inventory file is synced from the repository.'
                    : inventory.type === 'constructed'
                    ? 'Hosts will appear here after the inventory is built from its inputs and rules.'
                    : 'Add hosts to this inventory to manage them with Ansible.'}
                </p>
                {inventory.type === 'dynamic' ? (
                  <Button variant="outline" onClick={() => setActiveTab('sources')}>
                    <Cloud className="h-4 w-4 mr-2" />
                    Configure Sources
                  </Button>
                ) : inventory.type === 'static' ? (
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" onClick={() => setAddHostDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Host
                  </GradientButton>
                ) : null}
              </CardContent>
            </Card>
          ) : filteredHosts.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Search className="h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-medium mb-2">No matching hosts</h3>
                <p className="text-muted-foreground text-sm text-center max-w-md">
                  No hosts match &ldquo;{searchQuery}&rdquo;.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
            <div className="grid gap-3 md:grid-cols-2">
              {paginatedHosts.map((host) => {
                const hostGroups = hostGroupsMap.get(host.id) ?? [];
                const groupsExpanded = expandedHostGroups.has(host.id);
                const visibleGroups = groupsExpanded ? hostGroups : hostGroups.slice(0, MAX_GROUP_BADGES);
                const groupsOverflow = hostGroups.length - visibleGroups.length;
                const hostEditable = inventory.type === 'static';
                const hostSwitchable = hasSources && host.enabled_by_source_id !== undefined;
                const decidingSource = hostSwitchable ? decidingSourceOf(host) : undefined;
                return (
                <Surface
                  variant="card"
                  interactive={hostEditable ? 'border' : 'colors'}
                  key={host.id}
                  className={hostEditable ? 'group cursor-pointer' : 'group'}
                  // a11y: pointer shortcut for edit-host
                  onClick={() => {
                    if (inventory.type === 'static') {
                      handleEditHost(host);
                    }
                  }}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500/10 shrink-0">
                          <Server className="h-5 w-5 text-blue-500" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-base mb-1 [overflow-wrap:anywhere]">{host.name}</div>
                          <div className="text-sm text-muted-foreground">
                            {host.port != null ? `${host.hostname || host.name}:${host.port}` : (host.hostname || host.name)}
                          </div>
                          {decidingSource && (
                            <div className="text-xs text-muted-foreground mt-1">Set by source {decidingSource.name}</div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Run command on host"
                          className={cn('h-8 w-8', REVEALED_ON_HOVER)}
                          title="Run command on this host"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRunCommandLimit(host.name);
                            setRunCommandOpen(true);
                          }}
                        >
                          <Terminal className="h-4 w-4" />
                        </Button>
                        {hostSwitchable ? (
                          <>
                            <span className="text-xs text-muted-foreground">{host.enabled ? 'Enabled' : 'Disabled'}</span>
                            <Switch
                              id={hostSwitchId(host)}
                              checked={host.enabled}
                              aria-label={`${host.name} enabled`}
                              onCheckedChange={() => {
                                setHostToSwitch(host);
                                setSwitchError(undefined);
                                setSwitchDialogOpen(true);
                              }}
                            />
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleHostEnabled(host);
                            }}
                            className="touch-target cursor-pointer"
                          >
                            <StatusPill tone={host.enabled !== false ? 'ok' : 'idle'}>
                              {host.enabled !== false ? 'Enabled' : 'Disabled'}
                            </StatusPill>
                          </button>
                        )}
                        {/* Only show edit/delete for static inventories */}
                        {inventory.type === 'static' && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Host actions"
                                className={cn('h-8 w-8', REVEALED_ON_HOVER)}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                data-a11y-control="edit-host"
                                onClick={() => { void handleEditHost(host); }}
                              >
                                <Edit className="h-4 w-4 mr-2" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => { void handleDeleteHost(host.id); }}
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </div>

                    {/* Group membership badges with "+N" overflow */}
                    {hostGroups.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5 mt-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <FolderTree className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        {visibleGroups.map((group) => (
                          <Badge
                            key={group.id}
                            variant="outline"
                            className="text-xs font-normal px-2 py-0.5 border-green-500/30 text-green-600 dark:text-green-400"
                          >
                            {group.name}
                          </Badge>
                        ))}
                        {groupsOverflow > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleHostGroupsExpanded(host.id);
                            }}
                            className="cursor-pointer"
                          >
                            <Badge variant="secondary" className="text-xs font-normal px-2 py-0.5">
                              +{groupsOverflow}
                            </Badge>
                          </button>
                        )}
                        {groupsExpanded && hostGroups.length > MAX_GROUP_BADGES && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleHostGroupsExpanded(host.id);
                            }}
                            className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Show less
                          </button>
                        )}
                      </div>
                    )}
                    {host.variables_display && (
                      <div onClick={(event) => event.stopPropagation()}>
                        <LevelVariables level={host.name} variables={host.variables_display} />
                      </div>
                    )}
                  </CardContent>
                </Surface>
                );
              })}
            </div>
            <Pager page={currentHostsPage} totalPages={hostsTotalPages} onPageChange={setHostsPage} />
            </>
          )}
        </TabsContent>

        {/* Groups Tab */}
        <TabsContent value="groups" className="space-y-4">
          {/* Add Group dialog - opened from the toolbar action in the bar above */}
          {canAddGroups && (
              <Dialog open={addGroupDialogOpen} onOpenChange={setAddGroupDialogOpen}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Group</DialogTitle>
                    <DialogDescription>
                      Add a new group to organize hosts.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <Field label="Name" required error={groupNameError}>
                      <Input
                        id="group-name"
                        placeholder="webservers"
                        value={groupForm.name}
                        onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                      />
                    </Field>
                    <div className="space-y-2">
                      <Label htmlFor="group-description">Description</Label>
                      <Textarea
                        id="group-description"
                        placeholder="Web server group"
                        value={groupForm.description}
                        onChange={(e) => setGroupForm({ ...groupForm, description: e.target.value })}
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setAddGroupDialogOpen(false)}>
                      Cancel
                    </Button>
                    <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleAddGroup(); }} disabled={addingGroup || !!groupNameError}>
                      {addingGroup && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Add Group
                    </GradientButton>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
          )}

          {(Object.keys(inventory.variables ?? {}).length > 0 || Object.keys(inventory.synced_variables ?? {}).length > 0) && (
            <Card>
              <CardContent className="p-4">
                <div className="font-medium text-base">All hosts</div>
                <LevelVariables
                  level="All hosts"
                  variables={inventory.variables_display ?? inventory.variables}
                  synced={inventory.synced_variables_display ?? inventory.synced_variables}
                />
              </CardContent>
            </Card>
          )}

          {groups.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <FolderTree className="h-12 w-12 text-green-500 mb-4" />
                <h3 className="text-lg font-medium mb-2">No groups</h3>
                <p className="text-muted-foreground text-sm mb-4 text-center">
                  {inventory.type === 'vcs'
                    ? 'Groups will appear here after the inventory file is synced from the repository.'
                    : inventory.type === 'constructed'
                    ? 'Groups will appear here after the inventory is built from its inputs and rules.'
                    : 'Create groups to organize hosts for targeted playbook runs.'}
                </p>
                {canAddGroups && (
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" onClick={() => setAddGroupDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Group
                  </GradientButton>
                )}
              </CardContent>
            </Card>
          ) : filteredGroups.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Search className="h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-medium mb-2">No matching groups</h3>
                <p className="text-muted-foreground text-sm text-center max-w-md">
                  No groups match &ldquo;{searchQuery}&rdquo;.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
            <div className="grid gap-3 md:grid-cols-2">
              {paginatedGroups.map((group) => {
                // Resolve membership against ALL loaded hosts (via hostById), not just the current
                // Hosts-tab page. The true member count is the relationship length; badges are
                // capped so a large group doesn't render hundreds of chips.
                const memberCount = group.hostIds?.length ?? 0;
                const memberHosts = (group.hostIds ?? [])
                  .map(id => hostById.get(id))
                  .filter((h): h is AnsibleInventoryHost => Boolean(h));
                // While searching, surface hosts matching the query ahead of the "+N" overflow so a
                // match is never hidden behind the badge cap.
                if (normalizedQuery) {
                  memberHosts.sort((a, b) => {
                    const aMatch = a.name.toLowerCase().includes(normalizedQuery) ? 0 : 1;
                    const bMatch = b.name.toLowerCase().includes(normalizedQuery) ? 0 : 1;
                    return aMatch - bMatch;
                  });
                }
                const hostsExpanded = expandedGroupHosts.has(group.id);
                const shownHosts = hostsExpanded ? memberHosts : memberHosts.slice(0, MAX_HOST_BADGES);
                const hiddenCount = memberCount - shownHosts.length;

                return (
                  <Card key={group.id} className="group">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-500/10 shrink-0">
                            <FolderTree className="h-5 w-5 text-green-500" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-base mb-1">{group.name}</div>
                            {group.description && (
                              <div className="text-sm text-muted-foreground line-clamp-1">
                                {group.description}
                              </div>
                            )}
                          </div>
                        </div>
                        {inventory.type !== 'vcs' && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Group actions"
                                className={cn('h-8 w-8 shrink-0', REVEALED_ON_HOVER)}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => { void handleDeleteGroup(group.id); }}
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                      
                      {memberCount > 0 ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Server className="h-3.5 w-3.5" />
                            <span>{memberCount} host{memberCount !== 1 ? 's' : ''}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {shownHosts.map((host) => (
                              <Badge
                                key={host.id}
                                variant="secondary"
                                className="text-xs font-normal px-2 py-0.5"
                              >
                                {host.name}
                              </Badge>
                            ))}
                            {hiddenCount > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleGroupHostsExpanded(group.id)}
                                className="cursor-pointer"
                              >
                                <Badge
                                  variant="outline"
                                  className="text-xs font-normal px-2 py-0.5 border-green-500/30 text-green-600 dark:text-green-400"
                                >
                                  +{hiddenCount} more
                                </Badge>
                              </button>
                            )}
                            {hostsExpanded && memberHosts.length > MAX_HOST_BADGES && (
                              <button
                                type="button"
                                onClick={() => toggleGroupHostsExpanded(group.id)}
                                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                Show less
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground flex items-center gap-2">
                          <Server className="h-3.5 w-3.5" />
                          <span>No hosts</span>
                        </div>
                      )}
                      <LevelVariables
                        level={group.name}
                        variables={group.variables_display ?? group.variables}
                        synced={group.synced_variables_display ?? group.synced_variables}
                      />
                    </CardContent>
                  </Card>
                );
              })}
            </div>
            <Pager page={currentGroupsPage} totalPages={groupsTotalPages} onPageChange={setGroupsPage} />
            </>
          )}
        </TabsContent>

        {/* Content Tab (for VCS inventories) */}
        {inventory.type === 'vcs' && (
          <TabsContent value="content" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Inventory File Content
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!inventory.vcs_connection_id || !inventory.vcs_repository || !inventory.inventory_path ? (
                  <div className="text-center py-12">
                    <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
                    <h3 className="text-lg font-semibold">No VCS Connection</h3>
                    <p className="text-muted-foreground">
                      This inventory is not connected to a VCS repository.
                    </p>
                  </div>
                ) : fileContentLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : fileContentError ? (
                  <div className="text-center py-12">
                    <AlertCircle className="h-12 w-12 mx-auto mb-4 text-destructive" />
                    <h3 className="text-lg font-semibold">Failed to Load Content</h3>
                    <p className="text-muted-foreground">{fileContentError.message}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { void refetchFile(); }}
                      className="mt-4"
                    >
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Retry
                    </Button>
                  </div>
                ) : fileContent ? (
                  <InventoryFileViewer 
                    content={fileContent}
                    maxHeight="600px"
                    showLineNumbers={true}
                    showCopyButton={true}
                    showWrapToggle={true}
                  />
                ) : (
                  <div className="text-center py-12">
                    <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
                    <p className="text-muted-foreground">
                      Click the Content tab to load the inventory file.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Syncs Tab (sync run history). A static inventory has it when a link opens it, for a source added through the API. */}
        {(inventory.type !== 'static' || searchParams.get('tab') === 'syncs') && (
          <TabsContent value="syncs" className="space-y-4">
            {/* Stderr warnings from the latest successful sync(s) */}
            {inventory.type === 'vcs' && inventory.last_sync_status === 'successful' && inventory.last_sync_log && (
              <SyncWarningCard title="Latest Sync Warnings" log={inventory.last_sync_log} />
            )}
            {inventory.type === 'dynamic' && sources.filter(s => s.status === 'successful' && s.last_sync_log).map(source => (
              <SyncWarningCard key={`warn-${source.id}`} title={`Source “${source.name}” Latest Sync Warnings`} log={source.last_sync_log!} />
            ))}
            <InventorySyncsCard inventoryId={inventoryId!} />
          </TabsContent>
        )}

        {/* Sources Tab (for dynamic inventories, and a VCS inventory that has sources) */}
        {hasSources && (
          <TabsContent value="sources" className="space-y-4">
            {/* Add Source dialog - opened from the toolbar action in the bar above */}
            <Dialog open={addSourceDialogOpen} onOpenChange={setAddSourceDialogOpen}>
              <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Add Inventory Source</DialogTitle>
                    <DialogDescription>
                      Configure a cloud provider to automatically discover hosts.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
                    <div className="space-y-2">
                      <Label htmlFor="source-name">Name *</Label>
                      <Input
                        id="source-name"
                        placeholder="aws-production"
                        value={sourceForm.name}
                        onChange={(e) => setSourceForm({ ...sourceForm, name: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="source-description">Description</Label>
                      <Textarea
                        id="source-description"
                        placeholder="Production EC2 instances"
                        value={sourceForm.description}
                        onChange={(e) => setSourceForm({ ...sourceForm, description: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="source-type">Source Type</Label>
                      <Select 
                        value={sourceForm.type} 
                        onValueChange={(value: InventorySourceType) => setSourceForm({
                          ...sourceForm,
                          type: value,
                          credential_id: undefined,
                          // Only a cloud source has the automatic address; left out, each type gets its default.
                          hostname_var: sourceForm.hostname_var === 'auto' ? undefined : sourceForm.hostname_var,
                          // A custom source has no enabled variable.
                          ...(value === 'custom' ? { enabled_var: undefined, enabled_value: undefined } : {}),
                        })}
                      >
                        <SelectTrigger id="source-type">
                          <SelectValue placeholder="Select source type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="aws">AWS EC2</SelectItem>
                          <SelectItem value="azure">Azure VMs</SelectItem>
                          <SelectItem value="gcp">Google Cloud Compute</SelectItem>
                          <SelectItem value="vmware">VMware vSphere</SelectItem>
                          <SelectItem value="custom">Custom Script</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {sourceForm.type === 'gcp' && (
                      <GCPProjectsField id="source-gcp-projects" value={sourceProjects} onChange={setSourceProjects} />
                    )}
                    {/* Azure Auth Method Selection */}
                    {sourceForm.type === 'azure' && (
                      <div className="space-y-2">
                        <Label htmlFor="inventorydetail-authentication-method">Authentication Method</Label>
                        <Select
                          value={azureAuthMethod}
                          onValueChange={(value) => {
                            const method = value as AzureAuthMethod;
                            setAzureAuthMethod(method);
                            if (method !== 'credential') {
                              setSourceForm({ ...sourceForm, credential_id: undefined });
                            }
                          }}
                        >
                          <SelectTrigger id="inventorydetail-authentication-method">
                            <SelectValue placeholder="Select authentication method" />
                          </SelectTrigger>
                          <SelectContent>
                            {AZURE_AUTH_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value} disabled={opt.needsOIDC && !hasAzureOIDC}>
                                {opt.label}{opt.needsOIDC && !hasAzureOIDC ? ' - no org OIDC config' : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FieldHint size="sm">
                          {AZURE_AUTH_OPTIONS.find((o) => o.value === azureAuthMethod)?.hint}
                        </FieldHint>
                        {azureAuthMethod === 'managed_identity' && (
                          <div className="space-y-1">
                            <Label size="sm" htmlFor="source-mi-client-id">User-assigned client ID (optional)</Label>
                            <Input
                              id="source-mi-client-id"
                              placeholder="Leave blank for system-assigned identity"
                              value={(sourceForm.config?.managed_identity_client_id as string) || ''}
                              onChange={(e) => setSourceForm({
                                ...sourceForm,
                                config: { ...(sourceForm.config || {}), managed_identity_client_id: e.target.value },
                              })}
                            />
                          </div>
                        )}
                        {azureAuthMethod === 'oidc' && azureOIDCConfig && (
                          <div className="rounded-md bg-blue-500/10 border border-blue-500/20 p-3 text-sm">
                            <div className="flex items-start gap-2">
                              <Info className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
                              <div>
                                <p className="font-medium text-blue-700 dark:text-blue-300">Using OIDC Workload Identity</p>
                                <p className="text-muted-foreground mt-1">
                                  Tenant: {azureOIDCConfig.tenant_id}<br />
                                  Client: {azureOIDCConfig.client_id}<br />
                                  Subscription: {azureOIDCConfig.subscription_id}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Cloud Credential (shown for non-Azure, or Azure with credential auth) */}
                    {createUsesCloudCredential && (
                      <div className="space-y-2">
                        <Label htmlFor="source-credential">Cloud Credential</Label>
                        <Select disabled={credentialsFailed}
                          value={sourceForm.credential_id || (creatingAzureWithCredential ? '' : 'none')}
                          onValueChange={(value) => setSourceForm({ ...sourceForm, credential_id: value === 'none' ? undefined : value })}
                        >
                          <SelectTrigger id="source-credential">
                            <SelectValue placeholder={creatingAzureWithCredential ? 'Select an Azure credential' : 'Select credential (optional)'}>{credentialsFailed ? 'Credentials unavailable' : undefined}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {!creatingAzureWithCredential && <SelectItem value="none">None (use environment)</SelectItem>}
                            {credentials
                              .filter(c => c.type === sourceForm.type || 
                                (sourceForm.type === 'aws' && c.type === 'aws') ||
                                (sourceForm.type === 'azure' && c.type === 'azure') ||
                                (sourceForm.type === 'gcp' && c.type === 'gcp') ||
                                (sourceForm.type === 'vmware' && c.type === 'vmware'))
                              .map(cred => (
                                <SelectItem key={cred.id} value={cred.id}>
                                  {cred.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                        {credentialsFailed && (
                          <ReadError message="Cloud credentials could not be loaded" retry={() => { void refetch(); }} fetching={loadFetching} />
                        )}
                        {!credentialsFailed && !creatingAzureWithCredential && (
                          <FieldHint size="sm">Select a cloud credential or leave empty to use environment variables.</FieldHint>
                        )}
                      </div>
                    )}
                    <SourceAddressAndGroups
                      form={sourceForm}
                      onChange={(changes) => setSourceForm({ ...sourceForm, ...changes })}
                    />
                    {hasEnabledVariable && sourceForm.type !== 'custom' && (
                      <SourceEnabledState
                        form={sourceForm}
                        refusal={sourceRefusal}
                        onChange={(changes) => {
                          setSourceRefusal(undefined);
                          setSourceForm({ ...sourceForm, ...changes });
                        }}
                      />
                    )}
                    <div className="flex items-center space-x-2">
                      <Checkbox classicLook="native"
                        id="update-on-launch"
                        checked={sourceForm.update_on_launch}
                        onCheckedChange={(v) => setSourceForm({ ...sourceForm, update_on_launch: v === true })}
                      />
                      <Label variant="choice" htmlFor="update-on-launch">Update on launch (sync before each job run)</Label>
                    </div>
                    {sourceForm.update_on_launch && (
                      <Field label="Cache timeout (seconds)" hint="Skip the pre-launch sync when the last successful sync is newer than this. 0 always syncs." hintSize="sm">
                        <Input
                          id="update-cache-timeout"
                          type="number"
                          min={0}
                          value={sourceForm.update_cache_timeout ?? 0}
                          onChange={(e) => setSourceForm({ ...sourceForm, update_cache_timeout: Number(e.target.value) || 0 })}
                        />
                      </Field>
                    )}
                    <Field label="Sync timeout (seconds)" hint="Stop a sync that runs longer than this. 0 uses the project's run timeout, then the organization's, then the platform default." hintSize="sm">
                      <Input
                        id="sync-timeout"
                        type="number"
                        min={0}
                        value={sourceForm.sync_timeout ?? 0}
                        onChange={(e) => setSourceForm({ ...sourceForm, sync_timeout: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </Field>
                    <div className="flex items-center space-x-2">
                      <Checkbox classicLook="native"
                        id="source-overwrite"
                        checked={sourceForm.overwrite ?? false}
                        onCheckedChange={(v) => setSourceForm({ ...sourceForm, overwrite: v === true })}
                      />
                      <Label variant="choice" htmlFor="source-overwrite">Overwrite (remove hosts and groups this source no longer reports)</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Checkbox classicLook="native"
                        id="source-overwrite-vars"
                        checked={sourceForm.overwrite_vars ?? false}
                        onCheckedChange={(v) => setSourceForm({ ...sourceForm, overwrite_vars: v === true })}
                      />
                      <Label variant="choice" htmlFor="source-overwrite-vars">Overwrite variables (replace host variables instead of merging)</Label>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="source-verbosity">Sync verbosity</Label>
                      <Select
                        value={String(sourceForm.verbosity ?? 0)}
                        onValueChange={(value) => setSourceForm({ ...sourceForm, verbosity: Number(value) })}
                      >
                        <SelectTrigger id="source-verbosity">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0">0 (normal)</SelectItem>
                          <SelectItem value="1">1 (-v)</SelectItem>
                          <SelectItem value="2">2 (-vv)</SelectItem>
                          <SelectItem value="3">3 (-vvv)</SelectItem>
                          <SelectItem value="4">4 (-vvvv)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FieldHint size="sm">
                        Diagnostic detail of ansible-inventory in the sync log.
                      </FieldHint>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setAddSourceDialogOpen(false)}>
                      Cancel
                    </Button>
                    <GradientButton
                      ramp="app"
                      className="w-auto px-4 py-2"
                      onClick={() => { void handleAddSource(); }}
                      disabled={addingSource || (createUsesCloudCredential && credentialsFailed) || (sourceForm.type === 'gcp' && !sourceProjects.trim())}
                    >
                      {addingSource && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Add Source
                    </GradientButton>
                  </DialogFooter>
                </DialogContent>
            </Dialog>

            {sources.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <Cloud className="h-12 w-12 text-cyan-500 mb-4" />
                  <h3 className="text-lg font-medium mb-2">No inventory sources</h3>
                  <p className="text-muted-foreground text-sm mb-4 text-center max-w-md">
                    Add cloud sources to automatically discover and import hosts from AWS, Azure, GCP, or VMware.
                  </p>
                  <GradientButton ramp="app" emphasis="secondary" className="w-auto" onClick={() => setAddSourceDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Source
                  </GradientButton>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2">
                {sources.map((source) => (
                  <Card key={source.id} className="group" data-source-row>
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                      <div className="flex min-w-0 items-center gap-3 max-sm:basis-full sm:flex-1">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${getSourceIconBg(source.type)}`}>
                          {getSourceTypeIcon(source.type)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium flex flex-wrap items-center gap-2">
                            <span className="min-w-0 wrap-anywhere">{source.name}</span>
                            {source.type === 'azure' && !source.credential_id && hasAzureOIDC ? (
                              <Badge variant="outline" className="text-xs text-blue-600 border-blue-300">
                                <RefreshCw className="h-3 w-3 mr-1" />
                                OIDC
                              </Badge>
                            ) : source.credential_id ? (
                              <Badge variant="outline" className="text-xs text-amber-600 border-amber-300">
                                <FileText className="h-3 w-3 mr-1" />
                                Credential
                              </Badge>
                            ) : null}
                          </div>
                          <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-x-2">
                            {source.hosts_count} {countNoun(source.hosts_count, 'host')} discovered
                            {source.last_sync_at && (
                              <>
                                <span>•</span>
                                <span>Last sync: {new Date(source.last_sync_at).toLocaleString()}</span>
                              </>
                            )}
                            {nextSyncs && (
                              <>
                                <span>•</span>
                                {nextSyncs[source.id] ? (
                                  <Link to={`/app/${orgName}/ansible/schedules/${nextSyncs[source.id]!.id}`} className="hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">
                                    Next sync: {new Date(nextSyncs[source.id]!.next_run_at!).toLocaleString()}
                                  </Link>
                                ) : (
                                  <span>Not scheduled</span>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 max-sm:ml-auto">
                        <SyncStatusBadge status={source.status} />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => { void handleSync(source.id); }}
                          disabled={syncing || !!syncingSourceId || source.status === 'syncing'}
                        >
                          {syncingSourceId === source.id || source.status === 'syncing' ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                          <span className="ml-2">Sync</span>
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Source actions"
                              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => handleOpenEditSource(source)}
                            >
                              <Edit className="h-4 w-4 mr-2" />
                              Edit
                            </DropdownMenuItem>
                            {canManageAnsible && (
                              <DropdownMenuItem
                                onClick={() => { void navigate(`/app/${orgName}/ansible/schedules/new?type=inventory_source&target=${source.id}`); }}
                              >
                                <CalendarClock className="h-4 w-4 mr-2" />
                                Schedule syncs
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => { void handleDeleteSource(source.id); }}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </CardContent>
                    {source.last_sync_error && (source.status === 'failed' || source.status === 'canceled') && (
                      <CardContent className="pt-0 pb-4">
                        <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md relative">
                          <div className="flex items-start gap-2">
                            <XCircle className="h-4 w-4 mt-0.5 shrink-0" />
                            <pre className="whitespace-pre-wrap font-mono text-xs flex-1 overflow-auto max-h-40">{source.last_sync_error}</pre>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Copy error to clipboard"
                              className="h-6 w-6 shrink-0 opacity-60 hover:opacity-100"
                              onClick={() => { void copySyncText(source.last_sync_error || ''); }}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    )}
                    {source.last_sync_log && source.status === 'successful' && (
                      <CardContent className="pt-0 pb-4">
                        <div className="text-sm text-amber-600 dark:text-amber-400 bg-amber-500/10 p-3 rounded-md relative">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                            <pre className="whitespace-pre-wrap font-mono text-xs flex-1 overflow-auto max-h-40">{source.last_sync_log}</pre>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Copy log to clipboard"
                              className="h-6 w-6 shrink-0 opacity-60 hover:opacity-100"
                              onClick={() => { void copySyncText(source.last_sync_log || ''); }}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>

      {/* Edit Host Dialog */}
      <Dialog open={editHostDialogOpen} onOpenChange={handleHostEditorOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Host</DialogTitle>
            <DialogDescription>
              Update the host configuration.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <Field label="Name" error={editHostNameError}>
              <Input
                id="edit-host-name"
                value={editHostForm.name}
                onChange={(e) => setEditHostForm({ ...editHostForm, name: e.target.value })}
              />
            </Field>
            <Field label="Hostname / IP" error={editHostnameError}>
              <Input
                id="edit-host-hostname"
                placeholder="192.168.1.100"
                value={editHostForm.hostname}
                onChange={(e) => setEditHostForm({ ...editHostForm, hostname: e.target.value })}
              />
            </Field>
            <Field
              label="SSH Port"
              hint="Sets the host port unless a host-level ansible_port variable overrides it. Without an inventory override, leaving it empty uses the credential, ansible.cfg, or Ansible's default (22)."
              hintSize="sm"
              error={editHostPortError}
            >
              <Input
                id="edit-host-port"
                inputMode="numeric"
                placeholder="None (uses override, credential, or default)"
                value={editHostForm.port}
                onChange={(e) => {
                  setEditHostForm({ ...editHostForm, port: e.target.value });
                  if (editHostPortError) setEditHostPortError(undefined);
                }}
              />
            </Field>
            <div className="space-y-2">
              <Label htmlFor="edit-host-description">Description</Label>
              <Textarea
                id="edit-host-description"
                placeholder="Production web server"
                value={editHostForm.description}
                onChange={(e) => setEditHostForm({ ...editHostForm, description: e.target.value })}
              />
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox classicLook="native"
                id="edit-host-enabled"
                checked={editHostForm.enabled}
                onCheckedChange={(v) => setEditHostForm({ ...editHostForm, enabled: v === true })}
              />
              <Label variant="choice" htmlFor="edit-host-enabled">Host enabled</Label>
            </div>
            {groups.length > 0 && (
              <Field
                label="Groups"
                hint="The groups this host belongs to. Jobs target a group by its name."
                hintSize="sm"
                error={editHostGroupsError}
              >
                <ToggleChips
                  multiple
                  aria-label="Host groups"
                  options={groups.map((g) => ({ value: g.id, label: g.name }))}
                  value={editHostGroups}
                  onValueChange={(ids) => {
                    setEditHostGroups(ids);
                    setEditHostGroupsError(undefined);
                  }}
                />
              </Field>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { handleHostEditorOpenChange(false); }}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdateHost(); }} disabled={editingHost || !!editHostNameError || !!editHostnameError}>
              {editingHost && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={switchDialogOpen}
        onOpenChange={(open) => { if (!switchingHost) setSwitchDialogOpen(open); }}
        title={`${hostToSwitch?.enabled ? 'Disable' : 'Enable'} ${hostToSwitch?.name ?? 'host'}?`}
        description={switchDescription(hostToSwitch)}
        confirmLabel={hostToSwitch?.enabled ? 'Disable host' : 'Enable host'}
        onConfirm={handleConfirmSwitch}
        loading={switchingHost}
        error={switchError}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (hostToSwitch) document.getElementById(hostSwitchId(hostToSwitch))?.focus();
        }}
      />

      {/* Edit Source Dialog */}
      <Dialog open={editSourceDialogOpen} onOpenChange={setEditSourceDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Inventory Source</DialogTitle>
            <DialogDescription>
              Update the source configuration and authentication method.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
            <div className="space-y-2">
              <Label htmlFor="edit-source-name">Name *</Label>
              <Input
                id="edit-source-name"
                value={editSourceForm.name}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-source-description">Description</Label>
              <Textarea
                id="edit-source-description"
                value={editSourceForm.description}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, description: e.target.value })}
              />
            </div>
            <div role="group" aria-labelledby="edit-source-type-label" className="space-y-2">
              <Label id="edit-source-type-label">Source Type</Label>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="uppercase text-sm py-1 px-3">
                  {editSourceForm.type}
                </Badge>
                <span className="text-xs text-muted-foreground">Source type cannot be changed after creation</span>
              </div>
            </div>

            {editSourceForm.type === 'gcp' && (
              <GCPProjectsField id="edit-source-gcp-projects" value={editSourceProjects} onChange={setEditSourceProjects} />
            )}
            {/* Azure Auth Method Selection */}
            {editSourceForm.type === 'azure' && (
              <div className="space-y-2">
                <Label htmlFor="edit-source-auth-method">Authentication Method</Label>
                <Select
                  value={editAzureAuthMethod}
                  onValueChange={(value) => {
                    const method = value as AzureAuthMethod;
                    setEditAzureAuthMethod(method);
                    setEditAzureAuthChosen(true);
                    if (method !== 'credential') {
                      setEditSourceForm({ ...editSourceForm, credential_id: undefined });
                    }
                  }}
                >
                  <SelectTrigger id="edit-source-auth-method">
                    <SelectValue placeholder="Select authentication method" />
                  </SelectTrigger>
                  <SelectContent>
                    {AZURE_AUTH_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} disabled={opt.needsOIDC && !hasAzureOIDC}>
                        {opt.label}{opt.needsOIDC && !hasAzureOIDC ? ' - no org OIDC config' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldHint size="sm">
                  {AZURE_AUTH_OPTIONS.find((o) => o.value === editAzureAuthMethod)?.hint}
                </FieldHint>
                {editAzureAuthMethod === 'managed_identity' && (
                  <div className="space-y-1">
                    <Label size="sm" htmlFor="edit-source-mi-client-id">User-assigned client ID (optional)</Label>
                    <Input
                      id="edit-source-mi-client-id"
                      placeholder="Leave blank for system-assigned identity"
                      value={(editSourceForm.config?.managed_identity_client_id as string) || ''}
                      onChange={(e) => setEditSourceForm({
                        ...editSourceForm,
                        config: { ...(editSourceForm.config || {}), managed_identity_client_id: e.target.value },
                      })}
                    />
                  </div>
                )}
                {editAzureAuthMethod === 'oidc' && azureOIDCConfig && (
                  <div className="rounded-md bg-blue-500/10 border border-blue-500/20 p-3 text-sm">
                    <div className="flex items-start gap-2">
                      <Info className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-medium text-blue-700 dark:text-blue-300">Using OIDC Workload Identity</p>
                        <p className="text-muted-foreground mt-1">
                          Tenant: {azureOIDCConfig.tenant_id}<br />
                          Client: {azureOIDCConfig.client_id}<br />
                          Subscription: {azureOIDCConfig.subscription_id}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Cloud Credential (shown for non-Azure, or Azure with credential auth) */}
            {editUsesCloudCredential && (
              <div className="space-y-2">
                <Label htmlFor="edit-source-credential">Cloud Credential</Label>
                <Select disabled={credentialsFailed}
                  value={editSourceForm.credential_id || (editingAzureWithCredential ? '' : 'none')}
                  onValueChange={(value) => setEditSourceForm({ ...editSourceForm, credential_id: value === 'none' ? '' : value })}
                >
                  <SelectTrigger id="edit-source-credential">
                    <SelectValue placeholder={editingAzureWithCredential ? 'Select an Azure credential' : 'Select credential (optional)'}>{credentialsFailed ? 'Credentials unavailable' : undefined}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {!editingAzureWithCredential && <SelectItem value="none">None (use environment)</SelectItem>}
                    {credentials
                      .filter(c => c.type === editSourceForm.type ||
                        (editSourceForm.type === 'aws' && c.type === 'aws') ||
                        (editSourceForm.type === 'azure' && c.type === 'azure') ||
                        (editSourceForm.type === 'gcp' && c.type === 'gcp') ||
                        (editSourceForm.type === 'vmware' && c.type === 'vmware'))
                      .map(cred => (
                        <SelectItem key={cred.id} value={cred.id}>
                          {cred.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {credentialsFailed && (
                  <ReadError message="Cloud credentials could not be loaded" retry={() => { void refetch(); }} fetching={loadFetching} />
                )}
              </div>
            )}

            <SourceAddressAndGroups
              form={editSourceForm}
              onChange={(changes) => setEditSourceForm({ ...editSourceForm, ...changes })}
              idPrefix="edit-"
            />
            {sourceToEdit?.enabled_var !== undefined && sourceToEdit.type !== 'custom' && (
              <SourceEnabledState
                form={editSourceForm}
                refusal={editSourceRefusal}
                onChange={(changes) => {
                  setEditSourceRefusal(undefined);
                  setEditSourceForm({ ...editSourceForm, ...changes });
                }}
                idPrefix="edit-"
              />
            )}

            <div className="flex items-center space-x-2">
              <Checkbox classicLook="native"
                id="edit-update-on-launch"
                checked={editSourceForm.update_on_launch}
                onCheckedChange={(v) => setEditSourceForm({ ...editSourceForm, update_on_launch: v === true })}
              />
              <Label variant="choice" htmlFor="edit-update-on-launch">Update on launch (sync before each job run)</Label>
            </div>
            {editSourceForm.update_on_launch && (
              <Field label="Cache timeout (seconds)" hint="Skip the pre-launch sync when the last successful sync is newer than this. 0 always syncs." hintSize="sm">
                <Input
                  id="edit-update-cache-timeout"
                  type="number"
                  min={0}
                  value={editSourceForm.update_cache_timeout ?? 0}
                  onChange={(e) => setEditSourceForm({ ...editSourceForm, update_cache_timeout: Number(e.target.value) || 0 })}
                />
              </Field>
            )}
            <div className="space-y-2">
              <Label htmlFor="edit-sync-timeout">Sync timeout (seconds)</Label>
              <Input
                id="edit-sync-timeout"
                type="number"
                min={0}
                value={editSourceForm.sync_timeout ?? 0}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, sync_timeout: Math.max(0, Number(e.target.value) || 0) })}
              />
              <FieldHint size="sm">
                Stop a sync that runs longer than this. 0 uses the project's run timeout, then the organization's, then the platform default.
              </FieldHint>
              {!editSourceForm.sync_timeout && (
                <InheritedHint
                  setting={sourceEffective?.run_timeout}
                  ownLevel="inventory-source"
                  describe={formatSeconds}
                  testId="source-timeout-inherited"
                />
              )}
            </div>
            {/* Placement (#933, D6, D8): the execution environment and identity a sync runs with. */}
            <div className="space-y-4 rounded-xl border border-gray-200 dark:border-white/10 p-4">
              <div>
                <h4 className="text-sm font-semibold">Placement</h4>
                <p className="text-xs text-muted-foreground">Where this source's syncs run. Leave a field to inherit it.</p>
              </div>
              <RunImageSelect
                id="edit-source-run-image"
                label="Execution environment"
                orgName={orgName || ''}
                kind="ansible"
                value={editSourceForm.run_image_id ?? ''}
                onChange={v => setEditSourceForm({ ...editSourceForm, run_image_id: v })}
                hint={!editSourceForm.run_image_id && (
                  <InheritedHint
                    setting={sourceEffective?.run_image_id}
                    ownLevel="inventory-source"
                    describe={v => runImageLabel(runImages, v)}
                    testId="source-run-image-inherited"
                  />
                )}
              />
              <IdentityBindingSelect
                id="edit-source-identity-binding"
                orgName={orgName || ''}
                pool={{ id: sourcePool.data }}
                value={editSourceForm.identity_binding_id ?? ''}
                onChange={v => setEditSourceForm({ ...editSourceForm, identity_binding_id: v })}
                hint={!editSourceForm.identity_binding_id && (
                  <InheritedHint
                    setting={sourceEffective?.identity_binding_id}
                    ownLevel="inventory-source"
                    describe={v => bindingLabel(bindingOptions, v)}
                    testId="source-identity-binding-inherited"
                  />
                )}
              />
              {sourcePool.isError && (
                <ReadError message="Could not load the source's execution pool" retry={() => { void sourcePool.refetch(); }} fetching={sourcePool.isFetching} />
              )}
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox classicLook="native"
                id="edit-source-overwrite"
                checked={editSourceForm.overwrite ?? false}
                onCheckedChange={(v) => setEditSourceForm({ ...editSourceForm, overwrite: v === true })}
              />
              <Label variant="choice" htmlFor="edit-source-overwrite">Overwrite (remove hosts and groups this source no longer reports)</Label>
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox classicLook="native"
                id="edit-source-overwrite-vars"
                checked={editSourceForm.overwrite_vars ?? false}
                onCheckedChange={(v) => setEditSourceForm({ ...editSourceForm, overwrite_vars: v === true })}
              />
              <Label variant="choice" htmlFor="edit-source-overwrite-vars">Overwrite variables (replace host variables instead of merging)</Label>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-source-verbosity">Sync verbosity</Label>
              <Select
                value={String(editSourceForm.verbosity ?? 0)}
                onValueChange={(value) => setEditSourceForm({ ...editSourceForm, verbosity: Number(value) })}
              >
                <SelectTrigger id="edit-source-verbosity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">0 (normal)</SelectItem>
                  <SelectItem value="1">1 (-v)</SelectItem>
                  <SelectItem value="2">2 (-vv)</SelectItem>
                  <SelectItem value="3">3 (-vvv)</SelectItem>
                  <SelectItem value="4">4 (-vvvv)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox classicLook="native"
                id="edit-source-enabled"
                checked={editSourceForm.enabled}
                onCheckedChange={(v) => setEditSourceForm({ ...editSourceForm, enabled: v === true })}
              />
              <Label variant="choice" htmlFor="edit-source-enabled">Source enabled</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditSourceDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleUpdateSource(); }}
              disabled={editingSource || (editNeedsCredentials && credentialsFailed) || (editSourceForm.type === 'gcp' && !editSourceProjects.trim())}
            >
              {editingSource && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
