// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ansibleCredentialsApi,
  type AnsibleCredential, 
  type CredentialType,
  type CreateCredentialInput 
} from '@/api/ansible';
import { projectsApi } from '@/api/client';
import { getAnsibleCredentialFromJsonApi } from '@/utils/ansible-jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import { refusedAttribute } from '@/lib/attributeRefusal';
import {
  BecomePasswordInput,
  ConnectionSettingsFields,
  PassphraseInput,
  PrivateKeyInput,
  StoredBecomePasswordField,
  StoredKeyFields,
} from '@/components/ansible/CredentialConnectionFields';
import {
  CONNECTION_SETTINGS,
  KEEP_BECOME_PASSWORD,
  KEEP_KEY,
  NO_CONNECTION_SETTINGS,
  canRemoveKey,
  changedBecomePassword,
  changedConnection,
  changedKey,
  connectionFormOf,
  describeConnection,
  draftForType,
  isMachineType,
  refusalOf,
  type FieldRefusal,
} from '@/components/ansible/credentialConnection';
import { Pager } from '@/components/ui/pager';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input, InputAction } from '@/components/ui/input';
import { SearchField } from '@/components/ui/search-field';
import { Badge } from '@/components/ui/badge';
import { Surface } from '@/components/ui/surface';
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Key,
  Plus,
  MoreVertical,
  Trash2,
  Edit,
  Loader2,
  Shield,
  Cloud,
  Server,
  Lock,
  Eye,
  EyeOff,
  KeyRound,
  Package,
} from 'lucide-react';
import { toast } from '@/lib/toast';

const CREDENTIAL_TYPES: { value: CredentialType; label: string; description: string }[] = [
  { value: 'ssh', label: 'SSH', description: 'SSH private key authentication' },
  { value: 'machine-ssh', label: 'Machine SSH', description: 'Username/password for SSH' },
  { value: 'vault', label: 'Ansible Vault', description: 'Vault password for encrypted files' },
  { value: 'aws', label: 'AWS', description: 'Amazon Web Services credentials' },
  { value: 'azure', label: 'Azure', description: 'Microsoft Azure credentials' },
  { value: 'gcp', label: 'GCP', description: 'Google Cloud Platform credentials' },
  { value: 'vmware', label: 'VMware', description: 'VMware vSphere credentials' },
  { value: 'registry', label: 'Container registry', description: 'Username and password or token to pull a run image' },
];

// normalizePrivateKey repairs a pasted SSH private key so it loads cleanly.
// CRLF and lone-CR line endings (common from browser/Windows pastes) and stray
// surrounding whitespace otherwise make the key fail with "error in libcrypto"
// on the runner. The backend normalizes too; this is a friendlier client-side
// guard applied on submit (not while typing). Empty input is returned as-is.
function normalizePrivateKey(key: string): string {
  if (!key) return key;
  return key.replace(/\r\n/g, '\n').replace(/\r/g, '').trim() + '\n';
}

/** The attributes whose refusal has a field to be shown at. */
const FORM_ATTRIBUTES = new Set(['ssh-private-key', 'ssh-passphrase', 'ssh-become-user', 'become-method', 'ssh-port', 'become-password']);

const WHOLE_ORGANIZATION = 'organization';

