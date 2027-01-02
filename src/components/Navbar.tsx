// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { DialogTrigger } from '@/components/ui/dialog';
import { defaultLogo } from '@/lib/brandAssets';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { LogOut, Menu } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';
import { NotificationBell } from '@/components/NotificationBell';
import { OrganizationSelector } from '@/components/OrganizationSelector';
import { UserAvatar } from '@/components/UserAvatar';
import { Link } from 'react-router-dom';

export function Navbar() {
  const { session, logout } = useAuth();

  return (
    <nav className="@container h-16 border-b border-border/40 bg-white/10 dark:bg-black/10 backdrop-blur-xs">
      <div className="flex h-full items-center justify-between px-6">
        {/* Mobile Logo and Hamburger - only visible on mobile */}
        <div className="md:hidden flex items-center gap-3">
          <DialogTrigger asChild>
            <button
              type="button"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10 dark:hover:bg-black/10 transition-colors"
              aria-label="Toggle menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </DialogTrigger>
          <Link to="/dashboard" className="flex min-h-11 items-center gap-3 hover:opacity-80 transition-opacity">
            <img
              src={defaultLogo}
              alt="Stackweaver"
              className="h-8 w-8"
            />
            <span className="text-xl font-bold bg-gradient-to-r from-blue-500 via-blue-600 to-purple-500 bg-clip-text text-transparent">
              Stackweaver
            </span>
              </Link>
            </div>
        {/* Right side items - pushed to the right, hidden on mobile (moved to sidebar) */}
        {/* Beside the open sidebar a tablet's bar is as narrow as a phone's: the address leaves, the avatar stays.
            With the sidebar closed a shortened address fits. */}
        <div className="hidden min-w-0 md:flex items-center space-x-4 ml-auto">
            {/* On every view: an organization inside /app/, "All organizations" on the user-level views (#629) */}
            <OrganizationSelector className="shrink @max-3xl:min-w-36" />
            {session?.user && (
            <Link
              to="/settings/profile"
              title={session.user.email}
              className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer @max-2xl:shrink-0"
            >
                <UserAvatar
                  picture={session.user.picture}
                  name={session.user.name}
                  email={session.user.email}
                  size="sm"
                />
                <span className="truncate @max-2xl:sr-only">{session.user.email}</span>
            </Link>
            )}
            <NotificationBell />
            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { void logout(); }}
            className="flex shrink-0 items-center space-x-2 transition-all duration-300 hover:bg-gradient-to-r hover:from-blue-500/10 hover:to-cyan-500/10 hover:shadow-md hover:shadow-blue-500/10"
            >
              <LogOut className="h-4 w-4" />
              <span>Logout</span>
            </Button>
        </div>
      </div>
    </nav>
  );
}

