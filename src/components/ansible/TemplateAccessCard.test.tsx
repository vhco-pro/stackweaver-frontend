// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { TemplateAccessCard } from './TemplateAccessCard';

afterEach(() => vi.unstubAllGlobals());

it.each([
  { hasGrant: false, projectReadable: true },
  { hasGrant: true, projectReadable: true },
  { hasGrant: false, projectReadable: false },
  { hasGrant: true, projectReadable: false },
])('gives the project team access direction with grant=$hasGrant and project read=$projectReadable', async ({ hasGrant, projectReadable }) => {
  const fetch = vi.fn<typeof globalThis.fetch>(input => {
    if (typeof input !== 'string') throw new Error('Expected a URL string');
    const projectRead = input.endsWith('/projects/core-id');
    const body = projectRead
      ? projectReadable ? { data: { id: 'core-id', attributes: { name: 'Core' }, relationships: { organization: { data: { id: 'acme', type: 'organizations' } } } } } : { errors: [{ detail: 'Project not readable' }] }
      : { data: hasGrant ? [{ id: 'ops', attributes: { 'team-name': 'Operations', read: true } }] : [] };
    return Promise.resolve(new Response(JSON.stringify(body), {
      status: projectRead && !projectReadable ? 403 : 200,
      headers: { 'Content-Type': 'application/json' },
    }));
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><TemplateAccessCard templateId="job" org="acme" projectId="core-id" /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(hasGrant ? 'Operations' : 'No team access')).toBeVisible();
  expect(await screen.findByText((_, element) => element?.textContent === "Manage access in the project's Team access section.")).toBeVisible();
  await waitFor(() => { expect(client.isFetching()).toBe(0); });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining([expect.stringMatching(/\/projects\/core-id$/)]));
  if (projectReadable) {
    expect(screen.getByRole('link', { name: 'Team access' })).toHaveAttribute('href', '/app/acme/projects/by-id/core-id#team-access');
  } else {
    expect(screen.queryByRole('link', { name: 'Team access' })).not.toBeInTheDocument();
  }
});
