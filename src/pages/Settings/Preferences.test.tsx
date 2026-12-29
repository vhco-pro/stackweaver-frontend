// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the accessible name of every preference toggle: each switch is announced with the
// setting printed beside it, never as a bare "switch".

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeToggle } from '@/components/ThemeToggle';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ControlStyleProvider, useControlStyle } from '@/contexts/ControlStyleContext';
import { ToastStyleProvider, useToastStyle } from '@/contexts/ToastStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';
import { TOAST_STYLE_STORAGE_KEY } from '@/lib/toastStyles';
import { defaultScheduleZone } from '@/lib/schedules/timezones';
import Preferences from './Preferences';

// Shows the style the rest of the app reads, so a test proves the switch is applied, not only stored.
function StyleProbe() {
  return (
    <>
      <output aria-label="active control style">{useControlStyle()}</output>
      <output aria-label="active toast style">{useToastStyle()}</output>
    </>
  );
}

function renderPage(extra?: ReactNode) {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <ControlStyleProvider>
          <ToastStyleProvider>
            <RunDisplayPreferencesProvider>
              <Preferences />
              <StyleProbe />
              {extra}
            </RunDisplayPreferencesProvider>
          </ToastStyleProvider>
        </ControlStyleProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('Preferences', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('applies Light, Dark and System and remembers the selection on remount', async () => {
    localStorage.setItem('theme', 'dark');
    const user = userEvent.setup();
    const page = renderPage();
    const root = document.documentElement;
    expect(root).toHaveClass('dark');

    await user.click(screen.getByRole('button', { name: 'Light' }));
    expect(root).toHaveClass('light');
    expect(root).not.toHaveClass('dark');
    page.unmount();
    renderPage();
    expect(root).toHaveClass('light');
    expect(screen.getByRole('button', { name: 'Light', pressed: true })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(root).toHaveClass('dark');
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    await user.click(screen.getByRole('button', { name: 'System' }));
    expect(root).toHaveClass(systemTheme);
    expect(screen.getByRole('button', { name: 'System', pressed: true })).toBeInTheDocument();
    expect(localStorage.getItem('theme')).toBe('system');
    expect(localStorage.getItem('general-preferences')).toBeNull();
  });

  it('reflects the app toggle instead of an old theme field and preserves other preferences', async () => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('general-preferences', JSON.stringify({ theme: 'system', timeFormat: '12h' }));
    const user = userEvent.setup();
    renderPage(<ThemeToggle />);

    expect(screen.getByRole('button', { name: 'Dark', pressed: true })).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Switch to light mode' }));
    expect(screen.getByRole('button', { name: 'Light', pressed: true })).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Compact Mode' }));
    const saved = JSON.parse(localStorage.getItem('general-preferences') ?? '{}') as object;
    expect(saved).toMatchObject({ timeFormat: '12h', compactMode: true });
    expect(saved).not.toHaveProperty('theme');
  });

  it('saves a deliberate UTC as the zone new schedules start in, and gives the browser zone back', async () => {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const user = userEvent.setup();
    renderPage();

    // Nothing is chosen yet: the field says which zone applies.
    const field = screen.getByRole('combobox', { name: 'Timezone' });
    expect(field).toHaveTextContent(`Browser time zone (${browser})`);

    await user.click(field);
    await user.click(screen.getByRole('option', { name: 'UTC' }));
    expect(field).toHaveTextContent('UTC');
    expect(JSON.parse(localStorage.getItem('general-preferences') ?? '{}')).toMatchObject({ timezone: 'UTC', timezoneChosen: true });
    expect(defaultScheduleZone()).toBe('UTC');

    await user.click(field);
    await user.click(screen.getByRole('option', { name: /^Browser time zone/ }));
    expect(JSON.parse(localStorage.getItem('general-preferences') ?? '{}')).toMatchObject({ timezoneChosen: false });
    expect(defaultScheduleZone()).toBe(browser);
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
    expect(screen.getByRole('radio', { name: /Modern \(default\)/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Classic/ })).not.toBeChecked();
    expect(screen.getByLabelText('active control style')).toHaveTextContent('modern');
  });

  it('applies Classic app-wide and stores it, and switches back', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: /Classic/ }));
    expect(screen.getByRole('radio', { name: /Classic/ })).toBeChecked();
    expect(screen.getByLabelText('active control style')).toHaveTextContent('classic');
    expect(localStorage.getItem(CONTROL_STYLE_STORAGE_KEY)).toBe('classic');
    expect(document.documentElement.dataset.controlStyle).toBe('classic');

    await user.click(screen.getByRole('radio', { name: /Modern/ }));
    expect(screen.getByLabelText('active control style')).toHaveTextContent('modern');
    expect(localStorage.getItem(CONTROL_STYLE_STORAGE_KEY)).toBe('modern');
  });
});

describe('Preferences notifications', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('offers Frosted, the default, and Glass in the Modern style', () => {
    renderPage();
    expect(screen.getByRole('radiogroup', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Frosted \(default\)/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Glass/ })).not.toBeChecked();
    expect(screen.getByLabelText('active toast style')).toHaveTextContent('frosted');
  });

  it('applies Glass app-wide and stores it', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: /Glass/ }));
    expect(screen.getByLabelText('active toast style')).toHaveTextContent('glass');
    expect(localStorage.getItem(TOAST_STYLE_STORAGE_KEY)).toBe('glass');
    expect(document.documentElement.dataset.toastStyle).toBe('glass');
  });

  it('is not offered in the Classic style, which keeps its one toast', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: /Classic/ }));
    expect(screen.queryByRole('radiogroup', { name: 'Notifications' })).not.toBeInTheDocument();
  });
});
