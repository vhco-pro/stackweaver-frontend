// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Sheet, SheetContent, SheetTitle } from './sheet';

// A toast is often the error of the dialog that is still open: dismissing it must leave the
// dialog open, while a press anywhere else outside still closes it as before.
async function page(modal: 'dialog' | 'sheet') {
  const view = render(
    <>
      {modal === 'dialog' ? (
        <Dialog defaultOpen>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Create organization</DialogTitle>
          </DialogContent>
        </Dialog>
      ) : (
        <Sheet defaultOpen>
          <SheetContent aria-describedby={undefined}>
            <SheetTitle>Run details</SheetTitle>
          </SheetContent>
        </Sheet>
      )}
      <ol data-sonner-toaster="">
        <li><button type="button">Dismiss notification</button></li>
      </ol>
      <p>Page text</p>
    </>,
  );
  // Radix starts listening for a press outside one tick after the modal opens.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return view;
}

/** A full press, as a browser sends it, then the tick Radix closes on. */
async function press(target: Element) {
  fireEvent.pointerDown(target, { button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(target, { button: 0, pointerType: 'mouse' });
  fireEvent.click(target);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

describe.each(['dialog', 'sheet'] as const)('a %s and the toasts', (modal) => {
  it('stays open when a toast is pressed', async () => {
    await page(modal);
    await press(screen.getByText('Dismiss notification'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('still closes on a press elsewhere outside', async () => {
    await page(modal);
    await press(screen.getByText('Page text'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
