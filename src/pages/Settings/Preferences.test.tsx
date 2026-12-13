// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the accessible name of every preference toggle: each switch is announced with the
// setting printed beside it, never as a bare "switch".

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { ControlStyleProvider, useControlStyle } from '@/contexts/ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';
import Preferences from './Preferences';

// Shows the style the rest of the app reads, so a test proves the switch is applied, not only stored.
function StyleProbe() {
  return <output aria-label="active control style">{useControlStyle()}</output>;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ControlStyleProvider>
        <RunDisplayPreferencesProvider>
          <Preferences />
          <StyleProbe />
        </RunDisplayPreferencesProvider>
      </ControlStyleProvider>
    </MemoryRouter>
  );
}

describe('Preferences', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('names each toggle after the setting beside it', () => {
    renderPage();

    expect(screen.getByRole('switch', { name: 'Compact Mode' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Show Action Text' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Show Total Changes Badge' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Show Terminal During Planning' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getAllByRole('switch')).toHaveLength(4);
  });

  it('flips a general and a run display toggle on click', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('switch', { name: 'Compact Mode' }));
    expect(screen.getByRole('switch', { name: 'Compact Mode' })).toHaveAttribute('aria-checked', 'true');

    await user.click(screen.getByRole('switch', { name: 'Show Total Changes Badge' }));
    expect(screen.getByRole('switch', { name: 'Show Total Changes Badge' })).toHaveAttribute('aria-checked', 'false');
  });
});

describe('Preferences lists', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('picks from the shared Select, so the lists follow the control style', async () => {
    const user = userEvent.setup();
    renderPage();
    for (const name of ['Language', 'Timezone', 'Date Format']) {
      expect(screen.getByRole('combobox', { name })).toHaveClass('rounded-[10px]');
    }
    await user.click(screen.getByRole('combobox', { name: 'Date Format' }));
    await user.click(await screen.findByRole('option', { name: '15 Jan 2024' }));
    expect(screen.getByRole('combobox', { name: 'Date Format' })).toHaveTextContent('15 Jan 2024');
    expect(JSON.parse(localStorage.getItem('general-preferences') ?? '{}')).toMatchObject({ dateFormat: 'DD MMM YYYY' });
  });
});

describe('Preferences control style', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('offers Modern, the default, and Classic', () => {
    renderPage();
    expect(screen.getByRole('radiogroup', { name: 'Control style' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Modern \(default\)/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /Classic/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByLabelText('active control style')).toHaveTextContent('modern');
  });

  it('applies Classic app-wide and stores it, and switches back', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: /Classic/ }));
    expect(screen.getByRole('radio', { name: /Classic/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('active control style')).toHaveTextContent('classic');
    expect(localStorage.getItem(CONTROL_STYLE_STORAGE_KEY)).toBe('classic');
    expect(document.documentElement.dataset.controlStyle).toBe('classic');

    await user.click(screen.getByRole('radio', { name: /Modern/ }));
    expect(screen.getByLabelText('active control style')).toHaveTextContent('modern');
    expect(localStorage.getItem(CONTROL_STYLE_STORAGE_KEY)).toBe('modern');
  });
});
