// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AnsibleJobEvent } from '@/api/ansible';
import { RunView } from './RunView';

function events(jobId: string, hosts: string[], taskCount: number): AnsibleJobEvent[] {
  return Array.from({ length: taskCount }, (_, index) => ({
    id: `${jobId}-${index}`,
    job_id: jobId,
    counter: index + 1,
    event_type: 'runner_on_ok',
    created_at: '2026-08-15T09:41:12.000Z',
    event_data: {
      _event: 'v2_runner_on_ok',
      task: { id: `task-${index}`, name: `Ping ${index}` },
      hosts: Object.fromEntries(hosts.map((host) => [host, { ping: 'pong' }])),
    },
  }));
}

const job = { jobId: 'job-1', jobStatus: 'successful', isLoading: false, isError: false, onRetry: vi.fn() };

it('expands only the selected stream event when slices share a counter', async () => {
  // The DOM emulator does not lay out the virtualized scroll container.
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(320);
  try {
    render(
      <RunView
        {...job}
        events={events(job.jobId, ['web01'], 1)}
        thisSliceNumber={1}
        siblingSlices={[{ sliceNumber: 2, jobId: 'job-2', events: events('job-2', ['web02'], 1) }]}
      />,
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Stream' }));
    const first = screen.getByRole('button', { name: /web01.*Toggle raw event/ });
    const second = screen.getByRole('button', { name: /web02.*Toggle raw event/ });

    await userEvent.click(first);

    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
  } finally {
    height.mockRestore();
  }
});

it('shows a Galaxy error as text when switching from Stream to Raw', async () => {
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(320);
  try {
    const [event] = events(job.jobId, ['web01'], 1);
    const stderr = 'ERROR! could not resolve';
    render(<RunView {...job} events={[{ ...event, event_type: 'galaxy_install_failed', event_data: {}, stderr: stderr + '\n' }]} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Stream' }));
    expect(screen.getByText(stderr)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Raw' }));

    expect(screen.getByText(stderr)).toBeVisible();
  } finally {
    height.mockRestore();
  }
});

it('reserves one Raw line box per line of a multiline Galaxy event', async () => {
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-index') ? 26 : 320;
  });
  try {
    const output = events(job.jobId, ['web01'], 80).map((event, index) => ({
      ...event, event_type: 'galaxy_install_complete', event_data: {},
      stdout: index === 60 ? 'one\ntwo\nthree\n' : `output ${index}\n`,
    }));
    render(<RunView {...job} events={output} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Stream' }));
    await userEvent.click(screen.getByRole('button', { name: 'Raw' }));
    const first = screen.getByText('output 0').parentElement!;
    expect(screen.queryByText('one two three')).not.toBeInTheDocument();
    const scroll = first.parentElement!.parentElement!;
    scroll.scrollTop = 60 * 22;
    fireEvent.scroll(scroll);

    const multi = screen.getByText('one two three').parentElement!;
    const next = screen.getByText('output 61').parentElement!;
    expect(multi).toHaveStyle({ height: '66px' });
    expect(parseFloat(next.style.transform.slice(11)) - parseFloat(multi.style.transform.slice(11))).toBe(66);
  } finally {
    height.mockRestore();
  }
});

describe('run viewer count labels', () => {
  it.each([
    { hosts: ['web01'], taskCount: 1, taskLabel: '1 task', hostLabel: '1 host' },
    { hosts: ['web01', 'web02'], taskCount: 2, taskLabel: '2 tasks', hostLabel: '2 hosts' },
    { hosts: ['web01', 'web02'], taskCount: 1, taskLabel: '1 task', hostLabel: '2 hosts' },
  ])('shows $taskLabel across $hostLabel', async ({ hosts, taskCount, taskLabel, hostLabel }) => {
    render(<RunView {...job} events={events(job.jobId, hosts, taskCount)} />);

    expect.soft(screen.getByText(/^\d+ tasks?$/)).toHaveTextContent(new RegExp(`^${taskLabel}$`));
    const hostCount = screen.getByText(/^hosts?$/).parentElement;
    expect.soft(hostCount?.textContent).toBe(hostLabel.replace(' ', ''));
    expect.soft(screen.getByRole('table')).toHaveAccessibleName(`Results of ${taskLabel} across ${hostLabel}`);

    await userEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(screen.getByRole('button', { name: /^Ping 0,/ })).toHaveAccessibleName(
      `Ping 0, 0.0s, ${hostLabel}. Open details.`,
    );
  });

  it('uses filtered host and line counts in the matrix and stream', async () => {
    render(<RunView {...job} events={events(job.jobId, ['web01', 'web02'], 2)} />);
    const search = screen.getByRole('textbox', { name: /Search hosts/ });
    await userEvent.type(search, 'web01');

    expect(await screen.findByRole('status')).toHaveTextContent(/^2 results on 1 host$/);
    expect(screen.getByText('hosts').parentElement).toHaveTextContent(/^2hosts$/);
    expect(screen.getByRole('table')).toHaveAccessibleName('Results of 2 tasks across 1 host');

    await userEvent.click(screen.getByRole('tab', { name: 'Stream' }));
    expect(screen.getByText('2 lines · click one for its raw event')).toBeVisible();
    await userEvent.clear(search);
    await userEvent.type(search, 'Ping 0');
    expect(screen.getByText(/^\d+ lines? · click one for its raw event$/)).toHaveTextContent(
      /^1 line · click one for its raw event$/,
    );
  });

  it('uses the host count of each slice in its title', () => {
    render(
      <RunView
        {...job}
        events={events(job.jobId, ['web01'], 1)}
        thisSliceNumber={1}
        siblingSlices={[{ sliceNumber: 2, jobId: 'job-2', events: events('job-2', ['web02', 'web03'], 1) }]}
      />,
    );
    expect(screen.getByTitle(/^Slice 1:/)).toHaveAttribute('title', expect.stringMatching(/^Slice 1: 1 host,/));
    expect(screen.getByTitle(/^Slice 2: 2 hosts,/)).toBeVisible();
  });
});
