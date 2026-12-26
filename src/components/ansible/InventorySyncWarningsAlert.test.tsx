// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The notice for the inventory's own repository file, beside one for an inventory source. The file's
// line says which hosts the job used without claiming an earlier success, because there may be none.

import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { getAnsibleJobFromJsonApi } from '@/utils/ansible-jsonapi';
import { InventorySyncWarningsAlert } from './InventorySyncWarningsAlert';

it('words the warning of the inventory file apart from the one of a source', () => {
  const job = getAnsibleJobFromJsonApi({
    id: 'job-1',
    type: 'ansible-jobs',
    attributes: {
      'inventory-sync-warnings': [
        { kind: 'inventory_file', 'source-id': '', 'source-name': 'inventory file', 'failed-at': '2026-12-26T09:59:00Z', error: 'the sync failed', 'last-successful-sync-at': null },
        { kind: '', 'source-id': 'src-1', 'source-name': 'aws-prod', 'failed-at': '2026-12-26T09:59:00Z', error: 'the sync was canceled', 'last-successful-sync-at': null },
        { kind: '', 'source-id': 'src-2', 'source-name': 'fleet', 'failed-at': '2026-12-26T09:59:00Z', error: 'its enabled variable or value changed after its last sync', 'last-successful-sync-at': '2026-12-26T09:00:00Z' },
      ],
    },
  });
  render(<InventorySyncWarningsAlert warnings={job.inventory_sync_warnings ?? []} />);
  const [file, source, changed] = screen.getAllByRole('listitem');
  expect(file).toHaveTextContent(
    /^The inventory's repository file was not refreshed before this job: the sync failed\. The job ran on the hosts the inventory held\.$/);
  expect(source).toHaveTextContent(/^Source aws-prod did not refresh this job's inventory at .+: the sync was canceled\. The source has never/);
  // No sync failed here: the rule changed after the last one.
  expect(changed).toHaveTextContent(/^Source fleet did not refresh this job's inventory at .+: its enabled variable or value changed after its last sync\. The job used/);
});

const warnings = getAnsibleJobFromJsonApi({
  id: 'job-2',
  type: 'ansible-jobs',
  attributes: {
    'inventory-sync-warnings': [
      { kind: 'inventory_file', 'source-id': '', 'source-name': 'inventory file', 'failed-at': '2026-12-26T09:59:00Z', error: 'the sync failed', 'last-successful-sync-at': null },
      { kind: 'constructed_rebuild', 'source-id': '', 'source-name': 'constructed inventory', 'failed-at': '2026-12-26T09:59:00Z', error: 'the sync was canceled', 'last-successful-sync-at': '2026-12-25T08:00:00Z' },
      { kind: '', 'source-id': 'src-1', 'source-name': 'aws-prod', 'failed-at': '2026-12-26T09:59:00Z', error: 'the sync could not be requested', 'last-successful-sync-at': '2026-12-25T08:00:00Z' },
    ],
  },
}).inventory_sync_warnings ?? [];

it('says that a job ran on the hosts a constructed inventory held', () => {
  render(<InventorySyncWarningsAlert warnings={warnings} />);
  expect(screen.getByRole('alert', { name: 'This job ran on inventory that was not refreshed' })).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')[1]).toHaveTextContent(
    /^The constructed inventory was not rebuilt before this job: the sync was canceled\. The job ran on the hosts it held\.$/);
});

it('claims no hosts for a job that its inventory stopped', () => {
  render(<InventorySyncWarningsAlert warnings={warnings} didNotRun />);
  expect(screen.getByRole('alert', { name: 'This job did not run. Its inventory requires a successful refresh:' })).toBeInTheDocument();
  const items = screen.getAllByRole('listitem');
  expect(items[0]).toHaveTextContent(/^The inventory's repository file was not refreshed: the sync failed\.$/);
  expect(items[1]).toHaveTextContent(/^The constructed inventory was not rebuilt: the sync was canceled\.$/);
  expect(items[2]).toHaveTextContent(/^The source aws-prod was not refreshed: the sync could not be requested\.$/);
  expect(screen.getByRole('alert')).not.toHaveTextContent(/ran on|used the hosts|without hosts/);
});
