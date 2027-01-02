// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useCredentialTypes } from '@/hooks/useCredentialTypes';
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
import { refreshCredentials } from '@/lib/credentialQueries';
import {
  BecomePasswordInput,
  CertificateInput,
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
  SSH_CERTIFICATE,
  canRemoveKey,
  changedBecomePassword,
  changedCertificate,
  changedConnection,
  changedKey,
  connectionFormOf,
  describeConnection,
  draftForType,
  isMachineType,
  normalizePrivateKey,
  refusalOf,
  shownCertificate,
  type FieldRefusal,
} from '@/components/ansible/credentialConnection';
import { AzureCloudField, SessionTokenInput, StoredAWSKeyFields } from '@/components/ansible/CloudCredentialFields';
import { AWS_SESSION_TOKEN, AZURE_CLOUD, awsKeyRefusal, changedAWSKey, type AWSKeyForm } from '@/components/ansible/cloudCredential';
import { CustomCredentialFields } from '@/components/ansible/CustomCredentialFields';
import {
  NO_CUSTOM_FORM,
  changedInputs,
  currentDraft,
  isOutdated,
  missingFields,
  newCustomDraft,
  storedCustomDraft,
  typeChanged,
} from '@/components/ansible/customCredential';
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
import { Field, FieldError, FieldHint } from '@/components/ui/field';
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
  FileKey,
  KeyRound,
  Package,
} from 'lucide-react';
import { toast } from '@/lib/toast';

const PASSWORD_TYPES: ReadonlySet<CredentialType> = new Set(['machine-ssh', 'registry', 'vmware']);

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

/** The attributes whose refusal has a field to be shown at. */
const FORM_ATTRIBUTES = new Set(['ssh-private-key', 'ssh-passphrase', 'ssh-certificate', 'ssh-become-user', 'become-method', 'ssh-port', 'become-password']);
const AWS_ATTRIBUTES = new Set(['aws-access-key-id', 'aws-secret-access-key', 'aws-session-token']);

const WHOLE_ORGANIZATION = 'organization';

/** A custom type as a choice of the type pickers, beside the built-in ones. */
const CUSTOM = 'custom:';
const customTypeOf = (choice: string) => (choice.startsWith(CUSTOM) ? choice.slice(CUSTOM.length) : undefined);

/** What a credential's badge says: a custom one goes by the name of its type. */
const typeLabel = (credential: AnsibleCredential) =>
  (credential.type === 'custom' ? credential.credential_type_name || 'Custom' : credential.type.toUpperCase());

/** The field of a custom credential's type that a refusal of the API names. */
const refusedInput = (attribute: string | undefined) => (attribute?.startsWith('inputs/') ? attribute.slice('inputs/'.length) : undefined);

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

const NO_CREDENTIALS: {
  credentials: AnsibleCredential[]; connectionSettings: boolean; awsSessionToken: boolean; azureCloud: boolean; sshCertificate: boolean;
} = {
  credentials: [], connectionSettings: false, awsSessionToken: false, azureCloud: false, sshCertificate: false,
};

/**
 * Tells one opening of a dialog from the next, for an answer that arrives after the dialog was closed: it must
 * change nothing in the one that is open by then.
 */
function newDialogTurns() {
  let turn = 0;
  return {
    /** The dialog was closed. */
    end: () => { turn += 1; },
    /** Remembers the current opening, and says later whether it is still that one. */
    current: () => {
      const sent = turn;
      return () => turn === sent;
    },
  };
}

