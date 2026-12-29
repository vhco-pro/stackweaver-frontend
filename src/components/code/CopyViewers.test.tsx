// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from '@/lib/toast';
import { InventoryFileViewer } from './InventoryFileViewer';
import { YamlViewer } from './YamlViewer';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }));

it.each([
  ['inventory', InventoryFileViewer],
  ['YAML', YamlViewer],
])('reports a refused %s copy', async (_name, Viewer) => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  render(<Viewer content="region: eu" />);
  await user.click(screen.getByRole('button', { name: 'Copy to clipboard' }));
  expect(toast.error).toHaveBeenCalled();
});
