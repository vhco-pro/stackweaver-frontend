// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A pool's identity bindings in its expanded row (#933, D8, D15): a binding another manager
// declares cannot be edited here, and a new one is created with its service account mode.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { identityBindingsApi, type IdentityBinding } from '@/api/runPlacement';
import { toast } from '@/lib/toast';
import { AgentPoolIdentityBindings } from './AgentPoolIdentityBindings';

vi.mock('@/api/runPlacement', async importOriginal => ({
  ...(await importOriginal<typeof import('@/api/runPlacement')>()),
  identityBindingsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function binding(over: Partial<IdentityBinding>): IdentityBinding {
  return {
    id: 'ib-1', agent_pool_id: 'pool-1', name: 'deploy', mechanism: 'aws-irsa', service_account: 'sw-deploy',
    annotations: {}, azure_subscription_id: '', per_job_sa: false, reference: false, declared_externally: false, external_manager: '',
    object_present: null, reported_at: null, created_at: '', hosted: false, deployment_managed: false, ...over,
  };
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

/** What the pool's list answers; without capabilities, as an API without the subscription does. */
function listed(bindings: IdentityBinding[], capabilities: string[] = []) {
  vi.mocked(identityBindingsApi.list).mockResolvedValue({ bindings, capabilities });
}

function renderRow() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AgentPoolIdentityBindings poolId="pool-1" /></QueryClientProvider>);
}

describe('AgentPoolIdentityBindings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listed([
      binding({}),
      binding({ id: 'ib-2', name: 'gitops', declared_externally: true, external_manager: 'argocd' }),
    ]);
    vi.mocked(identityBindingsApi.create).mockResolvedValue(binding({ id: 'ib-3' }));
  });

  it('keeps a binding another manager declares read-only', async () => {
    renderRow();
    const list = await screen.findByRole('list', { name: 'Identity bindings' });
    const [own, managed] = within(list).getAllByRole('listitem');
    expect(within(own).getByRole('button', { name: 'Edit identity binding deploy' })).toBeInTheDocument();
    expect(within(managed).getByText('Managed by argocd')).toBeInTheDocument();
    expect(within(managed).queryByRole('button', { name: /Edit identity binding/ })).not.toBeInTheDocument();
  });

  it('creates a per-job binding with its annotations', async () => {
    const user = userEvent.setup();
    renderRow();
    await screen.findByRole('list', { name: 'Identity bindings' });
    await user.click(screen.getByRole('button', { name: /New binding/ }));
    await user.type(screen.getByLabelText('Name'), 'deploy-prod');
    await user.type(screen.getByLabelText('Service account name'), 'sw-deploy');
    // Pasted, not typed: the test is about the binding it creates, and typing 55 characters one
    // re-render at a time pushed it past the timeout on a loaded host.
    await user.click(screen.getByLabelText('Annotations'));
    await user.paste('eks.amazonaws.com/role-arn=arn:aws:iam::1:role/deploy');
    await user.click(screen.getByRole('combobox', { name: 'Service account mode' }));
    await user.click(await screen.findByRole('option', { name: 'Create one per job' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(identityBindingsApi.create).toHaveBeenCalledWith('pool-1', {
        name: 'deploy-prod', mechanism: 'aws-irsa', service_account: 'sw-deploy',
        annotations: { 'eks.amazonaws.com/role-arn': 'arn:aws:iam::1:role/deploy' }, per_job_sa: true, reference: false,
      });
    });
  });

  it('refuses a name or an annotation line the API would refuse or drop', async () => {
    const user = userEvent.setup();
    renderRow();
    await screen.findByRole('list', { name: 'Identity bindings' });
    await user.click(screen.getByRole('button', { name: /New binding/ }));
    await user.type(screen.getByLabelText('Name'), 'Bad Name!!');
    await user.type(screen.getByLabelText('Service account name'), 'sw-deploy');
    await user.click(screen.getByLabelText('Annotations'));
    await user.paste('eks.amazonaws.com/role-arn=arn:aws:iam::1:role/deploy\nrole arn');
    expect(screen.getByTestId('binding-name-error')).toBeInTheDocument();
    expect(screen.getByTestId('binding-annotations-error')).toHaveTextContent('line 2');
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'deploy-prod');
    expect(screen.queryByTestId('binding-name-error')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    expect(identityBindingsApi.create).not.toHaveBeenCalled();
  });

  describe('the subscription of an Azure binding (#1600)', () => {
    const CAPABLE = ['azure-subscription-id'];
    const SUBSCRIPTION = 'aaaaaaaa-0000-4000-8000-000000000001';
    const REFUSAL = 'azure-subscription-id must be a subscription ID (a UUID)';
    const azure = (over: Partial<IdentityBinding>) => binding({
      name: 'azure', mechanism: 'azure-workload-identity', annotations: { 'azure.workload.identity/client-id': 'c' }, ...over,
    });
    async function pickMechanism(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.click(screen.getByRole('combobox', { name: 'Mechanism' }));
      await user.click(await screen.findByRole('option', { name }));
    }

    it('is asked for the Azure mechanism alone, also for the first binding of a pool', async () => {
      listed([], CAPABLE);
      const user = userEvent.setup();
      renderRow();
      await screen.findByText(/No identity bindings/);
      await user.click(screen.getByRole('button', { name: /New binding/ }));
      expect(screen.queryByLabelText('Subscription ID')).not.toBeInTheDocument();
      await pickMechanism(user, 'Azure Workload Identity');
      await user.type(screen.getByLabelText('Name'), 'azure');
      await user.type(screen.getByLabelText('Service account name'), 'sw-azure');
      await user.click(screen.getByLabelText('Subscription ID'));
      await user.paste(` ${SUBSCRIPTION} `);
      expect(screen.getByText(/have no Azure credential of their own/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Create' }));
      await waitFor(() => {
        expect(identityBindingsApi.create).toHaveBeenCalledWith('pool-1', {
          name: 'azure', mechanism: 'azure-workload-identity', service_account: 'sw-azure', annotations: {},
          per_job_sa: false, reference: false, azure_subscription_id: SUBSCRIPTION,
        });
      });
    });

    it('is cleared when the binding leaves the Azure mechanism', async () => {
      listed([azure({ azure_subscription_id: SUBSCRIPTION })], CAPABLE);
      vi.mocked(identityBindingsApi.update).mockResolvedValue(azure({}));
      const user = userEvent.setup();
      renderRow();
      await user.click(await screen.findByRole('button', { name: 'Edit identity binding azure' }));
      expect(screen.getByLabelText('Subscription ID')).toHaveValue(SUBSCRIPTION);
      await pickMechanism(user, 'AWS IRSA');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(identityBindingsApi.update).toHaveBeenCalledWith('ib-1', expect.objectContaining({ mechanism: 'aws-irsa', azure_subscription_id: '' }));
      });
    });

    it('is edited alone on a binding another manager declares', async () => {
      listed([
        azure({ id: 'ib-2', name: 'gitops', declared_externally: true, external_manager: 'argocd', azure_subscription_id: SUBSCRIPTION }),
        binding({ id: 'ib-4', name: 'irsa', declared_externally: true, external_manager: 'argocd' }),
      ], CAPABLE);
      vi.mocked(identityBindingsApi.update).mockRejectedValueOnce(Object.assign(new Error(REFUSAL), { status: 422, pointer: '/data/attributes/azure-subscription-id' }));
      vi.mocked(identityBindingsApi.update).mockResolvedValue(azure({ id: 'ib-2' }));
      const user = userEvent.setup();
      renderRow();
      await user.click(await screen.findByRole('button', { name: 'Edit subscription of identity binding gitops' }));
      expect(screen.queryByRole('button', { name: 'Edit subscription of identity binding irsa' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Service account name')).not.toBeInTheDocument();
      const field = screen.getByLabelText('Subscription ID');
      expect(field).toHaveValue(SUBSCRIPTION);

      await user.clear(field);
      await user.type(field, 'production');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(REFUSAL);
      expect(field).toHaveValue('production');
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAccessibleDescription(expect.stringContaining(REFUSAL));
      expect(field).toHaveAccessibleDescription(expect.stringContaining('Azure modules need a subscription'));
      expect(toast.error).not.toHaveBeenCalled();

      await user.clear(field);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).toHaveAttribute('aria-invalid', 'false');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(identityBindingsApi.update).toHaveBeenLastCalledWith('ib-2', { azure_subscription_id: '' }); });
      await waitFor(() => { expect(screen.queryByLabelText('Subscription ID')).not.toBeInTheDocument(); });
    });

    it('does not carry a refusal over to the next dialog', async () => {
      listed([azure({})], CAPABLE);
      vi.mocked(identityBindingsApi.update).mockRejectedValueOnce(Object.assign(new Error(REFUSAL), { status: 422, pointer: '/data/attributes/azure-subscription-id' }));
      const user = userEvent.setup();
      renderRow();
      const edit = await screen.findByRole('button', { name: 'Edit identity binding azure' });
      await user.click(edit);
      await user.type(screen.getByLabelText('Subscription ID'), 'production');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('alert');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Edit identity binding azure' }));
      expect(screen.getByLabelText('Subscription ID')).toHaveValue('');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('reopens with what was saved, before the list is read again', async () => {
      listed([azure({})], CAPABLE);
      vi.mocked(identityBindingsApi.update).mockResolvedValue(azure({ azure_subscription_id: SUBSCRIPTION }));
      const user = userEvent.setup();
      renderRow();
      await user.click(await screen.findByRole('button', { name: 'Edit identity binding azure' }));
      // The list does not answer again.
      vi.mocked(identityBindingsApi.list).mockReturnValue(new Promise(() => undefined));
      await user.click(screen.getByLabelText('Subscription ID'));
      await user.paste(SUBSCRIPTION);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(screen.queryByLabelText('Subscription ID')).not.toBeInTheDocument(); });
      await user.click(screen.getByRole('button', { name: 'Edit identity binding azure' }));
      expect(screen.getByLabelText('Subscription ID')).toHaveValue(SUBSCRIPTION);
    });

    it('lists a new binding before the list is read again', async () => {
      listed([], CAPABLE);
      vi.mocked(identityBindingsApi.create).mockResolvedValue(azure({ id: 'ib-9', azure_subscription_id: SUBSCRIPTION }));
      const user = userEvent.setup();
      renderRow();
      await screen.findByText(/No identity bindings/);
      vi.mocked(identityBindingsApi.list).mockReturnValue(new Promise(() => undefined));
      await user.click(screen.getByRole('button', { name: /New binding/ }));
      await user.type(screen.getByLabelText('Name'), 'azure');
      await user.type(screen.getByLabelText('Service account name'), 'sw-azure');
      await user.click(screen.getByRole('button', { name: 'Create' }));
      expect(await screen.findByRole('button', { name: 'Edit identity binding azure' })).toBeInTheDocument();
    });

    it('is absent, and nothing is sent for it, when the API does not report the capability', async () => {
      listed([azure({}), azure({ id: 'ib-2', name: 'gitops', declared_externally: true })]);
      vi.mocked(identityBindingsApi.update).mockResolvedValue(azure({}));
      const user = userEvent.setup();
      renderRow();
      await user.click(await screen.findByRole('button', { name: 'Edit identity binding azure' }));
      expect(screen.queryByLabelText('Subscription ID')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(identityBindingsApi.update).toHaveBeenCalled(); });
      expect(vi.mocked(identityBindingsApi.update).mock.calls[0][1]).not.toHaveProperty('azure_subscription_id');
      expect(screen.queryByRole('button', { name: /Edit subscription/ })).not.toBeInTheDocument();
    });
  });
});
