// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { Checkbox } from '@/components/ui/checkbox';
import { FieldHint } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { launchPromptHintId, sourcePromptHintId, type TemplateLaunchPrompts } from '@/components/ansible/launch-prompts';

interface LaunchPromptCheckboxProps {
  id: string;
  /** The launch value in a sentence: "limit" names the checkbox "Prompt for limit on launch". */
  field: string;
  /** The visible text: the value's name where the dialog has no field for it. */
  label?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The dialog's id prefix: the box is described by the LaunchPromptHint there. */
  idPrefix: string;
  /** The id of another sentence that describes the box instead. */
  hintId?: string;
}

/** One "Prompt on launch" checkbox of a job template dialog. */
export function LaunchPromptCheckbox({ id, field, label = 'Prompt on launch', checked, onChange, idPrefix, hintId = launchPromptHintId(idPrefix) }: LaunchPromptCheckboxProps) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        aria-label={`Prompt for ${field} on launch`}
        aria-describedby={hintId}
        checked={checked}
        onCheckedChange={(state) => { onChange(state === true); }}
      />
      <Label variant="choice" size="sm" htmlFor={id}>{label}</Label>
    </div>
  );
}

/** What a prompt that is off means for whoever sends the value. */
function LaunchPromptHint({ idPrefix }: { idPrefix: string }) {
  return (
    <FieldHint size="sm" id={launchPromptHintId(idPrefix)}>
      A launch may change a value only while its box is ticked. Schedules and workflow nodes that change the value fail while it is not.
    </FieldHint>
  );
}

interface LaunchPromptGroupProps {
  /** Prefixes the control ids, so the create and edit dialogs never share one. */
  idPrefix: string;
  value: TemplateLaunchPrompts;
  onChange: (value: TemplateLaunchPrompts) => void;
  /** The prompts whose field the dialog does not have; the others stand beside their field. */
  fields: (keyof TemplateLaunchPrompts)[];
}

const NAMES: Record<keyof TemplateLaunchPrompts, { field: string; label: string }> = {
  ask_variables_on_launch: { field: 'variables', label: 'Extra variables' },
  ask_limit_on_launch: { field: 'limit', label: 'Limit' },
  ask_tags_on_launch: { field: 'tags', label: 'Tags' },
  ask_skip_tags_on_launch: { field: 'skip tags', label: 'Skip tags' },
  ask_source_mode_on_launch: { field: 'playbook source', label: 'Playbook source' },
};

/** The prompts of the launch values a job template dialog has no field for, each by its name. */
export function LaunchPromptGroup({ idPrefix, value, onChange, fields }: LaunchPromptGroupProps) {
  return (
    <div role="group" aria-labelledby={`${idPrefix}_launch_prompts`} className="space-y-2 rounded-md border p-3">
      <Label asChild><span id={`${idPrefix}_launch_prompts`}>Prompt on launch for</span></Label>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {fields.map((name) => (
          <LaunchPromptCheckbox
            key={name}
            id={`${idPrefix}_${name}`}
            idPrefix={idPrefix}
            field={NAMES[name].field}
            label={NAMES[name].label}
            hintId={name === 'ask_source_mode_on_launch' ? sourcePromptHintId(idPrefix) : undefined}
            checked={value[name] ?? false}
            onChange={(checked) => { onChange({ ...value, [name]: checked }); }}
          />
        ))}
      </div>
      <LaunchPromptHint idPrefix={idPrefix} />
      {fields.includes('ask_source_mode_on_launch') && (
        <FieldHint size="sm" id={sourcePromptHintId(idPrefix)}>
          A launch may choose another playbook source only while that box is ticked. Schedules and workflow nodes always use the playbook's own.
        </FieldHint>
      )}
    </div>
  );
}
