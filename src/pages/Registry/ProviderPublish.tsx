// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Loader2, MoreVertical, Trash2, Upload } from 'lucide-react';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { ReadError } from '@/components/layout/ReadError';
import { Badge } from '@/components/ui/badge';
import { organizationsApi, registryApi, registryGPGKeysApi, registryProvidersApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { Input } from '@/components/ui/input';
import { Field, FieldError } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { Textarea } from '@/components/ui/textarea';
import { formatBytes } from '@/lib/runPlacement';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusPill } from '@/components/ui/status-pill';

type Archive = {
  file: File;
  os: string;
  arch: string;
  stored?: boolean;
  error?: string;
  errorField?: 'os' | 'arch';
  conflict?: boolean;
};

type SharedPublishField = 'version' | 'key_id' | 'shasums' | 'shasums_sig';

type ProtocolDraft = { value: string; version?: string; published?: string };
const protocolPattern = /^ *[0-9]+\.[0-9]+( *, *[0-9]+\.[0-9]+)* *$/;

function normalizeVersion(version: string) {
  return version.trim().replace(/^v/, '');
}

async function checkArchives(shasums: File, archives: Archive[]) {
  const entries = new Map<string, string>();
  for (const line of (await shasums.text()).split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 2) continue;
    const [checksum, filename] = fields;
    const name = filename.replace(/^\*/, '');
    const valid = filename === name && !entries.has(name) && /^[a-f0-9]{64}$/i.test(checksum);
    entries.set(name, valid ? checksum.toLowerCase() : '');
  }
  if (!crypto.subtle) throw new Error('Open Stackweaver over HTTPS to check archive checksums.');
  for (const { file } of archives) {
    const expected = entries.get(file.name);
    if (expected === undefined) throw new Error(`${file.name} is missing from SHA256SUMS.`);
    if (!expected) throw new Error(`Include one checksum and the exact filename for ${file.name} in SHA256SUMS.`);
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (expected !== hex) throw new Error(`Checksum mismatch for ${file.name}. Choose the archive listed in SHA256SUMS.`);
  }
}

export default function ProviderPublish() {
  // A provider is addressed by the composite (registry_name, namespace, name): the same name can
  // exist under `private` and under `public`, so the name alone does not identify one.
  const { orgName, registryName, namespace, providerName } = useParams<{ orgName: string; registryName: string; namespace: string; providerName: string }>();
  return (
    <ProviderPage
      key={`${orgName}/${registryName}/${namespace}/${providerName}`}
      orgName={orgName}
      registryName={registryName}
      namespace={namespace}
      providerName={providerName}
    />
  );
}

