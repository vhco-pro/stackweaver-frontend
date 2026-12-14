// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FilterChip } from '@/components/ui/filter-chip';
import { ControlStyleProvider } from '@/contexts/ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';

describe('FilterChip', () => {
  beforeEach(() => { localStorage.clear(); });

  it('shows the filter and removes it with its named button, in both styles', async () => {
    for (const style of ['modern', 'classic'] as const) {
      localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, style);
      const onRemove = vi.fn();
      const user = userEvent.setup();
      const { unmount } = render(
        <ControlStyleProvider>
          <FilterChip label="Template: deploy-web-tier" removeLabel="Remove template filter" onRemove={onRemove} />
        </ControlStyleProvider>
      );
      expect(screen.getByText('Template: deploy-web-tier')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Remove template filter' }));
      expect(onRemove).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it('is the field box in modern, with the focus edge and a phone hit area on the remove button', () => {
    render(<ControlStyleProvider><FilterChip label="x" removeLabel="Remove" onRemove={() => {}} /></ControlStyleProvider>);
    const button = screen.getByRole('button', { name: 'Remove' });
    expect(button.className).toContain('focus-visible:outline-blue-600');
    expect(button.className).toContain("max-sm:after:-inset-2");
    expect((button.parentElement as HTMLElement).className).toContain('rounded-[10px]');
  });
});

describe('FilterChip with a long label', () => {
  it('caps the chip, cuts the label visually and keeps the full text and title', () => {
    const name = 'Template: nightly-kernel-patching-for-the-production-web-and-database-tiers-with-rolling-reboots';
    for (const style of ['modern', 'classic'] as const) {
      localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, style);
      const { unmount } = render(<ControlStyleProvider><FilterChip label={name} removeLabel="Remove template filter" onRemove={() => {}} /></ControlStyleProvider>);
      const text = screen.getByText(name);
      expect(text.className).toContain('truncate');
      expect(text).toHaveAttribute('title', name);
      expect((text.parentElement as HTMLElement).className).toContain('max-w-[20rem]');
      expect((text.parentElement as HTMLElement).className).toContain('max-sm:max-w-full');
      unmount();
    }
  });
});
