// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useMountEffect } from '@/hooks/useMountEffect';
import { Sidebar } from './Sidebar';
import { Navbar } from '../Navbar';
import { PageContainer, type PageWidth } from './PageContainer';

interface LayoutProps {
  children: ReactNode;
  /**
   * How much room the page is allowed to use. Declared per route in `App.tsx`
   * so the tier sits next to the page it governs. See `PageContainer`.
   */
  width?: PageWidth;
}

export function Layout({ children, width }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(() => {
    // Load from localStorage
    const saved = localStorage.getItem('sidebarCollapsed');
    return saved === 'true';
  });

  useMountEffect(() => {
    const desktop = window.matchMedia('(min-width: 48rem)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setSidebarOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  });

  const setSidebarCollapsed = (collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    localStorage.setItem('sidebarCollapsed', String(collapsed));
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
      />
      <DialogPrimitive.Root open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-30 bg-black/50 backdrop-blur-xs md:hidden" />
          <DialogPrimitive.Content
            className="fixed inset-y-0 left-0 z-40 w-64 outline-hidden md:hidden"
            aria-describedby={undefined}
          >
            <DialogPrimitive.Title className="sr-only">Navigation menu</DialogPrimitive.Title>
            <Sidebar isOpen onClose={() => setSidebarOpen(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
        <div className="flex flex-1 flex-col overflow-hidden relative">
          <Navbar />
          <main data-app-canvas className="flex-1 overflow-y-auto bg-gradient-to-br from-background via-background/95 to-background/90">
            <PageContainer width={width}>
              {children}
            </PageContainer>
          </main>
        </div>
      </DialogPrimitive.Root>
    </div>
  );
}

