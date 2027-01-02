// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import { ManualVcsRepository } from './ManualVcsRepository';
import { VCSProjectSelect } from './VCSProjectSelect';

afterEach(() => { vi.unstubAllGlobals(); });

function renderPicker(picker: ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {picker}
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

// Provider responses advertise the next page without reporting totals.
function providerPages<T>(items: T[], defaultSize: number) {
  return (_body: unknown, query: URLSearchParams) => {
    const page = Number(query.get('page[number]') ?? 1);
    const size = Number(query.get('page[size]') ?? defaultSize);
    const data = items.slice((page - 1) * size, page * size);
    return { body: { data, meta: { pagination: {
      'current-page': page,
      'page-size': size,
      'prev-page': page > 1 ? page - 1 : null,
      'next-page': data.length === size ? page + 1 : null,
      'total-count': null,
      'total-pages': null,
    } } } };
  };
}

it('selects Azure DevOps project 101 as a repository filter', async () => {
  const projects = Array.from({ length: 101 }, (_, index) => ({
    type: 'vcs-projects', id: `project-${index + 1}`, attributes: { name: `Project ${index + 1}` },
  }));
  stubJsonApiFetch({ 'GET /vcs-connections/ado-1/projects': providerPages(projects, 100) });
  const chooseProject = vi.fn();
  const user = renderPicker(
    <VCSProjectSelect connectionId="ado-1" provider="azure_devops" value="" onChange={chooseProject} />,
  );

  await user.click(await screen.findByRole('combobox', { name: 'Project' }));
  expect(screen.getByRole('option', { name: 'All projects' })).toBeVisible();
  await user.click(await screen.findByRole('option', { name: 'Project 101' }));
  expect(chooseProject).toHaveBeenCalledWith('Project 101');
});

it.each([31, 101])('suggests branch %i after clicking List branches', async count => {
  const branches = Array.from({ length: count }, (_, index) => ({
    type: 'vcs-branches', id: `branch-${String(index + 1).padStart(2, '0')}`, attributes: {},
  }));
  const route = 'GET /vcs-connections/git-1/branches';
  const sent = stubJsonApiFetch({ [route]: providerPages(branches, 30) });
  const user = renderPicker(
    <ManualVcsRepository
      connection={{
        id: 'git-1', provider: 'git', organization_id: 'org-1', account_name: 'Git', account_type: 'server',
        created_at: '', updated_at: '', url: 'https://git.example.test', capabilities: ['branch-listing'],
      }}
      repository="team/repo.git" onRepositoryChange={vi.fn()} branch="" onBranchChange={vi.fn()}
    />,
  );
  expect(sent()).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'List branches' }));

  const datalist = document.getElementById(screen.getByPlaceholderText('main').getAttribute('list') ?? '');
  await waitFor(() => { expect(datalist?.querySelector(`option[value="branch-${count}"]`)).toBeInTheDocument(); });
  expect(requestsTo(sent(), route).every(({ query }) => query.get('repository') === 'team/repo.git')).toBe(true);
});
