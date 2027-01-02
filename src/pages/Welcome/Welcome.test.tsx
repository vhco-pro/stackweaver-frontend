// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The welcome page in place of the dashboard, against an API that keeps state (src/test/welcomeApi.ts).

import { lazy, Suspense, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient, vcsConnectionsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import type { WelcomeVariant } from '@/api/welcome';
import WelcomeGate from '@/components/routes/WelcomeGate';
import { serveWelcome, type WelcomeServer } from '@/test/welcomeApi';
import '@/pages/Welcome';

const { logout, refreshOrganizations } = vi.hoisted(() => ({ logout: vi.fn(), refreshOrganizations: vi.fn(() => Promise.resolve()) }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'user-ada', email: 'ada@example.com', name: 'Ada Jansen', given_name: 'Ada' } }, logout }),
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ refreshOrganizations }) }));
vi.mock('@/pages/Dashboard', () => ({ default: () => null }));

const VARIANTS: WelcomeVariant[] = ['one-at-a-time', 'takes-shape', 'combined'];
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => { await userEvent.click(await button(name)); };

function Elsewhere() {
  const { pathname, search } = useLocation();
  return <><p>You are at {pathname}{search}</p><Link to="/dashboard">Dashboard link</Link></>;
}

/** Opens /dashboard, as a fresh visit does: nothing cached. */
function open({ basename = '', search = '', elsewhere = <Elsewhere />, dashboard = <h1>Dashboard</h1> }: { basename?: string; search?: string; elsewhere?: ReactNode; dashboard?: ReactNode } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter basename={basename} initialEntries={[`${basename}/dashboard${search}`]}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/dashboard" element={<WelcomeGate>{dashboard}</WelcomeGate>} />
            <Route path="*" element={elsewhere} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

type Tools = 'OpenTofu' | 'Ansible' | 'Both';

/** Answers the name and the tools as the presentation asks for them, until the organization exists. */
async function create(variant: WelcomeVariant, typed: string, tools: Tools) {
  if (variant === 'one-at-a-time') await press(/Create an organization/);
  await userEvent.type(await screen.findByLabelText('Organization name'), typed);
  if (variant !== 'combined') await press(/^Continue/);
  if (variant === 'one-at-a-time') {
    await press(new RegExp(`^${tools}`));
  } else {
    const off = { OpenTofu: /^Ansible/, Ansible: /^OpenTofu/, Both: undefined }[tools];
    if (off) await press(off);
    await press('Create organization');
  }
  await button('Connect GitHub');
}

/** From the Git step to the buttons that end the page. */
async function skipToEnd(variant: WelcomeVariant) {
  if (variant !== 'combined') await press(/^Skip for now/);
}

const created = (server: WelcomeServer) => server.writes.filter(({ route }) => route === 'POST /organizations').map(({ attributes }) => attributes.name);

beforeEach(() => { sessionStorage.clear(); logout.mockClear(); refreshOrganizations.mockClear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('who sees the welcome page', () => {
  it('shows the dashboard to a member', async () => {
    serveWelcome({ memberOf: ['acme'] });
    open();
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it.each([404, 500])('shows the dashboard when the API answers %i', async (status) => {
    serveWelcome({ failing: { 'GET /account/welcome': status } });
    open();
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('goes on at the step that was reached, on a device that knows nothing yet', async () => {
    serveWelcome({ variant: 'one-at-a-time', started: true, tools: ['ansible'], step: 'people', organization: 'acme', memberOf: ['acme'] });
    open();
    expect(await screen.findByRole('heading', { name: 'Who works with you?' })).toBeInTheDocument();
    expect(await button(/Create an inventory/)).toBeEnabled();
  });

  it('offers a second try when the page cannot start', async () => {
    const server = serveWelcome({ failing: { 'POST /account/welcome': 500 } });
    open();
    expect(await screen.findByText('The page could not be loaded.')).toBeInTheDocument();
    server.failing = {};
    await press('Try again');
    expect(await screen.findByLabelText('Organization name')).toBeInTheDocument();
  });
});

it('shows the dashboard when the person joined an organization since the page was read', async () => {
  const server = serveWelcome({ failing: { 'POST /account/welcome': 500 } });
  open();
  await screen.findByText('The page could not be loaded.');
  server.failing = {};
  server.memberOf.push('acme');
  await press('Try again');
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
});

describe.each(VARIANTS)('%s', (variant) => {
  it('does not come back when the person returns to the dashboard after finishing', async () => {
    serveWelcome({ variant, started: true, tools: ['opentofu'], step: 'people', organization: 'acme', memberOf: ['acme'] });
    open();
    await button('Create a workspace');
    // The answer of a next read never comes, so only what the page already knows counts.
    const get = vi.spyOn(apiClient, 'get');
    const before = get.getMockImplementation()!;
    get.mockImplementation((path: string, ...rest) => (path === '/account/welcome' ? new Promise(() => undefined) : before(path, ...rest)));
    await press('Create a workspace');
    await userEvent.click(await screen.findByRole('link', { name: 'Dashboard link' }));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('stays until the next page has loaded, without showing the dashboard on the way', async () => {
    serveWelcome({ variant, started: true, tools: ['opentofu'], step: 'people', organization: 'acme', memberOf: ['acme'] });
    let loaded = () => {};
    const Next = lazy(() => new Promise<{ default: typeof Elsewhere }>((resolve) => { loaded = () => { resolve({ default: Elsewhere }); }; }));
    const drawn = vi.fn();
    const Dashboard = () => { drawn(); return null; };
    open({ elsewhere: <Next />, dashboard: <Dashboard /> });
    await press('Create a workspace');
    await act(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
    expect(screen.getByRole('button', { name: 'Create a workspace' })).toBeInTheDocument();
    loaded();
    expect(await screen.findByText('You are at /app/acme/workspaces')).toBeInTheDocument();
    expect(drawn).not.toHaveBeenCalled();
  });

  it('lets an invited person create an organization instead, and go back', async () => {
    serveWelcome({ variant, invitations: [{ id: 'inv-1', organization: 'Harbor-Logistics' }] });
    open();
    await press('Create your own organization');
    if (variant !== 'one-at-a-time') {
      expect(await button('Back to your invitation')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Join your team' })).not.toBeInTheDocument();
    }
    expect(await screen.findByLabelText('Organization name')).toBeInTheDocument();
    await press(variant === 'one-at-a-time' ? 'Back' : 'Back to your invitation');
    expect(await button('Join Harbor-Logistics')).toBeInTheDocument();
  });

  it('blames the name only for a refusal of the name', async () => {
    const server = serveWelcome({ variant, failing: { 'PATCH /account/welcome': 409 } });
    open();
    if (variant === 'one-at-a-time') await press(/Create an organization/);
    await userEvent.type(await screen.findByLabelText('Organization name'), 'acme');
    if (variant !== 'combined') await press(/^Continue/);
    await press(variant === 'one-at-a-time' ? /^Both/ : 'Create organization');
    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 409');
    expect(screen.queryByText(/is not available/)).not.toBeInTheDocument();
    expect(created(server)).toEqual([]);
  });

  it.each<[Tools, string, string, string[]]>([
    ['OpenTofu', 'Create a workspace', '/app/Acme-Cloud/workspaces', ['opentofu']],
    ['Ansible', 'Create an inventory', '/app/Acme-Cloud/ansible/inventories', ['ansible']],
  ])('leads with %s and nothing connected to "%s"', async (tools, action, path, saved) => {
    const server = serveWelcome({ variant });
    open();
    await create(variant, 'Acme Cloud', tools);
    await skipToEnd(variant);
    // One tool, so one way on.
    expect(screen.queryByRole('button', { name: tools === 'OpenTofu' ? /inventory|playbook/ : /workspace/ })).not.toBeInTheDocument();
    await press(action);
    expect(await screen.findByText(`You are at ${path}`)).toBeInTheDocument();
    expect(created(server)).toEqual(['Acme-Cloud']);
    expect(server.tools).toEqual(saved);
    expect(server.step).toBe('done');
  });

  it.each([['Create a workspace', '/app/acme/workspaces'], ['Add a playbook', '/app/acme/ansible/playbooks']])(
    'leads with both and Git connected to "%s"', async (action, path) => {
      const server = serveWelcome({ variant });
      open();
      await create(variant, 'acme', 'Both');
      expect(server.tools).toEqual(['opentofu', 'ansible']);
      // Back from GitHub: the browser loads the page again, and nothing else is remembered.
      server.connections.push({ id: 'vcs-1', provider: 'github', account: 'ada-platform' });
      document.body.replaceChildren();
      sessionStorage.clear();
      open();
      expect(await screen.findByText('Connected: ada-platform')).toBeInTheDocument();
      if (variant !== 'combined') await press(/^Continue/);
      await press(action);
      expect(await screen.findByText(`You are at ${path}`)).toBeInTheDocument();
    });

  it('sends the name it shows, and goes back to it when somebody took it meanwhile', async () => {
    const server = serveWelcome({ variant });
    open();
    if (variant === 'one-at-a-time') await press(/Create an organization/);
    const field = await screen.findByLabelText('Organization name');
    await userEvent.type(field, 'Café Noord');
    const shown = (await screen.findByText('Cafe-Noord', { selector: 'p strong' })).textContent;
    // The check while typing still said it was free.
    await screen.findByText('Cafe-Noord is free');
    server.taken.push('cafe-noord');
    if (variant !== 'combined') await press(/^Continue/);
    await press(variant === 'one-at-a-time' ? /^Both/ : 'Create organization');
    expect(await screen.findByText('Cafe-Noord is not available. Try another name.')).toBeInTheDocument();
    expect(await screen.findByLabelText('Organization name')).toHaveValue('Café Noord');
    expect(created(server)).toEqual([shown]);
  });

  it('keeps the answers when the creation fails, and works at the next try', async () => {
    const server = serveWelcome({ variant, failing: { 'POST /organizations': 500 } });
    open();
    if (variant === 'one-at-a-time') await press(/Create an organization/);
    await userEvent.type(await screen.findByLabelText('Organization name'), 'acme');
    if (variant !== 'combined') await press(/^Continue/);
    const send = variant === 'one-at-a-time' ? /^Both/ : /^(Create organization|Try again)$/;
    await press(send);
    expect(await screen.findByRole('alert')).toHaveTextContent('The organization was not created. Nothing is lost, try again.');
    server.failing = {};
    await press(send);
    expect(await button('Connect GitHub')).toBeInTheDocument();
  });

  it('invites somebody, and says so in the page', async () => {
    const server = serveWelcome({ variant });
    open();
    await create(variant, 'acme', 'Both');
    await skipToEnd(variant);
    await userEvent.type(await screen.findByLabelText('Email'), 'grace@example.com{Enter}');
    expect(within(await screen.findByRole('list', { name: 'Invited' })).getByText('grace@example.com')).toBeInTheDocument();
    expect(screen.getByText(/The person must sign in with this address and accept/)).toBeInTheDocument();
    expect(server.invited).toEqual(['grace@example.com']);
  });

  it('lets a person go on when the end cannot be saved', async () => {
    const server = serveWelcome({ variant });
    open();
    await create(variant, 'acme', 'OpenTofu');
    await skipToEnd(variant);
    await button('Create a workspace');
    server.failing = { 'PATCH /account/welcome': 500 };
    await press('Create a workspace');
    expect(await screen.findByText('You are at /app/acme/workspaces')).toBeInTheDocument();
  });

  it('offers Settings and Sign out on every screen, and a way to join until the organization exists', async () => {
    serveWelcome({ variant });
    open();
    const header = async () => {
      expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
      await press('Sign out');
      expect(logout).toHaveBeenCalled();
      logout.mockClear();
    };
    await button(/Join your team/);
    await header();
    await press(/Join your team/);
    expect(await screen.findByRole('heading', { name: 'Almost there, Ada' })).toBeInTheDocument();
    await header();
    await press('Back');
    if (variant === 'one-at-a-time') await press(/Create an organization/);
    await userEvent.type(await screen.findByLabelText('Organization name'), 'acme');
    await header();
    if (variant !== 'combined') {
      await press(/^Continue/);
      await button(variant === 'one-at-a-time' ? /^Both/ : 'Create organization');
      await header();
    }
    await press(variant === 'one-at-a-time' ? /^Both/ : 'Create organization');
    await button('Connect GitHub');
    await header();
    if (variant !== 'combined') {
      await press(/^Skip for now/);
      await screen.findByLabelText('Email');
      await header();
    }
    expect(screen.queryByRole('button', { name: /Join your team/ })).not.toBeInTheDocument();
  });

  it('works from the first question to the last with the keyboard alone', async () => {
    const server = serveWelcome({ variant });
    const user = userEvent.setup();
    /** Moves the focus with Tab until it is on the control, as a person does. */
    const tabTo = async (name: RegExp) => {
      for (let presses = 0; presses < 30; presses++) {
        const focused = document.activeElement as HTMLElement;
        if (focused.tagName === 'BUTTON' && name.test(focused.getAttribute('aria-label') ?? focused.textContent)) return;
        await user.tab();
      }
      throw new Error(`Tab does not reach ${String(name)}`);
    };
    open();
    if (variant === 'one-at-a-time') { await button(/Create an organization/); await tabTo(/Create an organization/); await user.keyboard('{Enter}'); }
    // The field has the focus already, so typing starts the page.
    await waitFor(() => { expect(screen.getByLabelText('Organization name')).toHaveFocus(); });
    await user.keyboard('acme{Enter}');
    if (variant === 'one-at-a-time') { await button(/^Both/); await tabTo(/^Both/); await user.keyboard('{Enter}'); }
    if (variant === 'takes-shape') { await button('Create organization'); await tabTo(/^Create organization/); await user.keyboard('{Enter}'); }
    await button('Connect GitHub');
    if (variant !== 'combined') { await tabTo(/^Skip for now/); await user.keyboard('{Enter}'); await screen.findByLabelText('Email'); }
    await tabTo(/^Create a workspace/);
    await user.keyboard('{Enter}');
    expect(await screen.findByText('You are at /app/acme/workspaces')).toBeInTheDocument();
    expect(server.step).toBe('done');
  });
});

describe('connecting Git', () => {
  it('shows why GitHub cannot be connected, and lets the person go on', async () => {
    const server = serveWelcome({ variant: 'takes-shape', started: true, tools: ['opentofu'], step: 'git', organization: 'acme', memberOf: ['acme'] });
    server.failing = { 'GET /organizations/acme/vcs-connections/github/install': 500 };
    open();
    await press('Connect GitHub');
    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 500');
    expect(await button('Connect GitHub')).toBeEnabled();
    await press('Skip for now');
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(server.writes.at(-1)).toEqual({ route: 'PATCH /account/welcome', attributes: { step: 'people' }, organization: 'acme' });
  });

  it.each(VARIANTS)('%s offers both ways on when the organization was created elsewhere, without choosing tools', async (variant) => {
    serveWelcome({ variant, started: true, tools: [], step: 'people', organization: 'acme', memberOf: ['acme'] });
    open();
    expect(await button('Create a workspace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add a playbook|Create an inventory/ })).toBeInTheDocument();
  });

  it('comes back from GitHub to the address the app is served under', async () => {
    serveWelcome({ started: true, tools: ['opentofu'], step: 'git', organization: 'acme', memberOf: ['acme'] });
    const start = vi.spyOn(vcsConnectionsApi, 'initiateInstallationWithRedirect').mockRejectedValue(new Error('stop here'));
    open({ basename: '/platform' });
    await press('Connect GitHub');
    await screen.findByText('stop here');
    expect(start).toHaveBeenCalledWith('acme', `${window.location.origin}/platform/dashboard`, '/dashboard');
  });

  it('hands an installation that GitHub returns to this address on, so it gets connected', async () => {
    const search = '?installation_id=4242&setup_action=install&state=abc.def';
    const server = serveWelcome({ started: true, tools: ['opentofu'], step: 'git', organization: 'acme', memberOf: ['acme'] });
    open({ search });
    expect(await screen.findByText(`You are at /vcs/github/installed${search}`)).toBeInTheDocument();
    expect(server.writes).toEqual([]);
  });

  it('asks for the Azure DevOps organization in the product\'s own dialog', async () => {
    serveWelcome({ started: true, tools: ['opentofu'], step: 'git', organization: 'acme', memberOf: ['acme'] });
    open();
    await press('Connect Azure DevOps');
    expect(await screen.findByRole('dialog', { name: 'Connect Azure DevOps' })).toBeInTheDocument();
  });

  it('can load the connections again', async () => {
    const server = serveWelcome({ started: true, tools: ['opentofu'], step: 'git', organization: 'acme', memberOf: ['acme'], failing: { 'GET /organizations/acme/vcs-connections': 500 } });
    open();
    expect(await screen.findByText('Your Git connections could not be loaded.')).toBeInTheDocument();
    server.failing = {};
    await press('Try again');
    expect(await button('Connect GitHub')).toBeInTheDocument();
  });
});

describe('joining an organization', () => {
  it.each(VARIANTS)('looks the same with %s, and Join opens the dashboard', async (variant) => {
    const server = serveWelcome({ variant, invitations: [{ id: 'inv-1', organization: 'Harbor-Logistics' }] });
    open();
    expect(await screen.findByRole('heading', { name: 'You are invited, Ada' })).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((element) => element.getAttribute('aria-label') ?? element.textContent)).toEqual([
      'Sign out', 'Decline the invitation to Harbor-Logistics', 'Join Harbor-Logistics', 'Create your own organization',
    ]);
    await press('Join Harbor-Logistics');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(refreshOrganizations).toHaveBeenCalled();
    // The page never tried to start, so this person is in no comparison.
    expect(server.writes.map(({ route }) => route)).toEqual(['POST /account/organization-invitations/inv-1/actions/accept']);
  });

  it('takes away an invitation that was withdrawn, and says so', async () => {
    const error = vi.spyOn(toast, 'error');
    const server = serveWelcome({
      invitations: [{ id: 'inv-1', organization: 'Harbor-Logistics' }, { id: 'inv-2', organization: 'Globex' }],
      failing: { 'POST /account/organization-invitations/inv-1/actions/accept': 404 },
    });
    open();
    await button('Join Harbor-Logistics');
    server.invitations.shift();
    await press('Join Harbor-Logistics');
    await waitFor(() => { expect(screen.queryByText('Harbor-Logistics')).not.toBeInTheDocument(); });
    expect(await button('Join Globex')).toBeInTheDocument();
    expect(screen.queryByText(/still there/)).not.toBeInTheDocument();
    expect(error).toHaveBeenCalledWith('This invitation is no longer available.');
  });

  it('takes away a withdrawn invitation also when the list cannot be read again', async () => {
    const failing: Record<string, number> = { 'POST /account/organization-invitations/inv-1/actions/accept': 404 };
    serveWelcome({
      invitations: [{ id: 'inv-1', organization: 'Harbor-Logistics' }, { id: 'inv-2', organization: 'Globex' }],
      failing,
    });
    open();
    await button('Join Harbor-Logistics');
    failing['GET /account/organization-invitations'] = 500;
    await press('Join Harbor-Logistics');
    await waitFor(() => { expect(screen.queryByText('Harbor-Logistics')).not.toBeInTheDocument(); });
    expect(await button('Join Globex')).toBeInTheDocument();
  });

  it('starts the page after the last invitation is declined', async () => {
    serveWelcome({ invitations: [{ id: 'inv-1', organization: 'Harbor-Logistics' }] });
    open();
    await press('Decline the invitation to Harbor-Logistics');
    expect(await screen.findByLabelText('Organization name')).toBeInTheDocument();
  });

  it('tells a person who may not create an organization whom to ask', async () => {
    const server = serveWelcome({ mayCreate: false });
    open();
    expect(await screen.findByRole('heading', { name: 'Almost there, Ada' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create|back/i })).not.toBeInTheDocument();
    server.invitations.push({ id: 'inv-1', organization: 'Harbor-Logistics' });
    await press('Check for an invitation');
    expect(await button('Join Harbor-Logistics')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create/i })).not.toBeInTheDocument();
    expect(server.started).toBe(false);
  });

  it.each(VARIANTS)('warns with %s when the invitations cannot be read', async (variant) => {
    const server = serveWelcome({ variant, failing: { 'GET /account/organization-invitations': 500 } });
    open();
    expect(await screen.findByText('We could not check whether an invitation is waiting for you.')).toBeInTheDocument();
    server.failing = {};
    server.invitations.push({ id: 'inv-1', organization: 'Harbor-Logistics' });
    await press('Check again');
    expect(await button('Join Harbor-Logistics')).toBeInTheDocument();
  });
});
