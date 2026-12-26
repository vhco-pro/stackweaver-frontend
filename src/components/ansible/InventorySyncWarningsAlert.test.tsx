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
      ],
    },
  });
  render(<InventorySyncWarningsAlert warnings={job.inventory_sync_warnings ?? []} />);
  const [file, source] = screen.getAllByRole('listitem');
  expect(file).toHaveTextContent(
    /^The inventory's repository file was not refreshed before this job: the sync failed\. The job ran on the hosts the inventory held\.$/);
  expect(source).toHaveTextContent(/The sync of source aws-prod failed/);
});
