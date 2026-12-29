// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeletionNotice } from './DeletionNotice';

describe('Deletion notice', () => {
  it('states the UTC purge date using the organization retention', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-27T23:59:00Z'));
      render(<DeletionNotice days={30}>This action cannot be undone.</DeletionNotice>);
      expect(screen.getByText('Jan 26, 2027, 23:59 UTC')).toHaveAttribute('dateTime', '2027-01-26T23:59:00.000Z');
      expect(screen.queryByText('This action cannot be undone.')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the previous message when the API omits retention', () => {
    render(<DeletionNotice>This action cannot be undone.</DeletionNotice>);
    expect(screen.getByText('This action cannot be undone.')).toBeInTheDocument();
    expect(screen.queryByText(/restored until/)).not.toBeInTheDocument();
  });
});
