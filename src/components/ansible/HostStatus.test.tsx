// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HostStatusBar, HostStatusCount, HostStatusRow } from './HostStatus';
import { HOST_STATUS_META } from './hostStatus';

describe('HostStatusRow', () => {
  it('renders only the statuses with hosts, in the shared order', () => {
    render(<HostStatusRow counts={{ failed: 1, ok: 3, changed: 0 }} />);
    const items = screen.getAllByTitle(/^\d+ /);
    expect(items.map((el) => el.getAttribute('title'))).toEqual(['3 ok', '1 failed']);
    expect(screen.queryByText('No hosts')).toBeNull();
  });

  it('shows "No hosts" when every count is zero', () => {
    render(<HostStatusRow counts={{ ok: 0, changed: 0, failed: 0 }} />);
    expect(screen.getByText('No hosts')).toBeTruthy();
    expect(screen.queryAllByTitle(/^\d+ /)).toHaveLength(0);
  });

  it('treats a missing count as zero', () => {
    render(<HostStatusRow counts={{}} />);
    expect(screen.getByText('No hosts')).toBeTruthy();
  });
});

describe('HostStatusCount', () => {
  it('no longer dims a zero count', () => {
    render(<HostStatusCount status="failed" count={0} />);
    expect(screen.getByTitle('0 failed').className).not.toContain('opacity-40');
  });
});

describe('HostStatusBar', () => {
  it('paints each segment in its status dot colour', () => {
    const { container } = render(
      <HostStatusBar counts={{ ok: 38, changed: 36, unreachable: 2, skipped: 2, failed: 0 }} />,
    );
    const segments = Array.from(container.querySelectorAll('[data-status]'));
    expect(segments.map((s) => s.getAttribute('data-status'))).toEqual(['ok', 'changed', 'unreachable', 'skipped']);
    for (const s of segments) {
      const status = s.getAttribute('data-status') as keyof typeof HOST_STATUS_META;
      for (const cls of HOST_STATUS_META[status].dot.split(' ')) {
        expect(s.className).toContain(cls);
      }
    }
  });

  it('labels the bar with every count for assistive tech', () => {
    render(<HostStatusBar counts={{ ok: 12, changed: 9 }} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('12 ok, 9 changed, 0 failed, 0 unreachable, 0 skipped');
  });
});