function ProviderPage(
  { orgName, registryName, namespace, providerName }: { orgName?: string; registryName?: string; namespace?: string; providerName?: string },
) {
  const [versionToDelete, setVersionToDelete] = useState<string>();
  const [retryingOrganization, setRetryingOrganization] = useState(false);
  const [version, setVersion] = useState('');
  const [protocolDraft, setProtocolDraft] = useState<ProtocolDraft>();
  const [keyId, setKeyId] = useState('');
  const [shasums, setShasums] = useState<File>();
  const [signature, setSignature] = useState<File>();
  const [archives, setArchives] = useState<Archive[]>([]);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [fieldError, setFieldError] = useState<{ field: SharedPublishField; detail: string }>();
  const [addKeyOpen, setAddKeyOpen] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const archiveInputRef = useRef<HTMLInputElement>(null);
  const release = version.trim();
  const normalizedRelease = normalizeVersion(version);
  const uploading = uploadStatus !== '';
  const hasStored = archives.some(({ stored }) => stored);
  const hasOutstanding = archives.some(({ stored }) => !stored);
  const hasRefusals = !!fieldError || archives.some(({ error }) => error);
  const errorAt = (field: SharedPublishField) => fieldError?.field === field ? fieldError.detail : undefined;
  const queryClient = useQueryClient();
  const providerKey = ['provider', orgName, registryName, namespace, providerName];
  const versionsKey = ['provider-versions', orgName, registryName, namespace, providerName];
  const storageKey = ['registry-storage', orgName];
  const signingKeysKey = ['registry-signing-keys', orgName];

  const providerQuery = useQuery({
    queryKey: providerKey,
    queryFn: async () => {
      return await registryApi.providers.get(orgName!, registryName!, namespace!, providerName!);
    },
    enabled: !!orgName && !!registryName && !!namespace && !!providerName,
  });
  const provider = providerQuery.data;

  const organization = useQuery({
    queryKey: ['organization', orgName],
    queryFn: () => organizationsApi.get(orgName!),
    enabled: !!orgName,
  });
  const showVersions = organization.data?.registry_storage_limit !== undefined;
  const showOrganizationRetry = !showVersions && (organization.isError || retryingOrganization);
  const versions = useQuery({
    queryKey: versionsKey,
    queryFn: () => registryProvidersApi.listVersions(orgName!, registryName!, namespace!, providerName!),
    enabled: !!provider && (showVersions || (provider.registry_name === 'private' && !!release)),
  });
  const protocolsForRelease = (items: typeof versions.data) =>
    items?.find((item) => item.version === normalizedRelease)?.protocols.map((protocol) => protocol.trim()).join(',') || undefined;
  const publishedProtocols = protocolsForRelease(versions.data);
  // An edit for a published version applies to the value shown when it was made.
  const canUseDraft = !publishedProtocols ||
    (protocolDraft?.version === normalizedRelease && protocolDraft.published === publishedProtocols);
  const protocols = (canUseDraft ? protocolDraft?.value : undefined) ?? publishedProtocols ?? '5.0';
  const versionsUnavailable = !versions.data || versions.isError;
  const signingKeys = useQuery({
    queryKey: signingKeysKey,
    queryFn: () => registryGPGKeysApi.list(orgName!),
    enabled: !!orgName && provider?.registry_name === 'private',
  });
  const addKey = useMutation({
    mutationFn: (armor: string) => {
      if (!/^-----BEGIN PGP PUBLIC KEY BLOCK-----\s[\s\S]+\s-----END PGP PUBLIC KEY BLOCK-----$/.test(armor) ||
        armor.includes('PRIVATE KEY BLOCK')) {
        throw new Error('Paste an ASCII-armored GPG public key.');
      }
      return registryGPGKeysApi.create(orgName!, armor);
    },
    onSuccess: (id) => {
      queryClient.setQueryData<string[]>(signingKeysKey, (keys = []) => [...keys, id]);
      setKeyId(id);
      setFieldError(undefined);
      setPublicKey('');
      setAddKeyOpen(false);
    },
  });

  const clearDraft = () => {
    formRef.current?.reset();
    setVersion('');
    setProtocolDraft(undefined);
    setKeyId('');
    setShasums(undefined);
    setSignature(undefined);
    setArchives([]);
    setFieldError(undefined);
    setUploadError('');
  };

  const removeVersion = useMutation({
    mutationFn: (selectedVersion: string) =>
      registryProvidersApi.deleteVersion(orgName!, registryName!, namespace!, providerName!, selectedVersion),
    onSuccess: async (_, deletedVersion) => {
      if (normalizeVersion(deletedVersion) === normalizedRelease) {
        if (hasStored) {
          clearDraft();
        } else {
          setProtocolDraft({ value: protocols });
          setFieldError(undefined);
          setArchives((current) => current.map((archive) => ({ ...archive, error: undefined, conflict: false })));
          setUploadError('');
        }
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: versionsKey }),
        queryClient.invalidateQueries({ queryKey: storageKey, refetchType: 'all' }),
      ]);
      setVersionToDelete(undefined);
      toast.success('Provider version deleted');
    },
  });
  const publishLocked = uploading || removeVersion.isPending;
  const canUpload = !publishLocked && !!release && !versionsUnavailable && !!protocols.trim() &&
    signingKeys.data?.includes(keyId) === true && !!shasums && !!signature && hasOutstanding &&
    archives.every(({ stored, os, arch }) => stored || (os.length <= 50 && arch.length <= 50));

  const retryOrganization = async () => {
    if (retryingOrganization) return;
    setRetryingOrganization(true);
    try {
      await organization.refetch();
    } finally {
      setRetryingOrganization(false);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpload || !shasums || !signature || !orgName || !registryName || !namespace || !providerName) return;
    if (!protocolPattern.test(protocols)) {
      setUploadError('Enter plugin protocols in MAJOR.MINOR format, for example 5.0,6.0.');
      return;
    }
    const uploadProtocols = protocols.replaceAll(' ', '');
    const platforms = archives.map(({ os, arch }) => `${os}/${arch}`);
    if (new Set(platforms).size !== platforms.length) {
      setUploadError('Choose only one archive for each operating system and architecture.');
      return;
    }

    setUploadError('');
    setFieldError(undefined);
    let storedAny = false;
    let sawConflict = false;
    const refusals: string[] = [];
    try {
      setUploadStatus('Checking archive checksums');
      try {
        await checkArchives(shasums, archives.filter(({ stored }) => !stored));
      } catch (error: unknown) {
        const description = error instanceof Error ? error.message : 'Check the selected files and try again.';
        setUploadError(description);
        toast.error('Checking archive checksums failed', { description });
        return;
      }

      setUploadStatus('Checking published protocols');
      let latestProtocols: string | undefined;
      try {
        const { data } = await versions.refetch({ throwOnError: true });
        latestProtocols = protocolsForRelease(data);
      } catch (error: unknown) {
        const description = error instanceof Error ? error.message : 'Reload published versions and try again.';
        toast.error('Checking published protocols failed', { description });
        return;
      }
      if (latestProtocols && latestProtocols !== publishedProtocols && latestProtocols !== uploadProtocols) {
        const description = 'The published plugin protocols changed. Review the updated value and upload again.';
        setProtocolDraft(undefined);
        setUploadError(description);
        toast.error('Upload paused', { description });
        return;
      }

      for (const [index, archive] of archives.entries()) {
        if (archive.stored) continue;
        const { os, arch, file } = archive;
        const platform = platforms[index];
        let error: string | undefined;
        let errorField: Archive['errorField'];
        let conflict = false;
        setUploadStatus(`Uploading ${platform}`);
        try {
          await registryApi.providers.publishPlatform(
            orgName, registryName, namespace, providerName, release, os, arch, file,
            { keyId, shasums, signature, protocols: uploadProtocols },
            (seconds) => setUploadStatus(seconds === null
              ? `Uploading ${platform}`
              : `Waiting ${seconds} ${seconds === 1 ? 'second' : 'seconds'} to retry ${platform}`),
          );
          storedAny = true;
        } catch (refusal: unknown) {
          error = refusal instanceof Error ? refusal.message : 'Uploading the archive failed.';
          conflict = refusal instanceof Error && 'status' in refusal && refusal.status === 409;
          if (conflict) sawConflict = true;
          const field = !conflict && refusal instanceof Error && 'field' in refusal ? refusal.field : undefined;
          if (field === 'version' || field === 'key_id' || field === 'shasums' || field === 'shasums_sig') {
            setFieldError({ field, detail: error });
            refusals.push(error);
            break;
          }
          if (field === 'os' || field === 'arch') errorField = field;
          refusals.push(`${platform}: ${error}`);
        }
        setArchives((current) => current.map((item, row) => row === index ? { ...item, stored: error === undefined, error, errorField, conflict } : item));
      }
      if (refusals.length) {
        if (storedAny) setProtocolDraft({ value: uploadProtocols, version: normalizedRelease, published: latestProtocols });
        toast.error('Provider archives refused', { description: refusals.join(' | ') });
      } else {
        clearDraft();
        toast.success('Provider archives published');
      }
    } finally {
      if (storedAny || sawConflict) {
        void queryClient.invalidateQueries({ queryKey: providerKey, exact: true });
        void queryClient.invalidateQueries({ queryKey: versionsKey });
        void queryClient.invalidateQueries({ queryKey: storageKey, refetchType: 'all' });
      }
      setUploadStatus('');
    }
  };

  if (providerQuery.isLoading) {
    return (
      <div className="p-8">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading provider...
        </div>
      </div>
    );
  }

  if (!provider) {
    const error = providerQuery.error;
    if (error && !('status' in error && error.status === 404)) {
      return (
        <ReadError message="Could not load provider"
          retry={() => { void providerQuery.refetch(); }} fetching={providerQuery.isFetching} />
      );
    }
    return (
      <div className="p-8">
        <p className="text-muted-foreground">Provider not found</p>
      </div>
    );
  }

  return (
    <Page className="sm:p-8">
      <PageHeader
        backTo={{ to: `/app/${orgName}/registry/providers`, label: 'Back to providers' }}
        title={provider.name}
        subtitle={
          <div className="flex flex-wrap items-center gap-2">
            {provider.registry_name === 'public' ? (
              <Badge variant="secondary">Public</Badge>
            ) : (
              <StatusPill tone="run">Private</StatusPill>
            )}
            {/* The address a practitioner puts in a required_providers block. */}
            <span className="text-lg font-mono">
              {provider.namespace}/{provider.name}
            </span>
          </div>
        }
      />

      {provider.registry_name === 'private' && (
        <Surface variant="glass" className="space-y-4 p-4 sm:p-6">
          <h2 className="text-xl font-semibold">Publish Provider Binary</h2>
          <Dialog open={addKeyOpen} onOpenChange={(open) => {
            if (addKey.isPending) return;
            addKey.reset();
            setPublicKey('');
            setAddKeyOpen(open);
          }}>
            <form ref={formRef} onSubmit={(e) => { void handleUpload(e); }} className="space-y-4">
              <fieldset disabled={publishLocked} className="min-w-0 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Version *" error={errorAt('version')} hint="Semantic version (MAJOR.MINOR.PATCH)" hintSize="sm">
                    <Input value={version} onChange={(e) => {
                      const nextVersion = e.target.value;
                      if (normalizeVersion(nextVersion) !== normalizedRelease) {
                        setProtocolDraft((draft) => draft && { value: draft.value });
                      }
                      setFieldError(undefined);
                      setVersion(nextVersion);
                    }} placeholder="e.g., 1.0.0" required disabled={hasStored} />
                  </Field>
                  <div className="space-y-2">
                    <Field label="Plugin protocols *" hint="Enter MAJOR.MINOR values separated by commas, for example 5.0,6.0." hintSize="sm">
                      <Input
                        value={protocols}
                        onChange={(e) => setProtocolDraft({ value: e.target.value, version: normalizedRelease, published: publishedProtocols })}
                        pattern={protocolPattern.source}
                        required
                        disabled={hasStored || !release || versionsUnavailable}
                      />
                    </Field>
                    {!!release && versions.isError && !showVersions && (
                      <>
                        <FieldError>{versions.error.message}</FieldError>
                        <Button type="button" variant="outline" onClick={() => { void versions.refetch(); }}>Retry loading versions</Button>
                      </>
                    )}
                    {!!release && versions.isPending && (
                      <p role="status" className="text-sm text-muted-foreground">Loading published protocols</p>
                    )}
                  </div>
                  {signingKeys.isPending ? (
                    <div role="status" aria-label="Loading signing keys"><Skeleton className="h-10 w-full" /></div>
                  ) : signingKeys.isError ? (
                    <div className="space-y-2">
                      <FieldError>{signingKeys.error.message}</FieldError>
                      <Button type="button" variant="outline" onClick={() => { void signingKeys.refetch(); }}>Retry loading signing keys</Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {signingKeys.data.length === 0 ? (
                        <p className="text-sm text-muted-foreground">This organization has no registered GPG keys.</p>
                      ) : (
                        <Field label="Signing key *" htmlFor="provider-signing-key" hint="Choose the key that signed SHA256SUMS." hintSize="sm" error={errorAt('key_id')}>
                          <Select value={keyId} onValueChange={(id) => {
                            setKeyId(id);
                            setFieldError(undefined);
                          }} required disabled={publishLocked}>
                            <SelectTrigger id="provider-signing-key" aria-invalid={!!errorAt('key_id')}
                              aria-describedby={errorAt('key_id') ? 'provider-signing-key-hint provider-signing-key-error' : 'provider-signing-key-hint'}>
                              <SelectValue placeholder="Select a GPG key" />
                            </SelectTrigger>
                            <SelectContent>
                              {signingKeys.data.map((id) => <SelectItem key={id} value={id}>{id}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </Field>
                      )}
                      <DialogTrigger asChild>
                        <Button type="button" variant="link" className="px-0">Add a GPG public key</Button>
                      </DialogTrigger>
                    </div>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="SHA256SUMS *" error={errorAt('shasums')} hint="Include every platform for this version, including any already published." hintSize="sm">
                    <Input type="file" required onChange={(e) => {
                      setShasums(e.target.files?.[0]);
                      setFieldError(undefined);
                    }} />
                  </Field>
                  <Field label="SHA256SUMS signature *" error={errorAt('shasums_sig')} hint="Choose the detached signature you created offline." hintSize="sm">
                    <Input type="file" required onChange={(e) => {
                      setSignature(e.target.files?.[0]);
                      setFieldError(undefined);
                    }} />
                  </Field>
                </div>
                <Field label="Platform archives (ZIP) *" hint="Choose one ZIP per platform, using the filenames in SHA256SUMS." hintSize="sm">
                  <Input ref={archiveInputRef} type="file" accept=".zip" multiple required={!archives.length} disabled={hasStored} onChange={(e) => {
                    setUploadError('');
                    setArchives(Array.from(e.target.files ?? [], (file) => {
                      const match = /_([a-z0-9]+)_([a-z0-9]+)\.zip$/.exec(file.name);
                      return { file, os: match?.[1] ?? '', arch: match?.[2] ?? '' };
                    }));
                  }} />
                </Field>
                {archives.length > 0 && (
                  <ul className="space-y-3">
                    {archives.map(({ file, os, arch, stored, error, errorField, conflict }, index) => (
                      <li key={`${index}:${file.name}`} className="space-y-2">
                        <p id={`provider-archive-${index}`} className="break-all text-sm font-medium">{file.name}</p>
                        {stored ? <p className="text-sm text-muted-foreground">{os}/{arch} stored</p> : (
                          <div role="group" aria-labelledby={`provider-archive-${index}`} className="grid gap-3 sm:grid-cols-2">
                            <Field label="Operating system *" error={os.length > 50 ? 'Operating system must be at most 50 characters.' : errorField === 'os' ? error : undefined}>
                              <Input value={os} placeholder="e.g., linux" pattern="[a-z0-9_]+" required onChange={(e) => {
                                const os = e.target.value;
                                setArchives((current) => current.map((item, row) => row === index ? { ...item, os, error: undefined, conflict: false } : item));
                              }} />
                            </Field>
                            <Field label="Architecture *" error={arch.length > 50 ? 'Architecture must be at most 50 characters.' : errorField === 'arch' ? error : undefined}>
                              <Input value={arch} placeholder="e.g., amd64" pattern="[a-z0-9_]+" required onChange={(e) => {
                                const arch = e.target.value;
                                setArchives((current) => current.map((item, row) => row === index ? { ...item, arch, error: undefined, conflict: false } : item));
                              }} />
                            </Field>
                          </div>
                        )}
                        {error && !errorField && <FieldError>{error}</FieldError>}
                        {conflict && (
                          <Button type="button" variant="outline" onClick={() => {
                            if (archiveInputRef.current) archiveInputRef.current.value = '';
                            setArchives((current) => current.filter((_, row) => row !== index));
                            setUploadError('');
                          }}>
                            Remove {os}/{arch} archive
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
              {uploadError && <FieldError>{uploadError}</FieldError>}
              <p role="status" className={uploading ? 'text-sm text-muted-foreground' : 'sr-only'}>{uploadStatus}</p>
              <div className="flex flex-wrap gap-3">
                <GradientButton ramp="app" className="w-auto" type="submit" disabled={!canUpload}>
                  {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  {hasRefusals || (hasStored && hasOutstanding) ? 'Retry remaining archives' : 'Upload archives'}
                </GradientButton>
                {hasStored && <Button variant="outline" type="button" disabled={publishLocked} onClick={clearDraft}>Clear publish form</Button>}
              </div>
            </form>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add a GPG public key</DialogTitle>
                <DialogDescription>Register the public key for the organization. Keep the private key in your signing environment.</DialogDescription>
              </DialogHeader>
              <form className="space-y-4" onSubmit={(e) => {
                e.preventDefault();
                if (!addKey.isPending) addKey.mutate(publicKey.trim());
              }}>
                <Field label="GPG public key">
                  <Textarea value={publicKey} onChange={(e) => setPublicKey(e.target.value)} required disabled={addKey.isPending} />
                </Field>
                {addKey.error && <FieldError>{addKey.error.message}</FieldError>}
                <DialogFooter>
                  <GradientButton ramp="app" className="w-auto" type="submit" disabled={!publicKey.trim() || addKey.isPending}>
                    {addKey.isPending ? 'Adding key...' : 'Add key'}
                  </GradientButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </Surface>
      )}

      {(showVersions || showOrganizationRetry) && (
        <Surface variant="glass" className="space-y-4 p-4 sm:p-6">
          <h2 className="text-xl font-semibold">Published Versions</h2>
          {showOrganizationRetry ? (
            <div className="flex flex-wrap items-center gap-3">
              {retryingOrganization ? (
                <div role="status" aria-label="Loading organization settings" className="w-48 max-w-full">
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : (
                <p role="alert" className="text-sm text-muted-foreground">{organization.error?.message}</p>
              )}
              <Button
                variant="outline"
                aria-disabled={retryingOrganization}
                className="aria-disabled:opacity-50"
                onClick={() => { void retryOrganization(); }}
              >
                Retry
              </Button>
            </div>
          ) : versions.isError ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-muted-foreground">{versions.error.message}</p>
              <Button variant="outline" onClick={() => { void versions.refetch(); }}>Retry</Button>
            </div>
          ) : !versions.data ? (
            <div role="status" aria-label="Loading provider versions">
              <Skeleton className="h-8 w-full" />
            </div>
          ) : versions.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No versions published.</p>
          ) : (
            <Table className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Published</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {versions.data.map((published) => (
                  <TableRow key={published.id}>
                    <TableCell className="font-medium">{published.version}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{formatBytes(published.size_bytes)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {published.created_at && new Date(published.created_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {published.can_delete && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for version ${published.version}`} disabled={uploading}>
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem className="text-destructive" onSelect={() => {
                              removeVersion.reset();
                              setVersionToDelete(published.version);
                            }}>
                              <Trash2 className="h-4 w-4" />
                              Delete version
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Surface>
      )}
      <ConfirmDialog
        open={versionToDelete !== undefined}
        onOpenChange={(open) => {
          if (!open && !removeVersion.isPending) setVersionToDelete(undefined);
        }}
        title={`Delete version ${versionToDelete ?? ''}?`}
        description="This removes the provider version and all its platforms. Storage is freed once the files are removed. This action cannot be undone."
        confirmLabel="Delete version"
        variant="destructive"
        loading={removeVersion.isPending}
        error={removeVersion.error?.message}
        onConfirm={() => {
          if (!uploading && versionToDelete !== undefined) removeVersion.mutate(versionToDelete);
        }}
      />
    </Page>
  );
}
