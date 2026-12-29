// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the title block every page shares, and the page wrapper that owns its colour.
// These two components replace per-page hand-written headers, which is how three button
// recipes and several header shapes came to coexist.

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Server } from 'lucide-react';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { RAMPS } from '@/lib/ramps';
import { Page, PageDialogContent } from './Page';
import { PageHeader } from './PageHeader';

function renderInPage(ui: React.ReactNode, ramp: Parameters<typeof Page>[0]['ramp'] = 'app') {
  return render(
    <MemoryRouter>
      <Page ramp={ramp}>{ui}</Page>
    </MemoryRouter>
  );
}

const action = <button type="button">New launcher</button>;

describe('Page', () => {
  it('sets the three ring properties of its ramp on its own element', () => {
    renderInPage(<p>content</p>, 'runners');
    const root = screen.getByText('content').parentElement as HTMLElement;
    expect(root.style.getPropertyValue('--sw-ring-c1')).toBe(RAMPS.runners.ring[0]);
    expect(root.style.getPropertyValue('--sw-ring-c2')).toBe(RAMPS.runners.ring[1]);
    expect(root.style.getPropertyValue('--sw-ring-c3')).toBe(RAMPS.runners.ring[2]);
  });

  it('defaults to the app ramp', () => {
    render(
      <MemoryRouter>
        <Page>
          <p>content</p>
        </Page>
      </MemoryRouter>
    );
    const root = screen.getByText('content').parentElement as HTMLElement;
    expect(root.style.getPropertyValue('--sw-ring-c1')).toBe(RAMPS.app.ring[0]);
  });

  it('hands its ramp to dialog content, which renders through a portal outside the page', () => {
    renderInPage(
      <Dialog open>
        <PageDialogContent>
          <DialogTitle>Add a launcher</DialogTitle>
          <DialogDescription>Register a launcher.</DialogDescription>
        </PageDialogContent>
      </Dialog>,
      'runners'
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.style.getPropertyValue('--sw-ring-c1')).toBe(RAMPS.runners.ring[0]);
    expect(dialog.style.getPropertyValue('--sw-ring-c3')).toBe(RAMPS.runners.ring[2]);
  });
});

describe('PageHeader', () => {
  it('renders the icon, a gradient title at one size, and the subtitle', () => {
    renderInPage(<PageHeader icon={Server} title="Inventories" subtitle="Manage Ansible inventories" />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Inventories' });
    expect(heading).toHaveClass('text-3xl', 'bg-clip-text', 'text-transparent');
    expect(heading.querySelector('svg')).not.toBeNull();
    expect(screen.getByText('Manage Ansible inventories')).toBeInTheDocument();
  });

  it('pairs the title gradient and the icon for light and dark from the page ramp', () => {
    renderInPage(<PageHeader icon={Server} title="Launchers" />, 'runners');
    const heading = screen.getByRole('heading', { level: 1 });
    for (const cls of RAMPS.runners.title.split(' ')) expect(heading).toHaveClass(cls);
    const icon = heading.querySelector('svg') as SVGElement;
    for (const cls of RAMPS.runners.icon.split(' ')) expect(icon).toHaveClass(cls);
  });

  it('shows a back control only when the page asks for one', () => {
    const { unmount } = renderInPage(<PageHeader icon={Server} title="Inventories" />);
    expect(screen.queryByRole('link', { name: /back to/i })).toBeNull();
    unmount();
    renderInPage(
      <PageHeader icon={Server} title="Launchers" backTo={{ to: '/app/demo/settings', label: 'Back to Settings' }} />
    );
    expect(screen.getByRole('link', { name: 'Back to Settings' })).toHaveAttribute('href', '/app/demo/settings');
  });

  it('gives a detail page, which passes no icon, a plain title', () => {
    renderInPage(<PageHeader title="prod-network" backTo={{ to: '/app/demo/workspaces', label: 'Back to workspaces' }} />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('prod-network');
    expect(heading.querySelector('svg')).toBeNull();
  });

  it('renders the stats row and secondary actions when given', () => {
    renderInPage(
      <PageHeader icon={Server} title="Launchers" stats={<span>3 total</span>} actions={<button type="button">Edit</button>} action={action} />
    );
    expect(screen.getByText('3 total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New launcher' })).toBeInTheDocument();
  });

  it('does not render the primary action while the list is known to be empty', () => {
    renderInPage(<PageHeader icon={Server} title="Launchers" action={action} listState="empty" />);
    expect(screen.queryByRole('button', { name: 'New launcher' })).toBeNull();
  });

  it('holds the action place with a skeleton while the first load is pending', () => {
    renderInPage(<PageHeader icon={Server} title="Launchers" action={action} listState="loading" />);
    expect(screen.queryByRole('button', { name: 'New launcher' })).toBeNull();
    expect(screen.getByTestId('page-header-action-skeleton')).toBeInTheDocument();
  });

  it('shows the action when the load failed, since emptiness is unknown', () => {
    renderInPage(<PageHeader icon={Server} title="Launchers" action={action} listState="error" />);
    expect(screen.getByRole('button', { name: 'New launcher' })).toBeInTheDocument();
  });

  it('renders no action, and no skeleton, for a user who may not create', () => {
    renderInPage(<PageHeader icon={Server} title="Launchers" listState="loading" />);
    expect(screen.queryByTestId('page-header-action-skeleton')).toBeNull();
  });

  it('puts the primary action first when a record page asks for it, as the detail labs draw it', () => {
    renderInPage(
      <PageHeader
        title="Patch"
        actionPlacement="start"
        actions={<button type="button">Edit</button>}
        action={<button type="button">Launch</button>}
      />,
    );
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Launch', 'Edit']);
  });

  it('keeps the primary action last by default', () => {
    renderInPage(<PageHeader title="List" actions={<button type="button">Import</button>} action={<button type="button">New</button>} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Import', 'New']);
  });

  it('lets the phone action group shrink and wrap with four actions', () => {
    renderInPage(
      <PageHeader
        title="Workspace"
        actions={
          <>
            <button type="button">Edit</button>
            <button type="button">Lock</button>
            <button type="button">Delete</button>
          </>
        }
        action={<button type="button">New run</button>}
      />,
    );
    const buttons = screen.getAllByRole('button');
    const group = buttons[0].parentElement!;
    expect(group).toHaveAttribute('data-page-header-actions');
    expect(group).toHaveClass('max-sm:min-w-0', 'max-sm:shrink', 'flex-wrap');
    expect(buttons.map(button => button.textContent)).toEqual(['Edit', 'Lock', 'Delete', 'New run']);
    expect(buttons.every(button => button.parentElement === group)).toBe(true);
  });

  it('stretches a first-placed primary action across the phone row, beside the other actions', () => {
    renderInPage(
      <PageHeader title="Patch" actionPlacement="start" actions={<button type="button">Edit</button>} action={<button type="button">Launch</button>} />,
    );
    const launch = screen.getByRole('button', { name: 'Launch' });
    const slot = launch.parentElement!;
    expect(slot).toHaveAttribute('data-page-header-primary');
    expect(slot.className).toContain('max-sm:flex-1');
    expect(slot.parentElement!.className).toContain('max-sm:w-full');
  });
});
