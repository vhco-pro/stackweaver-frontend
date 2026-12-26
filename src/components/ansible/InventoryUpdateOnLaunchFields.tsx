// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleInventory } from '@/api/ansible';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/** The longest cache timeout the API takes, in seconds. */
const MAX_CACHE_TIMEOUT = 2147483647;

export type InventoryUpdateOnLaunch = Required<Pick<AnsibleInventory, 'update_on_launch' | 'update_cache_timeout'>>;

interface InventoryUpdateOnLaunchFieldsProps {
  value: InventoryUpdateOnLaunch;
  onChange: (value: InventoryUpdateOnLaunch) => void;
}

/** Update on launch and its cache timeout in the edit form of a VCS inventory. */
export function InventoryUpdateOnLaunchFields({ value, onChange }: InventoryUpdateOnLaunchFieldsProps) {
  return (
    <div className="space-y-4 rounded-xl border border-gray-200 dark:border-white/10 p-4">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="edit-inventory-update-on-launch">Update on launch (sync before each job run)</Label>
        <Switch
          id="edit-inventory-update-on-launch"
          checked={value.update_on_launch}
          onCheckedChange={(checked) => { onChange({ ...value, update_on_launch: checked }); }}
        />
      </div>
      <Field
        label="Cache timeout (seconds)"
        hint="0 reuses no finished sync. A higher value lets jobs reuse a successful sync that is at most this old. A sync that is already running is always shared."
        hintSize="sm"
      >
        <Input
          id="edit-inventory-update-cache-timeout"
          type="number"
          min={0}
          max={MAX_CACHE_TIMEOUT}
          disabled={!value.update_on_launch}
          value={value.update_cache_timeout}
          onChange={(e) => {
            const seconds = Math.trunc(Number(e.target.value)) || 0;
            onChange({ ...value, update_cache_timeout: Math.min(MAX_CACHE_TIMEOUT, Math.max(0, seconds)) });
          }}
        />
      </Field>
    </div>
  );
}
