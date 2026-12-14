// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { createContext, useContext, useState, type ReactNode } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { TOAST_STYLE_STORAGE_KEY, parseToastStyle, type ToastStyle } from '@/lib/toastStyles';

/**
 * The user's toast look in the Modern style: `frosted` (the default) or `glass` (Settings,
 * Preferences, Notifications). Like the control style it is presentational, per-user state, so
 * it lives in browser storage and has no API or provider surface. The Classic style ignores it.
 */
interface ToastStyleContextValue {
  style: ToastStyle;
  setStyle: (style: ToastStyle) => void;
}

const ToastStyleContext = createContext<ToastStyleContextValue | undefined>(undefined);

/** The stored toast style, `frosted` when unset or unreadable. */
// eslint-disable-next-line react-refresh/only-export-components
export function readStoredToastStyle(): ToastStyle {
  try {
    return parseToastStyle(localStorage.getItem(TOAST_STYLE_STORAGE_KEY));
  } catch {
    return 'frosted';
  }
}

/** Mirrors the style onto `<html data-toast-style>`; main.tsx sets it before the first render. */
// eslint-disable-next-line react-refresh/only-export-components
export function applyToastStyleAttribute(style: ToastStyle) {
  document.documentElement.dataset.toastStyle = style;
}

export function ToastStyleProvider({ children }: { children: ReactNode }) {
  const [style, setStyleState] = useState<ToastStyle>(readStoredToastStyle);

  // Another tab changing the setting applies here too.
  useMountEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== TOAST_STYLE_STORAGE_KEY) return;
      const next = parseToastStyle(event.newValue);
      applyToastStyleAttribute(next);
      setStyleState(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  });

  const setStyle = (next: ToastStyle) => {
    applyToastStyleAttribute(next);
    setStyleState(next);
    try {
      localStorage.setItem(TOAST_STYLE_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the choice still holds for this session.
    }
  };

  return <ToastStyleContext.Provider value={{ style, setStyle }}>{children}</ToastStyleContext.Provider>;
}

/** Renders its children in a fixed toast style: the toast lab shows both looks side by side. */
export function ToastStyleScope({ style, children }: { style: ToastStyle; children: ReactNode }) {
  return <ToastStyleContext.Provider value={{ style, setStyle: () => {} }}>{children}</ToastStyleContext.Provider>;
}

/** The active toast style; `frosted` outside a provider. */
// eslint-disable-next-line react-refresh/only-export-components
export function useToastStyle(): ToastStyle {
  return useContext(ToastStyleContext)?.style ?? 'frosted';
}

/** The toast style and its setter, for the Preferences page. */
// eslint-disable-next-line react-refresh/only-export-components
export function useToastStyleSetting(): ToastStyleContextValue {
  const context = useContext(ToastStyleContext);
  if (context === undefined) {
    throw new Error('useToastStyleSetting must be used within a ToastStyleProvider');
  }
  return context;
}
