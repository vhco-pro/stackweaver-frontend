// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The surface tokens: every Classic look is reproduced exactly, and the Modern style only adds
// light-mode classes (the `light:` variant), so dark mode renders the Classic classes untouched.

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Card } from '@/components/ui/card';
import { Surface } from '@/components/ui/surface';
import { ControlStyleProvider } from '@/contexts/ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY } from '@/lib/controlStyles';
import { glassDashedEmpty, glassSurface } from '@/lib/surfaces';

const classes = (el: Element) => el.className.split(/\s+/);
const inStyle = (style: 'modern' | 'classic', ui: React.ReactNode) => {
  localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, style);
  return render(<ControlStyleProvider>{ui}</ControlStyleProvider>);
};

describe('surfaces', () => {
  beforeEach(() => { localStorage.clear(); });

  it('keeps the earlier card exactly in the classic style', () => {
    inStyle('classic', <Card data-testid="s" />);
    expect(screen.getByTestId('s').className).toBe('rounded-xl border bg-card text-card-foreground shadow');
  });

  it('adds only light-mode classes in the modern style, so dark keeps the classic card', () => {
    inStyle('modern', <Card data-testid="s" />);
    const c = classes(screen.getByTestId('s'));
    expect(c).toEqual(expect.arrayContaining(['rounded-xl', 'border', 'bg-card', 'text-card-foreground', 'shadow']));
    const added = c.filter((k) => !['rounded-xl', 'border', 'bg-card', 'text-card-foreground', 'shadow'].includes(k));
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((k) => k.startsWith('light:'))).toBe(true);
    expect(c).toEqual(expect.arrayContaining(['light:rounded-2xl', 'light:bg-gradient-to-br', 'light:from-white/90', 'light:backdrop-blur-md']));
  });

  it('reproduces the glass card and the dashed empty state', () => {
    inStyle('classic', <><Surface variant="glass" data-testid="g" /><Surface variant="dashed" data-testid="d" /></>);
    expect(screen.getByTestId('g').className).toBe(glassSurface);
    expect(screen.getByTestId('d').className).toBe(glassDashedEmpty);
  });

  it('gives a panel its glow tone and lift in classic, and neutralises the glow in modern light', () => {
    const { unmount } = inStyle('classic', <Surface variant="panel" glow="blue" interactive="lift" data-testid="p" />);
    const c = classes(screen.getByTestId('p'));
    expect(c).toEqual(expect.arrayContaining(['rounded-2xl', 'shadow-lg', 'shadow-blue-500/10', 'hover:shadow-blue-500/20', 'border-gray-300/80']));
    unmount();
    inStyle('modern', <Surface variant="panel" glow="blue" data-testid="p" />);
    expect(classes(screen.getByTestId('p'))).toEqual(expect.arrayContaining(['shadow-blue-500/10', 'light:[--tw-shadow-color:initial]']));
  });

  it('tints a notice and renders as its child with asChild', () => {
    inStyle('classic', <Surface variant="notice" tone="amber" asChild><a href="#x" data-testid="n">x</a></Surface>);
    const n = screen.getByTestId('n');
    expect(n.tagName).toBe('A');
    expect(classes(n)).toEqual(expect.arrayContaining(['bg-amber-500/5', 'border-amber-500/20', 'rounded-xl']));
  });
});
