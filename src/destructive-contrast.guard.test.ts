// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest answers an import of a stylesheet with an empty string.
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');

type Rgb = [number, number, number];

/** The WCAG AA minimum for text of normal size. */
const AA = 4.5;

function block(selector: string): Record<string, string> {
  const body = new RegExp(`\\n\\s*${selector.replace('.', '\\.')} \\{([^}]*--background:[^}]*)\\}`).exec(css)?.[1] ?? '';
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}

function rgb(value: string): Rgb {
  const m = /^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/.exec(value);
  if (!m) throw new Error(`not an hsl colour: ${value}`);
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** `over` seen through `top` at the given opacity, as `bg-destructive/10` paints it. */
const blend = (top: Rgb, over: Rgb, opacity: number) => top.map((c, i) => c * opacity + over[i] * (1 - opacity)) as Rgb;

/** The WCAG AA minimum for what shows the state of a control, such as the border of an invalid field. */
const AA_NON_TEXT = 3;

// Tailwind paints `text-destructive` with `--text-color-destructive` and `border-destructive` with
// `--border-color-destructive` when the theme sets them, else with `--color-destructive`.
function tokenOf(utility: 'text' | 'border'): string {
  const own = new RegExp(`--${utility}-color-destructive:\\s*var\\(--([\\w-]+)\\)`).exec(css);
  return (own ?? /--color-destructive:\s*var\(--([\w-]+)\)/.exec(css))?.[1] ?? '';
}
const textToken = tokenOf('text');
const borderToken = tokenOf('border');

describe.each([['light', ':root'], ['dark', '.dark']])('destructive colours in the %s theme', (_name, selector) => {
  const theme = block(selector);
  const colour = (token: string) => rgb(theme[token]);

  it.each(['background', 'card', 'popover'])('text-destructive can be read on the %s', (surface) => {
    expect(contrast(colour(textToken), colour(surface))).toBeGreaterThanOrEqual(AA);
  });

  it.each(['background', 'card', 'popover'])('text-destructive can be read on its own tint over the %s', (surface) => {
    const tint = blend(colour('destructive'), colour(surface), 0.1);
    expect(contrast(colour(textToken), tint)).toBeGreaterThanOrEqual(AA);
  });

  it.each(['background', 'card', 'popover'])('border-destructive can be seen on the %s', (surface) => {
    expect(contrast(colour(borderToken), colour(surface))).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });

  it.each([['at rest', 1], ['on hover', 0.9]])('the label of a destructive button can be read %s', (_state, opacity) => {
    const fill = blend(colour('destructive'), colour('background'), opacity);
    expect(contrast(colour('destructive-foreground'), fill)).toBeGreaterThanOrEqual(AA);
  });
});
