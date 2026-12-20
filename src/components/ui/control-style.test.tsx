// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the two control styles: modern (the design lab's recipe) is the default for the shared
// outline button, Select, DropdownMenu and SearchField, and classic reproduces the earlier
// classes exactly. A call site's className still wins over either recipe.

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ControlStyleProvider } from '@/contexts/ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';
import { dangerOutline } from '@/lib/surfaces';

// The outline button exactly as it rendered before the modern style existed, plus the phone-only 44px
// target the owner chose for Classic (#1312, 2026-12-19); its desktop rendering is unchanged.
const CLASSIC_OUTLINE =
  'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 border border-input bg-background hover:bg-accent hover:text-accent-foreground h-10 px-4 py-2 max-sm:h-11';
const CLASSIC_TRIGGER =
  'flex h-10 max-sm:h-11 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1 aria-invalid:border-destructive';

function withStyle(style: 'modern' | 'classic' | null, ui: ReactNode) {
  if (style) localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, style);
  return render(<ControlStyleProvider>{ui}</ControlStyleProvider>);
}

function classes(el: HTMLElement) {
  return el.className.split(/\s+/);
}

describe('control styles', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('outline button', () => {
    it('is modern by default: the lab recipe at 36px, 44px on phone layouts', () => {
      withStyle(null, <Button variant="outline">Edit</Button>);
      const c = classes(screen.getByRole('button', { name: 'Edit' }));
      expect(c).toEqual(
        expect.arrayContaining([
          'h-9', 'max-sm:h-11', 'px-[13px]', 'gap-[7px]', 'rounded-[10px]', 'text-[14.5px]', 'font-[550]',
          'border-slate-300', 'dark:border-white/14', 'bg-white/75', 'dark:bg-white/[0.045]',
          'hover:bg-slate-900/5', 'hover:border-slate-400', 'dark:hover:bg-white/6', 'dark:hover:border-slate-500',
          'active:scale-[.97]', 'duration-150',
        ])
      );
      // The classic recipe is replaced, not stacked under it.
      expect(c).not.toContain('h-10');
      expect(c).not.toContain('rounded-md');
      expect(c).not.toContain('bg-background');
      expect(c).not.toContain('hover:bg-accent');
    });

    it('is modern without a provider (the static public site)', () => {
      render(<Button variant="outline">Edit</Button>);
      expect(classes(screen.getByRole('button'))).toContain('rounded-[10px]');
    });

    it('keeps the exact earlier classes in the classic style', () => {
      withStyle('classic', <Button variant="outline">Edit</Button>);
      expect(screen.getByRole('button').className).toBe(CLASSIC_OUTLINE);
    });

    it('gives the icon size a square 36px, 44px on phone layouts', () => {
      withStyle(null, <Button variant="outline" size="icon" aria-label="Refresh" />);
      expect(classes(screen.getByRole('button'))).toEqual(
        expect.arrayContaining(['h-9', 'w-9', 'p-0', 'max-sm:h-11', 'max-sm:w-11'])
      );
    });

    it("lets the call site's classes win", () => {
      withStyle(null, <Button variant="outline" className="h-auto w-full">Edit</Button>);
      const c = classes(screen.getByRole('button'));
      expect(c).toContain('h-auto');
      expect(c).not.toContain('h-9');
    });

    it('keeps the quiet red delete colours on the modern shape', () => {
      withStyle(null, <Button variant="outline" className={dangerOutline}>Delete</Button>);
      const c = classes(screen.getByRole('button'));
      expect(c).toEqual(
        expect.arrayContaining(['rounded-[10px]', 'h-9', 'text-red-600', 'border-red-600/45', 'hover:bg-red-600/10', 'dark:border-red-400/45'])
      );
      expect(c).not.toContain('border-slate-300');
      expect(c).not.toContain('text-slate-900');
      expect(c).not.toContain('dark:border-white/14');
    });

    it('leaves the other variants alone', () => {
      withStyle(null, <Button>Save</Button>);
      expect(classes(screen.getByRole('button'))).toEqual(expect.arrayContaining(['h-10', 'rounded-md', 'bg-primary']));
    });
  });

  describe('search field', () => {
    it('is the lab search box in the modern style', () => {
      withStyle(null, <SearchField aria-label="Search jobs" className="max-w-md" />);
      const input = screen.getByRole('textbox', { name: 'Search jobs' });
      const box = input.closest('label');
      expect(box).not.toBeNull();
      expect(classes(box as HTMLElement)).toEqual(
        expect.arrayContaining(['h-9', 'max-sm:h-11', 'rounded-[10px]', 'border-slate-300', 'bg-white/75', 'max-w-md'])
      );
      // One blue edge on the box (its border and a hugging ring), not the classic offset ring.
      const box2 = classes(box as HTMLElement);
      expect(box2).toEqual(
        expect.arrayContaining(['has-[:focus-visible]:outline-2', 'has-[:focus-visible]:-outline-offset-2', 'has-[:focus-visible]:outline-blue-600', 'has-[:focus-visible]:border-blue-600', 'dark:has-[:focus-visible]:outline-blue-400'])
      );
      expect(box2).not.toContain('focus-within:ring-offset-2');
      expect(classes(input)).toEqual(expect.arrayContaining(['border-0', 'bg-transparent', 'text-[14.5px]']));
    });

    it('is the inset Input in the classic style, with the page inset', () => {
      withStyle('classic', <SearchField aria-label="Search jobs" className="max-w-md" classicInset="pl-9" />);
      const input = screen.getByRole('textbox', { name: 'Search jobs' });
      expect(classes(input)).toEqual(expect.arrayContaining(['h-10', 'rounded-md', 'border-input', 'pl-9']));
      expect(classes(input.parentElement as HTMLElement)).toEqual(['relative', 'max-w-md']);
    });
  });

  describe('select', () => {
    function sortSelect() {
      return (
        <Select defaultValue="name">
          <SelectTrigger aria-label="Sort by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">Name</SelectItem>
            <SelectItem value="created">Created</SelectItem>
          </SelectContent>
        </Select>
      );
    }

    it('styles the trigger like the outline button and the menu as a frosted surface', async () => {
      const user = userEvent.setup();
      withStyle(null, sortSelect());
      const trigger = screen.getByRole('combobox', { name: 'Sort by' });
      expect(classes(trigger)).toEqual(
        expect.arrayContaining(['h-9', 'rounded-[10px]', 'border-slate-300', 'bg-white/75', 'text-[14.5px]'])
      );

      await user.click(trigger);
      const listbox = await screen.findByRole('listbox');
      const menu = listbox.closest('[data-radix-popper-content-wrapper] > *') ?? listbox.parentElement;
      expect(classes(menu as HTMLElement)).toEqual(
        expect.arrayContaining(['rounded-xl', 'border-slate-200', 'bg-white/90', 'backdrop-blur-xl', 'dark:bg-slate-900/85'])
      );
      expect(classes(screen.getByRole('option', { name: 'Created' }))).toEqual(
        expect.arrayContaining(['rounded-lg', 'text-[14.5px]', 'focus:bg-slate-900/5'])
      );
    });

    it('keeps the earlier trigger in the classic style', () => {
      withStyle('classic', sortSelect());
      expect(screen.getByRole('combobox', { name: 'Sort by' }).className).toBe(CLASSIC_TRIGGER);
    });
  });

  describe('dropdown menu', () => {
    function rowMenu() {
      return (
        <DropdownMenu>
          <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Edit</DropdownMenuItem>
            <DropdownMenuItem className="text-destructive focus:text-destructive">Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }

    it('opens on the frosted surface in the modern style', async () => {
      const user = userEvent.setup();
      withStyle(null, rowMenu());
      await user.click(screen.getByRole('button', { name: 'Actions' }));
      expect(classes(await screen.findByRole('menu'))).toEqual(expect.arrayContaining(['rounded-xl', 'bg-white/90']));
      expect(classes(screen.getByRole('menuitem', { name: 'Edit' }))).toEqual(expect.arrayContaining(['rounded-lg', 'text-[14.5px]']));
      // The red delete entry keeps its red and takes the quiet red hover fill.
      expect(classes(screen.getByRole('menuitem', { name: 'Delete' }))).toEqual(
        expect.arrayContaining([
          'text-destructive',
          '[&.text-destructive]:text-red-600', 'dark:[&.text-destructive]:text-red-400',
          '[&.text-destructive]:focus:bg-red-600/10', 'dark:[&.text-destructive]:focus:bg-red-400/10',
        ])
      );
    });

    it('keeps the earlier menu in the classic style', async () => {
      const user = userEvent.setup();
      withStyle('classic', rowMenu());
      await user.click(screen.getByRole('button', { name: 'Actions' }));
      const c = classes(await screen.findByRole('menu'));
      expect(c).toEqual(expect.arrayContaining(['rounded-md', 'bg-popover', 'shadow-md']));
      expect(c).not.toContain('rounded-xl');
    });
  });
});
