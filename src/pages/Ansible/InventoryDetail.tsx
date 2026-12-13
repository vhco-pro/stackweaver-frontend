// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { 
  ansibleInventoriesApi, 
  ansibleHostsApi,
  ansibleGroupsApi,
  ansibleInventorySourcesApi,
  ansibleCredentialsApi,
  type AnsibleInventory,
  type AnsibleInventoryHost,
  type AnsibleInventoryGroup,
  type AnsibleInventorySource,
  type AnsibleCredential,
  type InventorySourceType,
  type CreateInventorySourceInput,
} from '@/api/ansible';
import { 
  getAnsibleInventoryFromJsonApi,
  getAnsibleHostFromJsonApi,
  getAnsibleGroupFromJsonApi,
  getAnsibleInventorySourceFromJsonApi,
  getAnsibleCredentialFromJsonApi,
} from '@/utils/ansible-jsonapi';
import type { JsonApiResource } from '@/utils/jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import { Pager } from '@/components/ui/pager';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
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
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ArrowLeft,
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
  Clock,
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
import { effectivePermissionsQuery } from '@/hooks/usePermissions';
import { InventorySyncsCard } from '@/components/ansible/InventorySyncsCard';
import { RunCommandDialog } from '@/components/ansible/RunCommandDialog';
import { changedHostFields, type HostEditForm } from './hostEditChanges';
import { getVcsProviderIcon, getVcsRepoUrl, getVcsFileUrl } from '@/lib/vcs';
import { InventoryFileViewer } from '@/components/code/InventoryFileViewer';
import { toast } from 'sonner';
import { effectiveSettingsApi } from '@/api/runPlacement';
import { IdentityBindingSelect, InheritedBindingHint, InheritedHint, RunImageSelect } from '@/components/settings/RunPlacementFields';
import { useIdentityBindingOptions, useRunImages } from '@/hooks/useRunPlacement';
import { bindingLabel, formatSeconds, runImageLabel } from '@/lib/runPlacement';
import { dangerOutline } from '@/lib/surfaces';
import { detectDynamicInventoryPlugin, type DynamicInventoryPlugin } from '@/utils/dynamic-inventory';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface InventoryDetailData {
  inventory: AnsibleInventory;
  vcsConnections: VCSConnection[];
  hosts: AnsibleInventoryHost[];
  groups: (AnsibleInventoryGroup & { hostIds?: string[] })[];
  hostsTotal: number;
  groupsTotal: number;
  sources: AnsibleInventorySource[];
  credentials: AnsibleCredential[];
  allCredentials: AnsibleCredential[];
  hasAzureOIDC: boolean;
  azureOIDCConfig: AzureOIDCConfiguration | null;
}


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

/**
 * Collapsible amber card showing a sync's stderr warnings, rendered at the top
 * of the Syncs tab (warnings are diagnostic - sync failures stay as red
 * banners in the hosts view because they mean the host list is stale).
 */
function SyncWarningCard({ title, log }: { title: string; log: string }) {
  const [open, setOpen] = useState(true);
  return (
    <Card className="bg-amber-500/5 border-amber-500/20">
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
    </Card>
  );
}

