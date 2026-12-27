// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { registryApi, type ProviderVersion } from '@/api/client';
import { toast } from '@/lib/toast';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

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
  const [versions] = useState<ProviderVersion[]>([]);
  const [uploading, setUploading] = useState(false);
  const [version, setVersion] = useState('');
  const [os, setOs] = useState('');
  const [arch, setArch] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const providerKey = ['provider', orgName, registryName, namespace, providerName];

  const { data: provider = null, isLoading: loading } = useQuery({
    queryKey: providerKey,
    queryFn: async () => {
      return await registryApi.providers.get(orgName!, registryName!, namespace!, providerName!);
    },
    enabled: !!orgName && !!registryName && !!namespace && !!providerName,
  });

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!version.trim() || !os || !arch || !file) {
      toast.error('Version, OS, architecture, and file are required');
      return;
    }

    if (!orgName || !registryName || !namespace || !providerName) return;

    setUploading(true);
    try {
      await registryApi.providers.publishPlatform(
        orgName, registryName, namespace, providerName, version, os, arch, file,
      );
      toast.success('Provider binary uploaded successfully');
      setVersion('');
      setOs('');
      setArch('');
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      void queryClient.invalidateQueries({ queryKey: providerKey, exact: true });
    } catch (err: unknown) {
      console.error('Failed to upload provider binary:', err);
      const errorMessage = err && typeof err === 'object' && 'message' in err
        ? String((err).message)
        : 'Failed to upload provider binary';
      toast.error(errorMessage);
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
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
    return (
      <div className="p-8">
        <p className="text-muted-foreground">Provider not found</p>
      </div>
    );
  }

  return (
    <Page className="p-8">
      <PageHeader
        backTo={{ to: `/app/${orgName}/registry/providers`, label: 'Back to providers' }}
        title={provider.name}
        subtitle={
          <div className="flex flex-wrap items-center gap-2">
            {provider.registry_name === 'public' ? (
              <Badge variant="secondary">Public</Badge>
            ) : (
              <Badge variant="default" className="bg-blue-500">Private</Badge>
            )}
            {/* The address a practitioner puts in a required_providers block. */}
            <span className="text-lg font-mono">
              {provider.namespace}/{provider.name}
            </span>
          </div>
        }
      />

      {/* Upload Form */}
      <div className="border rounded-lg p-6 space-y-6">
        <h2 className="text-xl font-semibold">Publish Provider Binary</h2>
        <form onSubmit={(e) => { void handleUpload(e); }} className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <Field label="Version *" hint="Semantic version (MAJOR.MINOR.PATCH)" hintSize="sm">
              <Input
                id="version"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="e.g., 1.0.0"
                required
              />
            </Field>
            <div>
              <Label htmlFor="os">Operating System *</Label>
              <Select value={os} onValueChange={setOs} required>
                <SelectTrigger id="os">
                  <SelectValue placeholder="Select OS" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="linux">Linux</SelectItem>
                  <SelectItem value="darwin">macOS</SelectItem>
                  <SelectItem value="windows">Windows</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="arch">Architecture *</Label>
              <Select value={arch} onValueChange={setArch} required>
                <SelectTrigger id="arch">
                  <SelectValue placeholder="Select Arch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="amd64">amd64</SelectItem>
                  <SelectItem value="arm64">arm64</SelectItem>
                  <SelectItem value="386">386</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Field label="Provider Binary (ZIP) *" hint="Upload the provider binary as a ZIP file" hintSize="sm">
            <Input
              ref={fileInput}
              id="file"
              type="file"
              accept=".zip"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              required
            />
          </Field>
          <GradientButton ramp="app" className="w-auto" type="submit" disabled={uploading || !version || !os || !arch || !file}>
            {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            <Upload className="h-4 w-4 mr-2" />
            Upload Binary
          </GradientButton>
        </form>
      </div>

      {/* Published Versions */}
      {versions.length > 0 && (
        <div className="border rounded-lg p-6">
          <h2 className="text-xl font-semibold mb-4">Published Versions</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Platforms</TableHead>
                <TableHead>Downloads</TableHead>
                <TableHead>Published</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-medium">{v.version}</TableCell>
                  <TableCell>
                    {v.platforms && v.platforms.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {v.platforms.map((p) => (
                          <Badge key={p.id} variant="outline">
                            {p.os}/{p.arch}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">No platforms</span>
                    )}
                  </TableCell>
                  <TableCell>{v.downloads}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(v.published_at).toLocaleDateString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Page>
  );
}

