// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';

interface GCPProjectsFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
}

export function GCPProjectsField({ id, value, onChange }: GCPProjectsFieldProps) {
  return (
    <Field label="GCP Project IDs" required hint="Enter one project ID per line." hintSize="sm">
      <Textarea
        id={id}
        rows={2}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
