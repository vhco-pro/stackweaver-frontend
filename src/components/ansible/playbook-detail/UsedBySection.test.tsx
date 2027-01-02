// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// What starts each template of the Used by list and when its next scheduled run starts (#1398, AC-11).

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AnsibleSchedule } from '@/api/ansible';
import { getAnsibleJobTemplateFromJsonApi } from '@/utils/ansible-jsonapi';
import { UsedBySection } from './UsedBySection';

describe('UsedBySection launch label', () => {
  it.each([
    ['both settings on', { 'launch-on-webhook': true, 'launch-on-inventory-change': true }, ['On push to main', 'On inventory change']],
    ['only inventory changes', { 'launch-on-webhook': false, 'launch-on-inventory-change': true }, ['On inventory change']],
    ['neither', { 'launch-on-webhook': false, 'launch-on-inventory-change': false }, ['Manual']],
    ['an API without the setting', { 'launch-on-webhook': false }, ['Manual']],
  ])('with %s', (_name, attributes, labels) => {
    const template = getAnsibleJobTemplateFromJsonApi({ id: 'tpl-1', type: 'ansible-job-templates', attributes: { name: 'nightly', ...attributes } });
    render(
      <MemoryRouter>
        <UsedBySection orgName="acme" templates={[template]} jobs={[]} schedules={[]} branch="main" canLaunch={false} launchingIds={[]} onLaunch={vi.fn()} />
      </MemoryRouter>,
    );
    for (const label of labels) expect(screen.getByTestId('used-by-tpl-1')).toHaveTextContent(label);
  });

  it('shows Disabled, not its trigger, for a disabled template', () => {
    const template = getAnsibleJobTemplateFromJsonApi({
      id: 'tpl-1', type: 'ansible-job-templates',
      attributes: { name: 'nightly', enabled: false, 'launch-on-inventory-change': true },
    });
    render(
      <MemoryRouter>
        <UsedBySection orgName="acme" templates={[template]} jobs={[]} schedules={[]} branch="main" canLaunch={false} launchingIds={[]} onLaunch={vi.fn()} />
      </MemoryRouter>,
    );
    const row = screen.getByTestId('used-by-tpl-1');
    expect(row).toHaveTextContent('Disabled');
    expect(row).not.toHaveTextContent('On inventory change');
  });

  it('shows the inventory trigger alongside a scheduled run', () => {
    const template = getAnsibleJobTemplateFromJsonApi({
      id: 'tpl-1', type: 'ansible-job-templates',
      attributes: { name: 'nightly', 'launch-on-inventory-change': true },
    });
    const schedule: AnsibleSchedule = {
      id: 'schedule-1', organization_id: 'acme', name: 'Every night', type: 'job_template',
      status: 'enabled', job_template_id: template.id, cron: '0 0 * * *', timezone: 'Europe/Brussels',
      next_run_at: '2099-01-01T00:00:00Z', run_count: 0,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };
    render(
      <MemoryRouter>
        <UsedBySection orgName="acme" templates={[template]} jobs={[]} schedules={[schedule]} branch="main" canLaunch={false} launchingIds={[]} onLaunch={vi.fn()} />
      </MemoryRouter>,
    );
    const row = screen.getByTestId('used-by-tpl-1');
    expect(row).toHaveTextContent('Europe/Brussels');
    expect(row).toHaveTextContent('On inventory change');
  });
});
