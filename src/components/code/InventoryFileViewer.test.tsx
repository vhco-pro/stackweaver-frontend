// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { InventoryFileViewer } from './InventoryFileViewer';

// The separator was cut at the first place the value occurs, which may be inside the key (FDC-10).
it.each(['ansible_user=ansible', 'ansible_user = ansible  # login', 'foo=', 'port = 22', 'a=a # a note', 'web1 ansible_host=10.0.0.1'])('shows "%s" as it is written', (line) => {
  const { container } = render(<InventoryFileViewer content={`[all:vars]\n${line}`} />);
  expect(container.textContent).toContain(line);
});
