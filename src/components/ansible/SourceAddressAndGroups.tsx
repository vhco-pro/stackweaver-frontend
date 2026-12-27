// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { CreateInventorySourceInput, InventorySourceType } from '@/api/ansible';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ADDRESSES = [
  { value: 'public_ip', label: 'Public IP' },
  { value: 'private_ip', label: 'Private IP' },
  { value: 'name', label: 'Instance Name' },
  { value: 'dns_name', label: 'DNS Name' },
];

interface CloudWording {
  /** What the automatic address is. */
  automatic: string;
  /** The inventory name of a host when the source's configuration does not choose one. */
  hostName: string;
  tagHint: string;
}

/** The sources whose sync reads these options. Every other type stores them. */
const CLOUDS: Partial<Record<InventorySourceType, CloudWording>> = {
  aws: {
    automatic: 'Private address, or the public one if there is none.',
    hostName: 'normally the private DNS name',
    tagHint: 'Tag key to group by. "Environment" creates groups such as "tag_Environment_production".',
  },
  azure: {
    automatic: 'Private address, or the public one if there is none.',
    hostName: 'the VM name with a short suffix',
    tagHint: 'Tag key to group by. "Environment" creates groups such as "tag_Environment_production".',
  },
  gcp: {
    automatic: 'Internal address.',
    hostName: 'normally the instance name',
    tagHint: 'Label key to group by. "environment" creates groups such as "label_environment_production".',
  },
};

/** The address a source connects to when its form holds none. */
function defaultAddress(type: InventorySourceType) {
  return CLOUDS[type] ? 'auto' : 'public_ip';
}

interface SourceAddressAndGroupsProps {
  form: CreateInventorySourceInput;
  onChange: (changes: Partial<CreateInventorySourceInput>) => void;
  /** Keeps the field ids of the create and edit dialogs apart. */
  idPrefix?: string;
}

/** The address a source's hosts are connected to, and the groups its sync creates. */
export function SourceAddressAndGroups({ form, onChange, idPrefix = '' }: SourceAddressAndGroupsProps) {
  const cloud = CLOUDS[form.type];
  const address = form.hostname_var || defaultAddress(form.type);
  const addressId = `${idPrefix}source-hostname`;
  const configured = form.config?.hostname_variable;
  // On Azure this key is an address expression, which wins over the choice below.
  const expression = form.type === 'azure' && typeof configured === 'string' ? configured : '';
  const groupings = [
    { key: 'group_by_region', id: `${idPrefix}group-by-region`, label: 'Group by region' },
    { key: 'group_by_availability_zone', id: `${idPrefix}group-by-az`, label: 'Group by availability zone' },
    { key: 'group_by_instance_id', id: `${idPrefix}group-by-instance-id`, label: 'Group by instance ID' },
  ] as const;

  let tagHint = cloud?.tagHint;
  if (!cloud && !idPrefix) {
    tagHint = 'Tag key to use for grouping (e.g., "Environment" creates groups like "Environment_production").';
  }

  return (
    <>
      {expression ? (
        <Field label="Connect to" hint="The configuration of this source sets the address." hintSize="sm">
          <Input id={addressId} mono value={expression} readOnly />
        </Field>
      ) : (
        <div className="space-y-2">
          <Label htmlFor={addressId}>{cloud ? 'Connect to' : 'Hostname Variable'}</Label>
          <Select value={address} onValueChange={(value) => onChange({ hostname_var: value })}>
            <SelectTrigger id={addressId} aria-describedby={cloud ? `${addressId}-hint` : undefined}>
              <SelectValue placeholder={cloud ? 'Select an address' : 'Select hostname source'} />
            </SelectTrigger>
            <SelectContent>
              {cloud && <SelectItem value="auto">Automatic</SelectItem>}
              {ADDRESSES.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {cloud && (
            <FieldHint size="sm" id={`${addressId}-hint`}>
              {address === 'auto'
                ? cloud.automatic
                : `A host without this address is reached by its inventory name, ${configured ? 'which the configuration of this source sets' : cloud.hostName}.`}
            </FieldHint>
          )}
        </div>
      )}
      <div role="group" aria-labelledby={`${idPrefix}source-grouping-label`} className="space-y-3">
        <Label id={`${idPrefix}source-grouping-label`}>Grouping Options</Label>
        {groupings.map(({ key, id, label }) => (
          <div key={key} className="flex items-center space-x-2">
            <Checkbox
              classicLook="native"
              id={id}
              checked={form[key]}
              onCheckedChange={(checked) => onChange({ [key]: checked === true })}
            />
            <Label variant="choice" htmlFor={id}>{label}</Label>
          </div>
        ))}
        {cloud && (
          <FieldHint size="sm">
            Turning an option off keeps the groups of earlier syncs unless Overwrite is on.
          </FieldHint>
        )}
      </div>
      <Field label="Group by Tag" hint={tagHint} hintSize="sm">
        <Input
          id={`${idPrefix}group-by-tag`}
          placeholder="Environment"
          value={form.group_by_tag || ''}
          onChange={(e) => onChange({ group_by_tag: e.target.value })}
        />
      </Field>
    </>
  );
}
