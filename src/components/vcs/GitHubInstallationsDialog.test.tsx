// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The picker of the GitHub accounts a person can connect. It opens on the page the connection was
// started from, out of the history state the App's callback page hands over.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vcsConnectionsApi } from '@/api/client';
import { GitHubInstallationsDialog } from './GitHubInstallationsDialog';

vi.mock('@/api/client', () => ({ vcsConnectionsApi: { authorizeGitHubInstallation: vi.fn() } }));

const two = [{ id: '11', name: 'acme', type: 'organization' }, { id: '12', name: 'octo', type: 'user' }];
const installUrl = 'https://github.example/apps/x/installations/new?state=install-state';

async function renderWith(installations: typeof two, unchecked = 0) {
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: '/dashboard', state: { githubInstallations: { organization: 'sw-org', state: 'install-state', installUrl, installations, unchecked } } }]}>
      <GitHubInstallationsDialog />
    </MemoryRouter>,
  );
  await screen.findByRole('dialog');
  return view;
}

describe('GitHubInstallationsDialog', () => {
  const assign = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('location', { ...window.location, assign });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('connects the chosen account through the authorize step', async () => {
    vi.mocked(vcsConnectionsApi.authorizeGitHubInstallation).mockResolvedValue('https://github.example/login/oauth/authorize');
    await renderWith(two);
    const connect = screen.getByRole('button', { name: 'Connect' });
    expect(connect).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: /octo/ }));
    await userEvent.click(connect);

    expect(vcsConnectionsApi.authorizeGitHubInstallation).toHaveBeenCalledWith('sw-org', '12', 'install-state');
    await waitFor(() => { expect(assign).toHaveBeenCalledWith('https://github.example/login/oauth/authorize'); });
  });

  it('chooses the only account, and offers installing on another', async () => {
    await renderWith(two.slice(0, 1));
    expect(screen.getByRole('button', { name: /acme/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Install on another account' }));
    expect(assign).toHaveBeenCalledWith(installUrl);
  });

  it.each([[0, null], [1, '1 installation could not be checked'], [3, '3 installations could not be checked']])(
    'counts the %i installations GitHub would not answer for', async (unchecked, said) => {
      await renderWith(two, unchecked);
      if (said) expect(screen.getByRole('dialog')).toHaveTextContent(said);
      else expect(screen.getByRole('dialog')).not.toHaveTextContent('could not be checked');
    });

  it('says what failed and stays when connecting is refused', async () => {
    vi.mocked(vcsConnectionsApi.authorizeGitHubInstallation).mockRejectedValue(new Error('This GitHub installation cannot be completed here.'));
    await renderWith(two.slice(0, 1));
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be completed here');
    expect(assign).not.toHaveBeenCalled();
  });

  it('clears the list from the history entry before leaving for GitHub', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    await renderWith(two);
    await userEvent.click(screen.getByRole('button', { name: 'Install on another account' }));
    expect(replaceState).toHaveBeenCalledWith(expect.objectContaining({ usr: null }), '');
    expect(replaceState.mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0] ?? 0);
    replaceState.mockRestore();
  });

  it('closes when the browser restores the page from its cache', async () => {
    await renderWith(two);
    act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false })); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  });

  it('closes for good', async () => {
    await renderWith(two);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  });
});
