// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

/** The longest cache timeout the API takes, in seconds. */
const MAX_CACHE_TIMEOUT = 2147483647;

interface CacheTimeoutFieldProps {
  id: string;
  hint: string;
  value: number;
  onChange: (seconds: number) => void;
  disabled?: boolean;
}

/** How old a successful refresh of an inventory may be for a job to reuse it. */
export function CacheTimeoutField({ id, hint, value, onChange, disabled }: CacheTimeoutFieldProps) {
  return (
    <Field label="Cache timeout (seconds)" hint={hint} hintSize="sm">
      <Input
        id={id}
        type="number"
        min={0}
        max={MAX_CACHE_TIMEOUT}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          const seconds = Math.trunc(Number(e.target.value)) || 0;
          onChange(Math.min(MAX_CACHE_TIMEOUT, Math.max(0, seconds)));
        }}
      />
    </Field>
  );
}

/** The cache timeout of a constructed inventory, in its create and edit forms. */
export function ConstructedCacheTimeoutField(props: Omit<CacheTimeoutFieldProps, 'hint' | 'disabled'>) {
  return (
    <CacheTimeoutField
      {...props}
      hint="0 rebuilds before every job. A higher value lets jobs reuse a successful rebuild that is at most this old."
    />
  );
}
