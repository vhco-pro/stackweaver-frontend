// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, InputAction } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export interface RunOptionsDraft {
  targets: string;
  replacements: string;
  refreshOnly: boolean;
  skipRefresh: boolean;
  variables: { id: number; key: string; value: string }[];
}

interface RunOptionsFieldsProps {
  draft: RunOptionsDraft;
  offered: Record<keyof RunOptionsDraft, boolean>;
  disabled: boolean;
  onChange: (draft: RunOptionsDraft) => void;
}

export function RunOptionsFields({ draft, offered, disabled, onChange }: RunOptionsFieldsProps) {
  const id = useId();
  const nextRow = useRef(0);
  const [visibleValue, setVisibleValue] = useState<number | null>(null);

  return (
    <fieldset disabled={disabled} className="grid gap-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Options</legend>
      {offered.refreshOnly && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={id + '-refresh-only'}
            checked={draft.refreshOnly}
            onCheckedChange={(checked) => { onChange({ ...draft, refreshOnly: checked === true }); }}
          />
          <Label htmlFor={id + '-refresh-only'} variant="choice">Refresh only</Label>
        </div>
      )}
      {offered.skipRefresh && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={id + '-skip-refresh'}
            checked={draft.skipRefresh && !(offered.refreshOnly && draft.refreshOnly)}
            onCheckedChange={(checked) => { onChange({ ...draft, skipRefresh: checked === true }); }}
            disabled={offered.refreshOnly && draft.refreshOnly}
          />
          <Label htmlFor={id + '-skip-refresh'} variant="choice">Skip refresh</Label>
        </div>
      )}
      {(offered.targets || offered.replacements) && (
        <p id={id + '-address-help'} className="text-xs text-muted-foreground">Enter one resource address per line.</p>
      )}
      {offered.targets && (
        <div className="grid gap-1">
          <Label htmlFor={id + '-targets'}>Target addresses</Label>
          <Textarea
            id={id + '-targets'}
            aria-describedby={id + '-address-help'}
            rows={2}
            mono
            value={draft.targets}
            onChange={(event) => { onChange({ ...draft, targets: event.target.value }); }}
          />
        </div>
      )}
      {offered.replacements && (
        <div className="grid gap-1">
          <Label htmlFor={id + '-replacements'}>Replace addresses</Label>
          <Textarea
            id={id + '-replacements'}
            aria-describedby={id + '-address-help'}
            rows={2}
            mono
            value={draft.replacements}
            onChange={(event) => { onChange({ ...draft, replacements: event.target.value }); }}
          />
        </div>
      )}
      {offered.variables && (
        <div className="grid gap-2">
          {draft.variables.map((variable) => {
            const rowId = id + '-variable-' + variable.id;
            const visible = variable.id === visibleValue;
            const incomplete = !variable.key.trim() || !variable.value.trim();
            const incompleteMessageId = incomplete ? rowId + '-incomplete' : undefined;
            const update = (patch: Partial<Pick<typeof variable, 'key' | 'value'>>) => {
              onChange({
                ...draft,
                variables: draft.variables.map((row) => row.id === variable.id ? { ...row, ...patch } : row),
              });
            };
            return (
              <div key={variable.id} className="grid gap-1 border-t pt-2">
                <Label htmlFor={rowId + '-key'}>Key</Label>
                <Input
                  id={rowId + '-key'}
                  aria-describedby={incompleteMessageId}
                  value={variable.key}
                  onChange={(event) => { update({ key: event.target.value }); }}
                />
                <Label htmlFor={rowId + '-value'}>HCL value</Label>
                <Textarea
                  id={rowId + '-value'}
                  aria-describedby={incompleteMessageId}
                  value={variable.value}
                  rows={2}
                  mono
                  masked={!visible}
                  autoComplete="off"
                  autoCapitalize="none"
                  trailing={
                    <InputAction
                      type="button"
                      aria-label={visible ? 'Hide HCL value' : 'Show HCL value'}
                      aria-controls={rowId + '-value'}
                      onClick={() => { setVisibleValue(visible ? null : variable.id); }}
                    >
                      {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                    </InputAction>
                  }
                  spellCheck={false}
                  onChange={(event) => { update({ value: event.target.value }); }}
                />
                {incomplete && (
                  <p id={incompleteMessageId} className="text-xs text-muted-foreground">
                    Enter a key and an HCL value, or remove this variable to start the run.
                  </p>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => { onChange({ ...draft, variables: draft.variables.filter((row) => row.id !== variable.id) }); }}
                >
                  Remove run variable
                </Button>
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              const row = { id: nextRow.current++, key: '', value: '' };
              onChange({ ...draft, variables: [...draft.variables, row] });
            }}
          >
            Add run variable
          </Button>
        </div>
      )}
    </fieldset>
  );
}
