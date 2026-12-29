// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The page Microsoft returns to after an Azure DevOps authorization. It hands the code and the
// state to the server unchanged, and afterwards returns to the page the flow was started from,
// which it reads out of the signed state.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { vcsConnectionsApi, type VCSCompletion } from '@/api/client';
import { readAzureDevOpsInstallState } from '@/lib/vcs';
import AzureDevOpsCallback from './AzureDevOpsCallback';

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: {
    completeAzureDevOpsInstallation: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const STARTED_BY = '0b7c1a52-6f0e-4b0e-9a55-3d1f7a2c9e10';
const NONCE = 'c2a4f7de-1b1d-4a53-8f39-55c1c9a0b6e4';

/** A state shaped like the one mintAzureDevOpsInstallState issues; the signature is the server's to check. */
function issuedState(orgName: string, adoOrg: string, returnPath: string): string {
  const payload = [orgName, adoOrg, encodeURIComponent(returnPath), `${STARTED_BY}.${NONCE}`].join('|');
  const b64 = btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64}.1792108636.c2lnbmF0dXJl`;
}

function Where() {
  const location = useLocation();
  return (
    <>
      <div data-testid="where">{location.pathname + location.search}</div>
      <output aria-label="Connection result">{JSON.stringify(location.state)}</output>
    </>
  );
}

function renderAt(search: string) {
  return render(
    <MemoryRouter initialEntries={[`/vcs/azure-devops/callback${search}`]}>
      <Routes>
        <Route path="/vcs/azure-devops/callback" element={<AzureDevOpsCallback />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AzureDevOpsCallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([['completed', true], ['refused', false]])('returns to the welcome page when it started there and the connection is %s', async (_outcome, completed) => {
    const complete = vi.mocked(vcsConnectionsApi.completeAzureDevOpsInstallation);
    if (completed) complete.mockResolvedValue({ id: 'connection-1', type: 'vcs-connections', attributes: {} });
    else complete.mockRejectedValue(new Error('This Azure DevOps organization cannot be connected.'));
    renderAt(`?code=abc&state=${encodeURIComponent(issuedState('acme', 'acme-ado', '/dashboard'))}`);
    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/dashboard$/);
  });

  it('completes with the state unchanged and returns to where the flow started', async () => {
    const connection: VCSCompletion = {
      id: 'connection-1', type: 'vcs-connections',
      attributes: {
        provider: 'azure_devops', account_name: 'infra',
        'last-reattach': { at: '2026-12-27T12:00:00Z', counts: { workspaces: { attached: 1, 'not-attached': 2 } } },
      },
    };
    vi.mocked(vcsConnectionsApi.completeAzureDevOpsInstallation).mockResolvedValue(connection);
    const state = issuedState('acme', 'acme-ado', '/app/acme/settings/vcs-connections');

    renderAt(`?code=abc&state=${encodeURIComponent(state)}`);

    await waitFor(() => {
      expect(vcsConnectionsApi.completeAzureDevOpsInstallation).toHaveBeenCalledWith('abc', state);
    });
    expect(await screen.findByTestId('where')).toHaveTextContent('/app/acme/settings/vcs-connections');
    expect(screen.getByLabelText('Connection result')).toHaveTextContent(JSON.stringify({
      vcsCompletion: { organization: 'acme', connection },
    }));
    expect(toast.success).toHaveBeenCalled();
  });

  // A start asked of the API without a return path still ends on the organization's page.
  it('returns to the organization when the start named no page', async () => {
    vi.mocked(vcsConnectionsApi.completeAzureDevOpsInstallation).mockResolvedValue({} as never);
    const state = issuedState('acme', 'acme-ado', '');

    renderAt(`?code=abc&state=${encodeURIComponent(state)}`);

    expect((await screen.findByTestId('where')).textContent).toBe('/app/acme/settings/vcs-connections');
    expect(vcsConnectionsApi.completeAzureDevOpsInstallation).toHaveBeenCalledWith('abc', state);
    expect(toast.success).toHaveBeenCalled();
  });

  it('returns to the organization the flow started from after a refusal', async () => {
    vi.mocked(vcsConnectionsApi.completeAzureDevOpsInstallation).mockRejectedValue(new Error('Invalid or expired state parameter'));
    const state = issuedState('acme', 'acme-ado', '');

    renderAt(`?code=abc&state=${encodeURIComponent(state)}`);

    expect(await screen.findByTestId('where')).toHaveTextContent('/app/acme/settings/vcs-connections');
    expect(toast.error).toHaveBeenCalledWith('Invalid or expired state parameter');
  });

  it('completes nothing for a state that is not one the server issues', async () => {
    renderAt('?code=abc&state=not-a-state');

    expect(await screen.findByTestId('where')).toHaveTextContent('/');
    expect(vcsConnectionsApi.completeAzureDevOpsInstallation).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });
});

describe('readAzureDevOpsInstallState', () => {
  it('reads the organization and return path', () => {
    expect(readAzureDevOpsInstallState(issuedState('acme', 'acme-ado', '/app/acme/workspaces'))).toEqual({
      orgName: 'acme',
      returnPath: '/app/acme/workspaces',
    });
  });

  it('keeps no return path that leaves the app', () => {
    expect(readAzureDevOpsInstallState(issuedState('acme', 'x', '//evil.example/'))).toEqual({ orgName: 'acme', returnPath: null });
  });

  it('is null for anything that is not an issued state', () => {
    expect(readAzureDevOpsInstallState('')).toBeNull();
    expect(readAzureDevOpsInstallState('acme|x|%2F|n')).toBeNull();
  });
});
