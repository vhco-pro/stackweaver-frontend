// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { fireEvent, render, screen } from '@testing-library/react';
import { Server } from 'lucide-react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { SectionSelectorBar, SectionSelectorTrigger } from './SectionSelectorBar';

function Harness() {
  const [tab, setTab] = useState('a');
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <SectionSelectorBar
        info={<span>Type static</span>}
        actions={tab === 'a' ? <button type="button">Add A</button> : null}
      >
        <SectionSelectorTrigger value="a" icon={<Server className="h-4 w-4" />} count={3}>
          Alpha
        </SectionSelectorTrigger>
        <SectionSelectorTrigger value="b" count={0} countSuffix="/7" indicator={<span>!</span>}>
          Beta
        </SectionSelectorTrigger>
        <SectionSelectorTrigger value="c">Gamma</SectionSelectorTrigger>
      </SectionSelectorBar>
      <TabsContent value="a">Section A</TabsContent>
      <TabsContent value="b">Section B</TabsContent>
      <TabsContent value="c">Section C</TabsContent>
    </Tabs>
  );
}

describe('SectionSelectorBar', () => {
  it('renders each trigger with its bold count, suffix, indicator and label', () => {
    render(<Harness />);
    const alpha = screen.getByRole('tab', { name: /Alpha/ });
    expect(alpha.textContent).toBe('3Alpha');
    expect(alpha.querySelector('.font-bold')?.textContent).toBe('3');
    const beta = screen.getByRole('tab', { name: /Beta/ });
    expect(beta.textContent).toBe('0/7Beta!');
    expect(screen.getByRole('tab', { name: 'Gamma' }).querySelector('.font-bold')).toBeNull();
  });

  it('marks the active trigger with the inventory classes and switches sections', () => {
    render(<Harness />);
    const alpha = screen.getByRole('tab', { name: /Alpha/ });
    expect(alpha.getAttribute('data-state')).toBe('active');
    expect(alpha.className).toContain('data-[state=active]:bg-muted');
    expect(screen.getByText('Section A')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Beta/ }));
    expect(screen.getByRole('tab', { name: /Beta/ }).getAttribute('data-state')).toBe('active');
    expect(screen.getByText('Section B')).toBeTruthy();
  });

  it('keeps the inventory page classes unless a page opts into the phone grid', () => {
    const { unmount } = render(<Harness />);
    const list = screen.getByRole('tablist');
    expect(list.className.endsWith(' h-auto max-w-full flex-wrap justify-start gap-1 bg-transparent p-0')).toBe(true);
    expect(list.className).not.toContain('grid');
    // The phone-only 44px of every tab is fine; an unconditional min-h-11 is the opted-in grid.
    expect(screen.getByRole('tab', { name: /Alpha/ }).className).not.toMatch(/(^|\s)min-h-11/);
    expect(screen.getByRole('button', { name: 'Add A' }).parentElement?.className).toBe('ml-auto flex items-center gap-2');
    unmount();

    render(
      <Tabs value="a">
        <SectionSelectorBar phoneGrid actions={<button type="button">Act</button>}>
          <SectionSelectorTrigger value="a">Alpha</SectionSelectorTrigger>
        </SectionSelectorBar>
      </Tabs>,
    );
    expect(screen.getByRole('tablist').className).toContain('grid-cols-2');
    expect(screen.getByRole('tab', { name: 'Alpha' }).className).toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Act' }).parentElement?.className).toContain('w-full');
  });

  it('renders the info slot after a divider and the action slot at the end', () => {
    render(<Harness />);
    expect(screen.getByText('Type static')).toBeTruthy();
    const action = screen.getByRole('button', { name: 'Add A' });
    expect(action.parentElement?.className).toContain('ml-auto');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Beta/ }));
    expect(screen.queryByRole('button', { name: 'Add A' })).toBeNull();
  });
});

describe('focus ring', () => {
  // Radix focuses a tab on mousedown, which browsers treat as :focus-visible, so a mouse
  // selection showed the keyboard ring. The trigger hides it after a pointer press and shows it
  // again on the next key press.
  it('hides the keyboard focus ring after a pointer press and restores it on a key press', () => {
    render(<Harness />);
    const beta = screen.getByRole('tab', { name: /Beta/ });
    fireEvent.pointerDown(beta);
    expect(beta).toHaveAttribute('data-pointer-focus');
    expect(beta.className).toContain('data-[pointer-focus]:focus-visible:ring-0');
    fireEvent.keyDown(beta, { key: 'ArrowRight' });
    expect(beta).not.toHaveAttribute('data-pointer-focus');
  });
});
