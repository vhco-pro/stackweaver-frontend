// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Behaviour and look of the form primitives that have no earlier shared component: Field,
// Combobox, SegmentedControl, ToggleChips, RadioGroup and the modern Checkbox.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { ControlStyleProvider } from '@/contexts/ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';

function withStyle(style: 'modern' | 'classic' | null, ui: ReactNode) {
  if (style) localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, style);
  return render(<ControlStyleProvider>{ui}</ControlStyleProvider>);
}
const classes = (el: Element) => el.className.split(/\s+/);

describe('form primitives', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Button', () => {
    it('makes an icon button a 44 px target on a phone in both styles, keeping its desktop size', () => {
      for (const style of ['modern', 'classic'] as const) {
        for (const variant of ['ghost', 'outline', 'default'] as const) {
          localStorage.clear();
          const { unmount } = withStyle(style, <Button variant={variant} size="icon" aria-label="Edit region">E</Button>);
          const got = classes(screen.getByRole('button', { name: 'Edit region' }));
          expect(got, `${style} ${variant}`).toEqual(expect.arrayContaining(['max-sm:h-11', 'max-sm:w-11']));
          unmount();
        }
      }
      // Classic keeps its desktop size exactly: 40 px, its radius untouched.
      localStorage.clear();
      withStyle('classic', <Button variant="ghost" size="icon" aria-label="Edit region">E</Button>);
      const classic = classes(screen.getByRole('button', { name: 'Edit region' }));
      expect(classic).toEqual(expect.arrayContaining(['h-10', 'w-10', 'rounded-md']));
      expect(classic).not.toContain('rounded-[10px]');
    });
  });

  describe('Field', () => {
    it('ties the label to the control and describes it with the hint and error', () => {
      withStyle(null, (
        <Field label="Cron expression" required hint="Five fields." error="Missing a field.">
          <Input />
        </Field>
      ));
      const input = screen.getByRole('textbox', { name: 'Cron expression' });
      expect(input).toHaveAccessibleDescription('Five fields. Missing a field.');
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('alert')).toHaveTextContent('Missing a field.');
    });

    it('lays out as the lab .fld in modern and space-y-2 in classic', () => {
      const { container, unmount } = withStyle(null, <Field label="Name"><Input /></Field>);
      expect(classes(container.firstElementChild as Element)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'gap-[5px]']));
      expect(classes(screen.getByText('Name'))).toEqual(expect.arrayContaining(['text-[14px]', 'font-semibold', 'text-slate-700']));
      unmount();
      const classic = withStyle('classic', <Field label="Name"><Input /></Field>);
      expect(classes(classic.container.firstElementChild as Element)).toEqual(['min-w-0', 'space-y-2']);
    });
  });

  describe('Combobox', () => {
    function Picker({ onChange }: { onChange: (v: string) => void }) {
      const [value, setValue] = useState<string | undefined>(undefined);
      return (
        <Combobox
          aria-label="Job template"
          searchPlaceholder="Search job templates"
          placeholder="Pick a template"
          options={[
            { value: 'patch', label: 'Patch web fleet' },
            { value: 'certs', label: 'Rotate TLS certificates' },
          ]}
          value={value}
          onValueChange={(v) => { setValue(v); onChange(v); }}
        />
      );
    }

    it('opens on its search box, filters, and picks with the keyboard', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      withStyle(null, <Picker onChange={onChange} />);
      const trigger = screen.getByRole('combobox', { name: 'Job template' });
      expect(trigger).toHaveTextContent('Pick a template');
      expect(classes(trigger)).toEqual(expect.arrayContaining(['h-9', 'rounded-[10px]', 'border-slate-300']));
      trigger.focus();
      await user.keyboard('{Enter}');
      const search = await screen.findByRole('textbox', { name: 'Search job templates' });
      expect(search).toHaveFocus();
      await user.keyboard('tls');
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Rotate TLS certificates']);
      await user.keyboard('{ArrowDown}');
      expect(screen.getByRole('option', { name: 'Rotate TLS certificates' })).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(search).toHaveFocus();
      await user.keyboard('{ArrowDown}{Enter}');
      expect(onChange).toHaveBeenCalledWith('certs');
      expect(trigger).toHaveTextContent('Rotate TLS certificates');
    });
  });

  describe('SegmentedControl', () => {
    it('presses one segment and reports the choice; modern is the lab .seg.ed-seg', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      withStyle(null, (
        <SegmentedControl aria-label="Repeat" value="hours" onValueChange={onChange} options={[{ value: 'hours', label: 'Hours' }, { value: 'days', label: 'Days' }]} />
      ));
      expect(screen.getByRole('button', { name: 'Hours' })).toHaveAttribute('aria-pressed', 'true');
      expect(classes(screen.getByRole('group', { name: 'Repeat' }))).toEqual(expect.arrayContaining(['rounded-[9px]', 'border-slate-300', 'p-0.5']));
      expect(classes(screen.getByRole('button', { name: 'Days' }))).toEqual(expect.arrayContaining(['text-[14px]', 'rounded-[7px]', 'min-h-8', 'max-sm:min-h-11', 'aria-pressed:font-semibold']));
      await user.click(screen.getByRole('button', { name: 'Days' }));
      expect(onChange).toHaveBeenCalledWith('days');
    });
  });

  describe('ToggleChips', () => {
    it('toggles chips independently when multiple; modern is the lab .dchip', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      withStyle(null, (
        <ToggleChips multiple aria-label="Days" value={['Mon']} onValueChange={onChange} options={[{ value: 'Mon', label: 'Mon' }, { value: 'Tue', label: 'Tue' }]} />
      ));
      const tue = screen.getByRole('button', { name: 'Tue' });
      expect(classes(tue)).toEqual(expect.arrayContaining(['h-8', 'min-w-10', 'rounded-lg', 'text-[13.5px]', 'max-sm:h-11', 'aria-pressed:bg-violet-600/14']));
      await user.click(tue);
      expect(onChange).toHaveBeenCalledWith(['Mon', 'Tue']);
      await user.click(screen.getByRole('button', { name: 'Mon' }));
      expect(onChange).toHaveBeenLastCalledWith([]);
    });

    it('picks one when single', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      withStyle(null, (
        <ToggleChips aria-label="Outcome" value="all" onValueChange={onChange} options={[{ value: 'all', label: 'All', count: 3 }, { value: 'failed', label: 'Failed', count: 1 }]} />
      ));
      await user.click(screen.getByRole('button', { name: 'Failed 1' }));
      expect(onChange).toHaveBeenCalledWith('failed');
    });
  });

  describe('RadioGroup', () => {
    it('is a native radio group with labels and descriptions', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      withStyle(null, (
        <RadioGroup aria-label="Scope" value="all" onValueChange={onChange}>
          <RadioOption value="all" label="All workspaces" description="Current and future." />
          <RadioOption value="some" label="Specific workspaces" />
        </RadioGroup>
      ));
      const all = screen.getByRole('radio', { name: 'All workspaces' });
      expect(all).toBeChecked();
      expect(all).toHaveAccessibleDescription('Current and future.');
      expect(classes(all)).toEqual(expect.arrayContaining(['appearance-none', 'rounded-full', 'border-slate-300', 'checked:border-violet-600']));
      await user.click(screen.getByText('Specific workspaces'));
      expect(onChange).toHaveBeenCalledWith('some');
    });
  });

  describe('Checkbox', () => {
    it('is a violet chip box in modern and the earlier box in classic', () => {
      const { unmount } = withStyle(null, <Checkbox aria-label="Notify" defaultChecked />);
      expect(classes(screen.getByRole('checkbox'))).toEqual(
        expect.arrayContaining(['rounded-[5px]', 'border-slate-300', 'bg-white/75', 'data-[state=checked]:bg-violet-600', 'focus-visible:border-blue-600'])
      );
      unmount();
      withStyle('classic', <Checkbox aria-label="Notify" />);
      expect(screen.getByRole('checkbox').className).toBe(
        'peer h-4 w-4 shrink-0 rounded-xs border border-primary ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
      );
    });
  });
});

describe('modern type scale', () => {
  it('names each step the recipes use, 1px above the lab', async () => {
    const { textScale, fieldRecipes, modernOutline, modernOutlineSize } = await import('@/lib/controlStyles');
    expect(textScale).toEqual({
      meta: 'text-[12.5px]', label: 'text-[14px]', mono: 'text-[13.5px]', bodySm: 'text-[14px]', control: 'text-[14.5px]', value: 'text-[16px]',
    });
    const m = fieldRecipes.modern;
    for (const [recipe, step] of [
      [m.input, textScale.control], [m.textarea, textScale.control], [m.selectTrigger, textScale.control], [m.choiceLabel, textScale.control],
      [m.label, textScale.label], [m.hint, textScale.label], [m.hintSm, 'text-[13px]'], [m.mono, textScale.bodySm], [m.chip, textScale.mono],
      [m.segment, textScale.bodySm], [m.inputSm, textScale.bodySm], [modernOutline, textScale.control], [modernOutlineSize.sm, textScale.bodySm],
    ] as const) {
      expect(recipe.split(' ')).toContain(step);
    }
  });
});
