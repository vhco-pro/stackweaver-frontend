// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Field, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SOURCE_MODE_NAMES } from './launch-prompts';

/** The longest cache timeout the API takes, in seconds. */
const MAX_CACHE_TIMEOUT = 2147483647;

export interface PlaybookSourceChoice {
  source_mode: string;
  update_cache_timeout?: number;
}

interface PlaybookSourceModeFieldsProps {
  value: PlaybookSourceChoice;
  onChange: (value: PlaybookSourceChoice) => void;
}

/**
 * What the jobs of a repository playbook run: the synced snapshot, or the latest version from Git. The cache
 * timeout of a fresh playbook shows only when the value has one, so not for an API without it.
 */
export function PlaybookSourceModeFields({ value, onChange }: PlaybookSourceModeFieldsProps) {
  const fresh = value.source_mode === 'fresh';
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="source_mode">Source</Label>
        <Select value={fresh ? 'fresh' : 'cached'} onValueChange={(mode) => { onChange({ ...value, source_mode: mode }); }}>
          <SelectTrigger id="source_mode" aria-describedby="source_mode-hint">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cached">{SOURCE_MODE_NAMES.cached} (recommended)</SelectItem>
            <SelectItem value="fresh">{SOURCE_MODE_NAMES.fresh}</SelectItem>
          </SelectContent>
        </Select>
        <FieldHint size="sm" id="source_mode-hint">
          {fresh
            ? `Each job gets the latest version of the branch from Git before it runs${value.update_cache_timeout ? ', unless the last sync is recent enough' : ''}. The Git server must be reachable then.`
            : 'Runs the last synced snapshot from storage; the first run syncs it automatically. Keeps critical playbooks runnable even when the VCS is unreachable.'}
        </FieldHint>
      </div>
      {fresh && value.update_cache_timeout !== undefined && (
        <Field
          label="Cache timeout (seconds)"
          hint="0 updates from Git for every job. With a higher value, a job runs the last synced version while it is at most this old."
          hintSize="sm"
        >
          <Input
            id="update_cache_timeout"
            type="number"
            min={0}
            max={MAX_CACHE_TIMEOUT}
            value={value.update_cache_timeout}
            onChange={(e) => {
              const seconds = Math.trunc(Number(e.target.value)) || 0;
              onChange({ ...value, update_cache_timeout: Math.min(MAX_CACHE_TIMEOUT, Math.max(0, seconds)) });
            }}
          />
        </Field>
      )}
    </>
  );
}
