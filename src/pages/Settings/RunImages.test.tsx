// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Run Images page lists the organization's run images and creates one through the run-images
// route (#933, D6, D15): the image, its engine and the registry credential it is pulled with.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { runImagesApi, type RunImage } from '@/api/runPlacement';
import { permissionsApi } from '@/api/client';
import { ansibleCredentialsApi } from '@/api/ansible';
import RunImages from './RunImages';

vi.mock('@/api/runPlacement', () => ({
  runImagesApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/api/client', () => ({ permissionsApi: { getEffective: vi.fn() } }));
vi.mock('@/api/ansible', () => ({ ansibleCredentialsApi: { list: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const image: RunImage = {
  id: 'ri-1', name: 'tofu-aws-tools', kind: 'tofu', image: 'ghcr.io/acme/tofu-aws:1.9', digest: 'sha256:abc',
  registry_credential_id: 'cred-1', description: 'AWS CLI and jq', created_at: '', updated_at: '',
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/run-images']}>
        <Routes>
          <Route path="/app/:orgName/settings/run-images" element={<RunImages />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('Run Images', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'org:manage-agent-pools': true } as Awaited<ReturnType<typeof permissionsApi.getEffective>>);
    vi.mocked(runImagesApi.list).mockResolvedValue([image]);
    vi.mocked(runImagesApi.create).mockResolvedValue({ ...image, id: 'ri-2', name: 'awx-ee', kind: 'ansible' });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [{ id: 'cred-1', type: 'ansible-credentials', attributes: { name: 'ghcr-pull', 'credential-type': 'registry' } }],
    });
  });

  it('lists each image with its engine, pin and credential', async () => {
    renderPage();
    const row = await screen.findByTestId('run-image-row');
    expect(within(row).getByText('tofu-aws-tools')).toBeInTheDocument();
    expect(within(row).getByText('OpenTofu')).toBeInTheDocument();
    expect(within(row).getByText('Pinned')).toBeInTheDocument();
    expect(within(row).getByText('ghcr.io/acme/tofu-aws:1.9@sha256:abc')).toBeInTheDocument();
    await waitFor(() => { expect(row).toHaveTextContent('Pulled with ghcr-pull'); });
  });

  it.each([{ images: [] }, { images: [image] }])('keeps Run Images read-only without Manage Agent Pools (%j)', async ({ images }) => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'org:manage-agent-pools': false } as Awaited<ReturnType<typeof permissionsApi.getEffective>>);
    vi.mocked(runImagesApi.list).mockResolvedValue(images);
    renderPage();

    if (images.length) expect(await screen.findByText(image.name)).toBeVisible();
    else expect(await screen.findByText('No run images yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Add run image' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete run image/ })).not.toBeInTheDocument();
  });

  it('creates an Ansible image pulled without a credential', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('run-image-row');
    await user.click(screen.getByRole('button', { name: /Add run image/ }));
    // Pasted, not typed: the test is about the request it sends, and typing every character, one
    // re-render at a time, was most of its time and pushed it past the timeout on a loaded host.
    await user.click(screen.getByLabelText('Name'));
    await user.paste('awx-ee');
    await user.click(screen.getByRole('combobox', { name: 'Engine' }));
    await user.click(await screen.findByRole('option', { name: 'Ansible' }));
    await user.click(screen.getByLabelText('Image'));
    await user.paste('quay.io/ansible/awx-ee:24.6.1');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(runImagesApi.create).toHaveBeenCalledWith('acme', {
        name: 'awx-ee', kind: 'ansible', image: 'quay.io/ansible/awx-ee:24.6.1', digest: '', registry_credential_id: null, description: '',
      });
    });
  });

  it('locks the registry credential after a failed read and saves only the edited description', async () => {
    vi.mocked(ansibleCredentialsApi.list).mockRejectedValue(new Error('Unavailable'));
    vi.mocked(runImagesApi.update).mockResolvedValue(image);
    const user = userEvent.setup();
    renderPage();
    const row = await screen.findByTestId('run-image-row');
    await user.click(within(row).getByRole('button', { name: /edit/i }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Registry credential' })).toBeDisabled();
    await user.type(dialog.getByLabelText('Description'), '!');
    await user.click(dialog.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(runImagesApi.update).toHaveBeenCalledWith(image.id, { description: 'AWS CLI and jq!' });
    });
  });

  it('edits the description without rewriting the image or its credential', async () => {
    vi.mocked(runImagesApi.update).mockResolvedValue(image);
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await screen.findByTestId('run-image-row')).getByRole('button', { name: /edit/i }));
    await user.clear(screen.getByLabelText('Description'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(runImagesApi.update).toHaveBeenCalledWith(image.id, { description: '' });
  });

  it('offers a retry instead of an empty credential picker after a refused read', async () => {
    vi.mocked(ansibleCredentialsApi.list).mockRejectedValueOnce(new Error('Unavailable'));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Add run image' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Registry credentials could not be loaded');
    expect(dialog.getByRole('combobox', { name: 'Registry credential' })).toBeDisabled();
    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(dialog.getByRole('combobox', { name: 'Registry credential' })).toBeEnabled(); });
  });

  it('explains that custom preparation needs a replacement before the image can be deleted', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Delete run image tofu-aws-tools' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete run image' }));
    expect(dialog.getByText(/choose a replacement image for any custom workspace preparation/i)).toBeVisible();
    expect(dialog.getByText(/recently deleted/i)).toBeVisible();
    expect(runImagesApi.delete).not.toHaveBeenCalled();
  });

  it('offers to add the first image when there is none', async () => {
    vi.mocked(runImagesApi.list).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No run images yet')).toBeInTheDocument();
  });
});
