// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { RecentActivityCard } from './RecentActivityCard';

vi.mock('./useDashboardData', () => ({
  useRecentActivity: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
}));

describe('RecentActivityCard', () => {
  it('says what to do when there is no activity yet', () => {
    render(<MemoryRouter><RecentActivityCard /></MemoryRouter>);
    expect(screen.getByText('No recent activity. Create a project or start a run to see it here.')).toBeInTheDocument();
  });
});
