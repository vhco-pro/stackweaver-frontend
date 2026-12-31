// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TerminalOutput } from './TerminalOutput';

it('shows the latest output after the live log passes 1,000 lines', () => {
  const head = Array.from({ length: 1000 }, (_, index) => `Progress line ${index + 1}`).join('\n');
  const { rerender } = render(<TerminalOutput content={head} isStreaming />);

  rerender(<TerminalOutput content={`${head}\nFinal provider diagnostic\n`} isStreaming={false} />);

  const log = screen.getByRole('log');
  expect(log).toHaveTextContent('Progress line 1');
  expect(log).toHaveTextContent('Final provider diagnostic');
});

it.each(['\n', ' '])('preserves selected text and scroll position when output is appended with %j', (separator) => {
  const { rerender } = render(<TerminalOutput content="Provider diagnostic" isStreaming />);
  const log = screen.getByRole('log');
  Object.defineProperty(log, 'scrollHeight', { value: 1000 });
  log.scrollTop = 100;
  const walker = document.createTreeWalker(log, NodeFilter.SHOW_TEXT);
  const diagnostic = walker.nextNode()!;
  const selection = window.getSelection()!;
  const range = document.createRange();
  range.setStart(diagnostic, 0);
  range.setEnd(diagnostic, 'Provider diagnostic'.length);
  selection.addRange(range);

  rerender(<TerminalOutput content={`Provider diagnostic${separator}Next progress line`} isStreaming />);

  expect(log).toHaveTextContent('Next progress line');
  expect(log.contains(diagnostic)).toBe(true);
  expect(diagnostic.textContent).toBe('Provider diagnostic');
  expect(selection.toString()).toBe('Provider diagnostic');
  expect(log.scrollTop).toBe(100);
  selection.removeAllRanges();
});

it('reports when clipboard access was refused', async () => {
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Denied'));
  try {
    render(<TerminalOutput content="Run output" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Copying run output failed');
  } finally {
    write.mockRestore();
  }
});