export default function Credentials() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const { canManageCredentials, canManageAnsible } = usePermissions(selectedOrg);
  // One that serves the whole organization takes the organization's own permission.
  const canEdit = (credential: AnsibleCredential) =>
    credential.project_id === null ? canManageAnsible : canManageCredentials;

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [credPage, setCredPage] = useState(1);

  const queryClient = useQueryClient();
  // Null from an API without them and for someone who may not read them: only the built-in types are offered.
  const { types: customTypes, isError: customTypesFailed, refetch: refetchCustomTypes } = useCredentialTypes(selectedOrg);
  const customTypeById = (id?: string) => customTypes?.find((type) => type.id === id);
  // The API filters by kind; which of the custom types is told apart here.
  const customFilter = customTypeOf(typeFilter);
  const listedType = typeFilter === 'all' ? undefined : customFilter ? 'custom' : typeFilter as CredentialType;

  const { data: { credentials, connectionSettings, awsSessionToken, azureCloud, sshCertificate } = NO_CREDENTIALS, isLoading: loading, isError: loadFailed } = useQuery({
    queryKey: ['credentials', selectedOrg, listedType ?? 'all'],
    queryFn: async () => {
      let capabilities: string[] | undefined;
      const { items } = await fetchAllPages(
        (page, pageSize) => ansibleCredentialsApi.list(selectedOrg, listedType, { page, pageSize }),
        (meta) => { capabilities = meta?.capabilities; },
      );
      return {
        credentials: items.map(getAnsibleCredentialFromJsonApi),
        // An API without the settings would drop them, so the form leaves their fields out.
        connectionSettings: capabilities?.includes(CONNECTION_SETTINGS) ?? false,
        awsSessionToken: capabilities?.includes(AWS_SESSION_TOKEN) ?? false,
        azureCloud: capabilities?.includes(AZURE_CLOUD) ?? false,
        sshCertificate: capabilities?.includes(SSH_CERTIFICATE) ?? false,
      };
    },
    enabled: !!selectedOrg,
  });

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [credentialToDelete, setCredentialToDelete] = useState<AnsibleCredential | null>(null);
  const [createTurns] = useState(newDialogTurns);
  const [editTurns] = useState(newDialogTurns);
  const [deleteTurns] = useState(newDialogTurns);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  
  // Edit state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [credentialToEdit, setCredentialToEdit] = useState<AnsibleCredential | null>(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', description: '', username: '', azureSubscriptionId: '', azureCloud: '', newPassword: '', confirmPassword: '', projectId: undefined as string | null | undefined });
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editKey, setEditKey] = useState(KEEP_KEY);
  // Undefined until something is typed.
  const [editCertificate, setEditCertificate] = useState<string>();
  const [editBecomePassword, setEditBecomePassword] = useState(KEEP_BECOME_PASSWORD);
  const [editAWSKey, setEditAWSKey] = useState<AWSKeyForm>();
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

  // The values of a custom credential, for each dialog its own. Until one is changed the form shows what the
  // type and the credential hold, which may arrive after the dialog opened.
  const [createCustom, setCreateCustom] = useState(NO_CUSTOM_FORM);
  const [editCustom, setEditCustom] = useState(NO_CUSTOM_FORM);
  const createType = customTypeById(formData.credential_type_id);
  const editType = customTypeById(credentialToEdit?.credential_type_id);
  const createDraft = currentDraft(createCustom, createType) ?? newCustomDraft(createType?.inputs ?? {});
  const storedDraft = storedCustomDraft(editType?.inputs ?? {}, credentialToEdit?.inputs);
  const editDraft = currentDraft(editCustom, editType) ?? storedDraft;

  const { data: projects = [], isError: projectsFailed } = useQuery({
    queryKey: ['credentialProjects', selectedOrg],
    queryFn: () => projectsApi.listAll(selectedOrg),
    enabled: !!selectedOrg && (createDialogOpen || editDialogOpen),
  });

  // Filter credentials
  const filteredCredentials = credentials.filter((cred) =>
    (!listedType || cred.type === listedType) &&
    (!customFilter || cred.credential_type_id === customFilter) &&
    (cred.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    cred.description?.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const CRED_PAGE_SIZE = 12;
  const credTotalPages = Math.max(1, Math.ceil(filteredCredentials.length / CRED_PAGE_SIZE));
  const currentCredPage = Math.min(credPage, credTotalPages);
  const paginatedCredentials = filteredCredentials.slice(
    (currentCredPage - 1) * CRED_PAGE_SIZE,
    currentCredPage * CRED_PAGE_SIZE,
  );

  const refresh = () => { void refreshCredentials(queryClient, selectedOrg); };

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
    const missing = createType ? missingFields(createType.inputs, createDraft) : {};
    setCreateCustom((form) => ({ ...form, errors: missing }));
    if (Object.keys(missing).length > 0) return;

    const stillOpen = createTurns.current();
    setCreating(true);
    try {
      const payload: CreateCredentialInput = withSettings ? { ...formData, ...changedConnection(connection) } : { ...formData };
      if (payload.ssh_private_key) payload.ssh_private_key = normalizePrivateKey(payload.ssh_private_key);
      if (createType) {
        payload.inputs = changedInputs(createType.inputs, createDraft) ?? {};
        payload.inputs_version = createType.inputs_version;
      }
      const res = await ansibleCredentialsApi.create(selectedOrg, payload);
      getAnsibleCredentialFromJsonApi(res.data);
      refresh();
      if (stillOpen()) closeCreateDialog();
      toast.success('Credential created successfully');
    } catch (err: unknown) {
      console.error('Failed to create credential:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to create credential';
      const attribute = refusedAttribute(err);
      const shown = withSettings ? FORM_ATTRIBUTES.has(attribute ?? '')
        : formData.type === 'vault' ? attribute === 'vault-id'
          : formData.type === 'aws' && awsSessionToken && attribute === 'aws-session-token';
      const input = refusedInput(attribute);
      if (typeChanged(err)) refresh();
      if (!stillOpen()) toast.error(errorMessage);
      else if (typeChanged(err)) {
        setCreateCustom({ errors: {}, outdated: true });
      } else if (input && createType?.inputs.fields?.some((field) => field.id === input)) setCreateCustom((form) => ({ ...form, errors: { [input]: errorMessage } }));
      else if (attribute && shown) setCreateRefusal({ attribute, message: errorMessage });
      else toast.error(errorMessage);
    } finally {
      if (stillOpen()) setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!credentialToDelete) return;

    const stillOpen = deleteTurns.current();
    setDeleting(true);
    try {
      await ansibleCredentialsApi.delete(credentialToDelete.id);
      refresh();
      if (stillOpen()) closeDeleteDialog();
      toast.success('Credential deleted successfully');
    } catch (err: unknown) {
      console.error('Failed to delete credential:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete credential';
      toast.error(errorMessage);
    } finally {
      if (stillOpen()) setDeleting(false);
    }
  };

  const closeDeleteDialog = () => {
    deleteTurns.end();
    setDeleteDialogOpen(false);
    setDeleting(false);
  };

  const handleEdit = async () => {
    if (!credentialToEdit || !editForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    const editsPassword = PASSWORD_TYPES.has(credentialToEdit.type);
    if (editsPassword && editForm.newPassword !== '') {
      if (editForm.newPassword !== editForm.confirmPassword) {
        toast.error('New password and confirm password do not match');
        return;
      }
    }

    const withSettings = connectionSettings && isMachineType(credentialToEdit.type);
    const withAWSKey = awsSessionToken && credentialToEdit.type === 'aws';
    const refusal = withSettings ? refusalOf(editConnection, editKey, editBecomePassword) : awsKeyRefusal(editAWSKey);
    setEditRefusal(refusal);
    if (refusal) return;
    const missing = editType ? missingFields(editType.inputs, editDraft, credentialToEdit.secret_inputs_set) : {};
    setEditCustom((form) => ({ ...form, errors: missing }));
    if (Object.keys(missing).length > 0) return;

    const stillOpen = editTurns.current();
    setSaving(true);
    try {
      const payload: Parameters<typeof ansibleCredentialsApi.update>[1] = {
        ...(editForm.name !== credentialToEdit.name && { name: editForm.name }),
        ...(editForm.description !== (credentialToEdit.description ?? '') && { description: editForm.description }),
      };
      if (editForm.projectId !== credentialToEdit.project_id) {
        payload.project_id = editForm.projectId;
      }
      const editsUsername = credentialToEdit.type === 'ssh' || editsPassword;
      if (editsUsername && editForm.username !== (credentialToEdit.username ?? '')) {
        payload.username = editForm.username;
      }
      if (editsPassword && editForm.newPassword !== '') {
        payload.password = editForm.newPassword;
      }
      // Sent only when changed, so another edit cannot put back a value someone has replaced meanwhile.
      if (canEditAzureSubscription(credentialToEdit) && editForm.azureSubscriptionId !== credentialToEdit.azure_subscription_id) {
        payload.azure_subscription_id = editForm.azureSubscriptionId;
      }
      if (azureCloud && credentialToEdit.type === 'azure' && editForm.azureCloud !== (credentialToEdit.azure_cloud_environment ?? '')) {
        payload.azure_cloud_environment = editForm.azureCloud;
      }
      if (withSettings) {
        Object.assign(
          payload,
          changedConnection(editConnection, connectionFormOf(credentialToEdit)),
          changedKey(editKey, credentialToEdit),
          sshCertificate && changedCertificate(editCertificate, editKey, credentialToEdit),
          changedBecomePassword(editBecomePassword),
        );
        if (payload.ssh_private_key) payload.ssh_private_key = normalizePrivateKey(payload.ssh_private_key);
      }
      if (withAWSKey) Object.assign(payload, changedAWSKey(editAWSKey));
      if (editType) {
        payload.inputs = changedInputs(editType.inputs, editDraft, storedDraft);
        payload.inputs_version = editType.inputs_version;
      }
      const res = await ansibleCredentialsApi.update(credentialToEdit.id, payload);
      getAnsibleCredentialFromJsonApi(res.data);
      refresh();
      if (stillOpen()) closeEditDialog();
      toast.success('Credential updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update credential:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to update credential';
      const refused = refusedAttribute(err);
      const input = refusedInput(refused);
      if (typeChanged(err)) refresh();
      if (!stillOpen()) toast.error(errorMessage);
      else if (typeChanged(err)) {
        setEditCustom({ errors: {}, outdated: true });
      } else if (input && editType?.inputs.fields?.some((field) => field.id === input)) setEditCustom((form) => ({ ...form, errors: { [input]: errorMessage } }));
      else if (refused && ((withSettings && FORM_ATTRIBUTES.has(refused)) || (editAWSKey && AWS_ATTRIBUTES.has(refused)))) setEditRefusal({ attribute: refused, message: errorMessage });
      else toast.error(errorMessage);
    } finally {
      if (stillOpen()) setSaving(false);
    }
  };

  const openEditDialog = (credential: AnsibleCredential) => {
    setCredentialToEdit(credential);
    setEditForm({
      name: credential.name,
      description: credential.description || '',
      username: credential.username ?? '',
      azureSubscriptionId: credential.azure_subscription_id ?? '',
      azureCloud: credential.azure_cloud_environment ?? '',
      newPassword: '',
      confirmPassword: '',
      projectId: credential.project_id,
    });
    setShowEditPassword(false);
    setEditKey(KEEP_KEY);
    setEditCertificate(undefined);
    setEditBecomePassword(KEEP_BECOME_PASSWORD);
    setEditAWSKey(undefined);
    setEditConnection(connectionFormOf(credential));
    setEditRefusal(undefined);
    setEditCustom(NO_CUSTOM_FORM);
    setEditDialogOpen(true);
  };

  // Every way out of a dialog comes here, so that nothing that was typed into it outlives it.
  const closeEditDialog = () => {
    editTurns.end();
    setEditDialogOpen(false);
    setSaving(false);
    setCredentialToEdit(null);
    setEditForm({ name: '', description: '', username: '', azureSubscriptionId: '', azureCloud: '', newPassword: '', confirmPassword: '', projectId: undefined });
    setEditKey(KEEP_KEY);
    setEditCertificate(undefined);
    setEditBecomePassword(KEEP_BECOME_PASSWORD);
    setEditAWSKey(undefined);
    setEditCustom(NO_CUSTOM_FORM);
  };

  const openCreateDialog = () => {
    setCreateDialogOpen(true);
  };

  const closeCreateDialog = () => {
    createTurns.end();
    setCreateDialogOpen(false);
    setCreating(false);
    setFormData({
      name: '',
      description: '',
      type: 'ssh',
    });
    setConnection(NO_CONNECTION_SETTINGS);
    setCreateRefusal(undefined);
    setCreateCustom(NO_CUSTOM_FORM);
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
      case 'custom':
        return <FileKey className="h-4 w-4" />;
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
      case 'custom':
        return 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20';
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
        {sshCertificate && (
          <CertificateInput
            id="ssh-certificate" value={formData.ssh_certificate || ''}
            onChange={(value) => setFormData({ ...formData, ssh_certificate: value })} error={errorAt('ssh-certificate')}
          />
        )}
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
            {awsSessionToken && (
              <SessionTokenInput
                id="aws-session-token" value={formData.aws_session_token || ''}
                onChange={(value) => setFormData({ ...formData, aws_session_token: value })}
                error={createRefusal?.attribute === 'aws-session-token' ? createRefusal.message : undefined}
              />
            )}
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
              <FieldHint id="azure_subscription_id_help">
                Jobs receive it as AZURE_SUBSCRIPTION_ID, so tasks can omit subscription_id.
              </FieldHint>
            </div>
            {azureCloud && (
              <AzureCloudField
                id="azure-cloud-environment" value={formData.azure_cloud_environment || ''}
                onChange={(cloud) => setFormData({ ...formData, azure_cloud_environment: cloud })}
              />
            )}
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
              <Label htmlFor="vmware_username">Username</Label>
              <Input
                id="vmware_username"
                placeholder="administrator@vsphere.local"
                value={formData.username || ''}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="vmware_password">Password</Label>
              <Input
                id="vmware_password"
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
          </>
        );
      case 'custom':
        return createType && (
          <CustomCredentialFields
            key={createType.id} idPrefix="custom-" type={createType.inputs}
            draft={createDraft} errors={createCustom.errors} outdated={isOutdated(createCustom, createType)}
            onChange={(draft) => { setCreateCustom({ draft, version: createType.inputs_version, errors: {} }); }}
          />
        );
      default:
        return null;
    }
  };

  const customTypesError = customTypesFailed && (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <FieldError>The custom types could not be loaded.</FieldError>
      <Button type="button" variant="outline" size="sm" onClick={() => { void refetchCustomTypes(); }}>Retry</Button>
    </div>
  );

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const newCredentialAction = canManageAnsible ? (
    <GradientButton ramp="app" onClick={openCreateDialog} className="w-auto px-4 py-2">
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
      actions={customTypes && (
        <Button asChild variant="outline">
          <Link to={`/app/${selectedOrg}/settings/credential-types`}>
            <FileKey className="h-4 w-4 mr-2" aria-hidden="true" />
            Credential types
          </Link>
        </Button>
      )}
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
      <Dialog open={createDialogOpen} onOpenChange={(next) => { if (!next) closeCreateDialog(); }}>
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
            <Field
              label="Type"
              htmlFor="type"
              hint={createType ? createType.description : CREDENTIAL_TYPES.find((t) => t.value === formData.type)?.description}
              hintSize="sm"
            >
              <Select
                value={createType ? CUSTOM + createType.id : formData.type}
                onValueChange={(choice) => {
                  const type = customTypeById(customTypeOf(choice));
                  const value = type ? 'custom' : choice as CredentialType;
                  setFormData({ ...draftForType(formData, value), credential_type_id: type?.id });
                  setCreateCustom(NO_CUSTOM_FORM);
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
                  {customTypes?.map((type) => (
                    <SelectItem key={type.id} value={CUSTOM + type.id}>
                      <div className="flex items-center gap-2">
                        {getTypeIcon('custom')}
                        <span>{type.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {customTypesError}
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
            <Button variant="outline" onClick={closeCreateDialog}>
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
          onValueChange={(value) => { setTypeFilter(value); setCredPage(1); }}
        >
          <SelectTrigger className="w-[180px]" aria-label="Filter by type">
            <SelectValue placeholder="Filter by type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {CREDENTIAL_TYPES.map((type) => (
              <SelectItem key={type.value} value={type.value}>
                {type.label}
              </SelectItem>
            ))}
            {customTypes?.map((type) => (
              <SelectItem key={type.id} value={CUSTOM + type.id}>{type.name}</SelectItem>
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
                        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity"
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
                    <span className="ml-1">{typeLabel(credential)}</span>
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
      <Dialog open={deleteDialogOpen} onOpenChange={(next) => { if (!next) closeDeleteDialog(); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete Credential</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete "{credentialToDelete?.name}"? This action
              cannot be undone. Jobs using this credential may fail.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={closeDeleteDialog}>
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
      <Dialog open={editDialogOpen} onOpenChange={(next) => { if (!next) closeEditDialog(); }}>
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
            {(credentialToEdit && (credentialToEdit.type === 'ssh' || PASSWORD_TYPES.has(credentialToEdit.type))) && (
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
                <FieldHint id="edit-azure-subscription-id-help">
                  Jobs receive it as AZURE_SUBSCRIPTION_ID, so tasks can omit subscription_id.
                </FieldHint>
              </div>
            )}
            {credentialToEdit?.type === 'azure' && azureCloud && (
              <AzureCloudField
                id="edit-azure-cloud-environment" value={editForm.azureCloud}
                onChange={(cloud) => setEditForm({ ...editForm, azureCloud: cloud })}
              />
            )}
            {(credentialToEdit && PASSWORD_TYPES.has(credentialToEdit.type)) && (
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
                  form={editKey} refusal={editRefusal}
                  onChange={(key) => {
                    // A certificate belongs to one key, so none goes along from the stored key to a new one.
                    if ((key.change === 'key') !== (editKey.change === 'key')) setEditCertificate(undefined);
                    setEditKey(key);
                  }}
                />
                {sshCertificate && (editKey.change === 'key' || (credentialToEdit.has_ssh_private_key && editKey.change !== 'remove-key')) && (
                  <CertificateInput
                    id="edit-ssh-certificate" value={shownCertificate(editCertificate, editKey, credentialToEdit)}
                    onChange={setEditCertificate} error={editRefusal?.attribute === 'ssh-certificate' ? editRefusal.message : undefined}
                  />
                )}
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
            {credentialToEdit?.type === 'aws' && awsSessionToken && (
              <StoredAWSKeyFields credential={credentialToEdit} form={editAWSKey} onChange={setEditAWSKey} refusal={editRefusal} />
            )}
            {credentialToEdit?.type === 'custom' && (editType ? (
              <CustomCredentialFields
                key={credentialToEdit.id} idPrefix="edit-custom-" type={editType.inputs}
                draft={editDraft} errors={editCustom.errors} outdated={isOutdated(editCustom, editType)}
                onChange={(draft) => { setEditCustom({ draft, version: editType.inputs_version, errors: {} }); }}
                stored={credentialToEdit.secret_inputs_set ?? []}
              />
            ) : customTypesError)}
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
                  <span className="ml-1">{typeLabel(credentialToEdit)}</span>
                </Badge>
                <span>Type cannot be changed</span>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeEditDialog}>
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
