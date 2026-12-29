// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Ansible list functions answer one page, and these callers show the result as the whole set,
// so each must ask for the next page while there is one (FDC-05).

import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { pagedRoute, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import { useTargetCatalogue } from '@/lib/schedules/targets';
import { AgentPoolPullSecrets } from '@/components/settings/AgentPoolPullSecrets';
import InventoryDetail from './Ansible/InventoryDetail';
import JobTemplateDetail from './Ansible/JobTemplateDetail';
import Workflows from './Ansible/Workflows';
import ProjectDetail from './ProjectDetail';
import RunImages from './Settings/RunImages';

vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' }, organizations: [] }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function Catalogue() {
  useTargetCatalogue('acme');
  return null;
}

const ORG = '/organizations/acme';
const LISTS = ['credentials', 'inventories', 'playbooks', 'job-templates', 'workflows'];
const rows = (type: string) => Array.from({ length: 150 }, (_, i) => ({ id: `${type}-${i}`, type, attributes: { name: `${type} ${i}` } }));
const one = (type: string) => ({ body: { data: { id: 'id-1', type, attributes: { name: 'one' } } } });

afterEach(() => { vi.unstubAllGlobals(); });

it.each<[string, string, ReactNode, string[]]>([
  ['the inventory page', ':orgName/:inventoryId', <InventoryDetail />, ['credentials']],
  ['the job template page', ':orgName/:templateId', <JobTemplateDetail />, ['inventories']],
  ['the workflow list', ':orgName/:id', <Workflows />, ['workflows']],
  ['the project page', ':orgName/:projectName', <ProjectDetail />, LISTS],
  ['the run image form', ':orgName/:id', <RunImages />, ['credentials']],
  ['the pull secret form', ':orgName/:id', <AgentPoolPullSecrets orgName="acme" poolId="pool-1" />, ['credentials']],
  ['the schedule targets', ':orgName/:id', <Catalogue />, ['inventories', 'playbooks', 'job-templates', 'workflows']],
])('%s reads every page', { timeout: 15_000 }, async (_name, path, element, lists) => {
  const sent = stubJsonApiFetch({
    ...Object.fromEntries(LISTS.map((list) => [`GET ${ORG}/ansible/${list}`, pagedRoute(rows(list))])),
    'GET /ansible/inventories/id-1': one('ansible-inventories'),
    'GET /ansible/job-templates/id-1': one('ansible-job-templates'),
    [`GET ${ORG}/projects/id-1`]: one('projects'),
    'GET /ansible/inventories/id-1/hosts': pagedRoute([]),
    'GET /ansible/inventories/id-1/groups': pagedRoute([]),
    'GET /ansible/inventories/id-1/sources': pagedRoute([]),
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/acme/id-1']}>
        <Routes><Route path={path} element={element} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => {
    const second = sent().filter((r) => r.query.get('page[number]') === '2').map((r) => r.path);
    expect(second).toEqual(expect.arrayContaining(lists.map((list) => `${ORG}/ansible/${list}`)));
  }, { timeout: 10_000 });
});
