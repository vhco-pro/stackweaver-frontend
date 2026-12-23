// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleTemplateJobType } from '@/api/ansible';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { FieldHint } from '@/components/ui/field';

/** A job template's job type, diff mode and whether a launch may change either (#1376). */
export interface TemplateRunMode {
  job_type: AnsibleTemplateJobType;
  diff_mode: boolean;
  ask_job_type_on_launch: boolean;
  ask_diff_mode_on_launch: boolean;
}

interface TemplateRunModeFieldsProps {
  /** Prefixes the control ids, so the create and edit dialogs never share one. */
  idPrefix: string;
  value: TemplateRunMode;
  onChange: (value: TemplateRunMode) => void;
}

/**
 * TemplateRunModeFields sets a job template's job type (Run or Check) and diff mode, each with a
 * "Prompt on launch" checkbox that lets a launch change it. The job template create and edit
 * dialogs share it, and render it only against an API that reports template job types.
 */
export function TemplateRunModeFields({ idPrefix, value, onChange }: TemplateRunModeFieldsProps) {
  const set = (change: Partial<TemplateRunMode>) => { onChange({ ...value, ...change }); };
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="space-y-2 rounded-md border p-3">
        <Label htmlFor={`${idPrefix}_job_type`}>Job type</Label>
        <Select
          value={value.job_type}
          onValueChange={(v) => { set({ job_type: v === 'check' ? 'check' : 'run' }); }}
        >
          <SelectTrigger id={`${idPrefix}_job_type`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="run">Run</SelectItem>
            <SelectItem value="check">Check</SelectItem>
          </SelectContent>
        </Select>
        <FieldHint size="sm">Check runs the playbook with --check and changes nothing on the hosts.</FieldHint>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${idPrefix}_ask_job_type_on_launch`}
            aria-label="Prompt for job type on launch"
            checked={value.ask_job_type_on_launch}
            onCheckedChange={(checked) => { set({ ask_job_type_on_launch: checked === true }); }}
          />
          <Label variant="choice" size="sm" htmlFor={`${idPrefix}_ask_job_type_on_launch`}>Prompt on launch</Label>
        </div>
      </div>
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`${idPrefix}_diff_mode`}>Diff mode</Label>
          <Switch
            id={`${idPrefix}_diff_mode`}
            checked={value.diff_mode}
            onCheckedChange={(checked) => { set({ diff_mode: checked }); }}
          />
        </div>
        <FieldHint size="sm">Shows the changes each task makes to files and templates (-D).</FieldHint>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${idPrefix}_ask_diff_mode_on_launch`}
            aria-label="Prompt for diff mode on launch"
            checked={value.ask_diff_mode_on_launch}
            onCheckedChange={(checked) => { set({ ask_diff_mode_on_launch: checked === true }); }}
          />
          <Label variant="choice" size="sm" htmlFor={`${idPrefix}_ask_diff_mode_on_launch`}>Prompt on launch</Label>
        </div>
      </div>
    </div>
  );
}