export default function InventoryDetail() {
  const { orgName, inventoryId } = useParams<{ orgName: string; inventoryId: string }>();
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
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', description: '', source_vars: '', constructed_limit: '', input_inventory_ids: [] as string[], identity_binding_id: '' });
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
  const [hostForm, setHostForm] = useState({
    name: '',
    description: '',
    hostname: '',
    port: 22,
  });

  // Edit host state
  const [editHostDialogOpen, setEditHostDialogOpen] = useState(false);
  const [editingHost, setEditingHost] = useState(false);
  const [hostToEdit, setHostToEdit] = useState<AnsibleInventoryHost | null>(null);
  const [editHostOpened, setEditHostOpened] = useState<HostEditForm>({ name: '', description: '', hostname: '', port: 22, enabled: true });
  const [editHostForm, setEditHostForm] = useState({
    name: '',
    description: '',
    hostname: '',
    port: 22,
    enabled: true,
  });

  // Add group state
  const [addGroupDialogOpen, setAddGroupDialogOpen] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupForm, setGroupForm] = useState({
    name: '',
    description: '',
  });

  // Add source state (for dynamic inventories)
  const [addSourceDialogOpen, setAddSourceDialogOpen] = useState(false);
  const [runCommandOpen, setRunCommandOpen] = useState(false);
  // Prefills the dialog's limit field when launched from a host card ('' = whole inventory).
  const [runCommandLimit, setRunCommandLimit] = useState('');
  
  // Edit source state
  const [editSourceDialogOpen, setEditSourceDialogOpen] = useState(false);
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
    hostname_var: 'public_ip',
    enabled: true,
  });
  const [editAzureAuthMethod, setEditAzureAuthMethod] = useState<AzureAuthMethod>('credential');

  // Azure auth method state
  const [azureAuthMethod, setAzureAuthMethod] = useState<AzureAuthMethod>('credential');
  
  // Sync state (for VCS inventories)
  const [syncing, setSyncing] = useState(false);
  const [addingSource, setAddingSource] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  
  // File content state (for VCS inventories)
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [fileContentLoading, setFileContentLoading] = useState(false);
  const [fileContentError, setFileContentError] = useState<string | null>(null);
  const [sourceForm, setSourceForm] = useState<CreateInventorySourceInput>({
    name: '',
    description: '',
    type: 'aws',
    credential_id: '',
    config: {},
    update_on_launch: true,
    group_by_region: true,
    hostname_var: 'public_ip',
    enabled: true,
  });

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
  const { isLoading: loading, data: queryData, refetch } = useQuery({
    queryKey: ['inventoryDetail', inventoryId, orgName],
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const syncing = data.inventory.last_sync_status === 'syncing'
        || data.sources.some((src) => src.status === 'syncing');
      return syncing ? 4000 : false;
    },
    queryFn: async (): Promise<InventoryDetailData> => {
      const invRes = await ansibleInventoriesApi.get(inventoryId!);
      const inv = getAnsibleInventoryFromJsonApi(invRes.data);

      const [hostsAll, groupsAll, sourcesRes, vcsConnsResult, azureOIDCResult, credsResult] = await Promise.all([
        fetchAllPages((page, pageSize) => ansibleHostsApi.list(inventoryId!, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansibleGroupsApi.list(inventoryId!, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansibleInventorySourcesApi.list(inventoryId!, { page, pageSize })),
        vcsConnectionsApi.list(orgName ?? '').catch(() => [] as VCSConnection[]),
        listAzureOIDCConfigsIfReadable(),
        ansibleCredentialsApi.list(orgName!).catch((err: unknown) => {
          console.warn('Failed to load credentials:', err);
          return { data: [] as JsonApiResource[] };
        }),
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

      const allCreds = (credsResult.data || []).map(getAnsibleCredentialFromJsonApi);
      const filteredCreds = allCreds.filter(c => ['aws', 'azure', 'gcp', 'vmware'].includes(c.type));

      return {
        inventory: inv,
        vcsConnections: vcsConns,
        hosts: hostsData,
        groups: groupsData,
        hostsTotal: hostsAll.total,
        groupsTotal: groupsAll.total,
        sources: sourcesData,
        credentials: filteredCreds,
        allCredentials: allCreds,
        hasAzureOIDC: hasOIDC,
        azureOIDCConfig: oidcConfig,
      };
    },
    enabled: !!inventoryId && !!orgName,
  });

  // Derive server data from query result
  const inventory = queryData?.inventory ?? null;
  const vcsConnections = queryData?.vcsConnections ?? [];
  // Wrap in useMemo so the array identity is stable across renders - these feed the filter/
  // membership useMemos below, which would otherwise recompute every render.
  const hosts = useMemo(() => queryData?.hosts ?? [], [queryData?.hosts]);
  const groups = useMemo(() => queryData?.groups ?? [], [queryData?.groups]);
  const hostsTotal = queryData?.hostsTotal ?? 0;
  const groupsTotal = queryData?.groupsTotal ?? 0;
  const sources = queryData?.sources ?? [];
  const credentials = queryData?.credentials ?? [];
  const allCredentials = queryData?.allCredentials ?? [];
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
    setEditForm({ name: inventory.name, description: inventory.description || '', source_vars: inventory.source_vars || '', constructed_limit: inventory.constructed_limit || '', input_inventory_ids: (inventory.input_inventories || []).map((i) => i.id), identity_binding_id: inventory.identity_binding_id || '' });
    setInlineDescription(inventory.description || '');
    if (inventory.type === 'dynamic') {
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

    setSaving(true);
    try {
      await ansibleInventoriesApi.update(inventory.id, {
        name: editForm.name,
        description: editForm.description || undefined,
        ...(inventory.type === 'constructed' ? {
          source_vars: editForm.source_vars,
          constructed_limit: editForm.constructed_limit,
          input_inventory_ids: editForm.input_inventory_ids,
        } : {}),
        ...(inventory.type === 'vcs' ? { identity_binding_id: editForm.identity_binding_id } : {}),
      });
      await refetch();
      setEditDialogOpen(false);
      toast.success('Inventory updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update inventory:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to update inventory';
      toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInlineDescription = async () => {
    if (!inventory) return;

    setSavingDescription(true);
    try {
      await ansibleInventoriesApi.update(inventory.id, {
        name: inventory.name,
        description: inlineDescription.trim() || undefined,
      });
      await refetch();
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

  const handleAddHost = async () => {
    // Auto-fill name from hostname if left blank
    const effectiveName = hostForm.name.trim() || hostForm.hostname.trim();
    
    if (!inventoryId || !effectiveName) {
      toast.error('Host name or hostname is required');
      return;
    }

    setAddingHost(true);
    try {
      await ansibleHostsApi.create(inventoryId, {
        name: effectiveName,
        description: hostForm.description || undefined,
        hostname: hostForm.hostname || undefined,
        port: hostForm.port || 22,
      });
      await refetch();
      setAddHostDialogOpen(false);
      setHostForm({ name: '', description: '', hostname: '', port: 22 });
      toast.success('Host added successfully');
    } catch (err: unknown) {
      console.error('Failed to add host:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to add host';
      toast.error(errorMessage);
    } finally {
      setAddingHost(false);
    }
  };

  const handleDeleteHost = async (hostId: string) => {
    try {
      await ansibleHostsApi.delete(hostId);
      await refetch();
      toast.success('Host deleted');
    } catch (err: unknown) {
      console.error('Failed to delete host:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to delete host');
    }
  };

  const hostEditForm = (host: AnsibleInventoryHost): HostEditForm => ({
    name: host.name,
    description: host.description || '',
    hostname: host.hostname || '',
    port: host.port || 22,
    enabled: host.enabled !== false,
  });

  // Each open or dismissal of the host editor starts a new session. A save or its recovery acts on
  // the dialog only while its session is current, so a late answer never reopens or closes a dialog
  // the person dismissed or opened for another host (#1165, D5, R-6 F-01).
  const hostEditSession = useRef(0);

  const openHostEditor = (host: AnsibleInventoryHost) => {
    hostEditSession.current += 1;
    const form = hostEditForm(host);
    setHostToEdit(host);
    setEditHostOpened(form);
    setEditHostForm(form);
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
  // from there and never resends a value the save may already have written (#1165, D5).
  const recoverHostEditor = async (hostId: string, session: number) => {
    try {
      const doc = await ansibleHostsApi.get(hostId);
      if (hostEditSession.current === session) {
        const stored = getAnsibleHostFromJsonApi(doc.data);
        openHostEditor(stored);
        toast.warning('The save may have been applied. The form now shows what is stored.');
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

    // Only the fields the person changed are sent (#1165, D5).
    const changes = changedHostFields(editHostOpened, editHostForm);
    if (Object.keys(changes).length === 0) {
      closeHostEditor();
      return;
    }
    setEditingHost(true);
    const session = hostEditSession.current;
    const current = () => hostEditSession.current === session;
    try {
      await ansibleHostsApi.update(hostToEdit.id, changes);
      await refetch();
      if (current()) {
        closeHostEditor();
      }
      toast.success('Host updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update host:', err);
      const status = (err as { status?: number }).status;
      // No response, a timeout or a 5xx answer leaves the outcome unknown: the write may have
      // committed, so the editor reads the host back rather than keep a draft a resend would
      // apply over a later edit (#1165, D5, R-5 F-03).
      if (status === undefined || status >= 500) {
        await recoverHostEditor(hostToEdit.id, session);
      } else {
        if (current()) {
          toast.error(err instanceof Error ? err.message : 'Failed to update host');
        }
        await refetch();
      }
    } finally {
      setEditingHost(false);
    }
  };

  const handleToggleHostEnabled = async (host: AnsibleInventoryHost) => {
    try {
      // Toggle the enabled state: if enabled (or undefined which means enabled), disable it; otherwise enable it
      const newEnabledState = host.enabled !== false ? false : true;
      await ansibleHostsApi.update(host.id, {
        enabled: newEnabledState,
      });
      await refetch();
      toast.success(`Host ${newEnabledState ? 'enabled' : 'disabled'}`);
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
      credential_id: method === 'credential' ? (form.credential_id || undefined) : clearValue,
    };
  };

  const handleAddSource = async () => {
    if (!inventoryId || !sourceForm.name.trim()) {
      toast.error('Source name is required');
      return;
    }

    setAddingSource(true);
    try {
      await ansibleInventorySourcesApi.create(inventoryId, withAzureAuth(sourceForm, azureAuthMethod, undefined));
      await refetch();
      setAddSourceDialogOpen(false);
      setSourceForm({
        name: '',
        description: '',
        type: 'aws',
        credential_id: '',
        config: {},
        update_on_launch: true,
        group_by_region: true,
        hostname_var: 'public_ip',
        enabled: true,
      });
      toast.success('Inventory source added successfully');
    } catch (err: unknown) {
      console.error('Failed to add inventory source:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to add inventory source');
    } finally {
      setAddingSource(false);
    }
  };

  const handleSync = async () => {
    if (!inventoryId || !inventory) return;

    setSyncing(true);
    try {
      await ansibleInventoriesApi.sync(inventoryId);
      toast.success('Inventory sync started');

      // Poll for updated inventory status (sync is async)
      let pollCount = 0;
      const maxPolls = 30; // 30 polls * 2 seconds = 60 seconds max
      const pollInterval = setInterval(() => {
        void (async () => {
          pollCount++;
          try {
            const refreshed = await ansibleInventoriesApi.get(inventoryId);
            const updated = getAnsibleInventoryFromJsonApi(refreshed.data);

            // Refetch all data to keep query cache in sync
            void refetch();

            // If sync is complete (not syncing anymore), stop polling
            if (updated.last_sync_status && updated.last_sync_status !== 'syncing') {
              clearInterval(pollInterval);
              setSyncing(false);
              if (updated.last_sync_status === 'successful') {
                const hostCount = updated.last_sync_hosts_discovered ?? 0;
                if (hostCount > 0) {
                  toast.success(`Inventory synced successfully - ${hostCount} host${hostCount === 1 ? '' : 's'} discovered`);
                } else {
                  toast.warning('Inventory synced successfully but 0 hosts were discovered. Check the inventory plugin configuration and authentication.');
                }
              } else if (updated.last_sync_status === 'failed') {
                toast.error(`Inventory sync failed: ${updated.last_sync_error || 'Unknown error'}`);
              } else if (updated.last_sync_status === 'canceled') {
                toast.warning(`Inventory sync canceled: ${updated.last_sync_error || 'no reason recorded'}`);
              } else {
                // Fallback for any other status
                toast.info(`Inventory sync completed with status: ${updated.last_sync_status}`);
              }
            } else if (pollCount >= maxPolls) {
              // Timeout - stop polling
              clearInterval(pollInterval);
              setSyncing(false);
              toast.warning('Sync is taking longer than expected');
            }
          } catch (err) {
            console.warn('Failed to refresh inventory after sync:', err);
            clearInterval(pollInterval);
            setSyncing(false);
          }
        })();
      }, 2000); // Poll every 2 seconds
    } catch (err: unknown) {
      console.error('Failed to sync inventory:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to sync inventory';
      toast.error(errorMessage);
      setSyncing(false);
    }
  };

  const handleSyncSource = async (sourceId: string) => {
    setSyncingSourceId(sourceId);
    try {
      await ansibleInventorySourcesApi.sync(sourceId);
      toast.success('Sync started');

      // Poll for updated status (sync runs async in the runner)
      let pollCount = 0;
      const maxPolls = 30; // 30 polls × 2s = 60s max
      const pollInterval = setInterval(() => {
        void (async () => {
          pollCount++;
          try {
            const sourcesRes = await fetchAllPages((page, pageSize) => ansibleInventorySourcesApi.list(inventoryId!, { page, pageSize }));
            const updatedSources = sourcesRes.items.map(getAnsibleInventorySourceFromJsonApi);

            const syncedSource = updatedSources.find(s => s.id === sourceId);
            if (syncedSource && syncedSource.status !== 'syncing') {
              clearInterval(pollInterval);
              setSyncingSourceId(null);

              // Refetch all data to keep query cache in sync
              void refetch();

              if (syncedSource.status === 'successful') {
                const hostCount = syncedSource.hosts_count ?? 0;
                if (hostCount > 0) {
                  toast.success(`Source synced - ${hostCount} host${hostCount === 1 ? '' : 's'} discovered`);
                } else {
                  toast.warning('Source synced but 0 hosts discovered. Check configuration and authentication.');
                }
              } else if (syncedSource.status === 'failed') {
                toast.error(`Source sync failed: ${syncedSource.last_sync_error || 'Unknown error'}`);
              } else if (syncedSource.status === 'canceled') {
                toast.warning(`Source sync canceled: ${syncedSource.last_sync_error || 'no reason recorded'}`);
              }
            } else {
              // Still syncing - refetch to update UI with intermediate state
              void refetch();

              if (pollCount >= maxPolls) {
                clearInterval(pollInterval);
                setSyncingSourceId(null);
                toast.warning('Sync is taking longer than expected');
              }
            }
          } catch (err) {
            console.warn('Failed to poll source sync status:', err);
            clearInterval(pollInterval);
            setSyncingSourceId(null);
          }
        })();
      }, 2000);
    } catch (err: unknown) {
      console.error('Failed to sync inventory source:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to sync inventory source');
      setSyncingSourceId(null);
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
    setEditSourceForm({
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
      enabled: source.enabled,
      sync_schedule: source.sync_schedule || undefined,
    });
    // Auth method is persisted in the config; fall back to inferring from credential presence for
    // sources created before auth_method existed.
    const storedMethod = (source.config?.auth_method as AzureAuthMethod | undefined);
    if (source.type === 'azure') {
      if (storedMethod) {
        setEditAzureAuthMethod(storedMethod);
      } else {
        setEditAzureAuthMethod(source.credential_id ? 'credential' : (hasAzureOIDC ? 'oidc' : 'credential'));
      }
    }
    setEditSourceDialogOpen(true);
  };

  const handleUpdateSource = async () => {
    if (!sourceToEdit || !editSourceForm.name.trim()) {
      toast.error('Source name is required');
      return;
    }

    setEditingSource(true);
    try {
      // Persist auth_method into config and clear the credential for keyless modes ('' = clear).
      const updateData: Partial<CreateInventorySourceInput> = withAzureAuth(editSourceForm, editAzureAuthMethod, '');
      await ansibleInventorySourcesApi.update(sourceToEdit.id, updateData);
      await refetch();
      setEditSourceDialogOpen(false);
      setSourceToEdit(null);
      toast.success('Inventory source updated');
    } catch (err: unknown) {
      console.error('Failed to update inventory source:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update inventory source');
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

  const getSourceStatusBadge = (status: string) => {
    switch (status) {
      case 'successful':
        return <Badge variant="default" className="bg-green-600"><Check className="h-3 w-3 mr-1" />Synced</Badge>;
      case 'syncing':
        return <Badge variant="secondary"><Loader2 className="h-3 w-3 mr-1 animate-spin" />Syncing</Badge>;
      case 'failed':
        return <Badge variant="destructive"><AlertCircle className="h-3 w-3 mr-1" />Failed</Badge>;
      case 'canceled':
        return <Badge variant="outline" className="text-amber-600 dark:text-amber-400 border-amber-500/40"><Ban className="h-3 w-3 mr-1" />Canceled</Badge>;
      default:
        return <Badge variant="outline"><Clock className="h-3 w-3 mr-1" />Never Synced</Badge>;
    }
  };

  // Load file content when switching to content tab
  const loadFileContent = async () => {
    if (!inventory || !inventory.vcs_connection_id || !inventory.vcs_repository || !inventory.inventory_path) return;
    
    setFileContentLoading(true);
    setFileContentError(null);
    try {
      // Parse owner/repo from vcs_repository (format: "owner/repo")
      const [owner, repo] = inventory.vcs_repository.split('/');
      if (!owner || !repo) {
        throw new Error('Invalid repository format');
      }
      
      const res = await vcsConnectionsApi.getFileContent(
        inventory.vcs_connection_id,
        owner,
        repo,
        inventory.inventory_path,
        inventory.vcs_branch
      );
      setFileContent(res.content);
    } catch (err: unknown) {
      console.error('Failed to load file content:', err);
      setFileContentError(err instanceof Error ? err.message : 'Failed to load file content');
    } finally {
      setFileContentLoading(false);
    }
  };

  // Handle tab change
  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    if (tab === 'content' && !fileContent && !fileContentLoading) {
      void loadFileContent();
    }
  };

  // Resolve the VCS connection for this inventory (needed for provider-aware URLs)
  const inventoryVcsConn = vcsConnections.find(c => c.id === inventory?.vcs_connection_id);

  // Detect if this VCS inventory is a dynamic inventory plugin
  const dynamicPlugin: DynamicInventoryPlugin | null = inventory?.type === 'vcs'
    ? detectDynamicInventoryPlugin(inventory.inventory_path, fileContent)
    : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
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
            <p
              className="text-muted-foreground cursor-pointer hover:text-foreground transition-colors"
              onClick={() => {
                setInlineDescription(inventory.description || '');
                setIsEditingDescription(true);
              }}
            >
              {inventory.description || 'add description'}
            </p>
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
              credentials={allCredentials}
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
            <Dialog open={editDialogOpen} onOpenChange={(open) => {
                if (open && inventory) {
                  setEditForm({ name: inventory.name, description: inventory.description || '', source_vars: inventory.source_vars || '', constructed_limit: inventory.constructed_limit || '', input_inventory_ids: (inventory.input_inventories || []).map((i) => i.id), identity_binding_id: inventory.identity_binding_id || '' });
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
                    Update the inventory name and description.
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
                  {inventory.type === 'constructed' && (
                    <>
                      <div className="space-y-2">
                        <Label>Input inventories (in order)</Label>
                        <div className="max-h-40 overflow-y-auto rounded-md border divide-y">
                          {allInventories.filter((inv) => inv.type !== 'constructed' && inv.id !== inventory.id).map((inv) => {
                            const idx = editForm.input_inventory_ids.indexOf(inv.id);
                            return (
                              <label key={inv.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                                <input
                                  type="checkbox"
                                  className="rounded-sm border-gray-300"
                                  checked={idx >= 0}
                                  onChange={(e) => {
                                    setEditForm({
                                      ...editForm,
                                      input_inventory_ids: e.target.checked
                                        ? [...editForm.input_inventory_ids, inv.id]
                                        : editForm.input_inventory_ids.filter((id) => id !== inv.id),
                                    });
                                  }}
                                />
                                <span className="flex-1 truncate">{inv.name}</span>
                                {idx >= 0 && <Badge variant="secondary">#{idx + 1}</Badge>}
                              </label>
                            );
                          })}
                        </div>
                        <p className="text-xs text-muted-foreground">Changes apply on the next rebuild.</p>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="edit-source-vars">Constructed rules (YAML)</Label>
                        <Textarea
                          id="edit-source-vars"
                          className="font-mono text-xs min-h-32"
                          value={editForm.source_vars}
                          onChange={(e) => setEditForm({ ...editForm, source_vars: e.target.value })}
                        />
                        <p className="text-xs text-muted-foreground">
                          compose / groups / keyed_groups for ansible.builtin.constructed. Takes effect on the next rebuild.
                        </p>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="edit-constructed-limit">Limit</Label>
                        <Input
                          id="edit-constructed-limit"
                          value={editForm.constructed_limit}
                          onChange={(e) => setEditForm({ ...editForm, constructed_limit: e.target.value })}
                        />
                      </div>
                    </>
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
                      <IdentityBindingSelect
                        id="edit-inventory-identity-binding"
                        orgName={orgName || ''}
                        inventoryId={inventory.id}
                        value={editForm.identity_binding_id}
                        onChange={v => setEditForm({ ...editForm, identity_binding_id: v })}
                        hint={!editForm.identity_binding_id && (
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
                {forceDeleteDetail ? (
                  <div className="rounded-md border border-red-500/20 bg-red-500/5 p-3 text-sm text-muted-foreground">
                    Force delete removes the inventory <span className="font-medium text-foreground">and everything built on it</span>:
                    its job templates (with their jobs, schedules, and notification attachments),
                    jobs run against it, its sources and sync history, and any workflow steps that
                    run those templates. Constructed inventories using it as an input lose that
                    input. This cannot be undone.
                  </div>
                ) : (
                  <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                      <Label htmlFor="confirm-name">Inventory Name</Label>
                      <Input
                        id="confirm-name"
                        value={confirmName}
                        onChange={(e) => setConfirmName(e.target.value)}
                        placeholder={inventory.name}
                        disabled={deleting}
                        className="font-mono"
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
                  {forceDeleteDetail ? (
                    <Button
                      variant="destructive"
                      onClick={() => { void handleDelete(true); }}
                      disabled={deleting}
                    >
                      {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Force Delete Everything
                    </Button>
                  ) : (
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

      {/* Unified bar: view selector (tabs carry the counts) + Type / Last Sync info + the
          contextual Add action - folds the old stat-card grid and the separate tab row into one. */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        <Card>
          <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 p-2">
            {/* Tabs styled to blend into the bar: transparent track, active = subtle highlight */}
            <TabsList className="h-auto gap-1 bg-transparent p-0">
              <TabsTrigger value="hosts" className="gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none">
                <Server className="h-4 w-4 text-blue-500" />
                <span className="font-bold text-foreground">
                  {normalizedQuery ? filteredHosts.length : hostsTotal}
                </span>
                {normalizedQuery && <span className="text-muted-foreground">/{hostsTotal}</span>}
                Hosts
              </TabsTrigger>
              <TabsTrigger value="groups" className="gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none">
                <FolderTree className="h-4 w-4 text-green-500" />
                <span className="font-bold text-foreground">
                  {normalizedQuery ? filteredGroups.length : groupsTotal}
                </span>
                {normalizedQuery && <span className="text-muted-foreground">/{groupsTotal}</span>}
                Groups
              </TabsTrigger>
              {inventory.type === 'vcs' && (
                <TabsTrigger value="content" className="gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none">
                  <FileText className="h-4 w-4 text-purple-500" />
                  Content
                </TabsTrigger>
              )}
              {inventory.type === 'dynamic' && (
                <TabsTrigger value="sources" className="gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none">
                  <Cloud className="h-4 w-4 text-cyan-500" />
                  <span className="font-bold text-foreground">{sources.length}</span>
                  Sources
                </TabsTrigger>
              )}
              {inventory.type !== 'static' && (
                <TabsTrigger value="syncs" className="gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none">
                  <RefreshCw className="h-4 w-4 text-amber-500" />
                  Syncs
                </TabsTrigger>
              )}
            </TabsList>

            <div className="hidden sm:block h-5 w-px bg-border" />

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
                      onClick={() => { handleTabChange('syncs'); }}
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
                onClick={() => { handleTabChange('syncs'); }}
              >
                <AlertCircle className="h-4 w-4 text-amber-500" />
              </button>
            )}

            {/* Contextual action - mirrors the active tab (replaces the per-tab Add buttons) */}
            <div className="ml-auto flex items-center gap-2">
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
              {activeTab === 'sources' && (
                <GradientButton ramp="app" emphasis="secondary" className="w-auto" size="sm" onClick={() => setAddSourceDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  Add Source
                </GradientButton>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Search hosts and groups - filters both tabs at once */}
        {(hosts.length > 0 || groups.length > 0) && (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search hosts and groups..."
              aria-label="Search hosts and groups"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHostsPage(1);
                setGroupsPage(1);
              }}
              className="pl-9 pr-9"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                onClick={() => { setSearchQuery(''); }}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* Hosts Tab */}
        <TabsContent value="hosts" className="space-y-4">
          {/* Dynamic inventory info banner */}
          {inventory.type === 'dynamic' && (
            <Card className="bg-blue-500/5 border-blue-500/20">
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
            </Card>
          )}

          {/* Sync error banners for dynamic inventories (from sources) */}
          {inventory.type === 'dynamic' && sources.filter(s => s.status === 'failed' && s.last_sync_error).map(source => (
            <Card key={`err-${source.id}`} className="bg-red-500/5 border-red-500/20">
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
            </Card>
          ))}

          {/* VCS inventory info banner */}
          {inventory.type === 'vcs' && (
            <Card className={dynamicPlugin
              ? `${dynamicPlugin.bgClassLight} ${dynamicPlugin.borderClass}`
              : 'bg-purple-500/5 border-purple-500/20'
            }>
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
                        ? `Hosts are automatically discovered from ${dynamicPlugin.provider === 'azure' ? 'Azure' : dynamicPlugin.provider === 'aws' ? 'AWS' : 'GCP'} and cached locally. Click "Sync from VCS" to refresh.${hasAzureOIDC && dynamicPlugin.provider === 'azure' ? ' Authenticated via OIDC Workload Identity.' : ''}`
                        : 'This inventory is loaded from a Git repository. Hosts and groups are automatically parsed from the inventory file.'
                      }
                    </p>
                    <div className="space-y-2">
                      {inventory.vcs_repository && (() => {
                        const repoUrl = getVcsRepoUrl(inventoryVcsConn?.provider ?? '', inventory.vcs_repository, inventoryVcsConn?.account_name);
                        const accentClass = dynamicPlugin ? `${dynamicPlugin.textClass} ${dynamicPlugin.darkTextClass}` : 'text-purple-600 dark:text-purple-400';
                        return (
                          <div className="flex items-center gap-2 text-sm">
                            {getVcsProviderIcon(inventoryVcsConn?.provider ?? '', 'h-4 w-4 text-muted-foreground shrink-0')}
                            <span className="text-muted-foreground">Repository:</span>
                            {repoUrl ? (
                              <a href={repoUrl} target="_blank" rel="noopener noreferrer"
                                className={`${accentClass} hover:underline font-medium flex items-center gap-1`}>
                                {inventory.vcs_repository}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="font-medium">{inventory.vcs_repository}</span>
                            )}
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
                          <a
                            href={getVcsFileUrl(inventoryVcsConn?.provider ?? '', inventory.vcs_repository || '', inventory.vcs_branch || 'main', inventory.inventory_path, inventoryVcsConn?.account_name) ?? '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`${dynamicPlugin ? `${dynamicPlugin.textClass} ${dynamicPlugin.darkTextClass}` : 'text-purple-600 dark:text-purple-400'} hover:underline font-medium flex items-center gap-1`}
                          >
                            {inventory.inventory_path}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}
                      {dynamicPlugin && hasAzureOIDC && dynamicPlugin.provider === 'azure' && (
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
            </Card>
          )}

          {/* Sync error/warning for VCS inventories */}
          {inventory.type === 'vcs' && (inventory.last_sync_status === 'failed' || inventory.last_sync_status === 'canceled') && inventory.last_sync_error && (
            <Card className={inventory.last_sync_status === 'canceled' ? 'bg-amber-500/5 border-amber-500/20' : 'bg-red-500/5 border-red-500/20'}>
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
            </Card>
          )}

          {/* Add Host dialog - opened from the toolbar action in the bar above */}
          {inventory.type === 'static' && (
              <Dialog open={addHostDialogOpen} onOpenChange={setAddHostDialogOpen}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Host</DialogTitle>
                    <DialogDescription>
                      Add a new host to this inventory.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="host-name">Name</Label>
                      <Input
                        id="host-name"
                        placeholder="web-server-01 (auto-filled from hostname if blank)"
                        value={hostForm.name}
                        onChange={(e) => setHostForm({ ...hostForm, name: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">
                        Leave blank to use hostname/IP as name
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="host-hostname">Hostname / IP *</Label>
                      <Input
                        id="host-hostname"
                        placeholder="192.168.1.100"
                        value={hostForm.hostname}
                        onChange={(e) => setHostForm({ ...hostForm, hostname: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="host-port">SSH Port</Label>
                      <Input
                        id="host-port"
                        type="number"
                        value={hostForm.port}
                        onChange={(e) => setHostForm({ ...hostForm, port: parseInt(e.target.value) || 22 })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="host-description">Description</Label>
                      <Textarea
                        id="host-description"
                        placeholder="Production web server"
                        value={hostForm.description}
                        onChange={(e) => setHostForm({ ...hostForm, description: e.target.value })}
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setAddHostDialogOpen(false)}>
                      Cancel
                    </Button>
                    <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleAddHost(); }} disabled={addingHost}>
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
                return (
                <Card
                  key={host.id}
                  className={`group ${inventory.type === 'static' ? 'cursor-pointer hover:border-primary/50' : ''} transition-colors`}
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
                          <div className="font-medium text-base mb-1">{host.name}</div>
                          <div className="text-sm text-muted-foreground">
                            {host.hostname || host.name}:{host.port || 22}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Run command on host"
                          className="h-8 w-8 opacity-0 group-hover:opacity-100"
                          title="Run command on this host"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRunCommandLimit(host.name);
                            setRunCommandOpen(true);
                          }}
                        >
                          <Terminal className="h-4 w-4" />
                        </Button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleHostEnabled(host);
                          }}
                          className="cursor-pointer"
                        >
                          <Badge variant={host.enabled !== false ? 'default' : 'secondary'} className="text-xs">
                            {host.enabled !== false ? 'Enabled' : 'Disabled'}
                          </Badge>
                        </button>
                        {/* Only show edit/delete for static inventories */}
                        {inventory.type === 'static' && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Host actions"
                                className="h-8 w-8 opacity-0 group-hover:opacity-100"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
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
                  </CardContent>
                </Card>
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
                    <div className="space-y-2">
                      <Label htmlFor="group-name">Name *</Label>
                      <Input
                        id="group-name"
                        placeholder="webservers"
                        value={groupForm.name}
                        onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                      />
                    </div>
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
                    <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleAddGroup(); }} disabled={addingGroup}>
                      {addingGroup && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Add Group
                    </GradientButton>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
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
                                className="h-8 w-8 opacity-0 group-hover:opacity-100 shrink-0"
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
                    <p className="text-muted-foreground">{fileContentError}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { void loadFileContent(); }}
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

        {/* Syncs Tab (sync run history - VCS and dynamic inventories) */}
        {inventory.type !== 'static' && (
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

        {/* Sources Tab (for dynamic inventories) */}
        {inventory.type === 'dynamic' && (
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
                        onValueChange={(value: InventorySourceType) => setSourceForm({ ...sourceForm, type: value })}
                      >
                        <SelectTrigger>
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
                    {/* Azure Auth Method Selection */}
                    {sourceForm.type === 'azure' && (
                      <div className="space-y-2">
                        <Label>Authentication Method</Label>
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
                          <SelectTrigger>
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
                        <p className="text-xs text-muted-foreground">
                          {AZURE_AUTH_OPTIONS.find((o) => o.value === azureAuthMethod)?.hint}
                        </p>
                        {azureAuthMethod === 'managed_identity' && (
                          <div className="space-y-1">
                            <Label htmlFor="source-mi-client-id" className="text-xs">User-assigned client ID (optional)</Label>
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
                    {!(sourceForm.type === 'azure' && azureAuthMethod !== 'credential') && (
                      <div className="space-y-2">
                        <Label htmlFor="source-credential">Cloud Credential</Label>
                        <Select 
                          value={sourceForm.credential_id || 'none'} 
                          onValueChange={(value) => setSourceForm({ ...sourceForm, credential_id: value === 'none' ? undefined : value })}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select credential (optional)" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">None (use environment)</SelectItem>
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
                        <p className="text-xs text-muted-foreground">
                          Select a cloud credential or leave empty to use environment variables.
                        </p>
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="source-hostname">Hostname Variable</Label>
                      <Select 
                        value={sourceForm.hostname_var || 'public_ip'} 
                        onValueChange={(value) => setSourceForm({ ...sourceForm, hostname_var: value })}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select hostname source" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="public_ip">Public IP</SelectItem>
                          <SelectItem value="private_ip">Private IP</SelectItem>
                          <SelectItem value="name">Instance Name</SelectItem>
                          <SelectItem value="dns_name">DNS Name</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-3">
                      <Label>Grouping Options</Label>
                      <div className="flex items-center space-x-2">
                        <input
                          type="checkbox"
                          id="group-by-region"
                          checked={sourceForm.group_by_region}
                          onChange={(e) => setSourceForm({ ...sourceForm, group_by_region: e.target.checked })}
                          className="rounded-sm border-gray-300"
                        />
                        <label htmlFor="group-by-region" className="text-sm">Group by region</label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <input
                          type="checkbox"
                          id="group-by-az"
                          checked={sourceForm.group_by_availability_zone}
                          onChange={(e) => setSourceForm({ ...sourceForm, group_by_availability_zone: e.target.checked })}
                          className="rounded-sm border-gray-300"
                        />
                        <label htmlFor="group-by-az" className="text-sm">Group by availability zone</label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <input
                          type="checkbox"
                          id="group-by-instance-id"
                          checked={sourceForm.group_by_instance_id}
                          onChange={(e) => setSourceForm({ ...sourceForm, group_by_instance_id: e.target.checked })}
                          className="rounded-sm border-gray-300"
                        />
                        <label htmlFor="group-by-instance-id" className="text-sm">Group by instance ID</label>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="group-by-tag">Group by Tag</Label>
                      <Input
                        id="group-by-tag"
                        placeholder="Environment"
                        value={sourceForm.group_by_tag || ''}
                        onChange={(e) => setSourceForm({ ...sourceForm, group_by_tag: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">
                        Tag key to use for grouping (e.g., "Environment" creates groups like "Environment_production").
                      </p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="update-on-launch"
                        checked={sourceForm.update_on_launch}
                        onChange={(e) => setSourceForm({ ...sourceForm, update_on_launch: e.target.checked })}
                        className="rounded-sm border-gray-300"
                      />
                      <label htmlFor="update-on-launch" className="text-sm">Update on launch (sync before each job run)</label>
                    </div>
                    {sourceForm.update_on_launch && (
                      <div className="space-y-2">
                        <Label htmlFor="update-cache-timeout">Cache timeout (seconds)</Label>
                        <Input
                          id="update-cache-timeout"
                          type="number"
                          min={0}
                          value={sourceForm.update_cache_timeout ?? 0}
                          onChange={(e) => setSourceForm({ ...sourceForm, update_cache_timeout: Number(e.target.value) || 0 })}
                        />
                        <p className="text-xs text-muted-foreground">
                          Skip the pre-launch sync when the last successful sync is newer than this. 0 always syncs.
                        </p>
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="sync-timeout">Sync timeout (seconds)</Label>
                      <Input
                        id="sync-timeout"
                        type="number"
                        min={0}
                        value={sourceForm.sync_timeout ?? 0}
                        onChange={(e) => setSourceForm({ ...sourceForm, sync_timeout: Math.max(0, Number(e.target.value) || 0) })}
                      />
                      <p className="text-xs text-muted-foreground">
                        Stop a sync that runs longer than this. 0 uses the project's run timeout, then the organization's, then the platform default.
                      </p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="source-overwrite"
                        checked={sourceForm.overwrite ?? false}
                        onChange={(e) => setSourceForm({ ...sourceForm, overwrite: e.target.checked })}
                        className="rounded-sm border-gray-300"
                      />
                      <label htmlFor="source-overwrite" className="text-sm">Overwrite (remove hosts and groups this source no longer reports)</label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="source-overwrite-vars"
                        checked={sourceForm.overwrite_vars ?? false}
                        onChange={(e) => setSourceForm({ ...sourceForm, overwrite_vars: e.target.checked })}
                        className="rounded-sm border-gray-300"
                      />
                      <label htmlFor="source-overwrite-vars" className="text-sm">Overwrite variables (replace host variables instead of merging)</label>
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
                      <p className="text-xs text-muted-foreground">
                        Diagnostic detail of ansible-inventory in the sync log.
                      </p>
                    </div>

                    {/* Sync Schedule */}
                    <div className="space-y-2 border-t pt-4">
                      <Label htmlFor="source-schedule" className="flex items-center gap-2">
                        <Clock className="h-4 w-4" />
                        Sync Schedule
                      </Label>
                      <Select
                        value={sourceForm.sync_schedule || 'none'}
                        onValueChange={(value) => setSourceForm({ ...sourceForm, sync_schedule: value === 'none' ? undefined : value })}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="No automatic sync" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No automatic sync</SelectItem>
                          <SelectItem value="*/15 * * * *">Every 15 minutes</SelectItem>
                          <SelectItem value="*/30 * * * *">Every 30 minutes</SelectItem>
                          <SelectItem value="0 * * * *">Every hour</SelectItem>
                          <SelectItem value="0 */6 * * *">Every 6 hours</SelectItem>
                          <SelectItem value="0 0 * * *">Daily (midnight)</SelectItem>
                          <SelectItem value="0 0 * * 1">Weekly (Monday midnight)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        Automatically sync this inventory source on a schedule (cron expression).
                      </p>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setAddSourceDialogOpen(false)}>
                      Cancel
                    </Button>
                    <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleAddSource(); }} disabled={addingSource}>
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
                  <Card key={source.id} className="group">
                    <CardContent className="flex items-center justify-between py-4">
                      <div className="flex items-center gap-3">
                        <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${getSourceIconBg(source.type)}`}>
                          {getSourceTypeIcon(source.type)}
                        </div>
                        <div>
                          <div className="font-medium flex items-center gap-2">
                            {source.name}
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
                            {source.sync_schedule && (
                              <Badge variant="outline" className="text-xs">
                                <Clock className="h-3 w-3 mr-1" />
                                Scheduled
                              </Badge>
                            )}
                          </div>
                          <div className="text-sm text-muted-foreground flex items-center gap-2">
                            {source.hosts_count} hosts discovered
                            {source.last_sync_at && (
                              <>
                                <span>•</span>
                                <span>Last sync: {new Date(source.last_sync_at).toLocaleString()}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {getSourceStatusBadge(source.status)}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => { void handleSyncSource(source.id); }}
                          disabled={syncingSourceId === source.id || source.status === 'syncing'}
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
                              className="opacity-0 group-hover:opacity-100"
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
                              onClick={() => {
                                void navigator.clipboard.writeText(source.last_sync_error || '');
                                toast.success('Copied to clipboard');
                              }}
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
                              onClick={() => {
                                void navigator.clipboard.writeText(source.last_sync_log || '');
                                toast.success('Copied to clipboard');
                              }}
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Host</DialogTitle>
            <DialogDescription>
              Update the host configuration.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="edit-host-name">Name</Label>
              <Input
                id="edit-host-name"
                value={editHostForm.name}
                onChange={(e) => setEditHostForm({ ...editHostForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-host-hostname">Hostname / IP</Label>
              <Input
                id="edit-host-hostname"
                placeholder="192.168.1.100"
                value={editHostForm.hostname}
                onChange={(e) => setEditHostForm({ ...editHostForm, hostname: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-host-port">SSH Port</Label>
              <Input
                id="edit-host-port"
                type="number"
                value={editHostForm.port}
                onChange={(e) => setEditHostForm({ ...editHostForm, port: parseInt(e.target.value) || 22 })}
              />
            </div>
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
              <input
                type="checkbox"
                id="edit-host-enabled"
                checked={editHostForm.enabled}
                onChange={(e) => setEditHostForm({ ...editHostForm, enabled: e.target.checked })}
                className="rounded-sm border-gray-300"
              />
              <label htmlFor="edit-host-enabled" className="text-sm">Host enabled</label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditHostDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdateHost(); }} disabled={editingHost}>
              {editingHost && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
            <div className="space-y-2">
              <Label>Source Type</Label>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="uppercase text-sm py-1 px-3">
                  {editSourceForm.type}
                </Badge>
                <span className="text-xs text-muted-foreground">Source type cannot be changed after creation</span>
              </div>
            </div>

            {/* Azure Auth Method Selection */}
            {editSourceForm.type === 'azure' && (
              <div className="space-y-2">
                <Label>Authentication Method</Label>
                <Select
                  value={editAzureAuthMethod}
                  onValueChange={(value) => {
                    const method = value as AzureAuthMethod;
                    setEditAzureAuthMethod(method);
                    if (method !== 'credential') {
                      setEditSourceForm({ ...editSourceForm, credential_id: undefined });
                    }
                  }}
                >
                  <SelectTrigger>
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
                <p className="text-xs text-muted-foreground">
                  {AZURE_AUTH_OPTIONS.find((o) => o.value === editAzureAuthMethod)?.hint}
                </p>
                {editAzureAuthMethod === 'managed_identity' && (
                  <div className="space-y-1">
                    <Label htmlFor="edit-source-mi-client-id" className="text-xs">User-assigned client ID (optional)</Label>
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
            {!(editSourceForm.type === 'azure' && editAzureAuthMethod !== 'credential') && (
              <div className="space-y-2">
                <Label htmlFor="edit-source-credential">Cloud Credential</Label>
                <Select
                  value={editSourceForm.credential_id || 'none'}
                  onValueChange={(value) => setEditSourceForm({ ...editSourceForm, credential_id: value === 'none' ? undefined : value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select credential (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None (use environment)</SelectItem>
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
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="edit-source-hostname">Hostname Variable</Label>
              <Select
                value={editSourceForm.hostname_var || 'public_ip'}
                onValueChange={(value) => setEditSourceForm({ ...editSourceForm, hostname_var: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select hostname source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="public_ip">Public IP</SelectItem>
                  <SelectItem value="private_ip">Private IP</SelectItem>
                  <SelectItem value="name">Instance Name</SelectItem>
                  <SelectItem value="dns_name">DNS Name</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-3">
              <Label>Grouping Options</Label>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="edit-group-by-region"
                  checked={editSourceForm.group_by_region}
                  onChange={(e) => setEditSourceForm({ ...editSourceForm, group_by_region: e.target.checked })}
                  className="rounded-sm border-gray-300"
                />
                <label htmlFor="edit-group-by-region" className="text-sm">Group by region</label>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="edit-group-by-az"
                  checked={editSourceForm.group_by_availability_zone}
                  onChange={(e) => setEditSourceForm({ ...editSourceForm, group_by_availability_zone: e.target.checked })}
                  className="rounded-sm border-gray-300"
                />
                <label htmlFor="edit-group-by-az" className="text-sm">Group by availability zone</label>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="edit-group-by-instance-id"
                  checked={editSourceForm.group_by_instance_id}
                  onChange={(e) => setEditSourceForm({ ...editSourceForm, group_by_instance_id: e.target.checked })}
                  className="rounded-sm border-gray-300"
                />
                <label htmlFor="edit-group-by-instance-id" className="text-sm">Group by instance ID</label>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-group-by-tag">Group by Tag</Label>
              <Input
                id="edit-group-by-tag"
                placeholder="Environment"
                value={editSourceForm.group_by_tag || ''}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, group_by_tag: e.target.value })}
              />
            </div>

            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="edit-update-on-launch"
                checked={editSourceForm.update_on_launch}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, update_on_launch: e.target.checked })}
                className="rounded-sm border-gray-300"
              />
              <label htmlFor="edit-update-on-launch" className="text-sm">Update on launch (sync before each job run)</label>
            </div>
            {editSourceForm.update_on_launch && (
              <div className="space-y-2">
                <Label htmlFor="edit-update-cache-timeout">Cache timeout (seconds)</Label>
                <Input
                  id="edit-update-cache-timeout"
                  type="number"
                  min={0}
                  value={editSourceForm.update_cache_timeout ?? 0}
                  onChange={(e) => setEditSourceForm({ ...editSourceForm, update_cache_timeout: Number(e.target.value) || 0 })}
                />
                <p className="text-xs text-muted-foreground">
                  Skip the pre-launch sync when the last successful sync is newer than this. 0 always syncs.
                </p>
              </div>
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
              <p className="text-xs text-muted-foreground">
                Stop a sync that runs longer than this. 0 uses the project's run timeout, then the organization's, then the platform default.
              </p>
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
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="edit-source-overwrite"
                checked={editSourceForm.overwrite ?? false}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, overwrite: e.target.checked })}
                className="rounded-sm border-gray-300"
              />
              <label htmlFor="edit-source-overwrite" className="text-sm">Overwrite (remove hosts and groups this source no longer reports)</label>
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="edit-source-overwrite-vars"
                checked={editSourceForm.overwrite_vars ?? false}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, overwrite_vars: e.target.checked })}
                className="rounded-sm border-gray-300"
              />
              <label htmlFor="edit-source-overwrite-vars" className="text-sm">Overwrite variables (replace host variables instead of merging)</label>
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

            {/* Sync Schedule */}
            <div className="space-y-2 border-t pt-4">
              <Label htmlFor="edit-source-schedule" className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                Sync Schedule
              </Label>
              <Select
                value={editSourceForm.sync_schedule || 'none'}
                onValueChange={(value) => setEditSourceForm({ ...editSourceForm, sync_schedule: value === 'none' ? undefined : value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="No automatic sync" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No automatic sync</SelectItem>
                  <SelectItem value="*/15 * * * *">Every 15 minutes</SelectItem>
                  <SelectItem value="*/30 * * * *">Every 30 minutes</SelectItem>
                  <SelectItem value="0 * * * *">Every hour</SelectItem>
                  <SelectItem value="0 */6 * * *">Every 6 hours</SelectItem>
                  <SelectItem value="0 0 * * *">Daily (midnight)</SelectItem>
                  <SelectItem value="0 0 * * 1">Weekly (Monday midnight)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="edit-source-enabled"
                checked={editSourceForm.enabled}
                onChange={(e) => setEditSourceForm({ ...editSourceForm, enabled: e.target.checked })}
                className="rounded-sm border-gray-300"
              />
              <label htmlFor="edit-source-enabled" className="text-sm">Source enabled</label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditSourceDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdateSource(); }} disabled={editingSource}>
              {editingSource && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
