// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the two control styles for form fields: modern (the schedules lab's .inp, .fld label and
// .sw recipes) is the default for Input, Textarea, Label and Switch, and classic reproduces the
// earlier classes exactly. A call site's className still wins over either recipe.

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ControlStyleProvider } from '@/contexts/ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';

// Each field exactly as it rendered before the modern style existed; the input also carries the
// phone-only 44px target the owner chose for Classic (#1312, 2026-12-19).
const CLASSIC_INPUT =
  'flex h-10 max-sm:h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive';
const CLASSIC_TEXTAREA =
  'flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive';
const CLASSIC_LABEL = 'text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70';
const CLASSIC_SWITCH =
  'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input';
const CLASSIC_THUMB =
  'pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0 dark:data-[state=unchecked]:bg-foreground dark:data-[state=checked]:bg-primary-foreground';

function withStyle(style: 'modern' | 'classic' | null, ui: ReactNode) {
  if (style) localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, style);
  return render(<ControlStyleProvider>{ui}</ControlStyleProvider>);
}

function classes(el: Element) {
  return el.className.split(/\s+/);
}

// The lab's focus: `.app :focus-visible { outline: 2px solid var(--violet); outline-offset: 2px }`.
// One blue stroke inside the edge: a 2px outline drawn 2px inward over a blue border.
const ACCENT_FOCUS = [
  'focus-visible:outline-2',
  'focus-visible:-outline-offset-2',
  'focus-visible:outline-blue-600',
  'focus-visible:border-blue-600',
  'dark:focus-visible:outline-blue-400',
];

