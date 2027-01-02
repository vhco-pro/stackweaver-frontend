// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Characterization net for Profile's `immutability` warning fix (the mount effect
// referenced `loadProfile` before its declaration; the fix reorders the declaration
// above the effect). Pins the observable contract: on mount the profile is fetched
// and its values populate the form inputs.
//
// The profile is the `users` resource of the account surface, so the fetch stub answers
// GET /account/details and PATCH /account/update with that document and the page reads it
// through the real API client.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { stubJsonApiFetch, requestsTo, type SentRequest } from '@/test/jsonapi-fetch';
import Profile from './Profile';


const userDocument = {
  data: {
    id: 'u1',
    type: 'users',
    attributes: {
      username: 'ada',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      bio: 'Mathematician',
      company: 'Analytical Engines',
      location: 'London',
      'avatar-url': '',
      'is-service-account': false,
      'v2-only': true,
      'created-at': '2026-06-01T10:00:00Z',
      'updated-at': '2026-06-01T10:00:00Z',
    },
  },
};

describe('Profile', () => {
  let sent: () => SentRequest[];

  beforeEach(() => {
    sent = stubJsonApiFetch({
      'GET /account/details': { body: userDocument },
      'PATCH /account/update': { body: userDocument },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads the profile on mount and populates the form', async () => {
    render(<MemoryRouter><Profile /></MemoryRouter>);

    // Form is populated from the fetched profile once the mount load resolves.
    expect(await screen.findByDisplayValue('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ada@example.com')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ada')).toBeInTheDocument();
    expect(requestsTo(sent(), 'GET /account/details')).toHaveLength(1);
  });

  it('saves the form as a users document and reloads the profile', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Profile /></MemoryRouter>);

    const company = await screen.findByDisplayValue('Analytical Engines');
    await user.clear(company);
    await user.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => {
      expect(requestsTo(sent(), 'GET /account/details')).toHaveLength(2);
    });
    const [update] = requestsTo(sent(), 'PATCH /account/update');
    expect(update.body).toEqual({ data: { type: 'users', attributes: { company: '' } } });
  });

  it('offers no form after a failed load, and loads again on retry', async () => {
    let fail = true;
    sent = stubJsonApiFetch({
      'GET /account/details': () =>
        fail
          ? { status: 403, body: { errors: [{ status: '403', title: 'Forbidden', detail: 'details refused' }] } }
          : { body: userDocument },
      'PATCH /account/update': { body: userDocument },
    });
    const user = userEvent.setup();
    render(<MemoryRouter><Profile /></MemoryRouter>);

    // An empty form here would save the empty fields over the stored profile.
    expect(await screen.findByText('details refused')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Full Name')).not.toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByDisplayValue('Ada Lovelace')).toBeInTheDocument();
  });

  it('keeps the edits when a save is refused', async () => {
    sent = stubJsonApiFetch({
      'GET /account/details': { body: userDocument },
      'PATCH /account/update': {
        status: 422, body: { errors: [{ status: '422', title: 'Unprocessable Entity', detail: 'save refused' }] },
      },
    });
    const user = userEvent.setup();
    render(<MemoryRouter><Profile /></MemoryRouter>);

    const company = await screen.findByDisplayValue('Analytical Engines');
    await user.clear(company);
    await user.type(company, 'Difference Engines');
    await user.click(screen.getByRole('button', { name: /save/i }));

    expect(await screen.findByText('save refused')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Difference Engines')).toBeInTheDocument();
  });

  it('shows the saved dates for account creation and the last update', async () => {
    localStorage.clear();
    const attributes = {
      ...userDocument.data.attributes,
      'created-at': '2025-03-04T10:00:00Z',
      'updated-at': '2026-06-07T10:00:00Z',
    };
    stubJsonApiFetch({ 'GET /account/details': { body: { data: { ...userDocument.data, attributes } } } });

    render(<MemoryRouter><Profile /></MemoryRouter>);

    expect(await screen.findByText('2025-03-04')).toBeInTheDocument();
    expect(screen.getByText('2026-06-07')).toBeInTheDocument();
  });

  it('shows an unconfirmed address when the page is opened', async () => {
    stubJsonApiFetch({
      'GET /account/details': { body: { data: { ...userDocument.data, attributes: { ...userDocument.data.attributes, 'unconfirmed-email': 'ada@new.example' } } } },
    });
    render(<MemoryRouter><Profile /></MemoryRouter>);
    expect(await screen.findByText(/Confirm ada@new.example/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('ada@example.com')).toBeInTheDocument();
  });

  it('offers no photo upload, which the product does not have', async () => {
    render(<MemoryRouter><Profile /></MemoryRouter>);
    await screen.findByDisplayValue('Ada Lovelace');
    expect(screen.queryByRole('button', { name: /photo|picture/i })).not.toBeInTheDocument();
  });
});