/** Whether a credential serves the whole organization (null) or one project. */
function AvailabilityField({ id, value, onChange, projects, loadFailed, organizationWide }: {
  id: string;
  /** Undefined until one is chosen. */
  value: string | null | undefined;
  onChange: (projectId: string | null) => void;
  projects: { id: string; name: string }[];
  loadFailed: boolean;
  /** Whether the caller may make a credential serve the whole organization. */
  organizationWide: boolean;
}) {
  const hint = value === undefined
    ? 'The whole organization, or one project.'
    : value === null ? 'Every project can use it.' : 'Job templates of other projects cannot use it.';
  return (
    <Field
      label="Available to"
      htmlFor={id}
      hint={hint}
      hintSize="sm"
      error={loadFailed ? 'The projects could not be loaded. Close this dialog and open it again to retry.' : undefined}
    >
      <Select
        value={value === undefined ? '' : value ?? WHOLE_ORGANIZATION}
        onValueChange={(selected) => { onChange(selected === WHOLE_ORGANIZATION ? null : selected); }}
      >
        <SelectTrigger id={id} aria-describedby={`${id}-hint`}>
          <SelectValue placeholder={value === undefined ? 'Choose who can use it' : 'A project'} />
        </SelectTrigger>
        <SelectContent>
          {organizationWide && <SelectItem value={WHOLE_ORGANIZATION}>Whole organization</SelectItem>}
          {projects.map((project) => (
            <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** An API that does not store the subscription leaves the attribute out, and would drop the value. */
function canEditAzureSubscription(credential: AnsibleCredential): boolean {
  return credential.type === 'azure' && credential.azure_subscription_id !== undefined;
}

const NO_CREDENTIALS: { credentials: AnsibleCredential[]; connectionSettings: boolean } = { credentials: [], connectionSettings: false };

export default function Credentials() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const { canManageCredentials, canManageAnsible } = usePermissions(selectedOrg);
  // One that serves the whole organization takes the organization's own permission.
  const canEdit = (credential: AnsibleCredential) =>
    credential.project_id === null ? canManageAnsible : canManageCredentials;

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<CredentialType | 'all'>('all');
  const [credPage, setCredPage] = useState(1);

  const { data: { credentials, connectionSettings } = NO_CREDENTIALS, isLoading: loading, isError: loadFailed, refetch: refetchCredentials } = useQuery({
    queryKey: ['credentials', selectedOrg, typeFilter],
    queryFn: async () => {
      let capabilities: string[] | undefined;
      const { items } = await fetchAllPages(
        (page, pageSize) => ansibleCredentialsApi.list(selectedOrg, typeFilter === 'all' ? undefined : typeFilter, { page, pageSize }),
        (meta) => { capabilities = meta?.capabilities; },
      );
      return {
        credentials: items.map(getAnsibleCredentialFromJsonApi),
        // An API without the settings would drop them, so the form leaves their fields out.
        connectionSettings: capabilities?.includes(CONNECTION_SETTINGS) ?? false,
      };
    },
    enabled: !!selectedOrg,
  });

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [credentialToDelete, setCredentialToDelete] = useState<AnsibleCredential | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  
  // Edit state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [credentialToEdit, setCredentialToEdit] = useState<AnsibleCredential | null>(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', description: '', username: '', azureSubscriptionId: '', newPassword: '', confirmPassword: '', projectId: undefined as string | null | undefined });
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editKey, setEditKey] = useState(KEEP_KEY);
  const [editBecomePassword, setEditBecomePassword] = useState(KEEP_BECOME_PASSWORD);
  const [editConnection, setEditConnection] = useState(NO_CONNECTION_SETTINGS);
  const [editRefusal, setEditRefusal] = useState<FieldRefusal>();

  // Password visibility state
  const [showPassword, setShowPassword] = useState(false);
  const [showVaultPassword, setShowVaultPassword] = useState(false);
  const [showSecretKey, setShowSecretKey] = useState(false);

  // Form state
  const [formData, setFormData] = useState<CreateCredentialInput>({
    name: '',
    description: '',
    type: 'ssh',
  });
  const [connection, setConnection] = useState(NO_CONNECTION_SETTINGS);
  const [createRefusal, setCreateRefusal] = useState<FieldRefusal>();

  const { data: projects = [], isError: projectsFailed } = useQuery({
    queryKey: ['credentialProjects', selectedOrg],
    queryFn: () => projectsApi.listAll(selectedOrg),
    enabled: !!selectedOrg && (createDialogOpen || editDialogOpen),
  });

  // Filter credentials
  const filteredCredentials = credentials.filter((cred) =>
    cred.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    cred.description?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const CRED_PAGE_SIZE = 12;
  const credTotalPages = Math.max(1, Math.ceil(filteredCredentials.length / CRED_PAGE_SIZE));
  const currentCredPage = Math.min(credPage, credTotalPages);
  const paginatedCredentials = filteredCredentials.slice(
    (currentCredPage - 1) * CRED_PAGE_SIZE,
    currentCredPage * CRED_PAGE_SIZE,
  );

  const handleCreate = async () => {
    if (!formData.name.trim()) {
      toast.error('Name is required');
      return;
    }
    if (formData.project_id === undefined) {
      toast.error('Choose who can use the credential');
      return;
    }

    const withSettings = connectionSettings && isMachineType(formData.type);
    const refusal = withSettings ? refusalOf(connection) : undefined;
    setCreateRefusal(refusal);
    if (refusal) return;

    setCreating(true);
    try {
      const payload: CreateCredentialInput = withSettings ? { ...formData, ...changedConnection(connection) } : { ...formData };
      if (payload.ssh_private_key) payload.ssh_private_key = normalizePrivateKey(payload.ssh_private_key);
      const res = await ansibleCredentialsApi.create(selectedOrg, payload);
      getAnsibleCredentialFromJsonApi(res.data);
      void refetchCredentials();
      setCreateDialogOpen(false);
      resetForm();
      toast.success('Credential created successfully');
    } catch (err: unknown) {
      console.error('Failed to create credential:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to create credential';
      const attribute = refusedAttribute(err);
      const shown = withSettings ? FORM_ATTRIBUTES.has(attribute ?? '') : formData.type === 'vault' && attribute === 'vault-id';
      if (attribute && shown) setCreateRefusal({ attribute, message: errorMessage });
      else toast.error(errorMessage);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!credentialToDelete) return;

    setDeleting(true);
    try {
      await ansibleCredentialsApi.delete(credentialToDelete.id);
      void refetchCredentials();
      setDeleteDialogOpen(false);
      setCredentialToDelete(null);
      toast.success('Credential deleted successfully');
    } catch (err: unknown) {
      console.error('Failed to delete credential:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete credential';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const handleEdit = async () => {
    if (!credentialToEdit || !editForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    // A registry credential is a username and a password or token, edited like Machine SSH.
    const isMachineSsh = credentialToEdit.type === 'machine-ssh' || credentialToEdit.type === 'registry';
    if (isMachineSsh && editForm.newPassword !== '') {
      if (editForm.newPassword !== editForm.confirmPassword) {
        toast.error('New password and confirm password do not match');
        return;
      }
    }

    const withSettings = connectionSettings && isMachineType(credentialToEdit.type);
    const refusal = withSettings ? refusalOf(editConnection, editKey, editBecomePassword) : undefined;
    setEditRefusal(refusal);
    if (refusal) return;

    setSaving(true);
    try {
      const payload: Parameters<typeof ansibleCredentialsApi.update>[1] = {
        name: editForm.name,
        description: editForm.description || undefined,
      };
      if (editForm.projectId !== credentialToEdit.project_id) {
        payload.project_id = editForm.projectId;
      }
      const isSshOrMachineSsh = credentialToEdit.type === 'ssh' || isMachineSsh;
      if (isSshOrMachineSsh && editForm.username !== undefined) {
        payload.username = editForm.username;
      }
      if (isMachineSsh && editForm.newPassword !== '') {
        payload.password = editForm.newPassword;
      }
      // Sent only when changed, so another edit cannot put back a value someone has replaced meanwhile.
      if (canEditAzureSubscription(credentialToEdit) && editForm.azureSubscriptionId !== credentialToEdit.azure_subscription_id) {
        payload.azure_subscription_id = editForm.azureSubscriptionId;
      }
      if (withSettings) {
        Object.assign(
          payload,
          changedConnection(editConnection, connectionFormOf(credentialToEdit)),
          changedKey(editKey, credentialToEdit),
          changedBecomePassword(editBecomePassword),
        );
        if (payload.ssh_private_key) payload.ssh_private_key = normalizePrivateKey(payload.ssh_private_key);
      }
      const res = await ansibleCredentialsApi.update(credentialToEdit.id, payload);
      getAnsibleCredentialFromJsonApi(res.data);
      void refetchCredentials();
      setEditDialogOpen(false);
      setCredentialToEdit(null);
      setEditForm({ name: '', description: '', username: '', azureSubscriptionId: '', newPassword: '', confirmPassword: '', projectId: undefined });
      setEditKey(KEEP_KEY);
      setEditBecomePassword(KEEP_BECOME_PASSWORD);
      toast.success('Credential updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update credential:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to update credential';
      const attribute = withSettings ? refusedAttribute(err) : undefined;
      if (attribute && FORM_ATTRIBUTES.has(attribute)) setEditRefusal({ attribute, message: errorMessage });
      else toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const openEditDialog = (credential: AnsibleCredential) => {
    setCredentialToEdit(credential);
    setEditForm({
      name: credential.name,
      description: credential.description || '',
      username: credential.username ?? '',
      azureSubscriptionId: credential.azure_subscription_id ?? '',
      newPassword: '',
      confirmPassword: '',
      projectId: credential.project_id,
    });
    setShowEditPassword(false);
    setEditKey(KEEP_KEY);
    setEditBecomePassword(KEEP_BECOME_PASSWORD);
    setEditConnection(connectionFormOf(credential));
    setEditRefusal(undefined);
    setEditDialogOpen(true);
  };

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      type: 'ssh',
    });
    setConnection(NO_CONNECTION_SETTINGS);
    setCreateRefusal(undefined);
    // Reset password visibility
    setShowPassword(false);
    setShowVaultPassword(false);
    setShowSecretKey(false);
  };

  const getTypeIcon = (type: CredentialType) => {
    switch (type) {
      case 'ssh':
      case 'machine-ssh':
        return <Key className="h-4 w-4" />;
      case 'vault':
        return <Lock className="h-4 w-4" />;
      case 'aws':
      case 'azure':
      case 'gcp':
        return <Cloud className="h-4 w-4" />;
      case 'vmware':
        return <Server className="h-4 w-4" />;
      case 'registry':
        return <Package className="h-4 w-4" />;
      default:
        return <Shield className="h-4 w-4" />;
    }
  };

  const getTypeBadgeColor = (type: CredentialType) => {
    switch (type) {
      case 'ssh':
      case 'machine-ssh':
        return 'bg-green-500/10 text-green-600 border-green-500/20';
      case 'vault':
        return 'bg-amber-500/10 text-amber-600 border-amber-500/20';
      case 'aws':
        return 'bg-orange-500/10 text-orange-600 border-orange-500/20';
      case 'azure':
        return 'bg-blue-500/10 text-blue-600 border-blue-500/20';
      case 'gcp':
        return 'bg-red-500/10 text-red-600 border-red-500/20';
      case 'vmware':
        return 'bg-cyan-500/10 text-cyan-600 border-cyan-500/20';
      case 'registry':
        return 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20';
      default:
        return 'bg-gray-500/10 text-gray-600 border-gray-500/20';
    }
  };

  // Render credential-type-specific form fields
  const renderCredentialFields = () => {
    const errorAt = (attribute: string) => (createRefusal?.attribute === attribute ? createRefusal.message : undefined);
    const keyFields = (
      <>
        <PrivateKeyInput
          id="ssh_private_key"
          label="SSH Private Key"
          value={formData.ssh_private_key || ''}
          onChange={(value) => setFormData({ ...formData, ssh_private_key: value })}
          error={errorAt('ssh-private-key')}
        />
        <PassphraseInput
          id="ssh_key_passphrase"
          label="Key Passphrase (optional)"
          value={formData.ssh_key_passphrase || ''}
          onChange={(value) => setFormData({ ...formData, ssh_key_passphrase: value })}
          error={errorAt('ssh-passphrase')}
        />
      </>
    );
    const settingsFields = connectionSettings && (
      <ConnectionSettingsFields
        idPrefix="" form={connection} onChange={setConnection} refusal={createRefusal}
        becomePassword={
          <BecomePasswordInput
            id="become-password"
            label="Become password"
            value={formData.become_password || ''}
            onChange={(value) => setFormData({ ...formData, become_password: value })}
            error={errorAt('become-password')}
          />
        }
      />
    );
    switch (formData.type) {
      case 'ssh':
        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                placeholder="ansible"
                value={formData.username || ''}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              />
            </div>
            {keyFields}
            {settingsFields}
          </>
        );
      case 'machine-ssh':
      case 'registry':
        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                placeholder={formData.type === 'registry' ? 'robot$pull' : 'root'}
                value={formData.username || ''}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">{formData.type === 'registry' ? 'Password or token' : 'Password'}</Label>
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={formData.password || ''}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                trailing={
                  <InputAction
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
            {formData.type === 'machine-ssh' && connectionSettings && keyFields}
            {formData.type === 'machine-ssh' && settingsFields}
          </>
        );
      case 'vault':
        return (
          <>
            <Field
              label="Vault ID"
              hint="Optional. The label of this vault, as in --vault-id. A job template can hold several vault credentials when their vault IDs differ. It cannot be changed later."
              hintSize="sm"
              error={errorAt('vault-id')}
            >
              <Input
                id="vault_id"
                value={formData.vault_id || ''}
                onChange={(e) => {
                  setFormData({ ...formData, vault_id: e.target.value });
                  setCreateRefusal(undefined);
                }}
              />
            </Field>
            <div className="space-y-2">
              <Label htmlFor="vault_password">Vault Password</Label>
              <Input
                id="vault_password"
                type={showVaultPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={formData.vault_password || ''}
                onChange={(e) => setFormData({ ...formData, vault_password: e.target.value })}
                trailing={
                  <InputAction
                    onClick={() => setShowVaultPassword(!showVaultPassword)}
                    aria-label={showVaultPassword ? 'Hide vault password' : 'Show vault password'}
                  >
                    {showVaultPassword ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
          </>
        );
      case 'aws':
        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="aws_access_key_id">Access Key ID</Label>
              <Input
                id="aws_access_key_id"
                placeholder="AKIA..."
                value={formData.aws_access_key_id || ''}
                onChange={(e) => setFormData({ ...formData, aws_access_key_id: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="aws_secret_access_key">Secret Access Key</Label>
              <Input
                id="aws_secret_access_key"
                type={showSecretKey ? 'text' : 'password'}
                placeholder="••••••••"
                value={formData.aws_secret_access_key || ''}
                onChange={(e) => setFormData({ ...formData, aws_secret_access_key: e.target.value })}
                trailing={
                  <InputAction
                    onClick={() => setShowSecretKey(!showSecretKey)}
                    aria-label={showSecretKey ? 'Hide secret access key' : 'Show secret access key'}
                  >
                    {showSecretKey ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
          </>
        );
      case 'azure':
        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="azure_subscription_id">Subscription ID (optional)</Label>
              <Input
                id="azure_subscription_id"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={formData.azure_subscription_id || ''}
                onChange={(e) => setFormData({ ...formData, azure_subscription_id: e.target.value })}
                aria-describedby="azure_subscription_id_help"
              />
              <p id="azure_subscription_id_help" className="text-xs text-muted-foreground">
                Jobs receive it as AZURE_SUBSCRIPTION_ID, so tasks can omit subscription_id.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="azure_tenant_id">Tenant ID</Label>
              <Input
                id="azure_tenant_id"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={formData.azure_tenant_id || ''}
                onChange={(e) => setFormData({ ...formData, azure_tenant_id: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="azure_client_id">Client ID</Label>
              <Input
                id="azure_client_id"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={formData.azure_client_id || ''}
                onChange={(e) => setFormData({ ...formData, azure_client_id: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="azure_client_secret">Client Secret</Label>
              <Input
                id="azure_client_secret"
                type={showSecretKey ? 'text' : 'password'}
                placeholder="••••••••"
                value={formData.azure_client_secret || ''}
                onChange={(e) => setFormData({ ...formData, azure_client_secret: e.target.value })}
                trailing={
                  <InputAction
                    onClick={() => setShowSecretKey(!showSecretKey)}
                    aria-label={showSecretKey ? 'Hide client secret' : 'Show client secret'}
                  >
                    {showSecretKey ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
          </>
        );
      case 'gcp':
        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="gcp_project">Project ID</Label>
              <Input
                id="gcp_project"
                placeholder="my-gcp-project"
                value={formData.gcp_project || ''}
                onChange={(e) => setFormData({ ...formData, gcp_project: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gcp_service_account">Service Account JSON</Label>
              <Textarea
                id="gcp_service_account"
                mono
                placeholder='{"type": "svc_account", "project_id": "...", ...}'
                rows={5}
                value={formData.gcp_service_account || ''}
                onChange={(e) => setFormData({ ...formData, gcp_service_account: e.target.value })}
              />
            </div>
          </>
        );
      case 'vmware':
        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="vmware_host">vCenter Host</Label>
              <Input
                id="vmware_host"
                placeholder="vcenter.example.com"
                value={formData.vmware_host || ''}
                onChange={(e) => setFormData({ ...formData, vmware_host: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="vmware_username">Username</Label>
              <Input
                id="vmware_username"
                placeholder="administrator@vsphere.local"
                value={formData.vmware_username || ''}
                onChange={(e) => setFormData({ ...formData, vmware_username: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="vmware_password">Password</Label>
              <Input
                id="vmware_password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={formData.vmware_password || ''}
                onChange={(e) => setFormData({ ...formData, vmware_password: e.target.value })}
                trailing={
                  <InputAction
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
          </>
        );
      default:
        return null;
    }
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const newCredentialAction = canManageAnsible ? (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      New Credential
    </GradientButton>
  ) : undefined;
  // A list emptied by the search box or the type filter is not an empty list.
  const filtersActive = searchQuery !== '' || typeFilter !== 'all';
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : filteredCredentials.length === 0 && !filtersActive
        ? 'empty'
        : 'ready';
  const header = (
    <PageHeader
      icon={KeyRound}
      title="Credentials"
      subtitle="Manage Ansible credentials for automation"
      backTo={{ to: orgName ? `/app/${orgName}/settings` : '/settings', label: 'Back to Settings' }}
      action={newCredentialAction}
      listState={listState}
    />
  );

  if (loading) {
    return (
      <Page ramp="credentials">
        {header}
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </Page>
    );
  }

  return (
    <Page ramp="credentials">
      {header}

      {/* Create Credential Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <PageDialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Credential</DialogTitle>
            <DialogDescription>
              Add a new credential for Ansible automation.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="my-credential"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Credential description"
                value={formData.description || ''}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              />
            </div>
            <Field label="Type" htmlFor="type" hint={CREDENTIAL_TYPES.find((t) => t.value === formData.type)?.description} hintSize="sm">
              <Select
                value={formData.type}
                onValueChange={(value: CredentialType) => {
                  setFormData(draftForType(formData, value));
                  if (!isMachineType(value)) setConnection(NO_CONNECTION_SETTINGS);
                  setCreateRefusal(undefined);
                }}
              >
                <SelectTrigger id="type" aria-describedby="type-hint">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {CREDENTIAL_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      <div className="flex items-center gap-2">
                        {getTypeIcon(type.value)}
                        <span>{type.label}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <AvailabilityField
              id="available-to"
              value={formData.project_id}
              onChange={(projectId) => setFormData({ ...formData, project_id: projectId })}
              projects={projects}
              loadFailed={projectsFailed}
              organizationWide={canManageAnsible}
            />
            {renderCredentialFields()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleCreate(); }}
              disabled={creating}
            >
              {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Create
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Filters */}
      <div className="flex gap-4 flex-wrap">
        <SearchField
          className="max-w-md flex-1"
          classicInset="pl-9"
          placeholder="Search credentials..."
          aria-label="Search credentials"
          value={searchQuery}
          onChange={(e) => { setSearchQuery(e.target.value); setCredPage(1); }}
        />
        <Select
          value={typeFilter}
          onValueChange={(value) => { setTypeFilter(value as CredentialType | 'all'); setCredPage(1); }}
        >
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Filter by type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {CREDENTIAL_TYPES.map((type) => (
              <SelectItem key={type.value} value={type.value}>
                {type.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Credential List */}
      {filteredCredentials.length === 0 ? (
        filtersActive ? (
          <PageEmptyState
            icon={Shield}
            title="No credentials found"
            description="No credentials match your filters."
            filtered
            onClearFilters={() => { setSearchQuery(''); setTypeFilter('all'); setCredPage(1); }}
          />
        ) : (
          <PageEmptyState
            icon={Shield}
            title="No credentials found"
            description="Create your first credential to get started."
            action={loadFailed ? undefined : newCredentialAction}
          />
        )
      ) : (
        <>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5">
          {paginatedCredentials.map((credential) => (
            <Surface
              variant="card"
              interactive="shadow"
              key={credential.id}
              className="group"
            >
              <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
                <div className="space-y-1 flex-1">
                  <CardTitle className="text-lg font-semibold">
                    {credential.name}
                  </CardTitle>
                  <CardDescription className="line-clamp-2">
                    {credential.description || 'No description'}
                  </CardDescription>
                </div>
                {canEdit(credential) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Credential actions"
                        className="opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEditDialog(credential)}>
                        <Edit className="h-4 w-4 mr-2" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => {
                          setCredentialToDelete(credential);
                          setDeleteDialogOpen(true);
                        }}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className={getTypeBadgeColor(credential.type)}
                  >
                    {getTypeIcon(credential.type)}
                    <span className="ml-1">{credential.type.toUpperCase()}</span>
                  </Badge>
                  {connectionSettings && credential.applies_connection_settings && (
                    <Badge variant="outline" title={describeConnection(credential)}>Connection settings</Badge>
                  )}
                  {credential.vault_id && <Badge variant="secondary" className="rounded-xl break-all">vault-id: {credential.vault_id}</Badge>}
                  {credential.username && (
                    <span className="text-xs text-muted-foreground">
                      @{credential.username}
                    </span>
                  )}
                </div>
                {connectionSettings && credential.applies_connection_settings && (
                  <p className="mt-2 break-words text-xs text-muted-foreground">{describeConnection(credential)}</p>
                )}
              </CardContent>
            </Surface>
          ))}
        </div>
        <Pager page={currentCredPage} totalPages={credTotalPages} onPageChange={setCredPage} />
        </>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete Credential</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete "{credentialToDelete?.name}"? This action
              cannot be undone. Jobs using this credential may fail.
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
        </PageDialogContent>
      </Dialog>

      {/* Edit Credential Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <PageDialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Credential</DialogTitle>
            <DialogDescription>
              Stored keys and passwords are never shown. What you leave alone stays as it is.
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
            {(credentialToEdit?.type === 'machine-ssh' || credentialToEdit?.type === 'ssh' || credentialToEdit?.type === 'registry') && (
              <div className="space-y-2">
                <Label htmlFor="edit-username">Username</Label>
                <Input
                  id="edit-username"
                  value={editForm.username}
                  onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                  placeholder={credentialToEdit.type === 'registry' ? 'Registry user' : 'SSH login user'}
                />
              </div>
            )}
            {credentialToEdit?.type === 'vault' && (
              <Field label="Vault ID" hint="The label of this vault. It cannot be changed." hintSize="sm">
                <Input id="edit-vault-id" value={credentialToEdit.vault_id ?? ''} placeholder="None" disabled />
              </Field>
            )}
            {credentialToEdit && canEditAzureSubscription(credentialToEdit) && (
              <div className="space-y-2">
                <Label htmlFor="edit-azure-subscription-id">Subscription ID (optional)</Label>
                <Input
                  id="edit-azure-subscription-id"
                  value={editForm.azureSubscriptionId}
                  onChange={(e) => setEditForm({ ...editForm, azureSubscriptionId: e.target.value })}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  aria-describedby="edit-azure-subscription-id-help"
                />
                <p id="edit-azure-subscription-id-help" className="text-xs text-muted-foreground">
                  Jobs receive it as AZURE_SUBSCRIPTION_ID, so tasks can omit subscription_id.
                </p>
              </div>
            )}
            {(credentialToEdit?.type === 'machine-ssh' || credentialToEdit?.type === 'registry') && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="edit-new-password">New password (leave blank to keep current)</Label>
                  <div className="relative">
                    <Input
                      id="edit-new-password"
                      type={showEditPassword ? 'text' : 'password'}
                      value={editForm.newPassword}
                      onChange={(e) => setEditForm({ ...editForm, newPassword: e.target.value })}
                      placeholder="••••••••"
                      autoComplete="new-password"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-0 top-0 h-full px-3"
                      onClick={() => setShowEditPassword(!showEditPassword)}
                    >
                      {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-confirm-password">Confirm new password</Label>
                  <Input
                    id="edit-confirm-password"
                    type={showEditPassword ? 'text' : 'password'}
                    value={editForm.confirmPassword}
                    onChange={(e) => setEditForm({ ...editForm, confirmPassword: e.target.value })}
                    placeholder="••••••••"
                    autoComplete="new-password"
                  />
                </div>
              </>
            )}
            {credentialToEdit && connectionSettings && isMachineType(credentialToEdit.type) && (
              <>
                <StoredKeyFields
                  credential={credentialToEdit} removable={canRemoveKey(credentialToEdit, editForm.newPassword)}
                  form={editKey} onChange={setEditKey} refusal={editRefusal}
                />
                <ConnectionSettingsFields
                  idPrefix="edit-" form={editConnection} onChange={setEditConnection} refusal={editRefusal}
                  becomePassword={
                    <StoredBecomePasswordField
                      credential={credentialToEdit} form={editBecomePassword} onChange={setEditBecomePassword} refusal={editRefusal}
                    />
                  }
                />
              </>
            )}
            {editForm.projectId !== undefined && (
              <AvailabilityField
                id="edit-available-to"
                value={editForm.projectId}
                onChange={(projectId) => setEditForm({ ...editForm, projectId })}
                projects={projects}
                loadFailed={projectsFailed}
                organizationWide={canManageAnsible}
              />
            )}
            {credentialToEdit && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Badge variant="outline" className={getTypeBadgeColor(credentialToEdit.type)}>
                  {getTypeIcon(credentialToEdit.type)}
                  <span className="ml-1">{credentialToEdit.type.toUpperCase()}</span>
                </Badge>
                <span>Type cannot be changed</span>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleEdit(); }}
              disabled={saving}
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}
