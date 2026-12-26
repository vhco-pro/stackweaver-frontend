// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// What the workspace page says about the run timeout (#1618, D4): the value that applies, and what
// the workspace sets when the installation's maximum is lower.

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RunTimeoutSummary } from './RunTimeoutSummary';

describe('RunTimeoutSummary', () => {
  it('shows the workspace\'s own timeout', () => {
    render(<RunTimeoutSummary own={7200} effective={{ value: 7200, level: 'workspace' }} />);
    expect(screen.getByTestId('workspace-run-timeout')).toHaveTextContent(/^2h$/);
    expect(screen.queryByTestId('workspace-run-timeout-inherited')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workspace-run-timeout-capped')).not.toBeInTheDocument();
  });

  it('shows the maximum when the workspace sets more, and says what it sets', () => {
    render(<RunTimeoutSummary own={172800} effective={{ value: 86400, level: 'maximum' }} />);
    expect(screen.getByTestId('workspace-run-timeout')).toHaveTextContent(/^24h$/);
    expect(screen.getByTestId('workspace-run-timeout-capped')).toHaveTextContent("The workspace sets 48h, which is above the installation's maximum.");
  });

  it('shows an inherited timeout with its level', () => {
    render(<RunTimeoutSummary own={0} effective={{ value: 3600, level: 'organization' }} />);
    expect(screen.getByTestId('workspace-run-timeout')).toHaveTextContent(/^1h$/);
    expect(screen.getByTestId('workspace-run-timeout-inherited')).toHaveTextContent('1h');
  });

  it('falls back to the workspace\'s own value without the effective settings', () => {
    const { rerender } = render(<RunTimeoutSummary own={7200} effective={undefined} />);
    expect(screen.getByTestId('workspace-run-timeout')).toHaveTextContent('2h');
    rerender(<RunTimeoutSummary own={undefined} effective={undefined} />);
    expect(screen.getByTestId('workspace-run-timeout')).toHaveTextContent('Inherited');
  });
});
