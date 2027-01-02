// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The preview shows only what was chosen last, for the target the dialog is open for.

import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ImportEnvDialog, type ImportedVariable } from './ImportEnvDialog';
import { toast } from '@/lib/toast';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

/** One dialog for whichever target was opened last, as the variable sets page has it. */
function Page({ write = () => Promise.resolve() }: { write?: (target: string, variable: ImportedVariable) => Promise<void> }) {
  const [target, setTarget] = useState<string | null>(null);
  return (
    <>
      {['A', 'B'].map((name) => <button key={name} onClick={() => { setTarget(name); }}>Import into {name}</button>)}
      <ImportEnvDialog
        open={target !== null} onOpenChange={(open) => { if (!open) setTarget(null); }}
        existingKeys={[]} targetLabel={`set ${target}`}
        onImportVariable={(variable) => write(target!, variable)}
      />
    </>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/** A file whose contents arrive when the test says so. */
function slowFile(name: string) {
  const { promise, resolve, reject } = deferred<string>();
  const file = new File(['x'], name);
  file.text = () => promise;
  return {
    file,
    arrives: (text: string) => act(async () => { resolve(text); await promise; }),
    fails: () => act(async () => { reject(new Error('gone')); await promise.catch(() => undefined); }),
  };
}

// The dialog hides the rest of the page from the accessibility tree, and closing it is part of the test.
const openFor = (name: string) => { fireEvent.click(screen.getByText(`Import into ${name}`)); };
const choose = (file: File) => { fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } }); };
const source = () => screen.getByLabelText<HTMLTextAreaElement>(/^(Or paste the contents|Source)$/);
const cancel = () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); };

describe('a file that is read late', () => {
  it('does not fill the preview of the next target', async () => {
    const late = slowFile('a.env');
    render(<Page />);
    openFor('A');
    choose(late.file);
    cancel();
    openFor('B');
    await late.arrives('FOR_A=secret');
    expect(source()).toHaveValue('');
    expect(screen.queryByDisplayValue('FOR_A')).not.toBeInTheDocument();
  });

  it('does not replace a file that was chosen after it', async () => {
    const [first, second] = [slowFile('first.env'), slowFile('second.env')];
    render(<Page />);
    openFor('A');
    choose(first.file);
    choose(second.file);
    await second.arrives('SECOND=2');
    await first.arrives('FIRST=1');
    expect(source()).toHaveValue('SECOND=2');
  });

  it('does not replace text that was pasted after it', async () => {
    const late = slowFile('a.env');
    render(<Page />);
    openFor('A');
    choose(late.file);
    fireEvent.change(source(), { target: { value: 'PASTED=1' } });
    await late.arrives('FILE=1');
    expect(source()).toHaveValue('PASTED=1');
  });

  it('does not fill the preview after a later file was refused for its size', async () => {
    const late = slowFile('a.env');
    render(<Page />);
    openFor('A');
    choose(late.file);
    choose(new File([new Uint8Array(512 * 1024 + 1)], 'huge.env'));
    await late.arrives('FILE=1');
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('huge.env is larger than 512 KB');
    expect(source()).toHaveValue('');
  });

  it('does not report a failure for a dialog that was closed', async () => {
    const late = slowFile('a.env');
    render(<Page />);
    openFor('A');
    choose(late.file);
    cancel();
    await late.fails();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('does not report a failure after leaving the page', async () => {
    const late = slowFile('a.env');
    const { unmount } = render(<Page />);
    openFor('A');
    choose(late.file);
    unmount();
    await late.fails();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('still fills the preview it was chosen for', async () => {
    const late = slowFile('a.env');
    render(<Page />);
    openFor('A');
    choose(late.file);
    await late.arrives('FOR_A=1');
    expect(screen.getByDisplayValue('FOR_A')).toBeInTheDocument();
  });
});

it('keeps the import and its result in the open dialog until the write finishes', async () => {
  const user = userEvent.setup();
  const pending = deferred<void>();
  const write = vi.fn<(target: string, variable: ImportedVariable) => Promise<void>>(() => pending.promise);
  render(<Page write={write} />);
  openFor('A');
  fireEvent.change(source(), { target: { value: 'ONE=1' } });
  await user.click(screen.getByRole('button', { name: 'Import 1 variable' }));
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toHaveTextContent('set A');
  expect(source()).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Choose another file' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

  await act(async () => { pending.resolve(); await pending.promise; });
  expect(await screen.findByText('1 created')).toBeInTheDocument();
  expect(write).toHaveBeenCalledExactlyOnceWith('A', { key: 'ONE', value: '1', category: 'env', sensitive: false });
  await user.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
});

it('ignores a file still being read when the user confirms the current preview', async () => {
  const pending = deferred<void>();
  const late = slowFile('a.env');
  render(<Page write={() => pending.promise} />);
  openFor('A');
  fireEvent.change(source(), { target: { value: 'ONE=1' } });
  choose(late.file);
  fireEvent.click(screen.getByRole('button', { name: 'Import 1 variable' }));
  await late.arrives('FILE=1');
  expect(source()).toHaveValue('ONE=1');
  await act(async () => { pending.resolve(); await pending.promise; });
  expect(screen.getByText('1 created')).toBeInTheDocument();
});

it('finishes the write without announcing success after leaving the page', async () => {
  const pending = deferred<void>();
  const write = vi.fn<(target: string, variable: ImportedVariable) => Promise<void>>(() => pending.promise);
  const { unmount } = render(<Page write={write} />);
  openFor('A');
  fireEvent.change(source(), { target: { value: 'ONE=1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import 1 variable' }));
  unmount();
  await act(async () => { pending.resolve(); await pending.promise; });
  expect(write).toHaveBeenCalledExactlyOnceWith('A', { key: 'ONE', value: '1', category: 'env', sensitive: false });
  expect(toast.success).not.toHaveBeenCalled();
});

it('reports rejected rows after leaving the page without exposing their values', async () => {
  const pending = deferred<void>();
  const write = vi.fn<(target: string, variable: ImportedVariable) => Promise<void>>(
    (_target, variable) => variable.key === 'ONE' ? pending.promise : Promise.resolve(),
  );
  const { unmount } = render(<Page write={write} />);
  openFor('A');
  fireEvent.change(source(), { target: { value: 'ONE=secret\nTWO=2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import 2 variables' }));
  expect(write).toHaveBeenCalledTimes(2);
  unmount();
  await act(async () => {
    pending.reject(new Error('ONE=secret was rejected'));
    await pending.promise.catch(() => undefined);
  });
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Could not import 1 variable into the set A you left');
  expect(toast.success).not.toHaveBeenCalled();
});

it('imports nothing while two selected rows share a key after a rename', async () => {
  const user = userEvent.setup();
  const write = vi.fn<(target: string, variable: ImportedVariable) => Promise<void>>(() => Promise.resolve());
  render(<Page write={write} />);
  openFor('A');
  fireEvent.change(source(), { target: { value: 'ONE=1\nTWO=2' } });
  fireEvent.change(screen.getByDisplayValue('TWO'), { target: { value: 'ONE ' } });
  expect(screen.getAllByText('Repeated key')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Import 2 variables' })).toBeDisabled();

  await user.click(screen.getAllByRole('checkbox', { name: /^Import ONE/ })[0]);
  expect(screen.queryByText('Repeated key')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Import 1 variable' }));
  expect(await screen.findByText('1 created')).toBeInTheDocument();
  expect(write).toHaveBeenCalledExactlyOnceWith('A', { key: 'ONE', value: '2', category: 'env', sensitive: false });
});
