// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stubJsonApiFetch, requestsTo } from '@/test/jsonapi-fetch';
import StateVersionDetail from './StateVersionDetail';

afterEach(() => { vi.unstubAllGlobals(); });

function version(number: number) {
  return {
    id: `sv-${number}`, type: 'state-versions',
    attributes: { 'state-version': number, 'created-at': '2026-12-01T00:00:00Z' },
    relationships: { workspace: { data: { id: 'ws-1', type: 'workspaces' } } },
  };
}

it('compares with the preceding stored version on a later page', async () => {
  const history = 'GET /workspaces/ws-1/state-versions';
  const sent = stubJsonApiFetch({
    'GET /state-versions/sv-3': { body: { data: version(3) } },
    'GET /state-versions/sv-3/download': { body: { serial: 3 } },
    'GET /state-versions/sv-1/download': { body: { serial: 1 } },
    [history]: (_body, query) => ({
      body: {
        data: query.get('page[number]') === '2' ? [version(1)] : [version(4), version(3)],
        meta: { pagination: { 'total-pages': 2, 'next-page': query.get('page[number]') === '2' ? null : 2 } },
      },
    }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/prod/state/sv-3']}>
        <Routes>
          <Route path="/app/:orgName/workspaces/:workspaceName/state/:stateVersionId" element={<StateVersionDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('heading', { name: 'Changes in this version' })).toBeVisible();
  expect(requestsTo(sent(), 'GET /state-versions/sv-1/download')).toHaveLength(1);
  expect(requestsTo(sent(), history)).toHaveLength(2);
});
