// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DialogFooter } from './dialog';

it('adds a gap to the stacked footer buttons on phones', () => {
  render(
    <DialogFooter aria-label="Dialog actions">
      <button type="button">Cancel</button>
      <button type="button">Delete</button>
    </DialogFooter>,
  );

  expect(screen.getByLabelText('Dialog actions')).toHaveClass('max-sm:gap-2');
});
