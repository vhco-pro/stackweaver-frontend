// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonTokenColors } from '@/lib/jsonTokenColors';
import { CodeBlock } from './CodeBlock';

const source = JSON.stringify({ region: 'eu-west-1', replicas: 3, debug: false, owner: null, tags: ['web'] }, null, 2);

function tokenClass(container: HTMLElement, text: string): string | undefined {
  return Array.from(container.querySelectorAll('pre span')).find((span) => span.textContent === text)?.className;
}

describe('CodeBlock', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('colours JSON with the platform palette in a labelled frame', () => {
    const { container } = render(<CodeBlock code={source} language="json" label="Extra variables" />);

    expect(screen.getByText('json')).toBeVisible();
    const region = screen.getByRole('region', { name: 'Extra variables' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(container.querySelector('pre')?.textContent).toBe(source);

    expect(tokenClass(container, '"region"')).toBe(jsonTokenColors.key);
    expect(tokenClass(container, '"eu-west-1"')).toBe(jsonTokenColors.string);
    expect(tokenClass(container, '3')).toBe(jsonTokenColors.number);
    expect(tokenClass(container, 'false')).toBe(jsonTokenColors.boolean);
    expect(tokenClass(container, 'null')).toBe(jsonTokenColors.null);
    expect(tokenClass(container, '{')).toBe(jsonTokenColors.objectBracket);
    expect(tokenClass(container, '[')).toBe(jsonTokenColors.arrayBracket);
    // No third-party theme colours reach the block.
    expect(container.querySelector('[style*="--shiki"]')).toBeNull();
  });

  it('shows other languages as plain text', () => {
    const { container } = render(<CodeBlock code="echo hello" language="bash" />);
    expect(container.querySelector('pre')?.textContent).toBe('echo hello');
    expect(container.querySelectorAll('pre span')).toHaveLength(0);
  });

  it('copies the exact source and confirms it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(<CodeBlock code={source} language="json" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));

    await waitFor(() => { expect(screen.getByRole('button', { name: 'Copied' })).toBeVisible(); });
    expect(writeText).toHaveBeenCalledWith(source);
  });

  it('applies the height limit to the scroll region', () => {
    const { container } = render(<CodeBlock code="{}" language="json" maxHeight="10rem" />);
    const root = container.querySelector<HTMLElement>('.app-code-block');
    expect(root?.style.getPropertyValue('--app-code-max-height')).toBe('10rem');
    expect(screen.getByRole('region', { name: 'json code' })).toBeInTheDocument();
  });
});
