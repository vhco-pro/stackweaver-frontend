// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState, type ReactNode } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import { workspacesApi } from '@/api/client';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { SearchField } from '@/components/ui/search-field';
import { PickerBox } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkspaceChoices } from './useWorkspaceChoices';
import { useWorkspaceSearchText } from './useWorkspaceSearchText';

export function WorkspacePicker({
  org, projectId, id, selectedIds, onToggle, onClear, removalLabel, excludedIds = [], disabled, legacy,
}: {
  org: string;
  projectId?: string;
  id: string;
  selectedIds: string[];
  onToggle: (id: string) => void;
  onClear?: () => void;
  removalLabel?: string;
  excludedIds?: string[];
  disabled?: boolean;
  legacy?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [showSelected, setShowSelected] = useState(false);
  const { text, q, change, reset } = useWorkspaceSearchText();
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const firstResult = () => results.current?.querySelector<HTMLElement>(':is([role=menuitemcheckbox], [role=menuitem]):not([data-disabled])');
  const initial = useWorkspaceChoices(org, '', true, projectId);
  const fleet = initial.data?.pages[0]?.meta['fleet-search'] === true;
  const searched = useWorkspaceChoices(org, q, open && fleet && !!q, projectId);
  const choices = q && fleet ? searched : initial;
  const loaded = choices.data?.pages.flatMap(page => page.data) ?? [];
  const names = new Map([
    ...(initial.data?.pages.flatMap(page => page.data) ?? []),
    ...loaded,
  ].map(workspace => [workspace.id, workspace.name]));
  const unresolved = fleet ? selectedIds.filter(id => !names.has(id)) : [];
  const selections = useQueries({
    queries: unresolved.map(id => ({
      queryKey: ['workspaces', org, 'picker-selection', id],
      queryFn: () => workspacesApi.getById(id),
      retry: false,
    })),
  });

  if (initial.isPending) return <Skeleton className="h-10 w-full" aria-label="Loading workspace choices" />;
  if (initial.isError && !initial.data) {
    return <Button type="button" variant="outline" onClick={() => { void initial.refetch(); }}>Retry loading workspaces</Button>;
  }
  if (!fleet && legacy !== undefined) return legacy;

  const searching = text !== q;
  const selectedOnly = showSelected && selectedIds.length > 0;
  const selectionsById = new Map(unresolved.map((id, index) => [id, selections[index]]));
  const resolveSelection = (id: string) => {
    const read = selectionsById.get(id);
    const name = names.get(id) ?? read?.data?.name;
    if (name) return { name };
    if (read?.isPending) return { name: 'Loading workspace' };
    const error = read?.error;
    if (error instanceof Error && 'status' in error && (error.status === 403 || error.status === 404)) {
      return { name: 'Workspace not available' };
    }
    return { name: 'Could not load workspace', retry: read?.refetch, retrying: read?.isFetching };
  };
  const visible = selectedOnly
    ? selectedIds.map(id => ({ id, name: resolveSelection(id).name }))
    : searching ? [] : loaded.filter(workspace => !excludedIds.includes(workspace.id));

  function loadMore() {
    if (!selectedOnly && !searching && choices.hasNextPage && !choices.isFetching) void choices.fetchNextPage();
  }

  return (
    <div className="space-y-2">
      <DropdownMenu open={open} onOpenChange={next => {
        setOpen(next);
        if (!next) {
          setShowSelected(false);
          reset();
        }
      }}>
        <DropdownMenuTrigger asChild>
          <PickerBox id={id} ref={trigger} disabled={disabled}>
            <ChevronDown className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            Select workspaces
          </PickerBox>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-52"
          onFocus={event => {
            if (event.target === event.currentTarget && search.current) {
              event.preventDefault();
              search.current.focus();
            }
          }}
        >
          {fleet && !selectedOnly && (
            <SearchField
              ref={search}
              value={text}
              aria-label="Search workspaces"
              placeholder="Search workspaces..."
              onChange={event => change(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  firstResult()?.focus();
                }
                if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
              }}
            />
          )}
          <div
            ref={results}
            role="group"
            aria-label="Workspace results"
            className="max-h-60 overflow-y-auto"
            onKeyDownCapture={event => {
              if (event.key === 'ArrowUp' && search.current && event.target === firstResult()) {
                event.preventDefault();
                search.current.focus();
              }
            }}
            onScroll={event => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              if (scrollHeight - scrollTop - clientHeight < 48) loadMore();
            }}
          >
            {!selectedOnly && (searching || choices.isLoading) && <Skeleton className="m-2 h-8" aria-label="Searching workspaces" />}
            {!selectedOnly && !searching && choices.isError && (
              <DropdownMenuItem onSelect={event => { event.preventDefault(); void choices.refetch(); }}>
                Retry loading workspaces
              </DropdownMenuItem>
            )}
            {!selectedOnly && !searching && choices.isSuccess && visible.length === 0 && !choices.hasNextPage && (
              <p className="p-2 text-sm text-muted-foreground">{q ? 'No matching workspaces' : 'No workspaces available'}</p>
            )}
            {visible.map(workspace => (
              <DropdownMenuCheckboxItem
                key={workspace.id}
                checked={selectedIds.includes(workspace.id)}
                onSelect={event => { event.preventDefault(); }}
                onCheckedChange={() => {
                  if (selectedOnly && selectedIds.length === 1) setShowSelected(false);
                  onToggle(workspace.id);
                }}
              >
                <span className="truncate">{workspace.name}</span>
              </DropdownMenuCheckboxItem>
            ))}
            {!selectedOnly && !searching && choices.hasNextPage && (
              <DropdownMenuItem
                disabled={choices.isFetching}
                onSelect={event => { event.preventDefault(); loadMore(); }}
              >
                {choices.isFetchingNextPage ? 'Loading more workspaces' : 'More workspaces'}
              </DropdownMenuItem>
            )}
          </div>
          {onClear && selectedIds.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <div className="px-2 py-1 text-xs text-muted-foreground">{selectedIds.length} selected</div>
              <DropdownMenuCheckboxItem checked={selectedOnly} onCheckedChange={setShowSelected}
                onSelect={event => { event.preventDefault(); }}>
                Show selected
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem onSelect={() => { setShowSelected(false); onClear(); }}>
                Clear selected
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selectedIds.map(id => {
            const { name, retry, retrying } = resolveSelection(id);
            return (
              <div key={id} className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  title={id}
                  aria-label={removalLabel ? `Remove ${removalLabel} ${name}` : `Remove ${name}`}
                  onClick={() => { trigger.current?.focus(); onToggle(id); }}
                  className="max-sm:min-h-11"
                >
                  <span className="truncate">{name}</span>
                  <X className="size-3" aria-hidden="true" />
                </Button>
                {retry && (
                  <Button type="button" variant="outline" size="sm" disabled={disabled || retrying}
                    aria-label={`Retry loading ${removalLabel ?? 'workspace'} ${id}`}
                    onClick={() => { void retry(); }}>
                    Retry
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
