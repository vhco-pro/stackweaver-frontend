// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';

export const workspaceSearchDelay = 300;

export function useWorkspaceSearchText() {
  const [text, setText] = useState('');
  const [q, setQuery] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useMountEffect(() => () => clearTimeout(timer.current));

  function change(value: string) {
    clearTimeout(timer.current);
    setText(value);
    timer.current = setTimeout(() => setQuery(value), workspaceSearchDelay);
  }

  function reset() {
    clearTimeout(timer.current);
    setText('');
    setQuery('');
  }

  return { text, q, change, reset };
}
