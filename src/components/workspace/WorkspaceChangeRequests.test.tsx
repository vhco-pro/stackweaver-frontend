// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { pagedRoute, requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import { WorkspaceChangeRequests } from './WorkspaceChangeRequests';

vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageWorkspaces: true }) }));

afterEach(() => { vi.unstubAllGlobals(); });

it.each([1, 2])('offers a retry when page %i fails and shows both pages after retrying', async (failedPage) => {
  const route = 'GET /workspaces/ws-1/change-requests';
  let unavailable = true;
  const request = (id: string, subject: string, archivedAt: string | null = null) => ({
    id, type: 'workspace_change_requests', attributes: { subject, 'archived-at': archivedAt },
  });
  const archived = Array.from({ length: 99 }, (_, index) => request(`archived-${index}`, 'Archived request', '2026-12-01T00:00:00Z'));
  const list = pagedRoute([request('cr-1', 'Update the network'), ...archived, request('cr-2', 'Rotate the pool')]);
  const sent = stubJsonApiFetch({
    [route]: (body, query) => {
      if (Number(query.get('page[number]') ?? 1) === failedPage && unavailable) {
        return { status: 500, body: { errors: [{ status: '500', title: 'Internal Server Error' }] } };
      }
      return list(body, query);
    },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(<QueryClientProvider client={client}><WorkspaceChangeRequests workspaceId="ws-1" orgName="acme" /></QueryClientProvider>);

  const pages = () => requestsTo(sent(), route).map(({ query }) => query.get('page[number]') ?? '1');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load change requests');
  expect(screen.queryByText(/No open change requests/)).not.toBeInTheDocument();
  const attempted = ['1', '2'].slice(0, failedPage);
  expect(pages()).toEqual(attempted);
  unavailable = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Update the network')).toBeVisible();
  expect(screen.getByText('Rotate the pool')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(pages()).toEqual([...attempted, '1', '2']);
});
