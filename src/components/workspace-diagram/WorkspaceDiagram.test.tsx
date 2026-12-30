// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workspaceDiagramApi, type DiagramGraph } from '@/api/workspaceDiagram';
import WorkspaceDiagram from './WorkspaceDiagram';

// The worker is a file of a package, which a linked node_modules keeps the test server from reading.
// No graph is arranged here.
vi.mock('./startLayout', () => ({ startLayout: () => ({ result: new Promise(() => {}), stop: () => {} }) }));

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

describe('WorkspaceDiagram inspector', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // The record is what this state adds to the zone it looks up. What the record needs is not something
  // the zone depends on.
  it('keeps the links of a looked-up resource apart from those of what is attached to it', async () => {
    const graph = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'aws-existing.json'), 'utf8')) as DiagramGraph;
    vi.spyOn(workspaceDiagramApi, 'graph').mockResolvedValue({ status: 'ready', version: { id: 'v', number: 1, createdAt: '2026-12-20T09:40:00Z' }, graph });
    vi.spyOn(workspaceDiagramApi, 'versions').mockResolvedValue({ versions: [], next: undefined });
    render(<QueryClientProvider client={new QueryClient()}>
      <WorkspaceDiagram workspaceID="ws" sessionID="s" confirmedAt={Date.now()} renew={() => {}} showStates={() => {}} />
    </QueryClientProvider>);
    const list = await screen.findByRole('region', { name: 'Resources in the diagram' });
    fireEvent.click(within(list).getByRole('button', { name: /Route 53 zone/ }));
    const inspector = screen.getByRole('complementary', { name: 'Resource inspector' });
    expect(within(inspector).queryByText('Depends on')).toBeNull();
    expect(within(inspector).queryByText('Includes')).toBeNull();
    const users = within(inspector).getByText('Depended on by').parentElement!;
    expect(within(users).getAllByRole('button').map(button => button.textContent)).toEqual(['Route 53 recordapp']);
  });
});
