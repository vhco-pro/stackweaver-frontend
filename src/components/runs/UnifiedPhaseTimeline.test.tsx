import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ControlStyleScope } from '@/contexts/ControlStyleContext';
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

it('shows finished plan counts in the collapsed phase header', () => {
  render(<UnifiedPhaseTimeline
    run={{ ...run, status: 'applying', 'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z' } }}
    planOutput={{ 'resource-additions': 3, 'resource-changes': 0, 'resource-destructions': 1 }}
  />);
  const header = screen.getByRole('button', { name: /Plan Finished/ });
  expect(header).toHaveTextContent('3 to add');
  expect(header).toHaveTextContent('0 to change');
  expect(header).toHaveTextContent('1 to destroy');
  expect(header).toHaveAttribute('aria-expanded', 'false');
});

it('pulses the active phase in Modern style and respects reduced motion', () => {
  render(<UnifiedPhaseTimeline run={{ ...run, status: 'planning' }} />);
  expect(screen.getByRole('status', { name: 'Running' }).querySelector('.animate-ping')).toHaveClass('motion-reduce:animate-none');
});

it('spins the running indicator in Classic style and respects reduced motion', () => {
  render(<ControlStyleScope style="classic">
    <UnifiedPhaseTimeline run={{ ...run, status: 'planning' }} />
  </ControlStyleScope>);
  const indicator = screen.getByRole('status', { name: 'Running' });
  expect(indicator.querySelector('.animate-spin')).toHaveClass('motion-reduce:animate-none');
  expect(indicator.querySelector('.animate-ping')).not.toBeInTheDocument();
});

it('shows actual counts on the collapsed header of a successful apply', () => {
  render(<UnifiedPhaseTimeline
    run={{ ...run, status: 'applied', 'status-timestamps': {
      'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z',
    } }}
    applySummary={{ add: 2, change: 1, destroy: 3 }}
  />);
  const header = screen.getByRole('button', { name: /Applied/ });
  if (header.getAttribute('aria-expanded') === 'true') fireEvent.click(header);
  expect(header).toHaveAttribute('aria-expanded', 'false');
  expect(header).toHaveTextContent('2 added');
  expect(header).toHaveTextContent('1 changed');
  expect(header).toHaveTextContent('3 destroyed');
});
