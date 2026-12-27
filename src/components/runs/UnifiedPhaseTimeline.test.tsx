import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UnifiedPhaseTimeline } from './UnifiedPhaseTimeline';

type Props = ComponentProps<typeof UnifiedPhaseTimeline>;

const run = {
  id: 'run-1',
  status: 'planned',
  operation: 'plan-and-apply',
  'status-timestamps': {},
} as unknown as Props['run'];

describe('UnifiedPhaseTimeline actions', () => {
  it.each([
    [false, 'Discard Plan'],
    [true, 'Discarding plan'],
  ])('names the discard button on a phone, where its text is hidden (discarding %s)', (discarding, name) => {
    render(<UnifiedPhaseTimeline run={run} canApply canDiscard discarding={discarding} onApplyClick={vi.fn()} onDiscardClick={vi.fn()} />);
    expect(screen.getByRole('button', { name })).toHaveClass('max-sm:min-h-11', 'max-sm:min-w-11');
    expect(screen.getByRole('button', { name: 'Apply Plan' })).toHaveClass('max-sm:min-h-11', 'max-sm:min-w-11');
  });
});
