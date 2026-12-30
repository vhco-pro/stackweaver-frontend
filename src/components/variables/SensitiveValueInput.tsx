// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ClipboardEvent, ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type SensitiveValueInputProps = Pick<ComponentProps<typeof Input>, 'id' | 'disabled' | 'placeholder' | 'aria-describedby'> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function SensitiveValueInput({ value, onValueChange, ...inputProps }: SensitiveValueInputProps) {
  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData('text');
    if (!/[\r\n]/.test(text)) return;

    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    onValueChange(value.slice(0, selectionStart ?? value.length) + text + value.slice(selectionEnd ?? value.length));
  }

  if (/[\r\n]/.test(value)) {
    return (
      <div className="flex gap-2">
        <Input {...inputProps} type="password" value="" readOnly autoComplete="new-password" placeholder="Hidden multiline value" />
        <Button type="button" variant="outline" disabled={inputProps.disabled} onClick={() => { onValueChange(''); }}>Clear value</Button>
      </div>
    );
  }

  return (
    <Input {...inputProps} type="password" autoComplete="new-password" value={value}
      onPaste={handlePaste} onChange={(event) => { onValueChange(event.target.value); }} />
  );
}
