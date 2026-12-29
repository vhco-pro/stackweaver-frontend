// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The name field shows the exact name an organization will get, and hands over that same name.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/api/client';
import { OrganizationNameField } from './OrganizationNameField';
import { useOrganizationName } from './useOrganizationName';

const statusError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const get = vi.spyOn(apiClient, 'get');
const available = (value: boolean) => Promise.resolve({ data: { attributes: { available: value } } });

const submit = vi.fn<(name: string) => void>();
let refuseWith: unknown;

function Form() {
  const organization = useOrganizationName();
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      submit(organization.name);
      if (refuseWith) organization.refuse(refuseWith);
    }}>
      <OrganizationNameField organization={organization} />
      <button type="submit" disabled={!organization.canSubmit}>Create</button>
    </form>
  );
}

function renderForm() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Form /></QueryClientProvider>);
  return { field: screen.getByLabelText('Organization name'), button: screen.getByRole('button', { name: 'Create' }) };
}

beforeEach(() => {
  submit.mockReset();
  refuseWith = undefined;
  get.mockReset();
  get.mockImplementation(() => available(true));
});

describe('OrganizationNameField', () => {
  it('shows the final name before it is sent, and sends that name', async () => {
    const { field, button } = renderForm();
    expect(button).toBeDisabled();
    await userEvent.type(field, 'Acme Cloud');
    const shown = screen.getByText('Acme-Cloud', { selector: 'strong' });
    expect(shown.closest('p')).toHaveTextContent('It will be called Acme-Cloud');
    await userEvent.click(button);
    expect(submit).toHaveBeenCalledWith(shown.textContent);
  });

  it('shows no second name when the typed one is used as it is', async () => {
    const { field } = renderForm();
    await userEvent.type(field, 'acme-1');
    expect(await screen.findByText('acme-1 is free')).toBeInTheDocument();
    expect(screen.queryByText(/It will be called/)).not.toBeInTheDocument();
  });

  it('asks for a usable sign when nothing is left', async () => {
    const { field, button } = renderForm();
    await userEvent.type(field, '東京');
    expect(screen.getByText('Use at least one letter from a to z or a number.')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(button).toBeDisabled();
    expect(get).not.toHaveBeenCalled();
  });

  it('says that a name is not available before the button is pressed', async () => {
    get.mockImplementation(() => available(false));
    const { field, button } = renderForm();
    await userEvent.type(field, 'Acme Cloud');
    expect(await screen.findByText('Acme-Cloud is not available. Try another name.')).toBeInTheDocument();
    expect(button).toBeDisabled();
    expect(get).toHaveBeenLastCalledWith('/account/organization-name-check?name=Acme-Cloud');
  });

  it('asks once after a pause in typing, not at every key', async () => {
    const { field } = renderForm();
    await userEvent.type(field, 'acme');
    await screen.findByText('acme is free');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each([['has no check', 404], ['cannot check now', 500]])('leaves the name to the creation when the API %s', async (_case, status) => {
    get.mockImplementation(() => Promise.reject(statusError(status)));
    const { field, button } = renderForm();
    await userEvent.type(field, 'acme');
    await waitFor(() => { expect(get).toHaveBeenCalled(); });
    await waitFor(() => { expect(screen.queryByText('Checking the name')).not.toBeInTheDocument(); });
    expect(screen.queryByText(/is free|not available/)).not.toBeInTheDocument();
    expect(screen.getByText(/Pick one that can stay/)).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it.each([409, 422])('shows a name the creation refuses with %i, until another is typed', async (status) => {
    refuseWith = statusError(status);
    const { field, button } = renderForm();
    await userEvent.type(field, 'acme');
    await userEvent.click(button);
    expect(await screen.findByText('acme is not available. Try another name.')).toBeInTheDocument();
    expect(button).toBeDisabled();
    await userEvent.type(field, '2');
    expect(screen.queryByText(/not available/)).not.toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it('does not blame the name for another failure of the creation', async () => {
    refuseWith = statusError(500);
    const { field, button } = renderForm();
    await userEvent.type(field, 'acme');
    await userEvent.click(button);
    expect(await screen.findByText('acme is free')).toBeInTheDocument();
    expect(button).toBeEnabled();
  });
});
