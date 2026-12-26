// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { ansibleCredentialsApi, type AnsibleInventory, type CredentialType } from '@/api/ansible';
import { credentialsForProject } from '@/components/ansible/playbook-selection';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fetchAllPages } from '@/lib/pagination';
import { getAnsibleCredentialFromJsonApi } from '@/utils/ansible-jsonapi';

/** Shown under whichever of the two controls the other one disables. */
export const CREDENTIAL_OR_BINDING = 'A VCS inventory uses a credential or an identity binding, not both.';

/** The types a VCS inventory's file sync can hand to an inventory plugin. */
const CLOUD_TYPES: CredentialType[] = ['aws', 'azure', 'gcp', 'vmware'];

/** Radix has no empty option value. */
const NONE = 'none';

interface InventoryCredentialFieldProps {
  orgName: string;
  inventory: AnsibleInventory;
  /** The chosen credential's id, or '' for none. */
  value: string;
  onChange: (value: string) => void;
  /** Whether the form holds an identity binding, which excludes a credential. */
  hasBinding: boolean;
}

/** The cloud credential in the edit form of a VCS inventory (#1320). */
export function InventoryCredentialField({ orgName, inventory, value, onChange, hasBinding }: InventoryCredentialFieldProps) {
  const { data: options, error, isFetching, refetch } = useQuery({
    queryKey: ['inventoryCredentialOptions', orgName, inventory.project_id ?? null],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleCredentialsApi.list(orgName, undefined, { page, pageSize }));
      // An inventory outside a project may name only a credential outside one.
      return credentialsForProject(items.map(getAnsibleCredentialFromJsonApi), inventory.project_id ?? null)
        .filter((c) => CLOUD_TYPES.includes(c.type));
    },
  });
  const forbidden = (error as { status?: number } | null)?.status === 403;
  const chosen = options?.find((c) => c.id === value);
  // The list may lack the attached credential: it is unreadable, still loading, or moved elsewhere since.
  const attached = value === inventory.credential_id ? inventory.credential_name || 'Unknown credential' : 'Unknown credential';
  const label = chosen ? `${chosen.name} (${chosen.type})` : attached;

  return (
    <Field
      label="Credential"
      htmlFor="edit-inventory-credential"
      hintSize="sm"
      hint={
        <>
          {hasBinding && <span className="mb-1 block">{CREDENTIAL_OR_BINDING}</span>}
          {forbidden && <span className="mb-1 block">You need the right to use credentials to change this.</span>}
          {error && !forbidden && (
            <span className="mb-1 block">
              The credentials could not be loaded.{' '}
              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" disabled={isFetching} onClick={() => { void refetch(); }}>
                Try again
              </Button>
            </span>
          )}
          <span className="block">
            The plugin file in the repository decides what runs with this credential. Anyone who can push to the branch can use and read it. Use a credential with read-only access to what the inventory lists.
          </span>
        </>
      }
    >
      <Select value={value || NONE} onValueChange={(v) => { onChange(v === NONE ? '' : v); }} disabled={!options || hasBinding}>
        <SelectTrigger id="edit-inventory-credential" aria-label="Credential" aria-describedby="edit-inventory-credential-hint">
          <SelectValue>{value ? label : 'None'}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>None</SelectItem>
          {options?.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name} ({c.type})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
