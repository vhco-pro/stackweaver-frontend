// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { jsonTokenColors } from '@/lib/jsonTokenColors';
import { INVENTORY_OUTPUT_COLOUR_LIMIT, InventoryOutputTokens } from './InventoryOutputTokens';

function classOf(container: HTMLElement, text: string): string | undefined {
  return Array.from(container.querySelectorAll('span')).find((s) => s.textContent === text)?.className;
}

describe('InventoryOutputTokens', () => {
  it('keeps the text exactly', () => {
    const output = '$ ansible-inventory -i x.yml --list\n[WARNING]: odd\n\nDiscovered hosts: 2\n';
    const { container } = render(<InventoryOutputTokens output={output} />);
    expect(container.textContent).toBe(output);
  });

  it('colours errors red and warnings amber, whole line', () => {
    const { container } = render(<InventoryOutputTokens output={'[ERROR]: boom\n[WARNING]: careful\nError: denied'} />);
    expect(classOf(container, '[ERROR]: boom')).toContain('text-red-');
    expect(classOf(container, '[WARNING]: careful')).toContain('text-amber-');
    expect(classOf(container, 'Error: denied')).toContain('text-red-');
  });

  it('colours the success line, values and addresses of a sync', () => {
    const { container } = render(<InventoryOutputTokens output={'Sync completed successfully.\n  web-01 (192.0.2.1)\nDiscovered hosts: 2'} />);
    expect(classOf(container, 'Sync completed successfully.')).toBe(jsonTokenColors.string);
    expect(classOf(container, '192.0.2.1')).toBe(jsonTokenColors.number);
    expect(classOf(container, 'Discovered hosts')).toBe(jsonTokenColors.key);
  });

  it('colours the quoted values of inventory JSON', () => {
    const { container } = render(<InventoryOutputTokens output={'  "ansible_host": "192.0.2.7",'} />);
    expect(classOf(container, '"ansible_host"')).toBe(jsonTokenColors.string);
  });

  it('leaves very large output plain, so it costs no time', () => {
    const big = `[ERROR]: x\n${'a 1 "b"\n'.repeat(INVENTORY_OUTPUT_COLOUR_LIMIT / 8 + 1)}`;
    const { container } = render(<InventoryOutputTokens output={big} />);
    expect(container.querySelectorAll('span')).toHaveLength(0);
    expect(container.textContent).toBe(big);
  });
});
