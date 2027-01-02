// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useContext } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { Building2, ChevronDown, Layers, Settings } from 'lucide-react';
import { useOrganizationInvitations } from '@/hooks/useOrganizationInvitations';
import { OrganizationContext } from '@/contexts/OrganizationContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

interface OrganizationSelectorProps {
  className?: string;
}

/** The label the selector shows on the user-level views, which already span every organization. */
export const ALL_ORGANIZATIONS_LABEL = 'All organizations';

// The radio value of the "All organizations" entry; organization names never start with a space.
const ALL_ORGANIZATIONS_VALUE = ' all';

/**
 * The organization selector in the top bar.
 *
 * It renders on every page of the app shell. Inside `/app/:orgName/...` it names that organization.
 * Everywhere else (the dashboard, the organization list, Activity, the user's own settings) the page
 * already spans every organization the reader belongs to, so the selector says "All organizations"
 * rather than disappearing (#629): the user-level views are the single pane of glass, and the
 * selector makes that visible. "All organizations" is not an organization filter in
 * `OrganizationContext`; choosing it opens the dashboard, the cross-organization landing page.
 */
export function OrganizationSelector({ className }: OrganizationSelectorProps) {
  const location = useLocation();
  const navigate = useNavigate();

  // Safely check if context is available (handles hot reload and initial render)
  const context = useContext(OrganizationContext);

  const { data: invitations } = useOrganizationInvitations();
  const pendingCount = invitations?.length ?? 0;
  const pendingLabel = `${pendingCount} pending invitation${pendingCount === 1 ? '' : 's'}`;
  const countBadge = pendingCount > 0 && (
    <Badge variant="secondary">
      <span aria-hidden="true">{pendingCount}</span>
      <span className="sr-only">{pendingLabel}</span>
    </Badge>
  );

  const isOrgScopedRoute = location.pathname.startsWith('/app/');

  // If context is not available (provider not mounted yet), return null
  if (context === undefined) {
    return null;
  }

  const { currentOrg, organizations, loading, switchOrganization, refreshOrganizations } = context;

  const handleOrgSelect = (orgName: string) => {
    switchOrganization(orgName);
  };

  // On a user-level view the remembered organization is not what the page shows.
  const selectedOrgName = isOrgScopedRoute ? currentOrg?.name : undefined;

  if (loading) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        <span className="text-sm text-muted-foreground">Loading...</span>
      </div>
    );
  }

  // No organizations: none yet, none the reader may create, or the list failed to load. Name the
  // list it opens rather than promising to create one.
  if (organizations.length === 0) {
    return (
      <Link to="/organizations">
        <Button variant="outline" size="sm" className={cn("gap-2", className)}>
          <Building2 className="h-4 w-4" />
          <span>Organizations</span>
          {countBadge}
        </Button>
      </Link>
    );
  }

  return (
    <DropdownMenu onOpenChange={(open) => {
      if (open) void refreshOrganizations();
    }}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "gap-2 min-w-[200px] justify-between",
            selectedOrgName && "border-primary/50 bg-primary/5",
            className
          )}
        >
          <div className="flex items-center gap-2 truncate">
            {selectedOrgName ? (
              <Building2 className="h-4 w-4 shrink-0" />
            ) : (
              <Layers className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate" data-testid="org-selector-label">
              {selectedOrgName ?? ALL_ORGANIZATIONS_LABEL}
            </span>
          </div>
          {countBadge}
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[280px]">
        <DropdownMenuLabel>Organizations</DropdownMenuLabel>
        {pendingCount > 0 && (
          <DropdownMenuItem asChild>
            <Link to="/organizations">{pendingLabel}</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {/* A radio group, so a screen reader announces which entry is chosen (aria-checked). */}
        <DropdownMenuRadioGroup value={selectedOrgName ?? ALL_ORGANIZATIONS_VALUE}>
          <DropdownMenuRadioItem
            value={ALL_ORGANIZATIONS_VALUE}
            onSelect={() => { void navigate('/dashboard'); }}
            className="cursor-pointer gap-2 data-[state=checked]:bg-accent"
          >
            <Layers className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{ALL_ORGANIZATIONS_LABEL}</span>
          </DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          {organizations.map((org) => (
            <DropdownMenuRadioItem
              key={org.id}
              value={org.name}
              onSelect={() => { handleOrgSelect(org.name); }}
              className="cursor-pointer gap-2 data-[state=checked]:bg-accent"
            >
              <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{org.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            to="/organizations"
            className="flex items-center gap-2 cursor-pointer"
          >
            <Settings className="h-4 w-4" />
            <span>Manage Organizations</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

