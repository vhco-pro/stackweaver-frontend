// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workspaceDiagramApi } from '@/api/workspaceDiagram';
import WorkspaceDiagram from './WorkspaceDiagram';

const message = 'Save a Terraform or OpenTofu state to see a diagram.';

describe('WorkspaceDiagram access freshness', () => {
  const graph = vi.fn<typeof workspaceDiagramApi.graph>();
  beforeEach(() => {
    vi.useFakeTimers();
    graph.mockReset().mockResolvedValue({ status: 'no-state' });
    vi.spyOn(workspaceDiagramApi, 'graph').mockImplementation(graph);
    vi.spyOn(workspaceDiagramApi, 'versions').mockResolvedValue({ versions: [], next: undefined });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function setup() {
    const client = new QueryClient();
    const view = (confirmedAt: number) => <QueryClientProvider client={client}>
      <WorkspaceDiagram workspaceID="ws" sessionID="s" confirmedAt={confirmedAt} renew={() => {}} showStates={() => {}} />
    </QueryClientProvider>;
    const rendered = render(view(Date.now()));
    return { confirm: () => rendered.rerender(view(Date.now())) };
  }
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  // A large graph can block the page past the deadline. Dropping it then would
  // load and arrange it again, and block the page again, without end.
  it('hides a late diagram and shows the same one once access is confirmed', async () => {
    const { confirm } = setup();
    await wait(100);
    expect(screen.getByText(message)).toBeVisible();

    await wait(6000);
    expect(screen.getByText('Checking Diagram access…')).toBeVisible();
    expect(screen.getByText(message)).not.toBeVisible();

    confirm();
    await wait(300);
    expect(screen.getByText(message)).toBeVisible();
    expect(graph).toHaveBeenCalledTimes(1);
  });

  it('clears the diagram when access stays unconfirmed', async () => {
    setup();
    await wait(100);
    await wait(31000);
    expect(screen.queryByText(message)).toBeNull();
    expect(screen.getByText('Checking Diagram access…')).toBeVisible();
  });
});