describe('form field styles', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('input', () => {
    it('is the lab field by default: 36px, 44px on phone layouts, hairline, chip, 10px radius, violet focus', () => {
      withStyle(null, <Input aria-label="Name" />);
      const c = classes(screen.getByRole('textbox', { name: 'Name' }));
      expect(c).toEqual(
        expect.arrayContaining([
          'h-9', 'max-sm:h-11', 'px-[11px]', 'rounded-[10px]', 'text-[14.5px]',
          'border-slate-300', 'dark:border-white/14', 'bg-white/75', 'dark:bg-white/[0.045]',
          'hover:border-slate-400', ...ACCENT_FOCUS,
        ])
      );
      // The classic recipe is replaced, not stacked under it.
      for (const old of ['h-10', 'rounded-md', 'border-input', 'bg-background', 'px-3', 'text-sm', 'focus-visible:ring-2', 'focus-visible:ring-ring', 'focus-visible:ring-offset-2']) {
        expect(c).not.toContain(old);
      }
    });

    it('styles number, time, date and password fields the same way', () => {
      withStyle(
        null,
        <>
          <Input data-testid="number" type="number" />
          <Input data-testid="time" type="time" />
          <Input data-testid="date" type="date" />
          <Input data-testid="password" type="password" />
        </>
      );
      for (const id of ['number', 'time', 'date', 'password']) {
        expect(classes(screen.getByTestId(id))).toEqual(expect.arrayContaining(['h-9', 'rounded-[10px]', 'bg-white/75']));
      }
    });

    it('takes the code face with mono, and the compact size with size="sm"', () => {
      withStyle(null, <Input aria-label="Cron" mono size="sm" />);
      expect(classes(screen.getByRole('textbox'))).toEqual(expect.arrayContaining(['font-mono', 'h-8', 'max-sm:h-11']));
    });

    it('is the lab .inp wrapper with an icon beside a borderless input', () => {
      withStyle(null, <Input aria-label="Filter" leading={<svg data-testid="icon" />} />);
      const input = screen.getByRole('textbox');
      expect(classes(input)).toEqual(expect.arrayContaining(['border-0', 'bg-transparent']));
      expect(classes(input.parentElement as Element)).toEqual(
        expect.arrayContaining(['h-9', 'rounded-[10px]', 'border-slate-300', 'has-[:focus-visible]:border-blue-600'])
      );
    });

    it('keeps the exact earlier classes in the classic style', () => {
      withStyle('classic', <Input aria-label="Name" />);
      expect(screen.getByRole('textbox').className).toBe(CLASSIC_INPUT);
    });

    it("lets the call site's classes win", () => {
      withStyle(null, <Input aria-label="Name" className="h-8 pl-9" />);
      const c = classes(screen.getByRole('textbox'));
      expect(c).toEqual(expect.arrayContaining(['h-8', 'pl-9']));
      expect(c).not.toContain('h-9');
    });
  });

  describe('textarea', () => {
    it('is the lab field by default, at least 72px tall', () => {
      withStyle(null, <Textarea aria-label="Description" />);
      const c = classes(screen.getByRole('textbox', { name: 'Description' }));
      expect(c).toEqual(
        expect.arrayContaining(['min-h-[72px]', 'px-[11px]', 'rounded-[10px]', 'text-[14.5px]', 'border-slate-300', 'bg-white/75', ...ACCENT_FOCUS])
      );
      expect(c).not.toContain('min-h-[80px]');
      expect(c).not.toContain('rounded-md');
    });

    it('keeps the exact earlier classes in the classic style', () => {
      withStyle('classic', <Textarea aria-label="Description" />);
      expect(screen.getByRole('textbox').className).toBe(CLASSIC_TEXTAREA);
    });
  });

  describe('label', () => {
    it('is the lab field label by default: 12px semibold in the secondary ink', () => {
      withStyle(null, <Label>Name</Label>);
      const c = classes(screen.getByText('Name'));
      expect(c).toEqual(expect.arrayContaining(['text-[14px]', 'font-semibold', 'text-slate-700', 'dark:text-slate-300']));
      expect(c).not.toContain('text-sm');
      expect(c).not.toContain('font-medium');
    });

    it('keeps the exact earlier classes in the classic style', () => {
      withStyle('classic', <Label>Name</Label>);
      expect(screen.getByText('Name').className).toBe(CLASSIC_LABEL);
    });
  });

  describe('switch', () => {
    it('is the lab switch by default: a 34x20 track, emerald on, a white 16px thumb, a 44px phone hit area', () => {
      withStyle(null, <Switch aria-label="Enabled" defaultChecked />);
      const root = screen.getByRole('switch', { name: 'Enabled' });
      const c = classes(root);
      expect(c).toEqual(
        expect.arrayContaining(['h-5', 'w-[34px]', 'border-0', 'data-[state=checked]:bg-emerald-500', 'data-[state=unchecked]:bg-slate-300', 'max-sm:after:-inset-3'])
      );
      expect(c).not.toContain('h-6');
      expect(c).not.toContain('data-[state=checked]:bg-primary');
      const thumb = root.firstElementChild as Element;
      expect(classes(thumb)).toEqual(expect.arrayContaining(['h-4', 'w-4', 'bg-white', 'data-[state=checked]:translate-x-[14px]']));
    });

    it('keeps the exact earlier classes in the classic style', () => {
      withStyle('classic', <Switch aria-label="Enabled" />);
      const root = screen.getByRole('switch');
      expect(root.className).toBe(CLASSIC_SWITCH);
      expect((root.firstElementChild as Element).className).toBe(CLASSIC_THUMB);
    });
  });

  describe('select trigger', () => {
    function zoneSelect() {
      return (
        <Select defaultValue="utc">
          <SelectTrigger aria-label="Time zone">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="utc">UTC</SelectItem>
          </SelectContent>
        </Select>
      );
    }

    it('is the lab .inp.sel field box with the lab focus in the modern style', () => {
      withStyle(null, zoneSelect());
      const c = classes(screen.getByRole('combobox', { name: 'Time zone' }));
      expect(c).toEqual(expect.arrayContaining(['h-9', 'px-[11px]', 'rounded-[10px]', 'text-[14.5px]', 'border-slate-300', 'bg-white/75', ...ACCENT_FOCUS]));
      expect(c).not.toContain('focus:ring-2');
      expect(c).not.toContain('font-[550]');
    });
  });
});
