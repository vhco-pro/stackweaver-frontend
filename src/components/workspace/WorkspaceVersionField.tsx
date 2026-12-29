// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { TerraformVersionResource } from '@/api/client';
import { Field, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type WorkspaceVersionChoice = {
  kind: 'version' | 'constraint';
  value: string;
};

interface WorkspaceVersionFieldProps {
  id: string;
  choice: WorkspaceVersionChoice;
  onChange: (choice: WorkspaceVersionChoice) => void;
  versions: TerraformVersionResource[];
  supportsConstraints: boolean;
  unmatched?: boolean;
}

export function WorkspaceVersionField({ id, choice, onChange, versions, supportsConstraints, unmatched }: WorkspaceVersionFieldProps) {
  const isConstraint = choice.kind === 'constraint';
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>OpenTofu Version</Label>
      <Select
        value={isConstraint ? '__constraint__' : choice.value || '__default__'}
        onValueChange={(value) => {
          // Radix may report an empty value while its items change.
          if (!value) return;
          onChange(value === '__constraint__'
            ? { kind: 'constraint', value: '' }
            : { kind: 'version', value: value === '__default__' ? '' : value });
        }}
      >
        <SelectTrigger id={id}>
          <SelectValue placeholder="Inherit" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__default__">Inherit</SelectItem>
          {supportsConstraints && (
            <>
              <SelectItem value="latest">Latest</SelectItem>
              <SelectItem value="__constraint__">Constraint</SelectItem>
            </>
          )}
          {versions.map(({ id: versionID, attributes }) => (
            <SelectItem key={versionID} value={attributes.version}>
              {attributes.version}{attributes.beta ? ' (Beta)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isConstraint && (
        <Field label="Version constraint">
          <Input
            required
            value={choice.value}
            onChange={(event) => { onChange({ kind: 'constraint', value: event.target.value }); }}
            placeholder="~> 1.9.0"
          />
        </Field>
      )}
      {unmatched && <FieldHint>No enabled version matches</FieldHint>}
    </div>
  );
}
