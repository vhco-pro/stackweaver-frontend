// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { credentialsForProject } from './playbook-selection';
import { credentialTypeLabel, templateCredentialsKey, useTemplateCredentials } from './templateQueries';
import { ansibleCredentialsApi, ansibleJobTemplatesApi } from '@/api/ansible';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FieldError } from '@/components/ui/field';
import { ReadError } from '@/components/layout/ReadError';
import { fetchAllPages } from '@/lib/pagination';
import { getAnsibleCredentialFromJsonApi } from '@/utils/ansible-jsonapi';
import { Key, Loader2, Plus, X } from 'lucide-react';
import { toast } from '@/lib/toast';

interface TemplateCredentialsCardProps {
  templateId: string;
  canManage: boolean;
  orgName: string;
  /** The template's project, which decides the credentials it may use. */
  projectId: string;
}

/**
 * The template's multi-credential attachment set (AWX-style): at most one
 * credential per type, plus any number of vault credentials with distinct
 * vault IDs. The backend enforces the rule; a refusal is shown at the picker.
 */
export function TemplateCredentialsCard({ templateId, canManage, orgName, projectId }: TemplateCredentialsCardProps) {
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();

  const queryKey = templateCredentialsKey(templateId);
  const { data: attached = [], isLoading, isError, isFetching, refetch } = useTemplateCredentials(templateId);

  const { data: usable = [], isLoading: optionsLoading, isError: optionsFailed, refetch: refetchOptions } = useQuery({
    queryKey: ['templateCredentialOptions', orgName, projectId],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleCredentialsApi.list(orgName, undefined, { page, pageSize }));
      return credentialsForProject(items.map(getAnsibleCredentialFromJsonApi), projectId);
    },
    enabled: canManage && !!orgName,
  });
  const attachable = usable.filter((c) => !attached.some((a) => a.id === c.id));
  // A choice counts while it can be attached: it may be deleted, or attached by somebody else, meanwhile.
  const selectedCredential = attachable.some((c) => c.id === chosen) ? chosen : '';

  const refresh = () => { void queryClient.invalidateQueries({ queryKey }); };

  const handleAttach = async () => {
    if (!selectedCredential) return;
    setBusy(true);
    setRefusal(undefined);
    try {
      await ansibleJobTemplatesApi.attachCredential(templateId, selectedCredential);
      setChosen('');
      refresh();
      toast.success('Credential attached');
    } catch (err: unknown) {
      console.error('Failed to attach credential:', err);
      setRefusal(err instanceof Error ? err.message : 'Failed to attach credential');
      // The choice, or what the template holds, may be out of date.
      await Promise.all([refetchOptions(), queryClient.invalidateQueries({ queryKey })]);
    } finally {
      setBusy(false);
    }
  };

  const handleDetach = async (credentialId: string) => {
    setBusy(true);
    setRefusal(undefined);
    try {
      await ansibleJobTemplatesApi.detachCredential(templateId, credentialId);
      refresh();
      toast.success('Credential detached');
    } catch (err: unknown) {
      console.error('Failed to detach credential:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to detach credential');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Key className="h-5 w-5" />
          Credentials
        </CardTitle>
        <CardDescription>
          One credential per type; multiple vault credentials with distinct vault IDs.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isError && (
          <ReadError message="Could not load attached credentials" retry={() => { void refetch(); }} fetching={isFetching} />
        )}
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading credentials...
          </div>
        ) : attached.length === 0 ? (
          !isError && <p className="text-sm text-muted-foreground">No credentials attached.</p>
        ) : (
          <div className="space-y-2">
            {attached.map((cred) => (
              <div key={cred.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate font-medium">{cred.name}</span>
                  <Badge variant="outline">{cred.type_label}</Badge>
                  {cred.vault_id && <Badge variant="secondary">vault-id: {cred.vault_id}</Badge>}
                </div>
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove credential"
                    className="h-7 w-7 shrink-0"
                    disabled={busy}
                    onClick={() => { void handleDetach(cred.id); }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {canManage && optionsFailed && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldError>The credentials could not be loaded.</FieldError>
            <Button variant="outline" size="sm" onClick={() => { void refetchOptions(); }}>Retry</Button>
          </div>
        )}
        {canManage && !isError && !optionsFailed && (
          <div className="flex items-center gap-2">
            <Select
              value={selectedCredential}
              onValueChange={(id) => { setChosen(id); setRefusal(undefined); }}
              disabled={isLoading || optionsLoading}
            >
              <SelectTrigger
                className="min-w-0 flex-1"
                aria-label="Attach a credential"
                aria-describedby={refusal ? 'attach-credential-error' : undefined}
                aria-invalid={refusal ? true : undefined}
              >
                <SelectValue placeholder={optionsLoading ? 'Loading credentials...' : 'Attach a credential'} />
              </SelectTrigger>
              <SelectContent emptyMessage="No credentials available">
                {attachable.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} ({credentialTypeLabel(c.type, c.credential_type_name)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              disabled={busy || !selectedCredential}
              onClick={() => { void handleAttach(); }}
            >
              <Plus className="h-4 w-4 mr-1" />
              Attach
            </Button>
          </div>
        )}
        {refusal && <FieldError id="attach-credential-error">{refusal}</FieldError>}
      </CardContent>
    </Card>
  );
}
