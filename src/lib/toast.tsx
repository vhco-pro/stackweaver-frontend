// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { isValidElement, type ReactNode } from 'react';
import { toast as sonner, type ExternalToast } from 'sonner';
import { ToastCard, type ToastCardProps } from '@/components/ui/toast-card';
import { toastDisplayTime, type ToastTone } from '@/lib/toastStyles';

/**
 * The app's one toast API. Pages import `toast` from here, never from `sonner` (eslint enforces
 * it), with Sonner's call shape: `toast.success(message, { description, action, id, duration })`.
 *
 * In the Classic style every call goes to Sonner unchanged, so Classic looks and behaves exactly
 * as before. In the Modern style the call raises a ToastCard in the user's toast style (frosted
 * or glass, Settings, Preferences, Notifications), stays for a time set by its severity and
 * length unless the caller sets `duration`, and pauses on hover, on keyboard focus and while the
 * tab is hidden. The style is read when the toast is raised, from `<html data-control-style>`,
 * so code outside React can raise one.
 */

type Message = (() => ReactNode) | ReactNode;
type Id = string | number;

const isClassic = () => typeof document !== 'undefined' && document.documentElement.dataset.controlStyle === 'classic';

const resolve = (value: Message | undefined): ReactNode => (typeof value === 'function' ? value() : value);

const textLength = (node: ReactNode): number =>
  typeof node === 'string' || typeof node === 'number' ? String(node).length : node ? 40 : 0;

// Each raise gets its own key, so a toast replaced under the same id (a loading toast that
// settles) remounts and starts its own timer.
let raised = 0;

function raise(tone: ToastTone, message: Message, data: ExternalToast = {}): Id {
  const { description, action, duration, ...rest } = data;
  const title = resolve(message);
  const desc = resolve(description);
  const actionObject =
    action && !isValidElement(action) && typeof action === 'object' && 'label' in action && 'onClick' in action
      ? { label: action.label, onClick: action.onClick }
      : undefined;
  const actionNode = action && !actionObject ? (action as ReactNode) : undefined;
  const props: Omit<ToastCardProps, 'toastId'> = {
    tone,
    title,
    description: desc,
    action: actionObject,
    actionNode,
    duration: duration ?? toastDisplayTime(tone, textLength(title) + textLength(desc), Boolean(action)),
  };
  const key = ++raised;
  return sonner.custom((id) => <ToastCard key={key} toastId={id} {...props} />, { ...rest, duration: Infinity });
}

type Raise = (message: Message, data?: ExternalToast) => Id;

const toneRaise = (tone: ToastTone, classic: Raise): Raise => (message, data) =>
  isClassic() ? classic(message, data) : raise(tone, message, data);

export interface ToastPromiseData<T> {
  loading?: Message;
  success?: Message | ((data: T) => ReactNode);
  error?: Message | ((error: unknown) => ReactNode);
  description?: Message;
  finally?: () => void;
}

/** Raise a loading toast that settles into success or error with the promise. Returns the promise. */
function promise<T>(input: Promise<T> | (() => Promise<T>), data: ToastPromiseData<T> = {}): Promise<T> {
  const run = typeof input === 'function' ? input() : input;
  if (isClassic()) {
    void sonner.promise(run, { ...data, loading: resolve(data.loading), description: resolve(data.description) });
    return run;
  }
  const id = data.loading !== undefined ? raise('loading', data.loading, { description: data.description }) : undefined;
  const settle = (tone: 'success' | 'error', message: ReactNode | undefined) => {
    if (message !== undefined) raise(tone, message, id !== undefined ? { id } : {});
    else if (id !== undefined) sonner.dismiss(id);
  };
  run.then(
    (value) => { settle('success', typeof data.success === 'function' ? (data.success as (d: T) => ReactNode)(value) : resolve(data.success)); },
    (error: unknown) => { settle('error', typeof data.error === 'function' ? (data.error as (e: unknown) => ReactNode)(error) : resolve(data.error)); },
  ).finally(() => data.finally?.());
  return run;
}

export const toast = Object.assign(toneRaise('info', (m, d) => sonner(m, d)), {
  success: toneRaise('success', sonner.success),
  error: toneRaise('error', sonner.error),
  warning: toneRaise('warning', sonner.warning),
  info: toneRaise('info', sonner.info),
  message: toneRaise('info', sonner.message),
  loading: toneRaise('loading', sonner.loading),
  promise,
  dismiss: (id?: Id) => sonner.dismiss(id),
});
