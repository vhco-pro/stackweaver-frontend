// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CodeField } from './code-field';
import { Field } from './field';

function Form({ start = '', error, markedLine, onText }: { start?: string; error?: string; markedLine?: number; onText?: (text: string) => void }) {
  const [text, setText] = useState(start);
  return (
    <Field label="Options" hint="A hint" error={error}>
      <CodeField value={text} markedLine={markedLine} onChange={(e) => { setText(e.target.value); onText?.(e.target.value); }} />
    </Field>
  );
}

const overlay = () => screen.getByRole('textbox').nextElementSibling as HTMLElement;
const markedLines = () => [...overlay().children].flatMap((line, i) => (line.className.includes('bg-red') ? [i + 1] : []));

it('is a text area with its label and hint, and shows the same text in colour', async () => {
  const user = userEvent.setup();
  const onText = vi.fn();
  render(<Form onText={onText} />);
  const field = screen.getByRole('textbox', { name: 'Options' });
  expect(field).toHaveAccessibleDescription('A hint');
  await user.click(field);
  await user.paste('a: 1\n  # note');
  await user.keyboard('!');
  expect(field).toHaveValue('a: 1\n  # note!');
  expect(onText).toHaveBeenLastCalledWith('a: 1\n  # note!');
  expect(overlay()).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByText('a')).toHaveClass('text-violet-600');
  expect(screen.getByText('# note!')).toHaveClass('text-slate-500');
});

it('leaves Tab to the browser', async () => {
  const user = userEvent.setup();
  render(<><Form start="a: 1" /><button type="button">Next</button></>);
  await user.click(screen.getByRole('textbox'));
  await user.tab();
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
});

it('marks a syntax error once the field is left, and follows the repair', async () => {
  const user = userEvent.setup();
  render(<Form start={'a: 1\n'} />);
  const field = screen.getByRole('textbox');
  await user.type(field, 'b: c: d');
  expect(markedLines()).toEqual([]);
  await user.tab();
  expect(markedLines()).toEqual([2]);
  expect(field).toBeInvalid();
  expect(field).toHaveAccessibleDescription(/A hint.*Line 2: /);
  await user.clear(field);
  expect(markedLines()).toEqual([]);
  expect(field).toBeValid();
});

it('marks the line of a refusal and leaves the message to its field', async () => {
  const user = userEvent.setup();
  render(<Form start={'a: 1\nb: c: d'} error="b cannot be set here" markedLine={2} />);
  await user.click(screen.getByRole('textbox'));
  await user.tab();
  expect(markedLines()).toEqual([2]);
  expect(screen.getAllByRole('alert')).toHaveLength(1);
});

it('scrolls the colours with the text', () => {
  render(<Form start="a: 1" />);
  const field = screen.getByRole('textbox');
  field.scrollTop = 40;
  fireEvent.scroll(field);
  expect(overlay().scrollTop).toBe(40);
});

it('keeps a very long text plain', () => {
  render(<Form start={'a'.repeat(100_001)} />);
  expect(screen.getByRole('textbox').nextElementSibling).toBeNull();
  expect(screen.getByRole('textbox')).not.toHaveClass('text-transparent');
});
