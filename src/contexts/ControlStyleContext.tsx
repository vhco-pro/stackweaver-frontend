// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { createContext, useContext, useState, type ReactNode } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { CONTROL_STYLE_STORAGE_KEY, parseControlStyle, type ControlStyle } from '@/lib/controlStyles';

/**
 * The user's control style: `modern` (the design lab's buttons, search fields and menus, the
 * default) or `classic` (the earlier shadcn look). It is presentational, per-user state, so it
 * lives in browser storage and has no API or provider surface.
 *
 * The shared controls read it through {@link useControlStyle}. Without a provider (the static
 * public site, unit tests) they render `modern`.
 */
interface ControlStyleContextValue {
  style: ControlStyle;
  setStyle: (style: ControlStyle) => void;
}

const ControlStyleContext = createContext<ControlStyleContextValue | undefined>(undefined);

/** The stored control style, `modern` when unset or unreadable. */
// eslint-disable-next-line react-refresh/only-export-components
export function readStoredControlStyle(): ControlStyle {
  try {
    return parseControlStyle(localStorage.getItem(CONTROL_STYLE_STORAGE_KEY));
  } catch {
    return 'modern';
  }
}

/**
 * Mirrors the style onto `<html data-control-style>`, a named token (never a boolean) so a third
 * style is one more value. main.tsx sets it before the first render.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function applyControlStyleAttribute(style: ControlStyle) {
  document.documentElement.dataset.controlStyle = style;
}

export function ControlStyleProvider({ children }: { children: ReactNode }) {
  // Read synchronously so the first render already uses the stored style: no flash of the
  // other style before paint.
  const [style, setStyleState] = useState<ControlStyle>(readStoredControlStyle);

  // Another tab changing the setting applies here too.
  useMountEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CONTROL_STYLE_STORAGE_KEY) return;
      const next = parseControlStyle(event.newValue);
      applyControlStyleAttribute(next);
      setStyleState(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  });

  const setStyle = (next: ControlStyle) => {
    applyControlStyleAttribute(next);
    setStyleState(next);
    try {
      localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the choice still holds for this session.
    }
  };

  return <ControlStyleContext.Provider value={{ style, setStyle }}>{children}</ControlStyleContext.Provider>;
}

/**
 * Renders its children in a fixed control style, whatever the user chose: the dev control
 * gallery shows both styles side by side with it.
 */
export function ControlStyleScope({ style, children }: { style: ControlStyle; children: ReactNode }) {
  return <ControlStyleContext.Provider value={{ style, setStyle: () => {} }}>{children}</ControlStyleContext.Provider>;
}

/** The active control style; `modern` outside a provider. */
// eslint-disable-next-line react-refresh/only-export-components
export function useControlStyle(): ControlStyle {
  return useContext(ControlStyleContext)?.style ?? 'modern';
}

/** The control style and its setter, for the Preferences page. */
// eslint-disable-next-line react-refresh/only-export-components
export function useControlStyleSetting(): ControlStyleContextValue {
  const context = useContext(ControlStyleContext);
  if (context === undefined) {
    throw new Error('useControlStyleSetting must be used within a ControlStyleProvider');
  }
  return context;
}
